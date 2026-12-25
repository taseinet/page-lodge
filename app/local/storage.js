import { openDB } from './idb.js';
import { emptyLibrary, checkLibrary, refreshOrders, participates } from './bookmarks.js';
import { binding, connect, applySync } from './sync-service.js';

// 只比较参与同步的内容。本机外观、回收站、独立排序不进入待同步状态。
function syncContent(local) {
  // 新进入同步范围的共用书签仍在未选分类，修改后也要重新核对当前提示。
  const reviewing = local.google?.review?.conflicts.some(item => item.returning);
  return JSON.stringify(local.groups.filter(g => reviewing || participates(local, g)).map(g =>
    [g.id, g.name, reviewing && participates(local, g),
      g.items.map(e => {
        const { title, url, note } = local.books[e.bookId];
        return [e.id, e.bookId, title, url, note];
      })]));
}

export class StaleRevision extends Error {}

// 两种模式始终编辑同一份本机库。账号和文件组成的副本键只用于隔离测试。
export function openDatabase(unavailable) {
  return openDB('pagelodge-local', 1, {
    upgrade(connection) {
      connection.createObjectStore('libraries');
      connection.createObjectStore('pending').createIndex('byLibrary', 'library');
    },
    blocked: unavailable,
    blocking(_, __, event) {
      event.target.close();
      unavailable?.();
    },
    terminated: unavailable
  });
}

export async function openLibrary({ accountId, fileId, unavailable } = {}) {
  const local = accountId === undefined && fileId === undefined;
  if (!local && !(typeof accountId === 'string' && accountId && typeof fileId === 'string' && fileId)) {
    throw new Error('账号和文件标识不可缺少');
  }
  const key = local ? 'local' : [accountId, fileId];
  const db = await openDatabase(unavailable);

  async function read() {
    const data = await db.get('libraries', key);
    if (data === undefined) return emptyLibrary();
    checkLibrary(data);
    return data;
  }

  // 清理已过期的撤销内容时也要重读，不能用旧标签页的快照覆盖后来保存的记录。
  async function pruneDeletions(pruneTrash) {
    const tx = db.transaction('libraries', 'readwrite');
    try {
      const data = await tx.store.get(key);
      const now = Date.now();
      const expired = data?.deletions.some(d => d.expires <= now);
      // 多个标签页同时启动时，只有首次检查会写入日期。清理失败时日期也随事务回滚。
      const before = data?.trash?.length;
      const checked = data && pruneTrash?.(data, now);
      const changed = checked && data.trash.length !== before;
      if (expired || checked) {
        if (expired) data.deletions = data.deletions.filter(d => d.expires > now);
        if (changed) {
          data.revision++;
          if (data.google?.review) data.google.review.revision = data.revision;
        }
        await tx.store.put(data, key);
      }
      await tx.done;
      if (changed) return data.revision;
    } catch (error) {
      await tx.done.catch(() => {});
      throw error;
    }
  }

  // 事务内重新取值。仅能在最新副本上独立执行的操作可省略旧版本检查。
  // 回调必须同步，不能在读写之间等待网络、用户输入或定时器。
  async function write(revision, edit, operation, preview, noteChoices) {
    if (local && operation) throw new Error('未连接时不能生成待上传操作');
    if (preview !== undefined && (!local || revision === null)) throw new Error('请核对本机版本');
    const tx = db.transaction(operation ? ['libraries', 'pending'] : 'libraries', 'readwrite',
      { durability: 'strict' });
    const libraries = tx.objectStore('libraries');
    try {
      const saved = await libraries.get(key);
      let data = saved === undefined ? emptyLibrary() : saved;
      if (saved !== undefined) checkLibrary(saved);
      if (revision !== null && data.revision !== revision) throw new StaleRevision();
      data.deletions = data.deletions.filter(d => d.expires > Date.now());
      const paused = binding === 'google' && ['conflict', 'missingBase'].includes(data.google?.issue);
      const sharedBefore = data[binding]?.active && (!data[binding].pending || paused) ? syncContent(data) : null;
      const excluded = data[binding] && new Set(data.groups.filter(g => !participates(data, g)).map(g => g.id));
      if (edit(data) instanceof Promise) throw new Error('本机修改必须同步完成');
      if (preview !== undefined) {
        data = await applySync(libraries, data, preview, noteChoices);
      } else if (data[binding]) {
        // 按实际删除时的范围判断，覆盖离线期间多次取消和重新勾选的情况。
        for (const g of data.groups) excluded.delete(g.id);
        if (excluded.size) data[binding].groupIds = data[binding].groupIds.filter(id => !excluded.has(id));
        const changed = sharedBefore !== null && sharedBefore !== syncContent(data);
        if (paused && (!data.google.active || changed)) {
          // 旧答复立即失效。待后台重算时只用旧差异识别已提示过的同一次冲突。
          if (!data.google.active) delete data.google.review;
          data.google.issue = '';
        } else if (data.google?.review) {
          data.google.review.revision = data.revision + 1;
        }
        if (changed && data[binding].active) {
          data[binding].pending = true;
        }
        if (binding === 'google' && data.google.active && data.google.pending) {
          if (!data.google.issue) data.google.next = 0;
          data.google.defer = Math.max(0, ...data.deletions.map(d => d.expires));
        }
      }
      refreshOrders(data);
      data.revision++;
      checkLibrary(data);
      await libraries.put(data, key);
      if (operation) {
        // 同一账号、文件和操作标识只能入队一次。队列失败时书签修改也一起回滚。
        await tx.objectStore('pending').add({ library: key, revision: data.revision, operation },
          [accountId, fileId, operation.id]);
      }
      await tx.done;
      return data;
    } catch (error) {
      try { tx.abort(); } catch { /* 请求失败时浏览器可能已经中止事务。 */ }
      await tx.done.catch(() => {});
      throw error;
    }
  }

  return {
    read, write: (revision, edit, operation) => write(revision, edit, operation), pruneDeletions,
    preview: local && connect(db, read, write),
    pending: () => db.getAllFromIndex('pending', 'byLibrary', key),
    close: () => db.close()
  };
}
