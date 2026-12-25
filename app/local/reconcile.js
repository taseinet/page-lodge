// 仅接收已核对账号、文件和完整历史的共享副本。远端缺行不能直接作为删除传进来。
import { checkLibrary, participates, refreshOrders } from './bookmarks.js';
import { nextSync, retainExtensions } from './sync-library.js';
import { sharedBook } from './first-merge.mjs';

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ids = items => items.map(item => item.id);
function conflict(conflicts) {
  const error = Object.assign(new Error('两端的修改无法安全合并'), { code: 'conflict' });
  if (conflicts) error.conflicts = conflicts;
  throw error;
}

// 三份数据均只取共享字段。入口的归属与组内位置分开判断，避免排序覆盖增删。
function index(data, aliases = new Map()) {
  const id = key => aliases.get(key) ?? key;
  const groups = new Map(), books = new Map(), entries = new Map(), orders = new Map();
  for (const book of Object.values(data.books)) books.set(id(book.id), [book.title, book.url, book.note]);
  for (const g of data.groups) {
    groups.set(id(g.id), g.name);
    orders.set(id(g.id), g.items.map(e => id(e.id)));
    for (const e of g.items) entries.set(id(e.id), [id(g.id), id(e.bookId)]);
  }
  if (groups.size !== data.groups.length || books.size !== Object.keys(data.books).length ||
      entries.size !== data.groups.reduce((n, g) => n + g.items.length, 0)) conflict();
  const positions = new Map([...groups.keys()].map((id, index) => [id, index]));
  return { groups, books, entries, orders, positions, extensions: data.extensions };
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

function choose(base, local, remote, resolve) {
  if (equal(local, base)) return remote;
  if (equal(remote, base) || equal(local, remote)) return local;
  return resolve();
}

function combine(base, local, remote, resolve) {
  const merged = new Map();
  for (const id of new Set([...base.keys(), ...local.keys(), ...remote.keys()])) {
    const value = resolve(id, base.get(id), local.get(id), remote.get(id));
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

function merge(base, ours, remote, selected, choices, returning) {
  const conflicts = [], deletionSides = new Map();
  function changed() {
    throw Object.assign(new Error('冲突选项已变化，请重新核对'), { code: 'changed' });
  }
  if (choices !== undefined && (!choices || typeof choices !== 'object' || Array.isArray(choices))) changed();

  // 预览收齐所有需要选择的字段，不代用户选择。提交时只接受本次仍有效的完整答复。
  function decide(kind, id, label, url, localValue, remoteValue, target) {
    const key = kind + ':' + id;
    const item = { key, kind, label, url, local: localValue, remote: remoteValue };
    if (target) item.target = target;
    if (returning.has(id)) item.returning = true;
    conflicts.push(item);
    if (choices === undefined) return;
    if (!Object.hasOwn(choices, key)) changed();
    if (choices[key] === 'local') return ours;
    if (choices[key] === 'remote') return remote;
    changed();
  }

  // 本版不会编辑未知字段。删除时仍须看见另一端只改了扩展字段的情况。
  const fieldsChanged = id => !equal(base.extensions?.[id], remote.extensions?.[id]);
  const editedBooks = new Set();
  if (remote.extensions) {
    for (const [key, [, id]] of remote.entries) {
      if (remote.extensions[key] && fieldsChanged(key)) editedBooks.add(id);
    }
  }
  const groups = combine(base.groups, ours.groups, remote.groups, (id, b, l, r) => {
    if (b && !l && r && fieldsChanged(id)) {
      if (decide('delete', id, b, '', null, r, 'group') === remote) {
        selected.add(id);
        return r;
      }
      return;
    }
    return choose(b, l, r, () => {
      if (!b || !l || !r) conflict();
      return decide('group', id, b, '', l, r)?.groups.get(id);
    });
  });
  const books = combine(base.books, ours.books, remote.books, (id, b, l, r) => {
    // 老版本缺少备注字段不表示删除。显式保存的空串仍参与三方比较和删除冲突判断。
    if (b?.[2] !== undefined) {
      if (l) l[2] ??= b[2];
      if (r) r[2] ??= b[2];
    }
    if (l && r) {
      if (!b && l[1] !== r[1]) conflict();
      const [label, url] = b ?? l;
      return l.map((value, i) => {
        const resolve = () => decide(['title', 'url', 'note'][i], id, label, url, value, r[i])?.books.get(id)[i];
        // 云端新增入口不代表用户同意上传暂停期间的本机修改。
        if (returning.has(id) && value !== b[i] && value !== r[i]) return resolve();
        return choose(b?.[i], value, r[i], resolve);
      });
    }
    const resolveDelete = () => {
      const side = decide('delete', id, b[0], (l ?? r)[1], l?.[0] ?? null, r?.[0] ?? null);
      deletionSides.set(id, side);
      return side?.books.get(id);
    };
    if (b && !l && r && (fieldsChanged(id) || editedBooks.has(id))) return resolveDelete();
    return choose(b, l, r, resolveDelete);
  });
  const entries = combine(base.entries, ours.entries, remote.entries, (id, b, l, r) => {
    const bookId = (b ?? l ?? r)[1];
    const sameBook = (!l || l[1] === bookId) && (!r || r[1] === bookId);
    // 整条删除与编辑的选择适用于该书签的所有入口，包括编辑方新加或移动的入口。
    if (deletionSides.has(bookId)) {
      if (!sameBook) conflict();
      return deletionSides.get(bookId)?.entries.get(id);
    }
    if (b && !l && r && fieldsChanged(id)) {
      // 只移除副本时不替用户删除整条书签。目标分类或书签已不存在时仍须保护双方。
      if (!sameBook || !groups.has(r[0]) || !books.has(bookId)) conflict();
      const [title, url] = remote.books.get(bookId);
      return decide('delete', id, title, url, null, remote.groups.get(r[0]), 'entry')?.entries.get(id);
    }
    return choose(b, l, r, () => {
      // 仅允许在仍存在的两个目标分类之间选择。目标已被另一端删除时仍需暂停。
      if (!b || !l || !r || !sameBook || (base.groups.has(l[0]) && !remote.groups.has(l[0])) ||
          (base.groups.has(r[0]) && !ours.groups.has(r[0]))) conflict();
      const [title, url] = base.books.get(bookId);
      const label = title + ' · ' + base.groups.get(b[0]);
      return decide('entry', id, label, url, ours.groups.get(l[0]), remote.groups.get(r[0]))?.entries.get(id);
    });
  });
  if (choices === undefined && conflicts.length) conflict(conflicts);
  if (choices !== undefined && Reflect.ownKeys(choices).length !== conflicts.length) changed();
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
      const [title, url, note] = books.get(bookId);
      shared.books[bookId] ??= sharedBook(bookId, title, url, note);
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
  const result = [snapshot.positions.get(id), snapshot.groups.get(id), snapshot.orders.get(id).map(key => {
    const [, bookId] = snapshot.entries.get(key);
    const [title, url, note] = snapshot.books.get(bookId);
    return note === undefined ? [key, bookId, title, url] : [key, bookId, title, url, note];
  })];
  if (snapshot.extensions) {
    for (const key of [id, ...result[2].flatMap(([entry, book]) => [entry, book])]) {
      if (snapshot.extensions[key]) (result[3] ??= {})[key] = snapshot.extensions[key];
    }
  }
  return result;
}

// 云端可能把原本只在未勾选分类中的书签也放进已选分类。
// 本次出现这个入口前，正常的共享投影没有包含本机对它的编辑，必须单独核对。
function returningBooks(local, base, ours, latest, accepted) {
  const incoming = new Set();
  for (const [key, [groupId, id]] of latest.entries) {
    if (local.books[id] && accepted(groupId) && base.entries.get(key)?.[0] !== groupId) incoming.add(id);
  }
  for (const [groupId, id] of ours.entries.values()) if (accepted(groupId)) incoming.delete(id);
  if (!incoming.size) return incoming;
  const saved = new Map();
  for (const [, , entries] of Object.values(local.syncBases ?? {})) {
    for (const [, id, title, url, note] of entries) {
      if (incoming.has(id)) saved.set(id, [title, url, note]);
    }
  }
  for (const g of local.groups) {
    if (!local.syncExcluded?.includes(g.id) || local.syncBases?.[g.id]) continue;
    if (g.items.some(e => incoming.has(e.bookId))) missingBase();
  }
  for (const id of incoming) {
    const { title, url, note } = local.books[id];
    if (saved.has(id)) base.books.set(id, saved.get(id));
    if (!base.books.has(id)) missingBase();
    ours.books.set(id, [title, url, note]);
  }
  return incoming;
}

function missingBase() {
  throw Object.assign(new Error('旧版没有保留分类的共同版本'), { code: 'missingBase' });
}

// 分类取消勾选后，整表的核对版本仍会向前走。恢复时只还原这个分类的共同版本，
// 其他分类和仍在同步的共用书签继续使用最近核对的内容。
function resumeBase(local, base) {
  const saved = local.syncBases;
  if (!saved) return base;
  const resumed = local.groups.filter(g => participates(local, g) && Object.hasOwn(saved, g.id));
  if (!resumed.length) return base;
  const ids = new Set(resumed.map(g => g.id));
  const groups = base.groups.filter(g => !ids.has(g.id));
  const books = {};
  const extensions = { ...base.extensions };
  resumed.sort((a, b) => saved[a.id][0] - saved[b.id][0]);
  for (const { id } of resumed) {
    const [position, name, entries, fields] = saved[id];
    for (const key of [id, ...entries.flatMap(([entry, book]) => [entry, book])]) {
      if (fields?.[key]) extensions[key] = fields[key];
      else delete extensions[key];
    }
    const items = entries.map(([key, bookId, title, url, note]) => {
      const prior = books[bookId];
      if (prior && (prior.title !== title || prior.url !== url || prior.note !== note)) conflict();
      books[bookId] = sharedBook(bookId, title, url, note);
      return { id: key, bookId };
    });
    groups.splice(position, 0, { id, name, items });
  }
  // 另一个未勾选的入口可能已读到云端新值，不能用它替代这条书签的共同版本。
  for (const g of groups) {
    for (const { bookId } of g.items) books[bookId] ??= base.books[bookId];
  }
  const restored = { ...base, groups, books, extensions };
  checkLibrary(restored);
  return restored;
}

function apply(local, shared, aliases, accepted, excluded, saved) {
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
    if (books[id]) {
      // 明确选择没有备注的云端旧书签时，不让展开本机字段又带回未共享的备注。
      if (books[id].note === undefined) delete book.note;
      books[id] = { ...book, ...books[id] };
    }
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
  if (Object.keys(saved).length) {
    // 暂停的是入口和排序。仍通过其他分类同步的书签，名称、网址和备注使用更新的共同版本。
    library.syncBases = structuredClone(saved);
    const synced = new Set(incoming.flatMap(g => g.items.map(e => e.bookId)));
    for (const snapshot of Object.values(library.syncBases)) {
      const entries = snapshot[2];
      for (const item of entries) {
        const id = remap(item[1]);
        if (!synced.has(id)) continue;
        if (snapshot[3]) delete snapshot[3][item[1]];
        if (shared.extensions?.[id]) (snapshot[3] ??= {})[id] = { ...shared.extensions[id] };
        item[1] = id;
        item[2] = books[id].title;
        item[3] = books[id].url;
        if (books[id].note === undefined) item.length = 4;
        else item[4] = books[id].note;
      }
    }
  } else delete library.syncBases;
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

export function reconcile(local, base, remote, groupIds, choices, removed) {
  try {
    checkLibrary(base);
    checkLibrary(remote);
    base = resumeBase(local, base);
    const old = index(base), latest = index(remote);
    // 写入尚未核对时，绑定中同时包含已确认的旧分类与待上传的新分类。
    const projected = nextSync(local, base, groupIds.filter(id => old.groups.has(id)));
    let ours = index(projected);
    const aliases = newAliases(old, ours, latest);
    if (aliases.size) ours = index(projected, aliases);
    const selected = new Set(), hidden = new Set(), excluded = [], saved = {};
    const paused = new Set(local.syncExcluded);
    for (const g of local.groups) {
      const id = aliases.get(g.id) ?? g.id;
      if (participates(local, g)) {
        if (paused.has(g.id) && !local.syncBases?.[g.id] && !equal(contents(ours, id), contents(old, id))) {
          missingBase();
        }
        selected.add(id);
      } else {
        hidden.add(id);
        // 仅在第一次分歧时留存。已被旧版标记但没有快照的分类不可拿新值冒充共同版本。
        const before = contents(old, id);
        if (paused.has(id) || !equal(before, contents(latest, id))) {
          excluded.push(id);
          const original = paused.has(id) ? local.syncBases?.[id] : before;
          if (original) saved[id] = original;
        }
      }
    }
    const acceptNew = !local.includedGroups || local.includedGroups.length > 0;
    const accepted = id => selected.has(id) || (acceptNew && !old.groups.has(id) && !hidden.has(id));
    const returning = hidden.size ? returningBooks(local, old, ours, latest, accepted) : new Set();
    const shared = merge(old, ours, latest, selected, choices, returning);
    retainExtensions(shared, remote, removed);
    const result = apply(local, shared, aliases, accepted, excluded, saved);
    // 选择保留远端编辑后，已恢复的书签不应再列为本机删除项。
    if (choices && result.library.trash) {
      const retained = item => !(choices['delete:' + item.book.id] === 'remote' && result.library.books[item.book.id]);
      result.library.trash = result.library.trash.filter(retained);
      result.library.deletions = result.library.deletions.filter(retained);
    }
    return result;
  } catch (error) {
    if (['conflict', 'changed', 'missingBase'].includes(error.code)) throw error;
    conflict();
  }
}
