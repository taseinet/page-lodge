import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addGroup, append, checkLibrary, deleteBook, emptyLibrary, entries, groups, moveEntry,
  moveGroup, refreshOrders, removeGroup, restoreBook
} from '../local/bookmarks.js';
import { firstSync, nextSync } from '../local/sync-library.js';

function makeLibrary(names) {
  const data = emptyLibrary();
  for (const [name, paths] of Object.entries(names)) {
    const group = addGroup(data, name);
    for (const path of paths) append(data, group, path, 'https://example.invalid/' + path);
  }
  return data;
}

const ids = list => list.map(item => item.id);
const titles = (data, group) => entries(data, group).map(e => data.books[e.bookId].title);

test('首次合并保留未选分类和本机设置，按网址共用云端书签，双方副本互不引用', () => {
  const local = makeLibrary({ 工作: ['a', 'b'], 私人: ['b', 'c'], 阅读: ['d'] });
  const cloud = makeLibrary({ 资料: ['e'], 工作: ['b'] });
  const [, hidden, reading] = local.groups;
  local.includedGroups = [local.groups[0].id, reading.id];
  local.compact = true;
  local.revision = 4;
  const remote = cloud.books[cloud.groups[1].items[0].bookId];
  remote.title = '云端名称';
  const before = structuredClone({ local, cloud });
  const { library, shared, counts } = firstSync(local, cloud);
  assert.deepEqual(counts, { local: 3, cloud: 2, duplicate: 1, total: 4 });
  assert.equal(library.compact, true);
  assert.equal(library.revision, 4);
  assert.deepEqual(library.groups.map(g => g.name), ['资料', '私人', '工作', '阅读']);
  assert.equal(library.groups[1].id, hidden.id);
  assert.deepEqual(titles(library, library.groups[1]), ['云端名称', 'c']);
  assert.equal(library.groups[1].items[0].bookId, remote.id);
  assert.deepEqual(titles(library, library.groups[2]), ['云端名称', 'a']);
  assert.deepEqual(library.includedGroups, ids(shared.groups));
  assert.deepEqual(nextSync(library, shared, ids(shared.groups)), shared);
  library.books[remote.id].title = '本机改名';
  library.groups[0].items.pop();
  assert.equal(shared.books[remote.id].title, '云端名称');
  assert.equal(shared.groups[0].items.length, 1);
  assert.deepEqual({ local, cloud }, before);
});

test('首次合并另一个分类中的同网址时，未选入口保留，独有内容不进入共享库', () => {
  const local = makeLibrary({ 私人: ['a', 'b'], 工作: ['c'] });
  local.includedGroups = [local.groups[1].id];
  const { library, shared } = firstSync(local, makeLibrary({ 归档: ['a'] }));
  assert.equal(library.groups[0].items[0].bookId, shared.groups[0].items[0].bookId);
  assert.equal(Object.keys(library.books).length, 3);
  assert.equal(Object.keys(shared.books).length, 2);
  assert.deepEqual(shared.groups.map(g => g.name), ['归档', '工作']);
});

test('去重后仍可撤销移除、从回收站恢复，沿用新分类和书签标识', () => {
  const local = makeLibrary({ 阅读: ['a', 'b', 'c'], 工作: ['a'] });
  const [first, second] = local.groups[0].items;
  deleteBook(local, first.bookId, first.id);
  deleteBook(local, second.bookId);
  const { library, shared } = firstSync(local, makeLibrary({ 阅读: ['c'], 工作: ['a'] }));
  assert.equal(shared.deletions.length, 0);
  assert.equal(shared.trash, undefined);
  assert.equal(restoreBook(library, local.deletions[0].id), undefined);
  assert.equal(restoreBook(library, local.trash[0].id, { fromTrash: true }), undefined);
  checkLibrary(library);
  assert.deepEqual(titles(library, library.groups[0]), ['a', 'b', 'c']);
  assert.equal(library.groups[0].items[0].bookId, shared.groups[1].items[0].bookId);
});

test('两级独立顺序在首次合并和后续修改时都只留本机，新增入口和移动照常同步', () => {
  const local = makeLibrary({ 阅读: ['a', 'b'], 工作: ['c'] });
  const cloud = makeLibrary({ 工作: ['c'], 阅读: ['b', 'a', 'd'] });
  local.independentOrder = true;
  const { library, shared } = firstSync(local, cloud);
  const [reading, work] = groups(library);
  assert.equal(reading.name, '阅读');
  assert.deepEqual(titles(library, reading), ['a', 'b', 'd']);
  moveGroup(library, work.id, reading.id, false);
  moveEntry(library, reading.items[2].id, reading.id, reading.items[0].id, false);
  assert.deepEqual(nextSync(library, shared, ids(shared.groups)), shared);
  moveEntry(library, reading.items[1].id, work.id, work.items[0].id, false);
  append(library, reading, '新书签', 'https://example.invalid/new');
  const changed = nextSync(library, shared, ids(shared.groups));
  assert.deepEqual(ids(changed.groups), ids(cloud.groups));
  assert.deepEqual(titles(changed, changed.groups[0]), ['c', 'a']);
  assert.deepEqual(titles(changed, changed.groups[1]), ['b', 'd', '新书签']);
});

test('后续只同步勾选范围内的内容和相对顺序，区分取消勾选与删除分类', () => {
  const local = makeLibrary({ 工作: ['a', 'b'], 阅读: ['b', 'c'], 资料: ['d'], 空分类: [] });
  const { library, shared } = firstSync(local, emptyLibrary());
  const [work, reading, info, removed] = library.groups;
  const [linked, hidden] = reading.items;
  library.includedGroups = [work.id, info.id];
  library.books[linked.bookId].title = '联动';
  library.books[linked.bookId].clicks = 5;
  library.books[hidden.bookId].title = '本机';
  reading.name = '私有';
  work.name = '办公';
  work.note = '备注';
  work.items.reverse();
  moveGroup(library, info.id, work.id, false);
  removeGroup(library, removed.id);
  deleteBook(library, info.items[0].bookId);
  const before = structuredClone({ library, shared });
  const changed = nextSync(library, shared, ids(shared.groups));
  assert.deepEqual(changed.groups.map(g => g.name), ['资料', '阅读', '办公']);
  assert.deepEqual(changed.groups[0].items, []);
  assert.deepEqual(changed.groups[1], shared.groups[1]);
  assert.deepEqual(titles(changed, changed.groups[1]), ['联动', 'c']);
  assert.deepEqual(titles(changed, changed.groups[2]), ['联动', 'a']);
  assert.equal(changed.books[linked.bookId].clicks, undefined);
  assert.equal(changed.groups[2].note, undefined);
  assert.equal(changed.trash, undefined);
  assert.deepEqual(changed.deletions, []);
  assert.deepEqual({ library, shared }, before);
  library.includedGroups = [];
  assert.deepEqual(nextSync(library, changed, [work.id, info.id]), changed);
});

test('取消勾选后再删除本机分类，保留共享副本。删除已选分类时保留移入目标的书签', () => {
  const { library, shared } = firstSync(makeLibrary({ 保留: [], 来源: ['a'], 目标: ['b'] }), emptyLibrary());
  const [hidden, source, target] = library.groups;
  library.includedGroups = [source.id, target.id];
  removeGroup(library, hidden.id);
  removeGroup(library, source.id, target.id);
  refreshOrders(library);
  const result = nextSync(library, shared, [source.id, target.id]);
  assert.deepEqual(result.groups.map(g => g.name), ['保留', '目标']);
  assert.deepEqual(titles(result, result.groups[1]), ['b', 'a']);
});

test('取消勾选或仅切换显示顺序时不改变模拟表序列，不触发无效写入', () => {
  const { library, shared } = firstSync(makeLibrary({ 工作: ['a'], 阅读: ['b'] }), emptyLibrary());
  const [work, reading] = library.groups;
  library.includedGroups = [reading.id];
  library.books[work.items[0].bookId].title = '仅本机';
  const result = nextSync(library, shared, ids(shared.groups));
  assert.equal(JSON.stringify(result), JSON.stringify(shared));
  library.independentOrder = true;
  assert.equal(JSON.stringify(nextSync(library, result, [reading.id])), JSON.stringify(shared));
});

test('空库可接收已有书签，首次双空后可同步新增的分类和书签', () => {
  const { library, shared } = firstSync(emptyLibrary(), emptyLibrary());
  append(library, addGroup(library, '阅读'), '新书签', 'https://example.invalid/new');
  const updated = nextSync(library, shared, []);
  const received = firstSync(emptyLibrary(), updated);
  assert.deepEqual(received.counts, { local: 0, cloud: 1, duplicate: 0, total: 1 });
  assert.deepEqual(received.library.groups, library.groups);
  assert.deepEqual(received.library.books, library.books);
});

test('未选分类中的入口被移入勾选分类时，旧入口仍在模拟表，拒绝写入重复标识', () => {
  const { library, shared } = firstSync(makeLibrary({ 工作: ['a'], 阅读: [] }), emptyLibrary());
  const [work, reading] = library.groups;
  library.includedGroups = [reading.id];
  moveEntry(library, work.items[0].id, reading.id);
  const before = structuredClone({ library, shared });
  assert.throws(() => nextSync(library, shared, ids(shared.groups)));
  assert.deepEqual({ library, shared }, before);
});

test('未选分类与云端同名、快照异常或上次同步范围无效时拒绝覆盖', () => {
  const local = makeLibrary({ 工作: ['a'], 个人: ['b'] });
  const cloud = makeLibrary({ 个人: ['c'] });
  local.includedGroups = [local.groups[0].id];
  assert.throws(() => firstSync(local, cloud));
  assert.throws(() => nextSync(local, cloud, [local.groups[0].id]));
  cloud.groups[0].items.length = 0;
  assert.throws(() => nextSync(local, cloud, []));
});
