// 联调只允许内置样例。消息不接受书签、网址、账号、表格内容或自定义请求。
import { addGroup, append, emptyLibrary, checkLibrary, participates } from '../local/bookmarks.js';
import { authorize, fail } from './google-connection.mjs';
import { planFirstMerge } from './first-merge.mjs';
import { header } from './sheets-log.mjs';

function sample(empty) {
  const data = emptyLibrary();
  if (!empty) {
    const work = addGroup(data, '工作'), read = addGroup(data, '阅读');
    append(data, work, '示例资料', 'https://example.invalid/work');
    append(data, read, '示例资料', 'https://example.invalid/work');
    append(data, read, '=1+2', 'https://example.invalid/read?q=1#sample');
  }
  return data;
}

// 按云端首次出现的次序重建有效入口。不支持的操作或无效引用不能当成空表。
function replay(operations) {
  const data = emptyLibrary(), groups = new Map(), books = new Map();
  const names = new Map(), urls = new Map(), ids = new Set();
  try {
    for (const { key, field, before, after } of operations) {
      // 两端可能同时补入同一内容。保留首个标识，后来的引用仍能找到同一条记录。
      if (before === null) {
        if (ids.has(key) || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(key)) fail('unsafe');
        ids.add(key);
      }
      const book = books.get(key);
      if (field === 'group') {
        if (!names.has(after)) {
          const group = { id: key, name: after, items: [] };
          data.groups.push(group);
          names.set(after, group);
        }
        groups.set(key, names.get(after));
      } else if (field === 'book') {
        const [title, url] = after;
        if (!urls.has(url)) {
          data.books[key] = { id: key, title, url };
          urls.set(url, data.books[key]);
        } else if (urls.get(url).title !== title) fail('unsafe');
        books.set(key, urls.get(url));
      } else if (field === 'entry' && groups.has(after[0]) && books.has(after[1])) {
        const { items } = groups.get(after[0]);
        const bookId = books.get(after[1]).id;
        if (!items.some(item => item.bookId === bookId)) items.push({ id: key, bookId });
      } else if (['title', 'url'].includes(field) && book && book[field] === before) {
        if (field === 'url') {
          if (urls.has(after) && urls.get(after) !== book) fail('unsafe');
          urls.delete(before);
          urls.set(after, book);
        }
        book[field] = after;
      } else fail('unsafe');
    }
    checkLibrary(data);
  } catch {
    fail('unsafe');
  }
  return data;
}

function additions(cloud, merged) {
  const ids = new Set(cloud.groups.flatMap(g => [g.id, ...g.items.map(e => e.id)]));
  const pending = [];
  function add(key, field, after) {
    pending.push({ id: crypto.randomUUID(), key, field, before: null, after });
  }
  for (const { id, title, url } of Object.values(merged.books)) {
    if (!cloud.books[id]) add(id, 'book', [title, url]);
  }
  for (const group of merged.groups) {
    if (!ids.has(group.id)) add(group.id, 'group', group.name);
    for (const entry of group.items) {
      if (!ids.has(entry.id)) add(entry.id, 'entry', [group.id, entry.bookId]);
    }
  }
  return pending;
}

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 只传回从表格核对过的展示内容。保留跨分类入口，不把未确认的合并结果或操作记录交给页面。
function displayGroups(data) {
  return data.groups.map(group => ({
    name: group.name,
    items: group.items.map(({ bookId }) => {
      const { title, url } = data.books[bookId];
      return { title, url };
    })
  }));
}

function resultFor(api, data) {
  return { account: api.account, total: Object.keys(data.books).length, syncedGroups: displayGroups(data) };
}

// 每次主动连接只允许一份有效预览。后台重启或切换窗口后须重新核对，持久记录不含授权信息。
export function makeProbe({ identity, request, store, offline }) {
  let active, restoring, generation = 0;
  function invalidateRestore() {
    generation++;
    restoring = undefined;
  }

  // 恢复只读，不创建可提交的预览。旧版没有最近一次连接记录，只接受唯一可辨认的绑定。
  async function restore(version) {
    const current = () => version === generation;
    const keys = await store.keys();
    if (!keys.length) return {};
    const last = await store.get('lastVerified');
    const accounts = keys.filter(key => Array.isArray(key) && key.length === 1);
    if (!last && accounts.length !== 1) return {};
    const account = last ? last[0] : accounts[0][0];
    const binding = await store.get([account]);
    if (binding?.attempt) fail('pending');
    if (!binding?.fileId || (last && last[1] !== binding.fileId)) return {};
    const fileId = binding.fileId;
    const state = await store.get([account, fileId]);
    if (state?.pending || state?.awaiting) fail('pending');
    if (!state?.snapshot) return {};
    if (state.paused || state.accountId !== account || state.spreadsheetId !== fileId ||
        !Array.isArray(state.known) || !equal(state.known[0], header)) fail('unsafe');
    try {
      checkLibrary(state.snapshot);
    } catch {
      fail('unsafe');
    }
    const api = await authorize({ identity, request, current, interactive: false });
    if (api.accountId !== account) fail('accountChanged');
    const file = (await api.list()).find(item => item.id === fileId);
    if (!file) fail('unsafe');
    const operations = await api.log(file, state, [], replay);
    if (!current()) fail('changed');
    return resultFor(api, replay(operations));
  }

  async function connect(session, empty) {
    session.local = sample(offline && empty);
    session.api = await authorize({ identity, request, current: session.current });
    const { api } = session;
    const files = await api.list();
    const binding = await store.get([api.accountId]);
    if (binding?.attempt) {
      const matches = files.filter(f => f.appProperties.attempt === binding.attempt);
      if (matches.length !== 1 || (binding.fileId && binding.fileId !== matches[0].id)) fail('pending');
      session.creating = matches[0];
    } else if (binding && !files.some(f => f.id === binding.fileId)) fail('unsafe');
    session.files = files;
    return { account: api.account, files: files.map(({ id, name }) => ({ id, name })) };
  }

  async function preview(session, { fileId, included }) {
    const { api, files, local } = session;
    const ticket = crypto.randomUUID();
    session.ticket = ticket;
    session.preview = null;
    const file = files.find(f => f.id === fileId);
    if (!file && (fileId !== null || files.length)) fail('changed');
    if (session.creating && session.creating !== file) fail('pending');
    if (!Array.isArray(included) || included.some(id => !['work', 'read'].includes(id))) fail('changed');
    const source = structuredClone(local);
    source.includedGroups = source.groups.filter((_, i) => included.includes(['work', 'read'][i])).map(g => g.id);
    if (source.groups.length && !source.groups.some(g => participates(source, g))) fail('changed');

    let cloud = emptyLibrary(), state;
    if (file && !session.creating) {
      state = structuredClone(session.checked.get(file.id)) ?? await store.get([api.accountId, file.id]) ??
        { accountId: api.accountId, spreadsheetId: file.id, known: [] };
      const operations = await api.log(file, state, [], replay);
      if (state.pending) {
        // 未拿到回执时只读。操作尚不可见也不自动重发，等待下一次核对。
        const seen = new Map(operations.map(op => [op.id, op]));
        for (const op of state.pending) {
          if (!seen.has(op.id)) fail('pending');
          if (!equal(seen.get(op.id), op)) fail('unsafe');
        }
        delete state.pending;
      }
      cloud = replay(operations);
      if (session.ticket === ticket) session.checked.set(file.id, state);
    }
    const { counts, merged } = planFirstMerge(source, cloud);
    if (ticket !== session.ticket || !session.current()) fail('changed');
    session.preview = { file, state, ticket, counts, pending: additions(cloud, merged) };
    return { counts, ticket, syncedGroups: displayGroups(cloud) };
  }

  async function confirm(session, ticket) {
    const plan = session.preview;
    if (!plan || ticket !== plan.ticket || !plan.counts.total) fail('changed');
    session.preview = null;
    const { api } = session;
    const { accountId } = api;
    let { file, state } = plan;
    const files = await api.list();
    if (!file && files.length) fail('changed');
    if (file && !files.some(f => f.id === file.id && f.appProperties.attempt === file.appProperties.attempt)) {
      fail('changed');
    }
    if (!file || session.creating) {
      const attempt = file?.appProperties.attempt ?? crypto.randomUUID();
      if (!file) {
        // Drive 不支持为 Google 表格预先分配文件标识。先记住建表意图，结果不明时只按标记找回。
        await store.put([accountId], { attempt });
        try {
          file = await api.create(attempt);
        } catch (error) {
          if (error.code === 'authorization') await store.put([accountId], null);
          throw error;
        }
      }
      await store.put([accountId], { attempt, fileId: file.id });
      await api.initialize(file);
      // 两个设备可能在各自查询之后都建了表。保留两份空表，只在用户选定后再写书签。
      const candidates = await api.list();
      if (!candidates.some(f => f.id === file.id)) fail('pending');
      if (candidates.length !== 1) {
        await store.put([accountId], { fileId: file.id });
        fail('changed');
      }
      state = { accountId, spreadsheetId: file.id, known: [header] };
    }
    const key = [accountId, file.id];
    const pending = plan.pending;
    let verified;
    let beforeWrite = true;
    const verify = (ops, rows) => {
      if (beforeWrite && !equal(rows, state.known)) fail('changed');
      beforeWrite = false;
      verified = replay(ops);
    };
    // 在发出请求前保存原始操作。过期预览在发出 POST 前失效，不登记成已发送的操作。
    await store.put([accountId], { fileId: file.id });
    const operations = await api.log(file, state, pending, verify, async () => {
      await store.put(key, { ...state, pending });
      return () => store.put(key, state);
    });
    if (!session.current()) fail('changed');
    if (!pending.every(op => operations.some(saved => equal(saved, op)))) fail('unsafe');
    await store.put(key, { ...state, snapshot: verified });
    await store.put('lastVerified', key);
    return resultFor(api, verified);
  }

  return async function handle(message, owner) {
    if (message.action === 'cancel') {
      if (active?.owner === owner) {
        active = undefined;
        invalidateRestore();
      }
      return {};
    }
    if (active?.writing) fail('pending');
    if (message.action === 'restore') {
      if (!restoring) {
        const version = generation;
        restoring = restore(version).finally(() => {
          if (generation === version) restoring = undefined;
        });
      }
      return restoring;
    }
    if (message.action === 'connect') {
      invalidateRestore();
      const session = { owner, checked: new Map(), current: () => active === session };
      active = session;
      const result = await connect(session, message.empty);
      if (!session.current()) fail('changed');
      return result;
    }
    if (!active?.files || active.owner !== owner) fail('changed');
    if (message.action === 'preview') return preview(active, message);
    if (message.action !== 'confirm') fail('changed');
    const session = active;
    invalidateRestore();
    session.writing = true;
    try {
      return await confirm(session, message.ticket);
    } finally {
      if (session.current()) active = undefined;
    }
  };
}
