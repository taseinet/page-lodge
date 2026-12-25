// 同一网址只有一份内容。分类中的入口有各自的标识，移动、改名都不换标识。
export const uid = () => crypto.randomUUID();
export const emptyLibrary = () => ({
  revision: 0, books: {}, groups: [], landscape: true, compact: false,
  independentOrder: false, deviceOrders: {}, deletions: []
});

export function web(input) {
  const value = input.trim();
  try {
    const url = new URL(/^[a-zA-Z][\w+.-]*:/.test(value) ? value : 'https://' + value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

export const group = (data, id) => data.groups.find(g => g.id === id);
export const owner = (data, id) => data.groups.find(g => g.items.some(item => item.id === id));
export const hasBook = (g, id) => g.items.some(entry => entry.bookId === id);
export const byUrl = data => new Map(Object.values(data.books).map(b => [b.url, b]));
export const participates = (data, g) => !data.includedGroups || data.includedGroups.includes(g.id);
const useLocal = (data, g) => data.independentOrder || !participates(data, g);

function inOrder(items, ids = []) {
  const remaining = new Map(items.map(item => [item.id, item]));
  const sorted = [];
  for (const id of ids) {
    if (remaining.has(id)) sorted.push(remaining.get(id));
    remaining.delete(id);
  }
  return sorted.concat([...remaining.values()]);
}

export const groups = data => data.independentOrder ? inOrder(data.groups, data.deviceGroupOrder) : data.groups;
export const entries = (data, g) => useLocal(data, g) ? inOrder(g.items, data.deviceOrders[g.id]) : g.items;

// 仅本机保存的顺序跟随成员变化。新成员追加，已删除和移出的成员不再占位。
export function refreshOrders(data) {
  if (data.includedGroups) data.includedGroups = data.includedGroups.filter(id => group(data, id));
  if (data.independentOrder || data.deviceGroupOrder) {
    data.deviceGroupOrder = inOrder(data.groups, data.deviceGroupOrder).map(g => g.id);
  }
  const orders = {};
  for (const g of data.groups) {
    if (useLocal(data, g) || data.deviceOrders[g.id]) {
      orders[g.id] = inOrder(g.items, data.deviceOrders[g.id]).map(e => e.id);
    }
  }
  data.deviceOrders = orders;
}

export function checkLibrary(data) {
  const ids = new Set(), names = new Set(), urls = new Set(), referenced = new Set();
  function check(ok) {
    if (!ok) throw new Error('本机书签记录不完整或结构异常');
  }
  function uniqueId(id) {
    check(typeof id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id) && !ids.has(id));
    ids.add(id);
  }
  check(Number.isSafeInteger(data.revision) && data.revision >= 0 && Array.isArray(data.groups));
  check(data.books?.constructor === Object && Array.isArray(data.deletions));
  for (const [id, book] of Object.entries(data.books)) {
    uniqueId(id);
    check(id === book.id && typeof book.title === 'string' && book.title.trim());
    check(book.note === undefined || (typeof book.note === 'string' && Array.from(book.note).length <= 100));
    check(book.url && web(book.url) === book.url && !urls.has(book.url));
    urls.add(book.url);
  }
  for (const g of data.groups) {
    uniqueId(g.id);
    check(typeof g.name === 'string' && g.name.trim() && !names.has(g.name) && Array.isArray(g.items));
    names.add(g.name);
    const seen = new Set();
    for (const entry of g.items) {
      uniqueId(entry.id);
      check(Object.hasOwn(data.books, entry.bookId) && !seen.has(entry.bookId));
      seen.add(entry.bookId);
      referenced.add(entry.bookId);
    }
  }
  check(referenced.size === urls.size);
}

export function addGroup(data, name) {
  const g = { id: uid(), name, items: [] };
  data.groups.push(g);
  return g;
}

export function append(data, g, title, url, known = byUrl(data)) {
  let book = known.get(url);
  if (!book) {
    book = { id: uid(), title, url };
    data.books[book.id] = book;
    known.set(url, book);
  }
  g.items.push({ id: uid(), bookId: book.id });
  return book;
}

// 导入预览已排除同分类重复项，提交时还会核对预览所依据的版本。
export function importItems(data, items, notes = new Map()) {
  const names = new Map(data.groups.map(g => [g.name, g]));
  const known = byUrl(data);
  for (const { title, url, folder } of items) {
    if (!names.has(folder)) names.set(folder, addGroup(data, folder));
    append(data, names.get(folder), title, url, known);
  }
  // 备注按网址补空，可能没有任何新增入口。
  for (const [url, note] of notes) {
    const book = known.get(url);
    if (!book.note) book.note = note;
  }
}

export function moveCandidates(source, target) {
  const existing = new Set(target.items.map(e => e.bookId));
  return source.items.filter(e => !existing.has(e.bookId));
}

export function removeGroup(data, id, targetId) {
  const source = group(data, id);
  if (source.items.length) {
    const target = group(data, targetId);
    const moving = moveCandidates(source, target);
    const localOrder = data.deviceOrders[target.id];
    if (localOrder) {
      const ids = new Set(moving.map(e => e.id));
      localOrder.push(...entries(data, source).filter(e => ids.has(e.id)).map(e => e.id));
    }
    target.items.push(...moving);
  }
  data.groups = data.groups.filter(g => g.id !== id);
}

function place(list, item, targetId, after) {
  const index = targetId ? list.findIndex(other => other.id === targetId) + Number(after) : list.length;
  list.splice(index, 0, item);
}

export function moveGroup(data, id, targetId, after) {
  const list = groups(data).filter(g => g.id !== id);
  place(list, group(data, id), targetId, after);
  if (data.independentOrder) data.deviceGroupOrder = list.map(g => g.id);
  else data.groups = list;
}

export function moveEntry(data, id, groupId, targetId, after) {
  const source = owner(data, id), target = group(data, groupId);
  const entry = source.items.find(e => e.id === id);
  const list = entries(data, target).filter(e => e.id !== id);
  if (source !== target) source.items = source.items.filter(e => e !== entry);
  place(list, entry, targetId, after);
  if (useLocal(data, target)) {
    if (source !== target) target.items.push(entry);
    data.deviceOrders[target.id] = list.map(e => e.id);
  } else {
    target.items = list;
  }
}

// 指定入口时只移除该副本，过期的请求不能导致整条书签被删除。
export function deleteBook(data, bookId, entryId) {
  const source = entryId === undefined ? null : owner(data, entryId);
  if (entryId !== undefined && (!source?.items.some(e => e.id === entryId && e.bookId === bookId) ||
      !data.groups.some(g => g !== source && hasBook(g, bookId)))) {
    throw new Error('无法单独移除该书签入口');
  }
  const positions = [];
  for (const g of source ? [source] : data.groups) {
    const index = g.items.findIndex(e => e.bookId === bookId);
    if (index < 0) continue;
    const [entry] = g.items.splice(index, 1);
    const local = data.deviceOrders[g.id];
    const localIndex = local?.indexOf(entry.id);
    positions.push({ groupId: g.id, entry, index, next: g.items[index]?.id,
      localIndex, localNext: local?.[localIndex + 1] });
  }
  const now = Date.now();
  const removal = { id: uid(), book: data.books[bookId], positions, expires: now + 7000 };
  if (source) {
    removal.removedFrom = source.name;
  } else {
    // 两处引用同一条记录。快捷撤销到期后，仍可按记录标识从回收站恢复。
    removal.deletedAt = now;
    (data.trash ??= []).push(removal);
    delete data.books[bookId];
  }
  data.deletions.push(removal);
}

export function emptyTrash(data) {
  const ids = new Set(data.trash.map(item => item.id));
  data.trash = [];
  // 只取消对应的快捷撤销，单独移除分类副本的撤销仍然有效。
  data.deletions = data.deletions.filter(item => !ids.has(item.id));
}

export function restoreBook(data, id, { fromTrash = false, unfiledName = '待整理', noteSource } = {}) {
  const removal = (fromTrash ? data.trash : data.deletions)?.find(d => d.id === id);
  if (fromTrash && !removal) return '这条记录已不在回收站中';
  if (!fromTrash && (!removal || removal.expires <= Date.now())) return '已超过撤销时间';
  const { book, positions } = removal;
  // 先解决备注冲突，再恢复入口。仅撤销移除时绝不写回快照中的内容。
  const current = removal.removedFrom ? data.books[book.id] : byUrl(data).get(book.url) || book;
  if (!current) return '书签已删除，无法恢复此分类中的副本';
  if (!removal.removedFrom && current.note && book.note && current.note !== book.note &&
      !['current', 'trash'].includes(noteSource)) return '请选择要保留的备注。';
  const destinations = positions.filter(p => group(data, p.groupId));
  if (!destinations.length) {
    if (removal.removedFrom) return '原分类已删除，无法恢复到原位置';
    const target = data.groups.find(g => g.name === unfiledName) || addGroup(data, unfiledName);
    destinations.push({ groupId: target.id, entry: positions[0].entry, index: target.items.length });
  }
  if (!removal.removedFrom) {
    if (book.note && (!current.note || noteSource === 'trash')) current.note = book.note;
    data.books[current.id] = current;
  }
  for (const p of destinations) {
    const g = group(data, p.groupId);
    if (hasBook(g, current.id)) continue;
    const next = g.items.findIndex(e => e.id === p.next);
    g.items.splice(next < 0 ? p.index : next, 0, { ...p.entry, bookId: current.id });
    const local = data.deviceOrders[g.id];
    if (local) {
      const nextLocal = local.indexOf(p.localIndex === undefined ? p.next : p.localNext);
      local.splice(nextLocal < 0 ? (p.localIndex ?? p.index) : nextLocal, 0, p.entry.id);
    }
  }
  data.deletions = data.deletions.filter(d => d.id !== id);
  if (data.trash) data.trash = data.trash.filter(d => d.id !== id);
}
