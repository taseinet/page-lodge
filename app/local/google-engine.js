// 同步由扩展后台串行处理。网络等待期间允许编辑，写回前复核本机版本和原绑定。
import { checkLibrary, emptyLibrary, participates, refreshOrders, uid } from './bookmarks.js';
import { firstSync } from './sync-library.js';
import { reconcile } from './reconcile.js';
import { authorize } from './google-api.mjs';
import { fail } from './google-transport.mjs';

const minute = 60000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const emptyRemote = () => ({ shared: { revision: 0, books: {}, groups: [], deletions: [] }, history: [], head: '' });

// 字典属性的插入顺序不影响书签内容，排序只取分类和入口顺序。
function equivalent(a, b) {
  return same(a.groups, b.groups) && Object.keys(a.books).length === Object.keys(b.books).length &&
    Object.values(a.books).every(book => book.title === b.books[book.id]?.title && book.url === b.books[book.id]?.url);
}

function baseline(record, remote) {
  const { previous, pending } = record;
  if (!same(previous.history, remote.history.slice(0, previous.history.length))) fail('unsafe');
  if (previous.head === remote.head && !equivalent(previous.shared, remote.shared)) fail('unsafe');
  // 写后掉线时，先确认原批次是否生效。期间又编辑过的内容仍从本机读取。
  if (pending && remote.history.includes(pending.id)) return pending.after;
  return previous.shared;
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

export function createEngine({ db, identity, request, notify, now = Date.now }) {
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
    if (expected && api.accountId !== expected) fail('accountChanged');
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
      const attempt = await get('google-creation');
      if (!file) {
        if (attempt) fail('pending');
        const id = uid();
        await db.put('libraries', { id, accountId: api.accountId }, 'google-creation');
        try { file = await api.create(id); }
        catch (error) {
          // 明确未发出或凭据被拒绝时才撤销意图，响应丢失时保留原标识。
          if (error.code === 'changed' || error.code === 'authorization' || error.reason === 'rejected') {
            await db.delete('libraries', 'google-creation');
          }
          throw error;
        }
      } else if (!attempt || attempt.ready || attempt.id !== proof.attempt || attempt.accountId !== api.accountId) {
        fail('unsafe');
      }
      await api.initialize(file);
      await db.put('libraries', { id: file.appProperties.attempt, accountId: api.accountId, ready: true }, 'google-creation');
      if ((await locate(api))?.id !== file.id) fail('pending');
    }
    const remote = await api.read(file);
    if (remote.head !== proof.head) fail('changed');
    const result = local.google
      ? reconcile(local, baseline(await get('google-sync'), remote), remote.shared, local.google.groupIds)
      : firstSync(local, remote.shared);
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
    if (!link?.active || (!manual && ((!retry && link.next > now()) || (link.issue && link.issue !== 'network')))) return;
    const defer = Math.max(0, link.defer || 0, ...local.deletions.map(d => d.expires));
    if (defer > now()) return defer - now();
    try {
      const api = await connect(local, false);
      const file = await locate(api, link);
      const record = await get('google-sync');
      const remote = await api.read(file);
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
      const { library, shared, groupIds } = reconcile(local, base, remote.shared, link.groupIds);
      const dirty = !equivalent(remote.shared, shared);
      const retry = record.pending && remote.head === record.previous.head && equivalent(shared, record.pending.after);
      const pending = dirty ? { id: retry ? record.pending.id : uid(), after: shared } : null;
      const tracked = dirty ? [...new Set([...link.groupIds, ...groupIds])] : groupIds;
      library.google = { ...link, groupIds: tracked, pending: dirty, issue: '', failures: 0, next: now() + minute };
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
      failure.failures = Math.min(5, (failure.failures ?? 0) + 1);
      failure.next = now() + minute * 2 ** (failure.failures - 1);
      await commit(latest.revision, latest);
    }
  }

  async function reauthorize() {
    const local = await read();
    if (!local.google?.active || local.google.issue !== 'authorization') fail('changed');
    await connect(local, true);
    await run(true);
  }
  return { preview, confirm, run, reauthorize };
}
