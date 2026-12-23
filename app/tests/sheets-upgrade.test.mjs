// V07 纯内存反例与恢复试验。列名和版本只用于造样，不定义正式协议。
// 只模拟检查点间可见的变化，不能证明真实并发安全，也不切换任何设备的绑定。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

function original() {
  return {
    version: 1,
    header: ['标识', '自加列', '旧名称', '分类标识', '已删除'],
    rows: [['甲', '备注一', '资料', '工作', false], ['乙', '备注二', '旧站', '阅读', true]],
    otherSheets: { 个人记录: [['保持原样']] }
  };
}

// 模拟已有独立、可信的完整标识清单，包含删除标记，不能用本机勾选的部分副本代替。
const knownIds = new Set(['甲', '乙']);
function inspect(file, version) {
  if (file.version !== version) throw new Error('版本不兼容，停止写入');
  const name = version === 1 ? '旧名称' : '新名称';
  const required = ['标识', '分类标识', '已删除', name];
  if (required.some(key => file.header.filter(col => col === key).length !== 1)) {
    throw new Error('必要列异常，暂停同步');
  }
  const id = file.header.indexOf('标识');
  const ids = new Set(file.rows.map(row => row[id]));
  if (!isDeepStrictEqual(ids, knownIds) || ids.size !== file.rows.length ||
      file.rows.some(row => row.length !== file.header.length)) {
    throw new Error('记录异常，暂停同步');
  }
  return file.header.indexOf(name);
}

function planCopy(files) {
  const before = structuredClone(files.original);
  const oldName = inspect(before, 1);
  if (before.header.includes('新名称')) throw new Error('目标列已存在，暂停同步');
  const expected = structuredClone(before);
  expected.header.push('新名称');
  for (const row of expected.rows) row.push(row[oldName]);
  expected.version = 2;

  function checkOriginal() {
    if (!isDeepStrictEqual(files.original, before)) throw new Error('原表已变化，重新检查');
  }
  return {
    write() {
      checkOriginal();
      if (files.copy) throw new Error('副本已存在，先核对');
      files.copy = structuredClone(expected);
    },
    verify() {
      checkOriginal();
      const readback = structuredClone(files.copy);
      if (!isDeepStrictEqual(readback, expected)) throw new Error('副本核对失败，保留原表');
      inspect(readback, 2);
      return readback;
    }
  };
}

test('升级模拟 V07：另建副本，保留未知列、额外工作表和删除记录，新版停用旧列，旧版拒写', () => {
  const files = { original: original(), local: original() };
  files.local.rows.pop();
  files.local.rows[0][2] = '本机未同步修改';
  const pending = structuredClone(files.local);
  const plan = planCopy(files);
  plan.write();
  const verified = plan.verify();
  assert.deepEqual(verified.header, [...original().header, '新名称']);
  assert.deepEqual(verified.rows, original().rows.map(row => [...row, row[2]]));
  assert.deepEqual(verified.otherSheets, original().otherSheets);
  function rename(version) {
    const column = inspect(files.copy, version);
    files.copy.rows[0][column] = '更新资料';
  }
  assert.throws(() => rename(1), /版本不兼容/);
  assert.deepEqual(files.copy, verified);
  rename(2);
  assert.deepEqual(files.copy.rows[0], [...original().rows[0], '更新资料']);
  assert.deepEqual(files.original, original());
  assert.deepEqual(files.local, pending);
});

test('升级模拟 G06、V07：缺必要列、列名冲突、缺行或本机部分副本均不能作为升级来源', () => {
  for (const damage of [
    file => { file.header[3] = '未知'; },
    file => { file.header[1] = '标识'; },
    file => { file.header[1] = '新名称'; },
    file => { file.rows.pop(); },
    file => { file.rows[1][0] = '甲'; },
    file => { file.rows[1].pop(); }
  ]) {
    const files = { original: original() };
    damage(files.original);
    const before = structuredClone(files);
    assert.throws(() => planCopy(files), /暂停同步/);
    assert.deepEqual(files, before);
  }
});

test('升级模拟 V07：准备后、写入后或回读后原表变化，停止沿用旧方案并保留他人修改', () => {
  for (const step of ['准备后', '写入后', '回读后']) {
    const files = { original: original() };
    const plan = planCopy(files);
    if (step !== '准备后') plan.write();
    if (step === '回读后') plan.verify();
    files.original.rows[0][2] = '另一台电脑的修改';
    const changed = structuredClone(files);
    assert.throws(step === '准备后' ? plan.write : plan.verify, /原表已变化/);
    assert.deepEqual(files, changed);
  }
});

test('升级模拟 V07：写后中断只复查已有副本，缺行或关系变化时不覆盖任一份数据', () => {
  const files = { original: original() };
  planCopy(files).write();
  const restored = structuredClone(files);
  const retry = planCopy(restored);
  assert.throws(retry.write, /先核对/);
  assert.deepEqual(retry.verify(), files.copy);
  for (const damage of [copy => copy.rows.pop(), copy => { copy.rows[0][3] = '阅读'; }]) {
    restored.copy = structuredClone(files.copy);
    damage(restored.copy);
    const changed = structuredClone(restored);
    assert.throws(retry.verify, /副本核对失败/);
    assert.deepEqual(restored, changed);
  }
  assert.deepEqual(restored.original, original());
});
