// 同步由扩展后台串行处理。网络等待期间允许编辑，写回前复核本机版本和原绑定。
import { checkLibrary, emptyLibrary, participates, refreshOrders, uid } from './bookmarks.js';
import { firstSync } from './sync-library.js';
import { reconcile } from './reconcile.js';
import { authorize } from './google-api.mjs';
import { fail } from './google-transport.mjs';

const minute = 60000;
const recheckOnUpdate = issue => issue === 'unsafe' || issue === 'upgrade';
const deferredUntil = local => Math.max(0, local.google.defer || 0, ...local.deletions.map(d => d.expires));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const emptyRemote = () => ({ shared: { revision: 0, books: {}, groups: [], deletions: [] }, history: [], head: '' });

// 字典属性的插入顺序不影响书签内容，排序只取分类和入口顺序。
function equivalent(a, b) {
  if (a.extensions || b.extensions) {
    const keys = Object.keys(a.extensions ?? {});
    if (keys.length !== Object.keys(b.extensions ?? {}).length ||
        keys.some(id => !same(a.extensions[id], b.extensions?.[id]))) return false;
  }
  return same(a.groups, b.groups) && Object.keys(a.books).length === Object.keys(b.books).length &&
    Object.values(a.books).every(book => {
      const other = b.books[book.id];
      return book.title === other?.title && book.url === other.url && book.note === other.note;
    });
}

function baseline(record, remote) {
  const { previous, pending } = record;
  if (!same(previous.history, remote.history.slice(0, previous.history.length))) fail('unsafe');
  if (previous.head === remote.head && !equivalent(previous.shared, remote.shared)) fail('unsafe');
  // 写后掉线时，先确认原批次是否生效。期间又编辑过的内容仍从本机读取。
  if (pending && remote.history.includes(pending.id)) return pending.after;
  return previous.shared;
}

// 选择只对这一次核对的本机版本和云端批次有效。只在本机保存用户能处理的差异。
function pauseForReview(local, remote, conflicts) {
  const link = local.google;
  const prior = link.review;
  const id = prior?.head === remote.head && same(prior.conflicts, conflicts) ? prior.id : uid();
  link.review = { id, revision: local.revision + 1, head: remote.head, conflicts };
  link.issue = 'conflict';
  link.pending = true;
}

function validateChoices(review, message) {
  const { choices, confirmedDeletes = 0 } = message;
  if (!choices || typeof choices !== 'object' || Array.isArray(choices) ||
      Object.keys(choices).length !== review.conflicts.length) fail('changed');
  let deletions = 0;
  for (const item of review.conflicts) {
    if (!Object.hasOwn(choices, item.key) || !['local', 'remote'].includes(choices[item.key])) fail('changed');
    if (item.kind === 'delete' && item[choices[item.key]] === null) deletions++;
  }
  if (confirmedDeletes !== deletions) fail('changed');
}

function optionsFor(local, options) {
  const ids = options.includedGroups;
  if (typeof options.independentOrder !== 'boolean' || (ids !== undefined &&
      (!Array.isArray(ids) || new Set(ids).size !== ids.length ||
      ids.some(id => !local.groups.some(g => g.id === id))))) fail('changed');
  local.independentOrder = options.independentOrder;
  if (ids) local.includedGroups = ids;
  else delete local.includedGroups;
  if (local.groups.length && !local.groups.some(g => participates(local, g))) fail('changed');
  refreshOrders(local);
}

export function createEngine({ db, identity, request, notify, version, now = Date.now }) {
  const get = key => db.get('libraries', key);
  // 这里只保留一个实际账号的绑定。换账号时停止，不把旧账号的数据交给另一个账号。
  async function read() {
    const local = (await get('local')) ?? emptyLibrary();
    checkLibrary(local);
    if (local.simulation) fail('unsafe');
    return local;
  }

  async function commit(revision, local, record, clearPreview = false) {
    checkLibrary(local);
    const tx = db.transaction('libraries', 'readwrite', { durability: 'strict' });
    const current = await tx.store.get('local');
    if ((current?.revision ?? 0) !== revision) fail('changed');
    local.revision = revision + 1;
    if (version && recheckOnUpdate(local.google.issue)) local.google.issueVersion = version;
    else delete local.google.issueVersion;
    if (record) await tx.store.put(record, 'google-sync');
    if (clearPreview) {
      await tx.store.delete('google-creation');
      await tx.store.delete('google-preview');
    }
    await tx.store.put(local, 'local');
    await tx.done;
    notify(local.revision);
  }

  async function connect(local, interactive, expected = local.google?.accountId) {
    const api = await authorize({
      identity, interactive, current: () => true,
      async request(url, init) {
        // 在实际写入的前一刻复核。解绑后禁止发出下一笔请求。
        const latest = await read();
        if (latest.google?.epoch !== local.google?.epoch || latest.google?.active !== local.google?.active ||
            (init.method === 'POST' && latest.revision !== local.revision)) fail('changed');
        return request(url, { ...init, signal: AbortSignal.timeout(25000) });
      }
    });
    if (expected && api.accountId !== expected) {
      await identity.clear?.();
      fail('accountChanged');
    }
    return api;
  }

  async function locate(api, link) {
    const files = await api.list();
    if (files.length > 1) fail('multiple');
    const file = files[0];
    if (link && (link.fileId !== file?.id || link.attempt !== file.appProperties.attempt)) fail('unsafe');
    return file;
  }

  async function preview(documentId) {
    const local = await read();
    if (local.google?.active) fail('changed');
    // 主动发起新连接时重新选账号，不复用已取消预览的选择。
    await identity.clear?.();
    const api = await connect(local, true);
    const file = await locate(api, local.google);
    const creation = await get('google-creation');
    if (creation && (api.accountId !== creation.accountId || creation.id !== file?.appProperties.attempt)) fail('pending');
    let remote = emptyRemote(), unfinished = false;
    if (file) {
      try { remote = await api.read(file); }
      catch (error) {
        // 只有本机已记录的未完成建表才允许在再次确认后继续初始化。
        if (!creation || creation.ready || error.code !== 'unsafe') throw error;
        unfinished = true;
      }
    }
    const base = local.google ? baseline(await get('google-sync'), remote) : null;
    const ticket = uid();
    await db.put('libraries', {
      ticket, documentId, revision: local.revision, accountId: api.accountId, head: remote.head,
      fileId: file?.id, attempt: file?.appProperties.attempt, unfinished, expires: now() + 15 * minute
    }, 'google-preview');
    return { ticket, account: api.account, exists: !!file, shared: remote.shared, base };
  }

  async function confirm(message, documentId) {
    const local = await read();
    const proof = await get('google-preview');
    if (!proof || proof.documentId !== documentId || proof.ticket !== message.ticket || proof.expires < now() ||
        proof.revision !== local.revision || local.revision !== message.revision || local.google?.active) fail('changed');
    optionsFor(local, message);
    const api = await connect(local, true, proof.accountId);
    let file = await locate(api, local.google);
    if (file?.id !== proof.fileId || file?.appProperties.attempt !== proof.attempt) fail('changed');
    if (!file || proof.unfinished) {
      let attempt = await get('google-creation');
      if (!file) {
        if (attempt) fail('pending');
        const id = uid();
        // 目录准备失败时尚未发出建表请求，下次可重新核对目录并继续。
        try {
          file = await api.create(id, parentId => {
            attempt = { id, accountId: api.accountId, parentId };
            return db.put('libraries', attempt, 'google-creation');
          });
        } catch (error) {
          // 明确未发出或凭据被拒绝时才撤销意图，响应丢失时保留原标识。
          if (error.code === 'changed' || error.code === 'authorization' || error.reason === 'rejected') {
            await db.delete('libraries', 'google-creation');
          }
          throw error;
        }
      } else if (!attempt || attempt.ready || attempt.id !== proof.attempt || attempt.accountId !== api.accountId) {
        fail('unsafe');
      }
      await api.initialize(file, attempt.parentId);
      await db.put('libraries', { id: file.appProperties.attempt, accountId: api.accountId, ready: true }, 'google-creation');
      if ((await locate(api))?.id !== file.id) fail('pending');
    }
    const remote = await api.read(file);
    if (remote.head !== proof.head) fail('changed');
    let result;
    try {
      result = local.google
        ? reconcile(local, baseline(await get('google-sync'), remote), remote.shared, local.google.groupIds)
        : firstSync(local, remote.shared, message.noteChoices === undefined ? {} : message.noteChoices);
    } catch (error) {
      if (!local.google || !error.conflicts?.length) throw error;
      // 由用户确认恢复原绑定后继续处理冲突，保留上次共同版本及未核对的发送记录。
      Object.assign(local.google, { active: true, epoch: uid(), account: api.account });
      pauseForReview(local, remote, error.conflicts);
      await commit(local.revision, local, undefined, true);
      return;
    }
    const pending = !equivalent(remote.shared, result.shared);
    const link = {
      epoch: uid(), active: true, account: api.account, accountId: api.accountId,
      fileId: file.id, attempt: file.appProperties.attempt, pending,
      groupIds: result.groupIds && pending ? [...new Set([...local.google.groupIds, ...result.groupIds])] :
        result.groupIds ?? result.shared.groups.map(g => g.id),
      next: pending ? 0 : now() + minute
    };
    result.library.google = link;
    await commit(local.revision, result.library, { previous: remote }, true);
  }

  async function run(manual = false, retry = false) {
    const local = await read();
    const link = local.google;
    if (!link?.active) return;
    // 旧版可能把未识别的字段记为原表异常。仅在扩展更新后重新核对，仍须通过授权和完整历史校验。
    const recheck = version && version !== link.issueVersion && recheckOnUpdate(link.issue);
    if (!manual && !recheck && ((!retry && link.next > now()) || (link.issue && link.issue !== 'network'))) return;
    const defer = deferredUntil(local);
    if (defer > now()) return defer - now();
    try {
      const api = await connect(local, false);
      const file = await locate(api, link);
      const record = await get('google-sync');
      const removed = new Map();
      const remote = await api.read(file, removed);
      const base = baseline(record, remote);
      if (!link.pending && !record.pending && record.previous.head === remote.head && !link.issue) {
        // 本机版本未变时只更新下次核对时间，不让正在编辑的表单过期。
        const tx = db.transaction('libraries', 'readwrite');
        const latest = await tx.store.get('local');
        if (latest.revision === local.revision) {
          latest.google.next = now() + minute;
          await tx.store.put(latest, 'local');
        }
        await tx.done;
        return;
      }
      let result;
      try {
        result = reconcile(local, base, remote.shared, link.groupIds, undefined, removed);
      } catch (error) {
        if (!error.conflicts?.length) throw error;
        pauseForReview(local, remote, error.conflicts);
        await commit(local.revision, local);
        return;
      }
      const { library, shared, groupIds } = result;
      const dirty = !equivalent(remote.shared, shared);
      const retry = record.pending && remote.head === record.previous.head && equivalent(shared, record.pending.after);
      const pending = dirty ? { id: retry ? record.pending.id : uid(), after: shared } : null;
      const tracked = dirty ? [...new Set([...link.groupIds, ...groupIds])] : groupIds;
      library.google = { ...link, groupIds: tracked, pending: dirty, issue: '', failures: 0, next: now() + minute };
      delete library.google.review;
      // 当前结果与发送意图先一起落盘。下一轮可凭相同批次标识消除回执丢失造成的重复。
      await commit(local.revision, library, { previous: remote, pending });
      if (!pending) return;
      local.revision = library.revision;
      const written = await api.append(file, remote.head, pending.id, remote.shared, shared);
      if (written.head !== pending.id) return 1200;
      if (!equivalent(written.shared, shared)) fail('unsafe');
      library.google.pending = false;
      library.google.groupIds = groupIds;
      await commit(library.revision, library, { previous: written });
    } catch (error) {
      const latest = await read();
      if (latest.revision !== local.revision || !latest.google?.active || error.code === 'changed') return 1200;
      const failure = latest.google;
      failure.issue = error.code ?? 'unsafe';
      if (failure.issue !== 'network') delete failure.review;
      failure.failures = Math.min(5, (failure.failures ?? 0) + 1);
      failure.next = now() + minute * 2 ** (failure.failures - 1);
      await commit(latest.revision, latest);
    }
  }

  async function resolve(message) {
    const local = await read();
    const link = local.google, review = link?.review;
    if (!link?.active || link.issue !== 'conflict' || !review || review.revision !== message.revision ||
        local.revision !== message.revision || review.head !== message.head) fail('changed');
    validateChoices(review, message);
    let remote;
    try {
      const api = await connect(local, false);
      remote = await api.read(await locate(api, link));
    } catch (error) {
      // 在处理冲突期间也可能失去会话。重新授权后从共同版本重新核对，不套用过期选择。
      if (['authorization', 'accountChanged'].includes(error.code)) {
        link.issue = error.code;
        delete link.review;
        await commit(local.revision, local);
      }
      throw error;
    }
    const base = baseline(await get('google-sync'), remote);
    let current;
    if (remote.head === review.head) {
      try {
        reconcile(local, base, remote.shared, link.groupIds);
      } catch (error) {
        if (!error.conflicts?.length) throw error;
        current = error.conflicts;
      }
    }
    if (!same(current, review.conflicts)) {
      // 不把旧选择套到新内容上。按最新版本重算，让页面显示仍需处理的差异。
      await run(true);
      fail('changed');
    }
    const { library, shared, groupIds } = reconcile(local, base, remote.shared, link.groupIds, message.choices);
    const pending = !equivalent(remote.shared, shared);
    // 像普通编辑一样先持久化，再经统一的追加、回读和掉线重试流程发送。
    Object.assign(library.google, {
      pending, issue: '', failures: 0, next: pending ? 0 : now() + minute,
      groupIds: pending ? [...new Set([...link.groupIds, ...groupIds])] : groupIds
    });
    delete library.google.review;
    await commit(local.revision, library, { previous: remote });
  }

  async function reauthorize() {
    const local = await read();
    if (!local.google?.active || !['authorization', 'accountChanged'].includes(local.google.issue)) fail('changed');
    await identity.clear?.();
    await connect(local, true);
    // 授权窗口打开期间可能又删除了书签。保留撤销时间，不能让已恢复的连接一直停在授权提示。
    const latest = await read();
    const link = latest.google;
    if (!link?.active || link.epoch !== local.google.epoch || link.issue !== local.google.issue) fail('changed');
    if (link.pending && deferredUntil(latest) > now()) {
      link.issue = '';
      link.next = 0;
      await commit(latest.revision, latest);
    } else {
      await run(true);
    }
  }
  return { preview, confirm, run, resolve, reauthorize };
}
