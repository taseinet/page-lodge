// G05 离线试验。调用方只传从未绑定的本机副本和选中表格的快照，排除其他账号和表格。
// 此处只生成候选结果，不代表用户已确认上传，也不用于重连或并发冲突处理。
import { checkLibrary, participates } from '../local/bookmarks.js';

export function planFirstMerge(local, cloud) {
  checkLibrary(local);
  checkLibrary(cloud);
  if ((local.includedGroups !== undefined && !Array.isArray(local.includedGroups)) ||
      (local.independentOrder !== undefined && typeof local.independentOrder !== 'boolean')) {
    throw new Error('本机同步设置无效');
  }

  // 仅保留共享字段。版本和空撤销列表用于本机结构校验，不纳入表格请求。
  const merged = { revision: 0, books: {}, groups: [], deletions: [] };
  const groups = new Map(), books = new Map(), ids = new Set();
  const localUrls = new Set();
  function checkId(id, existing) {
    if (ids.has(id) && existing?.id !== id) throw new Error('两份快照中的标识冲突');
    if (!existing) ids.add(id);
  }

  // 先完整保留云端，再追加勾选范围内的新分类和入口。独立排序不使用本机的两级位置。
  function ordered(list) {
    return local.independentOrder ? list.toSorted((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : list;
  }
  function include(group, fromLocal) {
    const source = fromLocal ? local : cloud;
    let target = groups.get(group.name);
    checkId(group.id, target);
    if (!target) {
      target = { id: group.id, name: group.name, items: [] };
      groups.set(group.name, target);
      merged.groups.push(target);
    }
    const entries = new Map(target.items.map(item => [item.bookId, item]));
    for (const entry of fromLocal ? ordered(group.items) : group.items) {
      const { id, title, url } = source.books[entry.bookId];
      if (fromLocal) localUrls.add(url);
      let book = books.get(url);
      checkId(id, book);
      if (!book) {
        book = { id, title, url };
        books.set(url, book);
        merged.books[id] = book;
      }
      const existing = entries.get(book.id);
      checkId(entry.id, existing);
      if (!existing) target.items.push({ id: entry.id, bookId: book.id });
    }
  }

  for (const group of cloud.groups) include(group, false);
  const remote = books.size;
  for (const group of ordered(local.groups.filter(g => participates(local, g)))) {
    include(group, true);
  }
  checkLibrary(merged);
  return {
    merged,
    counts: { local: localUrls.size, cloud: remote, duplicate: localUrls.size + remote - books.size, total: books.size }
  };
}
