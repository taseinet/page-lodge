import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addGroup, append, checkLibrary, deleteBook, emptyLibrary, web } from '../local/bookmarks.js';
import { planFirstMerge } from '../local/first-merge.mjs';

function library(groups) {
  const data = emptyLibrary();
  for (const [name, items] of Object.entries(groups)) {
    const group = addGroup(data, name);
    for (const [title, path] of items) append(data, group, title, web('example.invalid/' + path));
  }
  return data;
}

test('首次合并 G05：保留云端名称和顺序，同名分类追加缺少的入口，跨分类复用同一书签', () => {
  const cloud = library({ 工作: [['甲', 'a'], ['云端乙', 'b']], 归档: [] });
  const local = library({ 工作: [['丙', 'c'], ['本机乙', 'b'], ['丁', 'd']], 阅读: [['乙', 'b']] });
  const before = structuredClone({ local, cloud });
  const { merged, counts } = planFirstMerge(local, cloud);
  checkLibrary(merged);
  assert.deepEqual(counts, { local: 3, cloud: 2, duplicate: 1, total: 4 });
  const [work, archive, reading] = merged.groups;
  assert.deepEqual(merged.groups.map(g => g.name), ['工作', '归档', '阅读']);
  assert.deepEqual(archive, cloud.groups[1]);
  assert.equal(work.id, cloud.groups[0].id);
  assert.deepEqual(work.items, [...cloud.groups[0].items, local.groups[0].items[0], local.groups[0].items[2]]);
  assert.deepEqual(work.items.map(e => merged.books[e.bookId].title), ['甲', '云端乙', '丙', '丁']);
  assert.equal(reading.id, local.groups[1].id);
  assert.deepEqual(reading.items, [{ id: local.groups[1].items[0].id, bookId: work.items[1].bookId }]);
  assert.deepEqual(planFirstMerge(local, merged).merged, merged);
  work.items.pop();
  merged.books[work.items[0].bookId].title = '改动预览';
  reading.name = '改动预览';
  assert.deepEqual({ local, cloud }, before);
});

test('首次合并 G05、V05：只取勾选入口的共享字段，排除本机偏好、回收站和撤销记录', () => {
  const local = library({ 私人: [['私藏', 'private'], ['共用', 'a']], 工作: [['共用', 'a'], ['过期', 'old']] });
  const [hidden, work] = local.groups;
  deleteBook(local, work.items[1].bookId);
  const book = local.books[work.items[0].bookId];
  local.includedGroups = [work.id];
  local.deviceGroupOrder = [work.id, hidden.id];
  local.deviceOrders[work.id] = [work.items[0].id];
  local.selectedGroup = hidden.id;
  local.revision = 7;
  book.clicks = 55;
  work.note = '本机备注';
  work.items[0].lastOpened = 123;
  const before = structuredClone(local);
  const { merged, counts } = planFirstMerge(local, emptyLibrary());
  assert.deepEqual(counts, { local: 1, cloud: 0, duplicate: 0, total: 1 });
  assert.deepEqual(merged, {
    revision: 0, deletions: [],
    groups: [{ id: work.id, name: '工作', items: [{ id: work.items[0].id, bookId: book.id }] }],
    books: { [book.id]: { id: book.id, title: '共用', url: 'https://example.invalid/a' } }
  });
  assert.deepEqual(local, before);
});

test('首次合并 G05：未设置时包含空分类、查询参数和锚点，主动全不选时保留原云端', () => {
  const local = library({ 资料: [['甲', 'a'], ['乙', 'a?q=1'], ['丙', 'a#2']], 空分类: [] });
  const cloud = library({ 其他: [['已有', 'a']] });
  const initial = planFirstMerge(local, cloud);
  assert.deepEqual(initial.counts, { local: 3, cloud: 1, duplicate: 1, total: 3 });
  assert.deepEqual(initial.merged.groups[2], local.groups[1]);
  local.includedGroups = [];
  const { merged, counts } = planFirstMerge(local, cloud);
  assert.deepEqual(counts, { local: 0, cloud: 1, duplicate: 0, total: 1 });
  assert.deepEqual(merged.groups, cloud.groups);
  assert.deepEqual(merged.books, cloud.books);
  assert.deepEqual(planFirstMerge(local, emptyLibrary()).merged.groups, []);
});

test('E12 云端同网址使书签新增共享入口，预览提示并计入合并；全不选时不传本机备注', () => {
  const local = library({ 本机: [['本机甲', 'a'], ['本机乙', 'b']], 工作: [] });
  const cloud = library({ 资料: [['云端甲', 'a']] });
  const [a, b] = Object.values(local.books);
  a.note = '共享前提示';
  b.note = '仅本机';
  local.includedGroups = [];
  assert.deepEqual(planFirstMerge(local, cloud).merged.books, cloud.books);
  local.includedGroups = [local.groups[1].id];
  const { counts, merged, addedNotes } = planFirstMerge(local, cloud);
  assert.ok(addedNotes);
  assert.deepEqual(counts, { local: 1, cloud: 1, duplicate: 1, total: 1 });
  assert.equal(Object.values(merged.books)[0].note, a.note);
  assert.doesNotMatch(JSON.stringify(merged), /本机/);
});

test('首次合并 S09：独立排序下两级本机顺序变化不改变候选，云端原有顺序不变', () => {
  const local = library({ 资料: [['甲', 'a'], ['乙', 'b']], 阅读: [['丙', 'c'], ['丁', 'd']], 工作: [] });
  const cloud = library({ 云端: [], 资料: [['戊', 'e'], ['己', 'f']] });
  local.independentOrder = true;
  const before = structuredClone(local);
  const result = planFirstMerge(local, cloud);
  assert.deepEqual(local, before);
  assert.deepEqual(result.merged.groups.slice(0, 2).map(g => g.name), ['云端', '资料']);
  assert.deepEqual(result.merged.groups[1].items.slice(0, 2), cloud.groups[1].items);
  local.groups.reverse();
  local.deviceGroupOrder = local.groups.map(g => g.id);
  for (const group of local.groups) local.deviceOrders[group.id] = group.items.reverse().map(e => e.id);
  assert.deepEqual(planFirstMerge(local, cloud), result);
});

test('首次合并 G05、V06：损坏的范围、危险网址、悬空入口和跨库标识冲突均阻止合并', () => {
  const cloud = library({ 工作: [['云端', 'a']] });
  for (const damage of [
    data => { data.includedGroups = false; },
    data => { data.independentOrder = 'false'; },
    data => { Object.values(data.books)[0].url = 'javascript:void(0)'; },
    data => { data.groups[0].items[0].bookId = '未知'; },
    data => { data.groups[0].id = cloud.groups[0].id; },
    data => { data.groups[0].items[0].id = cloud.groups[0].items[0].id; }
  ]) {
    const local = library({ 阅读: [['本机', 'b']] });
    damage(local);
    const before = structuredClone({ local, cloud });
    assert.throws(() => planFirstMerge(local, cloud));
    assert.deepEqual({ local, cloud }, before);
  }
  const badCloud = structuredClone(cloud);
  badCloud.groups[0].items.length = 0;
  assert.throws(() => planFirstMerge(emptyLibrary(), badCloud));
});
