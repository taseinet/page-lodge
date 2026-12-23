import { openDB } from './idb.js';
import { emptyLibrary, checkLibrary, refreshOrders } from './bookmarks.js';

export class StaleRevision extends Error {}

// 验证阶段只有本机入口。账号和文件组成的副本键只用于隔离测试，不代表已获授权。
export async function openLibrary({ accountId, fileId, unavailable } = {}) {
  const local = accountId === undefined && fileId === undefined;
  if (!local && !(typeof accountId === 'string' && accountId && typeof fileId === 'string' && fileId)) {
    throw new Error('账号和文件标识不可缺少');
  }
  const key = local ? 'local' : [accountId, fileId];
  const db = await openDB('pagelodge-local', 1, {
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
        if (changed) data.revision++;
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
  async function write(revision, edit, operation) {
    if (local && operation) throw new Error('未连接时不能生成待上传操作');
    const tx = db.transaction(operation ? ['libraries', 'pending'] : 'libraries', 'readwrite',
      { durability: 'strict' });
    const libraries = tx.objectStore('libraries');
    try {
      const saved = await libraries.get(key);
      const data = saved === undefined ? emptyLibrary() : saved;
      if (saved !== undefined) checkLibrary(saved);
      if (revision !== null && data.revision !== revision) throw new StaleRevision();
      data.deletions = data.deletions.filter(d => d.expires > Date.now());
      if (edit(data) instanceof Promise) throw new Error('本机修改必须同步完成');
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
    read, write, pruneDeletions,
    pending: () => db.getAllFromIndex('pending', 'byLibrary', key),
    close: () => db.close()
  };
}
