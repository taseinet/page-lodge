// 首次连接时只传从未绑定的本机副本和选中表格的快照，排除其他账号和表格。
// 此处只生成候选结果，不代表用户已确认上传，也不用于重连或并发冲突处理。
import { checkLibrary, participates } from './bookmarks.js';

// 旧书签不补字段。空字符串表示用户明确清除过备注。
export function sharedBook(id, title, url, note) {
  return note === undefined ? { id, title, url } : { id, title, url, note };
}

export function planFirstMerge(local, cloud, noteChoices) {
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
      const { id, title, url, note } = source.books[entry.bookId];
      if (fromLocal) localUrls.add(url);
      let book = books.get(url);
      checkId(id, book);
      if (!book) {
        book = sharedBook(id, title, url, note);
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
  const selected = local.groups.filter(g => participates(local, g));
  for (const group of ordered(selected)) {
    include(group, true);
  }
  // 同一网址可以有多个入口。按书签核对一次，只让用户选择不同的非空原文。
  const noteConflicts = [];
  let addedNotes = false;
  if (remote && selected.length) {
    for (const { url, note } of Object.values(local.books)) {
      const book = books.get(url);
      if (!note || !book) continue;
      // 原来只有本机入口，但云端已有同网址。将要进入同步范围的备注必须计入合并预览。
      if (!localUrls.has(url)) {
        addedNotes = true;
        localUrls.add(url);
      }
      if (note === book.note) continue;
      if (!book.note) book.note = note;
      else noteConflicts.push({ kind: 'note', key: book.id, label: book.title, url, local: note, remote: book.note });
    }
  }
  const counts = { local: localUrls.size, cloud: remote, duplicate: localUrls.size + remote - books.size, total: books.size };
  if (noteConflicts.length && noteChoices === undefined) return { counts, noteConflicts, addedNotes };
  if (noteChoices !== undefined) {
    if (!noteChoices || typeof noteChoices !== 'object' || Array.isArray(noteChoices) ||
        Object.keys(noteChoices).length !== noteConflicts.length ||
        noteConflicts.some(({ key }) => !Object.hasOwn(noteChoices, key) || !['local', 'remote'].includes(noteChoices[key]))) {
      throw Object.assign(new Error('首次合并的备注选择已变化'), { code: 'changed' });
    }
    for (const item of noteConflicts) merged.books[item.key].note = item[noteChoices[item.key]];
  }
  checkLibrary(merged);
  return { merged, counts, addedNotes };
}
