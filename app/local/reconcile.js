// 仅接收已核对账号、文件和完整历史的共享副本。远端缺行不能直接作为删除传进来。
import { checkLibrary, participates, refreshOrders } from './bookmarks.js';
import { nextSync } from './sync-library.js';

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ids = items => items.map(item => item.id);
function conflict() {
  throw Object.assign(new Error('两端的修改无法安全合并'), { code: 'conflict' });
}

// 三份数据均只取共享字段。入口的归属与组内位置分开判断，避免排序覆盖增删。
function index(data, aliases = new Map()) {
  const id = key => aliases.get(key) ?? key;
  const groups = new Map(), books = new Map(), entries = new Map(), orders = new Map();
  for (const book of Object.values(data.books)) books.set(id(book.id), [book.title, book.url]);
  for (const g of data.groups) {
    groups.set(id(g.id), g.name);
    orders.set(id(g.id), g.items.map(e => id(e.id)));
    for (const e of g.items) entries.set(id(e.id), [id(g.id), id(e.bookId)]);
  }
  if (groups.size !== data.groups.length || books.size !== Object.keys(data.books).length ||
      entries.size !== data.groups.reduce((n, g) => n + g.items.length, 0)) conflict();
  const positions = new Map([...groups.keys()].map((id, index) => [id, index]));
  return { groups, books, entries, orders, positions };
}

// 只对两边各自新建的同名分类、同网址书签和同分类副本去重，已存在的标识不可替换。
function newAliases(base, ours, remote) {
  const aliases = new Map();
  function match(old, local, other, key) {
    const added = new Map();
    for (const [id, value] of other) if (!old.has(id)) added.set(key(value), id);
    for (const [id, value] of local) {
      const target = added.get(key(value));
      if (target && target !== id && !old.has(id)) {
        if (other.has(id) || local.has(target)) conflict();
        aliases.set(id, target);
      }
    }
  }
  match(base.groups, ours.groups, remote.groups, name => name);
  match(base.books, ours.books, remote.books, ([, url]) => url);
  match(base.entries, ours.entries, remote.entries, pair => pair.map(id => aliases.get(id) ?? id).join('/'));
  return aliases;
}

function choose(base, local, remote) {
  if (equal(local, base)) return remote;
  if (equal(remote, base) || equal(local, remote)) return local;
  conflict();
}

function combine(base, local, remote, byField = false) {
  const merged = new Map();
  for (const id of new Set([...base.keys(), ...local.keys(), ...remote.keys()])) {
    const b = base.get(id), l = local.get(id), r = remote.get(id);
    // 删除遇到旧副本直接生效，遇到实际编辑则保留双方，交给调用方暂停。
    const value = byField && b && l && r ? b.map((v, i) => choose(v, l[i], r[i])) : choose(b, l, r);
    if (value !== undefined) merged.set(id, value);
  }
  return merged;
}

// 本次确有改序才覆盖双方共有成员的相对顺序。另一端独有的位置保留，新成员按本机锚点插入。
function order(base, local, remote, members, selected) {
  const ours = local.filter(id => members.has(id));
  const theirs = remote.filter(id => members.has(id));
  const seen = new Set(theirs), present = new Set(ours);
  const common = new Set(base.filter(id => seen.has(id) && present.has(id) && selected(id)));
  const changed = ours.filter(id => common.has(id));
  if (!equal(changed, [...common])) {
    let i = 0;
    for (let j = 0; j < theirs.length; j++) if (common.has(theirs[j])) theirs[j] = changed[i++];
  }
  const before = new Map();
  let added = [];
  for (const id of ours) {
    if (!seen.has(id)) added.push(id);
    else if (added.length) {
      before.set(id, added);
      added = [];
    }
  }
  return theirs.flatMap(id => before.has(id) ? [...before.get(id), id] : [id]).concat(added);
}

function merge(base, ours, remote, selected) {
  const groups = combine(base.groups, ours.groups, remote.groups);
  const books = combine(base.books, ours.books, remote.books, true);
  const entries = combine(base.entries, ours.entries, remote.entries);
  const members = new Map([...groups.keys()].map(id => [id, new Set()]));
  for (const [id, [groupId, bookId]] of entries) {
    if (!groups.has(groupId) || !books.has(bookId)) conflict();
    members.get(groupId).add(id);
  }
  const shared = { revision: 0, books: {}, groups: [], deletions: [] };
  const positions = order(...[base, ours, remote].map(s => [...s.groups.keys()]), groups, id => selected.has(id));
  for (const id of positions) {
    const items = [];
    const list = order(...[base, ours, remote].map(s => s.orders.get(id) ?? []), members.get(id), () => true);
    for (const entryId of list) {
      const [, bookId] = entries.get(entryId);
      const [title, url] = books.get(bookId);
      shared.books[bookId] ??= { id: bookId, title, url };
      items.push({ id: entryId, bookId });
    }
    shared.groups.push({ id, name: groups.get(id), items });
  }
  if (Object.keys(shared.books).length !== books.size) conflict();
  checkLibrary(shared);
  return shared;
}

function contents(snapshot, id) {
  if (!snapshot.groups.has(id)) return;
  return [snapshot.positions.get(id), snapshot.groups.get(id), snapshot.orders.get(id).map(key => {
    const [, bookId] = snapshot.entries.get(key);
    return [key, bookId, ...snapshot.books.get(bookId)];
  })];
}

function apply(local, shared, aliases, accepted, excluded) {
  const library = structuredClone(local);
  const remap = id => aliases.get(id) ?? id;
  library.deviceOrders ??= {};
  refreshOrders(library);
  const incoming = structuredClone(shared.groups.filter(g => accepted(g.id)));
  const active = new Set(ids(incoming));
  const books = {};
  for (const g of incoming) {
    for (const { bookId } of g.items) books[bookId] = { ...shared.books[bookId] };
  }
  for (const book of Object.values(library.books)) {
    const id = remap(book.id);
    if (books[id]) books[id] = { ...book, ...books[id] };
  }

  // 删掉已在两端确认移除的分类，未勾选的分类及其私有书签保留在本机。
  let i = 0;
  const groups = [];
  for (const g of library.groups) {
    if (participates(library, g)) {
      if (active.has(remap(g.id))) groups.push(incoming[i++]);
      continue;
    }
    for (const entry of g.items) {
      const book = library.books[entry.bookId];
      entry.bookId = remap(entry.bookId);
      books[entry.bookId] ??= { ...book, id: entry.bookId };
    }
    groups.push(g);
  }
  library.groups = groups.concat(incoming.slice(i));
  library.books = books;
  if (library.includedGroups) library.includedGroups = [...active];
  if (excluded.length) library.syncExcluded = excluded;
  else delete library.syncExcluded;
  if (aliases.size) {
    if (library.deviceGroupOrder) library.deviceGroupOrder = library.deviceGroupOrder.map(remap);
    library.deviceOrders = Object.fromEntries(Object.entries(library.deviceOrders)
      .map(([key, list]) => [remap(key), list.map(remap)]));
    for (const removal of new Set([...library.deletions, ...(library.trash ?? [])])) {
      removal.book.id = remap(removal.book.id);
      for (const p of removal.positions) {
        p.groupId = remap(p.groupId);
        p.entry.bookId = remap(p.entry.bookId);
        if (p.next) p.next = remap(p.next);
        if (p.localNext) p.localNext = remap(p.localNext);
      }
    }
  }
  refreshOrders(library);
  checkLibrary(library);
  const present = new Set(ids(library.groups));
  return { library, shared, groupIds: ids(shared.groups).filter(id => present.has(id)) };
}

export function reconcile(local, base, remote, groupIds) {
  try {
    checkLibrary(remote);
    const old = index(base), latest = index(remote);
    // 写入尚未核对时，绑定中同时包含已确认的旧分类与待上传的新分类。
    const projected = nextSync(local, base, groupIds.filter(id => old.groups.has(id)));
    let ours = index(projected);
    const aliases = newAliases(old, ours, latest);
    if (aliases.size) ours = index(projected, aliases);
    const selected = new Set(), hidden = new Set(), excluded = [];
    const paused = new Set(local.syncExcluded);
    for (const g of local.groups) {
      const id = aliases.get(g.id) ?? g.id;
      if (participates(local, g)) {
        if (paused.has(g.id) && !equal(contents(ours, id), contents(old, id))) conflict();
        selected.add(id);
      } else {
        hidden.add(id);
        // 分类暂停期间基线会随整张表更新。另记远端已变化的分类，防止重选后覆盖它。
        if (paused.has(id) || !equal(contents(old, id), contents(latest, id))) excluded.push(id);
      }
    }
    const shared = merge(old, ours, latest, selected);
    const acceptNew = !local.includedGroups || local.includedGroups.length > 0;
    const accepted = id => selected.has(id) || (acceptNew && !old.groups.has(id) && !hidden.has(id));
    return apply(local, shared, aliases, accepted, excluded);
  } catch (error) {
    if (error.code === 'conflict') throw error;
    conflict();
  }
}
