// 首次合并与本机改动的共享范围。多设备并发另由 reconcile 处理。
import { byUrl, checkLibrary, emptyLibrary, participates, refreshOrders } from './bookmarks.js';
import { planFirstMerge, sharedBook } from './first-merge.mjs';

// 未认识的字段只从该表已核对的记录取得，绝不从本机对象、网址或名称推断。
// 仅在同一标识恢复时查找删除前的字段，不把已删除记录带入共享副本。
export function retainExtensions(shared, source, removed) {
  if (!source.extensions && !removed?.size) return;
  function keep(kind, id) {
    const prior = removed?.get(id);
    const fields = source.extensions?.[id] ?? (prior?.kind === kind ? prior.fields : undefined);
    if (fields) (shared.extensions ??= {})[id] = { ...fields };
  }
  for (const id of Object.keys(shared.books)) keep('book', id);
  for (const g of shared.groups) {
    keep('group', g.id);
    for (const entry of g.items) keep('entry', entry.id);
  }
}

// 保留未参与同步的分类位置，只替换参与同步的顺序。新增分类放在末尾。
function replaceGroups(original, selected, replacements) {
  let index = 0;
  const result = original.map(g => selected(g) ? replacements[index++] : g);
  return result.concat(replacements.slice(index));
}

export function firstSync(local, cloud, noteChoices) {
  const plan = planFirstMerge(local, cloud, noteChoices);
  if (plan.noteConflicts) return plan;
  const { counts, merged: shared, addedNotes } = plan;
  retainExtensions(shared, cloud);
  const library = structuredClone(local);
  const { groups, books } = structuredClone(shared);
  const names = new Map(groups.map(g => [g.name, g]));
  const urls = byUrl(shared);
  const ids = new Map();
  const remap = id => ids.get(id) ?? id;
  const selected = g => participates(library, g);

  // 切换到独立排序后可能尚未保存过位置，先记住合并前的两级顺序。
  library.deviceOrders ??= {};
  refreshOrders(library);
  for (const book of Object.values(library.books)) {
    const match = urls.get(book.url);
    if (books[book.id] && match?.id !== book.id) throw new Error('本机书签与共享标识冲突');
    const id = match?.id ?? book.id;
    ids.set(book.id, id);
    // 双方均无备注时与云端沿用同一表示，避免把首次连接前的空串当作连接后的清空。
    if (match && match.note === undefined && book.note === '') delete book.note;
    books[id] = { ...book, ...match };
  }
  for (const g of library.groups) {
    const match = names.get(g.name);
    if (!selected(g)) {
      if (match) throw new Error('未勾选的分类与共享分类同名');
      for (const item of g.items) item.bookId = remap(item.bookId);
      continue;
    }
    ids.set(g.id, match.id);
    const entries = new Map(match.items.map(e => [e.bookId, e.id]));
    for (const item of g.items) ids.set(item.id, entries.get(remap(item.bookId)));
  }
  library.groups = replaceGroups(library.groups, selected, groups);
  library.books = books;
  if (library.includedGroups) library.includedGroups = groups.map(g => g.id);
  if (library.deviceGroupOrder) library.deviceGroupOrder = library.deviceGroupOrder.map(remap);
  library.deviceOrders = Object.fromEntries(Object.entries(library.deviceOrders)
    .map(([id, order]) => [remap(id), order.map(remap)]));

  // 同名分类和同网址去重后，快捷撤销和回收站中的定位信息也要跟随新标识。
  for (const removal of new Set([...library.deletions, ...(library.trash ?? [])])) {
    removal.book.id = remap(removal.book.id);
    for (const position of removal.positions) {
      position.groupId = remap(position.groupId);
      position.entry.bookId = remap(position.entry.bookId);
      if (position.next) position.next = remap(position.next);
      if (position.localNext) position.localNext = remap(position.localNext);
    }
  }
  refreshOrders(library);
  checkLibrary(library);
  return { counts, shared, library, addedNotes };
}

function previousOrder(items, previous = []) {
  const ranks = new Map(previous.map((item, index) => [item.id, index]));
  const rank = item => ranks.get(item.id) ?? previous.length;
  items.sort((a, b) => rank(a) - rank(b));
}

export function nextSync(local, cloud, previousGroupIds) {
  checkLibrary(cloud);
  const old = new Map(cloud.groups.map(g => [g.id, g]));
  if (!Array.isArray(previousGroupIds) || previousGroupIds.some(id => !old.has(id))) {
    throw new Error('上次同步范围与共享副本不一致');
  }
  // 用空库只提取勾选范围内的共享字段。独立排序时新增成员按标识排列。
  const { merged: shared } = planFirstMerge(local, emptyLibrary());
  if (local.independentOrder) {
    previousOrder(shared.groups, cloud.groups);
    for (const g of shared.groups) previousOrder(g.items, old.get(g.id)?.items);
  }

  const previous = new Set(previousGroupIds);
  const existing = new Set(local.groups.map(g => g.id));
  const selected = new Set(shared.groups.map(g => g.id));
  // 只有上次参与且本机已不存在的分类才同步删除。取消勾选保留表中原位置和入口。
  const retained = cloud.groups.filter(g => existing.has(g.id) || !previous.has(g.id));
  const slots = retained.map(g => selected.has(g.id) ? g : {
    id: g.id, name: g.name, items: g.items.map(({ id, bookId }) => ({ id, bookId }))
  });
  shared.groups = replaceGroups(slots, g => selected.has(g.id), shared.groups);
  // 与首次合并一样按共享入口的先后构造书签，避免仅因勾选变化而改写表格。
  const books = {};
  for (const g of shared.groups) {
    for (const { bookId } of g.items) {
      const { title, url, note } = shared.books[bookId] ?? cloud.books[bookId];
      books[bookId] ??= sharedBook(bookId, title, url, note ?? cloud.books[bookId]?.note);
    }
  }
  shared.books = books;
  retainExtensions(shared, cloud);
  checkLibrary(shared);
  return shared;
}
