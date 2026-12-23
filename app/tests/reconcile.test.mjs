import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addGroup, append, checkLibrary, deleteBook, emptyLibrary, entries, groups, moveEntry,
  moveGroup, refreshOrders, removeGroup
} from '../local/bookmarks.js';
import { firstSync } from '../local/sync-library.js';
import { reconcile } from '../local/reconcile.js';

const ids = list => list.map(item => item.id);
const book = (data, group, index) => data.books[data.groups[group].items[index].bookId];
const titles = (data, group) => entries(data, group).map(e => data.books[e.bookId].title);
const add = (data, g, title) => append(data, g, title, 'https://example.invalid/' + title);
const conflict = action => assert.throws(action, { code: 'conflict' });

function copies() {
  const data = emptyLibrary();
  for (const [name, paths] of Object.entries({ 工作: ['a', 'b', 'c'], 阅读: ['d', 'e'], 归档: [] })) {
    const group = addGroup(data, name);
    for (const path of paths) add(data, group, path);
  }
  const { library: left, shared: base } = firstSync(data, emptyLibrary());
  const { library: right } = firstSync(emptyLibrary(), base);
  const send = (local, remote = base) => reconcile(local, base, remote, ids(base.groups));
  return { left, right, base, send };
}

test('不同设备新增、改名和更换网址，离线重启后合并且重复同步不改内容', () => {
  const { left, right, base, send } = copies();
  book(left, 0, 0).title = '本机改名';
  book(right, 0, 0).url = 'https://example.invalid/remote';
  book(right, 1, 0).title = '远端改名';
  add(left, left.groups[0], 'f');
  add(right, right.groups[0], 'g');
  const remote = send(right).shared;
  const initial = structuredClone({ left, base, remote });
  const { shared, library, groupIds } = send(JSON.parse(JSON.stringify(left)), remote);
  assert.deepEqual({ left, base, remote }, initial);
  assert.equal(book(shared, 0, 0).title, '本机改名');
  assert.equal(book(shared, 0, 0).url, 'https://example.invalid/remote');
  assert.equal(book(library, 1, 0).title, '远端改名');
  assert.deepEqual(titles(shared, shared.groups[0]), ['本机改名', 'b', 'c', 'g', 'f']);
  assert.deepEqual(library.groups, shared.groups);
  assert.deepEqual(reconcile(library, shared, shared, groupIds).shared, shared);
  assert.deepEqual(reconcile(right, remote, shared, ids(remote.groups)).shared, shared);
  library.groups.pop();
  book(library, 0, 0).title = '再次编辑';
  assert.equal(shared.groups.length, 3);
  assert.equal(book(shared, 0, 0).title, '本机改名');
});

test('同一字段改为相同值可自动合并，改为不同值或删除遇编辑时暂停，双方原件不变', () => {
  const { left, right, send } = copies();
  book(left, 0, 0).title = book(right, 0, 0).title = '一致';
  assert.equal(book(send(left, send(right).shared).shared, 0, 0).title, '一致');
  book(right, 0, 0).title = '不同';
  conflict(() => send(left, send(right).shared));
  deleteBook(left, book(left, 0, 0).id);
  const initial = structuredClone({ left, right });
  conflict(() => send(left, send(right).shared));
  conflict(() => send(right, send(left).shared));
  assert.deepEqual({ left, right }, initial);
});

test('旧副本不复活远端删除，本机回收站、偏好和绑定不进入共享库', () => {
  const { left, right, send } = copies();
  left.google = { account: '仅本机' };
  left.compact = true;
  book(left, 0, 1).clicks = 4;
  deleteBook(left, book(left, 1, 1).id);
  deleteBook(right, book(right, 0, 0).id);
  removeGroup(right, right.groups[2].id);
  const { library, shared, groupIds } = send(left, send(right).shared);
  assert.deepEqual(groupIds, ids(shared.groups));
  assert.deepEqual(titles(library, library.groups[0]), ['b', 'c']);
  assert.deepEqual(titles(shared, shared.groups[1]), ['d']);
  assert.equal(library.groups.length, 2);
  assert.deepEqual(library.google, left.google);
  assert.deepEqual(library.trash, left.trash);
  assert.deepEqual(library.deletions, left.deletions);
  assert.equal(library.compact, true);
  assert.equal(book(library, 0, 0).clicks, 4);
  assert.equal(book(shared, 0, 0).clicks, undefined);
  assert.deepEqual(Object.keys(shared).sort(), ['books', 'deletions', 'groups', 'revision']);
  assert.deepEqual(shared.deletions, []);
});

test('首次确认待上传的新分类与待确认删除的旧分类可共存，本机保留待发送修改', () => {
  const { left, base } = copies();
  removeGroup(left, left.groups[2].id);
  add(left, addGroup(left, '新分类'), 'new');
  const pending = [...new Set([...ids(base.groups), ...ids(left.groups)])];
  const { shared } = reconcile(left, base, base, pending);
  assert.deepEqual(shared.groups.map(g => g.name), ['工作', '阅读', '新分类']);
  assert.deepEqual(titles(shared, shared.groups[2]), ['new']);
  const first = reconcile(left, emptyLibrary(), emptyLibrary(), ids(left.groups));
  assert.deepEqual(first.shared, shared);
});

test('同时新增同网址和同名分类时复用已落地标识，不丢其他入口，不擅自裁决不同名称', () => {
  const { left, right, send } = copies();
  for (const data of [left, right]) {
    add(data, addGroup(data, '新分类'), 'new');
    add(data, data.groups[0], 'new');
  }
  add(left, left.groups[3], 'left');
  add(right, right.groups[3], 'right');
  const remote = send(right).shared;
  const { shared, library } = send(left, remote);
  assert.equal(shared.groups.length, 4);
  assert.deepEqual(titles(shared, shared.groups[3]), ['new', 'right', 'left']);
  assert.equal(library.groups[3].id, remote.groups[3].id);
  assert.equal(book(shared, 0, 3).id, book(remote, 3, 0).id);
  assert.equal(shared.groups[3].items[0].id, remote.groups[3].items[0].id);
  book(left, 3, 0).title = '不同名称';
  conflict(() => send(left, remote));
});

test('排序以本轮确实更改的顺序为准，保留对方新增、移动和其他分类顺序', () => {
  const { left, right, send } = copies();
  left.groups[0].items.reverse();
  right.groups[0].items.push(right.groups[0].items.shift());
  right.groups[1].items.reverse();
  moveEntry(right, right.groups[0].items[0].id, right.groups[2].id);
  add(right, right.groups[0], 'new');
  moveGroup(right, right.groups[2].id, right.groups[0].id, false);
  const { shared } = send(left, send(right).shared);
  assert.deepEqual(shared.groups.map(g => g.name), ['归档', '工作', '阅读']);
  assert.deepEqual(titles(shared, shared.groups[0]), ['b']);
  assert.deepEqual(titles(shared, shared.groups[1]), ['c', 'a', 'new']);
  assert.deepEqual(titles(shared, shared.groups[2]), ['e', 'd']);
});

test('独立排序的两级位置保存在本机，共享顺序仍接收对方最新值', () => {
  const { left, right, send } = copies();
  left.independentOrder = true;
  refreshOrders(left);
  moveGroup(left, left.groups[2].id, left.groups[0].id, false);
  moveEntry(left, left.groups[0].items[1].id, left.groups[0].id, left.groups[0].items[0].id, false);
  right.groups[0].items.reverse();
  right.groups.reverse();
  add(right, right.groups[2], 'new');
  const remote = send(right).shared;
  const { shared, library } = send(left, remote);
  assert.deepEqual(shared, remote);
  assert.deepEqual(groups(library).map(g => g.name), ['归档', '工作', '阅读']);
  assert.deepEqual(titles(library, groups(library)[1]), ['b', 'a', 'c', 'new']);
});

test('取消勾选后双方各自保留，只有跨范围共用书签仍更新。重新勾选冲突时暂停', () => {
  const { left, right, send } = copies();
  for (const data of [left, right]) add(data, data.groups[1], 'a');
  const initial = send(left);
  const local = initial.library;
  const other = firstSync(emptyLibrary(), initial.shared).library;
  local.includedGroups = [local.groups[0].id, local.groups[2].id];
  book(local, 1, 0).title = '私人';
  book(other, 1, 0).title = '云端';
  book(other, 1, 2).title = '联动';
  const remote = reconcile(other, initial.shared, initial.shared, initial.groupIds).shared;
  const { library, shared, groupIds } = reconcile(local, initial.shared, remote, initial.groupIds);
  assert.equal(book(library, 1, 0).title, '私人');
  assert.equal(book(library, 1, 2).title, '联动');
  assert.equal(book(shared, 1, 0).title, '云端');
  assert.deepEqual(shared, remote);
  assert.deepEqual(groupIds, ids(shared.groups));
  library.includedGroups = ids(library.groups);
  conflict(() => reconcile(library, shared, shared, groupIds));
});

test('本机删除已取消勾选的分类不影响远端，远端删除后也不因重新勾选而复活', () => {
  const { left, right, base, send } = copies();
  const target = left.groups[2];
  left.includedGroups = ids(left.groups.slice(0, 2));
  removeGroup(right, target.id);
  const remote = send(right).shared;
  const { library, groupIds } = send(left, remote);
  assert.equal(library.groups[2].id, target.id);
  library.includedGroups.push(target.id);
  const resumed = reconcile(library, remote, remote, groupIds);
  assert.deepEqual(resumed.shared, remote);
  assert.ok(!ids(resumed.library.groups).includes(target.id));
  assert.equal(resumed.library.syncBases, undefined);
  removeGroup(left, target.id);
  const result = reconcile(left, base, base, ids(left.groups));
  assert.deepEqual(result.shared, base);
  assert.equal(result.library.groups.length, 2);
  assert.deepEqual(result.groupIds, ids(left.groups));
});

test('暂停期间对方只移动分类，重新勾选也不能覆盖新排序。无远端变化时可恢复同步', () => {
  const { left, right, send } = copies();
  left.includedGroups = [left.groups[0].id, left.groups[2].id];
  const paused = send(left);
  book(paused.library, 1, 0).title = '本机编辑';
  paused.library.includedGroups = ids(left.groups);
  const resumed = reconcile(paused.library, paused.shared, paused.shared, paused.groupIds);
  assert.equal(book(resumed.shared, 1, 0).title, '本机编辑');
  moveGroup(right, right.groups[1].id, right.groups[0].id, false);
  const remote = send(right).shared;
  const { library, groupIds } = send(left, remote);
  library.includedGroups = ids(library.groups);
  const result = reconcile(library, remote, remote, groupIds);
  assert.deepEqual(result.shared, remote);
  assert.deepEqual(ids(result.library.groups), ids(remote.groups));
});

test('重新勾选时保留两个独立修改、两端新增与上次共同版本，不受后台核对次数影响', () => {
  const { left, right, base, send } = copies();
  left.includedGroups = [left.groups[0].id];
  book(left, 1, 0).title = '本机新名';
  add(left, left.groups[1], 'local');
  book(right, 1, 0).url = 'https://example.invalid/new';
  const first = send(right).shared;
  const paused = send(left, first);
  assert.deepEqual(paused.shared, first);
  assert.ok(paused.library.syncBases);
  assert.equal(paused.shared.syncBases, undefined);
  book(right, 1, 1).title = '对方新名';
  add(right, right.groups[1], 'remote');
  const remote = send(right).shared;
  const again = reconcile(paused.library, first, remote, paused.groupIds);
  assert.deepEqual(again.library.syncBases, paused.library.syncBases);
  for (const [source, previous] of [[left, base], [paused.library, first], [again.library, remote]]) {
    const data = structuredClone(source);
    data.includedGroups = ids(data.groups);
    const { library, shared } = reconcile(data, previous, remote, ids(base.groups));
    assert.equal(book(shared, 1, 0).title, '本机新名');
    assert.equal(book(shared, 1, 0).url, 'https://example.invalid/new');
    assert.deepEqual(titles(shared, shared.groups[1]), ['本机新名', '对方新名', 'remote', 'local']);
    assert.equal(library.syncBases, undefined);
    assert.equal(library.syncExcluded, undefined);
    assert.deepEqual(library.books, shared.books);
  }
});

test('共用书签先从已选分类收到更新，再失去该入口，重选暂停分类时不得覆盖云端', () => {
  const { left, send } = copies();
  add(left, left.groups[1], 'a');
  const initial = send(left);
  const local = initial.library;
  local.includedGroups = [local.groups[0].id];
  const changed = structuredClone(initial.shared);
  book(changed, 0, 0).title = '从工作同步的新名称';
  const first = reconcile(local, initial.shared, changed, initial.groupIds);
  assert.equal(book(first.library, 1, 2).title, '从工作同步的新名称');
  const removed = structuredClone(changed);
  removed.groups[0].items.shift();
  const second = reconcile(first.library, changed, removed, first.groupIds);
  const renamed = structuredClone(removed);
  book(renamed, 1, 2).title = 'a';
  const last = reconcile(second.library, removed, renamed, second.groupIds);
  last.library.includedGroups = ids(last.library.groups);
  const resumed = reconcile(last.library, renamed, renamed, last.groupIds);
  assert.deepEqual(resumed.shared, renamed);
  assert.equal(book(resumed.library, 1, 2).title, 'a');
  assert.equal(resumed.library.syncBases, undefined);
});

test('两个暂停分类共用书签，仅重选其中一个时不能用另一个分类的云端新值充当共同版本', () => {
  const { left, send } = copies();
  add(left, left.groups[2], 'd');
  const initial = send(left);
  const local = initial.library;
  local.includedGroups = [local.groups[0].id];
  book(local, 1, 0).title = '本机改名';
  const remote = structuredClone(initial.shared);
  book(remote, 2, 0).url = 'https://example.invalid/other';
  const paused = reconcile(local, initial.shared, remote, initial.groupIds);
  paused.library.includedGroups.push(local.groups[1].id);
  const resumed = reconcile(paused.library, remote, remote, paused.groupIds);
  assert.equal(book(resumed.shared, 1, 0).url, book(remote, 2, 0).url);
  assert.equal(book(resumed.shared, 2, 0).title, '本机改名');
  assert.deepEqual(Object.keys(resumed.library.syncBases), [local.groups[2].id]);
  delete resumed.library.includedGroups;
  assert.deepEqual(reconcile(resumed.library, resumed.shared, resumed.shared, resumed.groupIds).shared, resumed.shared);
});

test('云端为暂停的书签新增已选入口，保留两边不同的名称供选择，网址单方更新可自动接收', () => {
  const { left, right, base, send } = copies();
  left.includedGroups = [left.groups[0].id];
  const id = book(left, 1, 0).id;
  book(right, 1, 0).title = '云端改名';
  const changed = send(right).shared;
  const paused = send(left, changed);
  add(right, right.groups[0], 'd');
  book(right, 1, 0).url = 'https://example.invalid/active';
  const remote = send(right).shared;
  for (const [data, previous] of [[left, base], [paused.library, changed]]) {
    const local = structuredClone(data);
    const merge = choices => reconcile(local, previous, remote, ids(base.groups), choices);
    assert.deepEqual(merge().shared, remote);
    local.books[id].title = '暂停期间本机改名';
    const before = structuredClone({ local, remote });
    const key = 'title:' + id;
    assert.throws(() => merge(), error => {
      assert.equal(error.conflicts?.length, 1);
      assert.equal(error.conflicts[0].key, key);
      return error.code === 'conflict';
    });
    for (const side of ['local', 'remote']) {
      const { library, shared, groupIds } = merge({ [key]: side });
      assert.equal(shared.books[id].title, (side === 'local' ? local : remote).books[id].title);
      assert.equal(shared.books[id].url, remote.books[id].url);
      assert.equal(book(library, 1, 0), book(library, 0, 3));
      assert.deepEqual(reconcile(library, shared, shared, groupIds).shared, shared);
    }
    assert.deepEqual({ local, remote }, before);
  }
});

test('旧版仅有暂停标记且内容有差异时拒绝猜测，取消勾选后其他分类仍可同步', () => {
  const { left, right, send } = copies();
  left.includedGroups = [left.groups[0].id];
  book(right, 1, 0).title = '云端有变化';
  const remote = send(right).shared;
  const { library, groupIds } = send(left, remote);
  delete library.syncBases;
  library.includedGroups = ids(library.groups);
  assert.throws(() => reconcile(library, remote, remote, groupIds), { code: 'missingBase' });
  library.includedGroups = [left.groups[0].id];
  book(library, 0, 0).title = '其他分类';
  const result = reconcile(library, remote, remote, groupIds);
  assert.equal(book(result.shared, 0, 0).title, '其他分类');
  assert.equal(book(result.shared, 1, 0).title, '云端有变化');
  assert.equal(result.library.syncBases, undefined);
});

test('仅移除入口不与另一端改名冲突，分别移到两个分类或远端损坏时暂停', () => {
  const { left, right, base, send } = copies();
  const id = left.groups[0].items[0].id;
  moveEntry(left, id, left.groups[1].id);
  moveEntry(right, id, right.groups[2].id);
  conflict(() => send(left, send(right).shared));
  const original = firstSync(emptyLibrary(), base).library;
  add(original, original.groups[2], 'a');
  const withCopy = send(original).shared;
  const changed = structuredClone(withCopy);
  book(changed, 0, 0).title = '新名称';
  deleteBook(original, book(original, 0, 0).id, id);
  const result = reconcile(original, withCopy, changed, ids(withCopy.groups));
  assert.equal(book(result.library, 2, 0).title, '新名称');
  checkLibrary(result.shared);
  changed.groups[1].items.length = 0;
  conflict(() => reconcile(original, withCopy, changed, ids(withCopy.groups)));
});
