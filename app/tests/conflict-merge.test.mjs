import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addGroup, append, deleteBook, emptyLibrary, moveEntry, removeGroup, restoreBook } from '../local/bookmarks.js';
import { reconcile } from '../local/reconcile.js';

function devices() {
  const base = emptyLibrary();
  const [work, reading] = ['工作', '阅读', '归档', '工具'].map(name => addGroup(base, name));
  for (const path of ['a', 'b']) append(base, work, '同名书签', 'https://example.invalid/' + path);
  append(base, reading, '同名书签', 'https://example.invalid/a');
  const [first, second] = work.items.map(e => e.bookId);
  const local = structuredClone(base), remote = structuredClone(base);
  const merge = choices => reconcile(local, base, remote, base.groups.map(g => g.id), choices);
  return { base, local, remote, first, second, merge };
}

function preview(merge) {
  let conflicts;
  assert.throws(() => merge(), error => {
    conflicts = error.conflicts;
    return error.code === 'conflict' && Array.isArray(conflicts) && conflicts.length > 0;
  });
  return conflicts;
}

test('跨版本删除分类或移除副本时，另一端编辑扩展字段可单独选择，其他分类的书签仍保留', () => {
  for (const choice of ['local', 'remote']) {
    const { local, remote, first, merge } = devices();
    const group = local.groups[2], entry = local.groups[0].items[0];
    removeGroup(local, group.id);
    deleteBook(local, first, entry.id);
    remote.extensions = { [entry.id]: { hint: 1 }, [group.id]: { detail: '新增内容' } };
    const conflicts = preview(merge);
    assert.deepEqual(conflicts.map(item => item.target), ['group', 'entry']);
    const { shared, library } = merge(Object.fromEntries(conflicts.map(c => [c.key, choice])));
    assert.deepEqual(library.groups, shared.groups);
    assert.deepEqual(library.books, remote.books);
    assert.equal(shared.groups.some(g => g.id === group.id), choice === 'remote');
    assert.equal(shared.groups[0].items.some(e => e.id === entry.id), choice === 'remote');
    assert.deepEqual(shared.extensions, choice === 'remote' ? remote.extensions : undefined);
  }
});

test('E12 缺字段不清空，主动清空可同步，同值自动合并，异值只选择备注', () => {
  for (const [ours, theirs, expected] of [
    [undefined, '原文', '原文'], ['原文', undefined, '原文'], [undefined, '改写', '改写'],
    ['', '原文', ''], ['原文', '', ''], ['相同', '相同', '相同'], ['', '', ''],
    ['修改', '另改'], ['', '另改'], ['改写', '']
  ]) {
    const { base, local, remote, first, merge } = devices();
    base.books[first].note = '原文';
    local.books[first].title = '新名';
    if (ours !== undefined) local.books[first].note = ours;
    if (theirs !== undefined) remote.books[first].note = theirs;
    const before = structuredClone({ base, local, remote });
    if (expected !== undefined) {
      assert.equal(merge().shared.books[first].note, expected);
      assert.equal(merge().library.books[first].note, expected);
    } else {
      const conflicts = preview(merge);
      assert.deepEqual(conflicts.map(c => [c.kind, c.local, c.remote]), [['note', ours, theirs]]);
      for (const choice of ['local', 'remote']) {
        const { shared, library } = merge({ [conflicts[0].key]: choice });
        assert.equal(shared.books[first].note, choice === 'local' ? ours : theirs);
        assert.equal(shared.books[first].title, '新名');
        assert.deepEqual(library.books, shared.books);
      }
    }
    assert.deepEqual({ base, local, remote }, before);
  }
});

test('E12 删除与修改备注并发按整条书签处理，无修改时不复活；仅移除入口保留备注', () => {
  for (const note of ['新备注', '', '原文', undefined]) {
    const { base, local, remote, first, merge } = devices();
    base.books[first].note = '原文';
    local.books[first].note = '原文';
    deleteBook(local, first);
    if (note !== undefined) remote.books[first].note = note;
    if (note === undefined || note === '原文') {
      assert.equal(merge().shared.books[first], undefined);
      continue;
    }
    const [item] = preview(merge);
    assert.equal(item.kind, 'delete');
    const keep = merge({ [item.key]: 'remote' });
    assert.equal(keep.shared.books[first].note, note);
    assert.deepEqual(keep.shared.groups, base.groups);
    assert.equal(merge({ [item.key]: 'local' }).shared.books[first], undefined);
  }
  const { local, remote, first, merge } = devices();
  deleteBook(local, first, local.groups[0].items[0].id);
  remote.books[first].note = '仍有其他入口';
  assert.equal(merge().shared.books[first].note, '仍有其他入口');
});

test('E12 暂停期间保留共同备注，旧四项快照仍可比较；云端新增入口需先核对暂停期间的备注', () => {
  for (const original of [undefined, '原备注']) {
    const { base, local, remote, second } = devices();
    if (original) base.books[second].note = original;
    local.includedGroups = [local.groups[1].id];
    local.books[second].note = '本机私有';
    remote.books[second].note = '云端改写';
    const paused = reconcile(local, base, remote, base.groups.map(g => g.id));
    assert.equal(paused.library.books[second].note, '本机私有');
    assert.equal(paused.shared.books[second].note, '云端改写');
    if (!original) {
      for (const [, , items] of Object.values(paused.library.syncBases)) {
        for (const item of items) item.length = 4;
      }
    }
    const resumed = structuredClone(paused.library);
    delete resumed.includedGroups;
    const diff = preview(() => reconcile(resumed, remote, remote, paused.groupIds));
    assert.deepEqual(diff.map(c => [c.kind, c.local, c.remote]), [['note', '本机私有', '云端改写']]);
    const incoming = structuredClone(remote);
    append(incoming, incoming.groups[1], '副本', incoming.books[second].url);
    const merge = choices => reconcile(paused.library, remote, incoming, paused.groupIds, choices);
    const [item] = preview(merge);
    assert.equal(item.kind, 'note');
    assert.ok(item.returning);
    for (const side of ['local', 'remote']) {
      const { library, shared } = merge({ [item.key]: side });
      assert.equal(library.books[second].note, item[side]);
      assert.equal(shared.books[second].note, item[side]);
      assert.deepEqual(library.includedGroups, [local.groups[1].id]);
    }
  }
});

test('C04 同名书签按原网址定位，逐字段选择，保留无冲突的修改和两端新增', () => {
  const { base, local, remote, first, second, merge } = devices();
  for (const [side, label, path] of [[local, '家用', 'home'], [remote, '办公', 'work']]) {
    side.books[first].title = label;
    side.books[first].url = 'https://example.invalid/' + path;
    side.books[second].title = label + '资料';
    append(side, side.groups[2], label, 'https://example.invalid/new-' + path);
  }
  remote.books[second].url = 'https://example.invalid/other';
  const before = structuredClone({ base, local, remote });
  const conflicts = preview(merge);
  assert.deepEqual(preview(merge), conflicts);
  assert.deepEqual(conflicts.map(c => c.kind), ['title', 'url', 'title']);
  assert.equal(new Set(conflicts.map(c => c.key)).size, 3);
  assert.deepEqual(conflicts.map(c => c.url), [base.books[first].url, base.books[first].url, base.books[second].url]);
  assert.equal(conflicts[0].label, '同名书签');
  assert.deepEqual([conflicts[0].local, conflicts[0].remote], ['家用', '办公']);
  const choices = Object.fromEntries(conflicts.map(c => [c.key, c.kind === 'url' ? 'remote' : 'local']));
  assert.throws(() => merge({ [conflicts[0].key]: 'local' }), { code: 'changed' });
  const { library, shared, groupIds } = merge(choices);
  assert.deepEqual({ base, local, remote }, before);
  for (const id of [first, second]) {
    assert.equal(library.books[id].title, local.books[id].title);
    assert.equal(shared.books[id].url, remote.books[id].url);
  }
  assert.equal(shared.groups[2].items.length, 2);
  assert.deepEqual(reconcile(library, shared, shared, groupIds).shared, shared);
});

test('C02 删除与编辑相遇，选择保留时恢复全部有效入口，选择删除时清除全部入口', () => {
  for (const deleted of ['local', 'remote']) {
    const { local, remote, first, second, merge } = devices();
    const editing = deleted === 'local' ? 'remote' : 'local';
    const sides = { local, remote };
    deleteBook(sides[deleted], first);
    sides[deleted].books[second].title = '无关修改';
    const edited = sides[editing].books[first];
    edited.url = 'https://example.invalid/revised';
    const moved = sides[editing].groups[1].items[0];
    moveEntry(sides[editing], moved.id, sides[editing].groups[3].id);
    append(sides[editing], sides[editing].groups[2], edited.title, edited.url);
    const [item] = preview(merge);
    assert.equal(item.kind, 'delete');
    assert.equal(item[deleted], null);
    assert.equal(item[editing], edited.title);
    assert.equal(item.url, edited.url);
    const keep = merge({ [item.key]: editing });
    assert.deepEqual(keep.shared.books[first], edited);
    assert.deepEqual(keep.library.groups, sides[editing].groups);
    assert.equal(keep.library.trash?.length ?? 0, 0);
    assert.equal(keep.library.deletions.length, 0);
    const drop = merge({ [item.key]: deleted });
    assert.equal(drop.library.books[first], undefined);
    assert.deepEqual(drop.shared.groups, sides[deleted].groups);
    for (const { shared, library, groupIds } of [keep, drop]) {
      assert.equal(shared.books[second].title, '无关修改');
      assert.deepEqual(reconcile(library, shared, shared, groupIds).shared, shared);
    }
  }
});

test('分类改名与同一入口移入两个分类可以分别裁决，保留书签的独立编辑', () => {
  const { base, local, remote, second, merge } = devices();
  const entry = base.groups[0].items[1];
  local.groups[0].name = '本机工作';
  remote.groups[0].name = '云端工作';
  remote.books[second].title = '新名称';
  moveEntry(local, entry.id, local.groups[2].id);
  moveEntry(remote, entry.id, remote.groups[3].id);
  const [group, move] = preview(merge);
  assert.deepEqual([group.kind, group.label, group.local, group.remote], ['group', '工作', '本机工作', '云端工作']);
  assert.deepEqual([move.kind, move.url, move.local, move.remote], ['entry', base.books[second].url, '归档', '工具']);
  for (const [side, target] of [['local', 2], ['remote', 3]]) {
    const { shared } = merge({ [group.key]: 'remote', [move.key]: side });
    assert.equal(shared.groups[0].name, '云端工作');
    assert.equal(shared.books[second].title, '新名称');
    assert.deepEqual(shared.groups[target].items, [entry]);
    assert.equal(shared.groups[5 - target].items.length, 0);
  }
});

test('两端各自新增同一网址但使用不同名称，选择后两处入口引用同一条书签', () => {
  const { local, remote, merge } = devices();
  const url = 'https://example.invalid/new';
  append(local, local.groups[2], '本机新增', url);
  append(local, local.groups[3], '本机新增', url);
  append(remote, remote.groups[3], '远端新增', url);
  const [item] = preview(merge);
  assert.equal(item.kind, 'title');
  assert.equal(item.url, url);
  const { shared } = merge({ [item.key]: 'local' });
  const id = shared.groups[2].items[0].bookId;
  assert.equal(shared.groups[3].items.length, 1);
  assert.equal(shared.groups[3].items[0].id, remote.groups[3].items[0].id);
  assert.equal(shared.groups[3].items[0].bookId, id);
  assert.equal(shared.books[id].title, '本机新增');
});

test('删除后重新添加同网址并恢复旧入口，另一端未改动时自动合并到当前书签', () => {
  const { local, first, merge } = devices();
  deleteBook(local, first);
  append(local, local.groups[0], '重新添加', 'https://example.invalid/a');
  assert.equal(restoreBook(local, local.trash[0].id, { fromTrash: true }), undefined);
  const { shared } = merge();
  assert.deepEqual(shared.groups, local.groups);
  assert.deepEqual(shared.books, local.books);
});

test('缺少、多余、过期或无效的答复均拒绝，不能代替用户决定', () => {
  const { local, remote, first, merge } = devices();
  local.books[first].title = '本机';
  remote.books[first].title = '远端';
  const [{ key }] = preview(merge);
  for (const invalid of [null, [], {}, { [key]: true }, { [key]: 'other' },
    { [key]: 'local', extra: 'remote' }, Object.create({ [key]: 'remote' })]) {
    assert.throws(() => merge(invalid), { code: 'changed' });
  }
  remote.books[first].title = local.books[first].title;
  assert.throws(() => merge({ [key]: 'remote' }), { code: 'changed' });
});

test('移入已删除分类等无法保证完整性的情况继续暂停，不提供会丢失入口的选择', () => {
  const { local, remote, merge } = devices();
  removeGroup(local, local.groups[3].id);
  moveEntry(remote, remote.groups[0].items[1].id, remote.groups[3].id);
  assert.throws(() => merge(), error => error.code === 'conflict' && !error.conflicts);
  moveEntry(local, local.groups[0].items[1].id, local.groups[2].id);
  assert.throws(() => merge(), error => error.code === 'conflict' && !error.conflicts);
});
