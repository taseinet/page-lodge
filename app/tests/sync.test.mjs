// 同步技术试验。仅使用虚构数据，不读写账号、浏览器存储或真实表格。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { runInNewContext } from 'node:vm';

const original = {
  title: '资料', url: 'https://example.org/a', entries: ['学习', '工作'],
};
const renamed = { ...original, title: '新资料' };
const redirected = { ...original, url: 'https://example.org/b' };
const other = { title: '工具', url: 'https://example.org/c', entries: ['工作'] };

test('反例：两端先读同一版本，整行写入后即使各自回读成功也会丢失一次修改', () => {
  let row = original;
  const read = () => structuredClone(row);
  function writeAndVerify(next) {
    row = structuredClone(next);
    return isDeepStrictEqual(read(), next);
  }
  const a = { ...read(), title: renamed.title };
  const b = { ...read(), url: redirected.url };
  assert.ok(writeAndVerify(a));
  assert.ok(writeAndVerify(b));
  assert.equal(read().title, original.title);
  assert.notEqual(read().title, renamed.title);
});

// 实验假设：每次成功写入都能留下完整的操作，所有读取者看到相同的先后次序。
// 仅模拟同一账号同一表格的操作回放。初始记录为版本 0，版本号取操作位置。
// 缺少记录表示从未创建；删除标记保留记录标识和版本，不保留有效入口。
function merge(base, local, remote, choices = {}) {
  if (isDeepStrictEqual(base, local)) return { value: remote };
  if (isDeepStrictEqual(base, remote) || isDeepStrictEqual(local, remote)) return { value: local };
  if (local.deleted || remote.deleted) {
    const deleted = local.deleted ? local : remote;
    const edited = local.deleted ? remote : local;
    if (choices.deletion === '保留修改') return { value: edited };
    if (choices.deletion === '确认删除') return { value: deleted };
    return { conflicts: ['deletion'] };
  }
  const value = { ...remote };
  const conflicts = [];
  for (const field of ['title', 'url']) {
    if (local[field] === base[field] || local[field] === remote[field]) continue;
    if (remote[field] === base[field] || choices[field] === '本机') value[field] = local[field];
    else if (choices[field] !== '云端') conflicts.push(field);
  }
  return conflicts.length ? { conflicts } : { value };
}

function replay(initial, log) {
  const records = new Map(Object.entries(initial).map(([key, value]) => [key, { version: 0, value }]));
  const seen = new Map();
  const applied = new Map();
  const pending = new Map();
  for (const [index, event] of log.entries()) {
    if (seen.has(event.id)) {
      assert.deepEqual(event, seen.get(event.id), '操作标识重复且内容不同，应暂停');
      continue;
    }
    seen.set(event.id, event);
    // 决定有自己的标识，引用原冲突。原操作重试、过期决定均不能修改已解决的结果。
    const operation = event.resolves ? pending.get(event.resolves)?.operation : event;
    if (!operation) continue;
    const { id, key, base, local } = operation;
    const remote = records.get(key);
    const choices = event.resolves && event.version === remote?.version ? event.choices : {};
    const result = merge(base, local, remote?.value, choices);
    if (result.conflicts) {
      pending.set(id, { operation, remote, conflicts: result.conflicts });
      continue;
    }
    if (!isDeepStrictEqual(result.value, remote?.value)) {
      records.set(key, { version: index + 1, value: result.value });
    }
    applied.set(id, operation);
    pending.delete(id);
  }
  return { records, applied, pending };
}

const addA = { id: '甲1', key: '资料页', local: original };
const addB = { id: '乙1', key: '工具页', local: other };
const editA = { id: '甲2', key: '资料页', base: original, local: renamed };
const editB = { id: '乙2', key: '资料页', base: original, local: redirected };

test('模型 C01、C03：不同书签交错新增和修改，两种写入顺序都完整保留', () => {
  const editOther = { ...addB, id: '乙3', base: other, local: { ...other, title: '开发工具' } };
  for (const additions of [[addA, addB], [addB, addA]]) {
    for (const edits of [[editA, editOther], [editOther, editA]]) {
      const { records, pending } = replay({}, [...additions, ...edits, ...additions]);
      assert.equal(records.size, 2);
      assert.deepEqual(records.get('资料页').value, renamed);
      assert.deepEqual(records.get('工具页').value, editOther.local);
      assert.equal(pending.size, 0);
    }
  }
});

const initial = { 资料页: original };
const deletion = { ...editA, local: { deleted: true } };

test('模型 C02：旧副本不复活已删除书签，撤销期内取消的删除不进入操作流', () => {
  const stale = { ...editB, local: original };
  const result = replay(initial, [deletion, stale]);
  assert.deepEqual(result.records.get('资料页'), { version: 1, value: { deleted: true } });
  assert.equal(result.pending.size, 0);
  // 以模拟时间测试提交边界，不涉及页面计时器。
  const flush = (undoAt) => undoAt < 7000 ? [] : [deletion];
  assert.deepEqual(flush(7000), [deletion]);
  const undone = replay(initial, [...flush(6999), editB]);
  assert.equal(undone.pending.size, 0);
  assert.deepEqual(undone.records.get('资料页').value, redirected);
});

test('模型 C02：删除和编辑交错时保留冲突，双向验证两种选择及重复同步', () => {
  for (const [first, second] of [[deletion, editB], [editB, deletion]]) {
    const log = [first, second];
    const { pending, applied } = replay(initial, log);
    assert.equal(applied.has(second.id), false);
    const conflict = pending.get(second.id);
    assert.deepEqual(conflict.conflicts, ['deletion']);
    assert.deepEqual(conflict.operation.local, second.local);
    assert.deepEqual(conflict.remote.value, first.local);
    for (const [choice, expected] of [['保留修改', redirected], ['确认删除', deletion.local]]) {
      const resolved = {
        id: '决定1', resolves: second.id, version: conflict.remote.version, choices: { deletion: choice },
      };
      const result = replay(initial, [...log, resolved, second, resolved]);
      assert.deepEqual(result.records.get('资料页').value, expected);
      assert.equal(result.pending.size, 0);
    }
  }
});

test('模型 C04：逐字段决策，未冲突的修改自动保留，旧决定不能覆盖新版本', () => {
  const b = { ...editB, local: { ...redirected, title: '参考文献' } };
  const log = [editA, b];
  const { pending } = replay(initial, log);
  assert.deepEqual(pending.get(b.id).conflicts, ['title']);
  const resolved = { id: '决定1', resolves: b.id, version: 1, choices: { title: '云端' } };
  const merged = replay(initial, [...log, resolved]);
  assert.deepEqual(merged.records.get(b.key).value, { ...redirected, title: renamed.title });
  assert.equal(merged.pending.size, 0);
  const next = { ...editA, id: '甲3', base: renamed, local: { ...renamed, title: '最新资料' } };
  const stale = replay(initial, [...log, next, resolved]);
  assert.deepEqual(stale.pending.get(b.id).remote.value, next.local);
  const both = { ...editA, local: { ...renamed, url: 'https://example.org/d' } };
  const choices = { title: '本机', url: '云端' };
  const mixed = replay(initial, [both, b, { ...resolved, choices }]);
  assert.deepEqual(mixed.records.get(b.key).value, { ...both.local, title: b.local.title });
});

test('模型 C05、V03：离线队列序列化后恢复，写入成功但回执丢失，重试不回滚后续编辑', () => {
  const offline = [addA, { ...addB, id: '甲4' }];
  const queue = new Map(JSON.parse(JSON.stringify(offline)).map(operation => [operation.id, operation]));
  const cloud = { 导航: { ...original, url: 'https://example.org/nav' } };
  const online = { id: '乙4', key: '导航', base: cloud.导航, local: { ...cloud.导航, title: '导航更新' } };
  const log = [online];
  function upload(acknowledged) {
    log.push(...queue.values());
    const result = replay(cloud, log);
    if (acknowledged) {
      for (const id of result.applied.keys()) queue.delete(id);
    }
    return result;
  }
  upload(false);
  assert.equal(queue.size, 2);
  log.push(editB);
  const beforeRetry = replay(cloud, log);
  const retry = upload(true);
  assert.equal(queue.size, 0);
  assert.equal(retry.applied.size, 4);
  assert.equal(retry.records.size, 3);
  assert.deepEqual(retry.records.get('资料页').value, redirected);
  assert.deepEqual(retry.records.get('工具页').value, other);
  assert.deepEqual(retry.records.get('导航').value, online.local);
  assert.deepEqual(retry, beforeRetry);
  assert.throws(() => replay(cloud, [...log, { ...addA, local: other }]), /操作标识重复/);
});

// 原型没有模块导出，只提取仓库中两段纯函数做对照，不执行界面初始化。
const source = readFileSync(new URL('../prototype/workspace.js', import.meta.url), 'utf8');
function prototypeFunction(name) {
  const body = source.match(new RegExp('^function ' + name + '\\([\\s\\S]*?^}', 'm'));
  assert.ok(body, '未找到原型纯函数 ' + name);
  const fn = runInNewContext('(' + body[0] + ')');
  return (...args) => structuredClone(fn(...args));
}

test('原型与模型 C04：穷举名称和网址的 81 种组合，核对冲突和自动合并结果', () => {
  const preview = prototypeFunction('mergeBookmarkEdits');
  const candidates = [original.title, '资料一', '资料二'].flatMap(title =>
    [original.url, redirected.url, other.url].map(url => ({ ...original, title, url })));
  for (const local of candidates) {
    for (const remote of candidates) {
      const { merged, conflicts } = preview(original, local, remote);
      const result = merge(original, local, remote);
      assert.deepEqual(conflicts, result.conflicts ?? []);
      const { value } = merge(original, local, remote, { title: '本机', url: '本机' });
      for (const key of ['title', 'url']) {
        if (conflicts.includes(key)) assert.equal(value[key], local[key]);
        else assert.equal(value[key], merged[key]);
      }
    }
  }
});

test('原型 B12：已知成功写入顺序时，按分类独立排序，保留新增入口并过滤移出的入口', () => {
  const preview = prototypeFunction('previewOrder');
  const a = { groupId: '工作', order: ['甲', '乙', '已移出'] };
  const b = { groupId: '工作', order: ['乙', '已移出', '甲'] };
  const otherGroup = { groupId: '学习', order: ['乙', '甲'], sequence: 3 };
  for (const [first, last] of [[a, b], [b, a]]) {
    const receipts = [otherGroup, { ...last, sequence: 2 }, { ...first, sequence: 1 }];
    const expected = last === b ? ['乙', '新增', '甲'] : ['甲', '新增', '乙'];
    assert.deepEqual(preview('工作', ['甲', '新增', '乙'], receipts), expected);
    assert.deepEqual(preview('学习', ['甲', '乙'], receipts), ['乙', '甲']);
    assert.deepEqual(preview('分类顺序', ['工作', '学习'], receipts), ['工作', '学习']);
  }
});

test('模型与原型 B12、V03：旧排序重试若被当成一次新改序，会覆盖另一端后来的排序', () => {
  const preview = prototypeFunction('previewOrder');
  const a = { id: '甲1', groupId: '工作', order: ['乙', '甲', '丙'] };
  const b = { id: '乙1', groupId: '工作', order: ['丙', '甲', '乙'] };
  const events = [a, b, structuredClone(a)];
  const entries = ['甲', '乙', '丙'];
  const writes = events.map((event, index) => ({ ...event, sequence: index + 1 }));
  assert.deepEqual(preview('工作', entries, writes), a.order);
  // 先按成功写入次序去重，让每个操作只保留首次落地的位置。
  const unique = new Map();
  for (const write of writes) {
    if (!unique.has(write.id)) unique.set(write.id, write);
  }
  assert.deepEqual(preview('工作', entries, [...unique.values()]), b.order);
});
