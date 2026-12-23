import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeLog } from './sheets-log.mjs';

const state = () => ({ spreadsheetId: 'test_file', known: [], paused: false });
const rename = { id: '甲1', key: '资料', field: 'title', before: '资料', after: '=1+2' };
const redirect = {
  id: '乙1', key: '资料', field: 'url', before: 'https://example.invalid/a', after: 'https://example.invalid/b',
};
const sortA = { id: '甲2', key: '工作', field: 'order', before: ['甲', '乙', '丙'], after: ['乙', '甲', '丙'] };
const sortB = { ...sortA, id: '乙2', after: ['丙', '甲', '乙'] };

// 独立模拟 values.get 与 values.append。接到 POST 时立即按顺序插入一批，未验证真实服务的并发语义。
function sheet() {
  const rows = [['操作标识', '对象标识', '字段', '变更前后值']];
  const calls = [];
  async function request(url, { method, body, headers }) {
    const { origin, pathname, searchParams } = new URL(url);
    const path = '/v4/spreadsheets/test_file/values/Operations!A:D';
    assert.equal(origin, 'https://sheets.googleapis.com');
    calls.push(method);
    if (method === 'GET') {
      assert.equal(decodeURIComponent(pathname), path);
      assert.equal(searchParams.get('majorDimension'), 'ROWS');
      assert.equal(searchParams.get('valueRenderOption'), 'FORMULA');
      assert.equal(body, undefined);
      return Response.json({ range: 'Operations!A1:D1000', majorDimension: 'ROWS', values: rows });
    }
    assert.equal(method, 'POST');
    assert.equal(decodeURIComponent(pathname), path + ':append');
    assert.equal(searchParams.get('valueInputOption'), 'RAW');
    assert.equal(searchParams.get('insertDataOption'), 'INSERT_ROWS');
    assert.equal(headers['Content-Type'], 'application/json');
    const { majorDimension, values } = JSON.parse(body);
    assert.equal(majorDimension, 'ROWS');
    const end = rows.length;
    rows.push(...values);
    return Response.json({
      spreadsheetId: 'test_file', tableRange: `Operations!A1:D${end}`,
      updates: {
        spreadsheetId: 'test_file', updatedRange: `Operations!A${end + 1}:D${rows.length}`,
        updatedRows: values.length, updatedColumns: 4, updatedCells: values.length * 4,
      },
    });
  }
  return { rows, request, calls };
}

test('表格模拟 C04、V05、V06：双方同时读到旧版，分字段追加，不外发本机偏好', async () => {
  for (const [first, second] of [[rename, redirect], [redirect, rename]]) {
    const { request, calls, rows } = sheet();
    const a = state(), b = state();
    await Promise.all([
      probeLog(request, a, [{ ...first, clicks: 2, theme: 'dark' }]),
      probeLog(request, b, [second]),
    ]);
    assert.deepEqual(calls.slice(0, 4), ['GET', 'GET', 'POST', 'POST']);
    assert.deepEqual(rows.find(row => row[0] === rename.id), ['甲1', '资料', 'title', '["资料","=1+2"]']);
    for (const device of [a, b]) {
      const log = await probeLog(request, device);
      assert.deepEqual(log, [first, second]);
      const edits = Object.fromEntries(log.map(op => [op.field, op.after]));
      assert.deepEqual(edits, { title: rename.after, url: redirect.after });
    }
  }
});

test('表格模拟 B12、V03：改序后丢回执，重试先核对，保留他人后续改序', async () => {
  const { request, rows, calls } = sheet();
  const a = state();
  const pending = [sortA];
  await assert.rejects(probeLog(async (url, options) => {
    const response = await request(url, options);
    if (options.method === 'POST') throw new Error('写入后断网');
    return response;
  }, a, pending), /断网/);
  assert.deepEqual(a.known, []);
  assert.deepEqual(pending, [sortA]);
  await probeLog(request, state(), [sortB]);
  const saved = structuredClone(a);
  const log = await probeLog(request, saved, pending);
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'POST', 'GET', 'GET']);
  assert.deepEqual(log, [sortA, sortB]);
  // 即使另一过期请求在此时才落地，重复行也不能改变原操作的位置。
  rows.push(structuredClone(rows[1]));
  assert.deepEqual(await probeLog(request, saved), [sortA, sortB]);
});

test('表格模拟 V03：已到达的操作不再发送，缺少的多项只追加一次', async () => {
  const { request, calls, rows } = sheet();
  const a = state();
  await probeLog(request, a, [rename]);
  const log = await probeLog(request, a, [rename, redirect, sortA, sortA]);
  assert.deepEqual(log, [rename, redirect, sortA]);
  assert.equal(rows.length, 4);
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'GET', 'POST', 'GET']);
  await assert.rejects(probeLog(request, a, [{ ...rename, after: '同号异文' }]), /标识冲突/);
  assert.equal(a.paused, true);
  assert.equal(calls.at(-1), 'GET');
});

test('表格模拟 G06：缺行、清空、篡改、重排和新异常行均阻止写入，只读复查通过后恢复', async () => {
  for (const damage of [
    rows => rows.splice(1, 1),
    rows => rows.splice(0),
    rows => rows.splice(1),
    rows => rows[0].pop(),
    rows => { rows[1][3] = '["资料","被改过"]'; },
    rows => { [rows[1], rows[2]] = [rows[2], rows[1]]; },
    rows => rows.push(['甲1', '资料', 'title', '["资料","重号"]']),
    rows => rows.push(['丙1', '资料', 'title', '=A1']),
    rows => rows.push(['丙2', '资料', 'url', '["https://example.invalid/","javascript:void(0)"]']),
    rows => rows.push(['丙3', '工作', 'order', '[["甲"],["甲","甲"]]']),
  ]) {
    const { request, calls, rows } = sheet();
    const a = state();
    await probeLog(request, a, [rename, redirect]);
    const good = structuredClone(rows);
    damage(rows);
    await assert.rejects(probeLog(request, a, [sortA]));
    assert.deepEqual(a.known, good);
    assert.equal(a.paused, true);
    const restored = structuredClone(a);
    await assert.rejects(probeLog(request, restored, [sortA]), /暂停/);
    await assert.rejects(probeLog(request, restored, [], true));
    assert.equal(restored.paused, true);
    rows.splice(0, rows.length, ...good);
    assert.deepEqual(await probeLog(request, restored, [], true), [rename, redirect]);
    assert.equal(restored.paused, false);
    assert.deepEqual(calls.slice(3), ['GET', 'GET', 'GET']);
    assert.deepEqual(await probeLog(request, restored, [sortA]), [rename, redirect, sortA]);
  }
});

test('表格模拟 G06、V03：回执成功但复读看不到操作，停止后续写入', async () => {
  const { request, rows } = sheet();
  const a = state();
  await probeLog(request, a, [rename]);
  const good = structuredClone(a.known);
  let lost;
  await assert.rejects(probeLog(async (url, options) => {
    const response = await request(url, options);
    if (options.method === 'POST') lost = rows.pop();
    return response;
  }, a, [sortA]), /未能核实/);
  assert.deepEqual(a.known, good);
  assert.equal(a.paused, true);
  // 表头和旧行仍在，但已回执的排序缺失，不能清除暂停后再把旧排序当成新操作。
  const restored = structuredClone(a);
  await assert.rejects(probeLog(request, restored, [], true), /未能核实/);
  rows.push(lost);
  assert.deepEqual(await probeLog(request, restored, [], true), [rename, sortA]);
});

test('表格模拟 V03、V04：文件回执不符或写后读取中断，仅在原表复查，不重复追加', async () => {
  for (const wrongFile of [true, false]) {
    const { request, calls } = sheet();
    const a = state();
    await assert.rejects(probeLog(async (url, options) => {
      const response = await request(url, options);
      if (wrongFile && options.method === 'POST') {
        const receipt = await response.json();
        receipt.updates.spreadsheetId = 'another_file';
        return Response.json(receipt);
      }
      if (calls.length === 3) return new Response(null, { status: 503 });
      return response;
    }, a, [rename]), wrongFile ? /回执异常/ : /503/);
    assert.equal(a.paused, wrongFile);
    assert.deepEqual(a.known, []);
    const restored = structuredClone(a);
    if (restored.paused) await probeLog(request, restored, [], true);
    assert.deepEqual(await probeLog(request, restored, [rename]), [rename]);
    assert.deepEqual(calls, ['GET', 'POST', 'GET', 'GET']);
  }
});

test('表格模拟 V02、V04、V06：授权或请求失败不当作空表，不发出非法操作', async () => {
  const { request, calls } = sheet();
  const a = state();
  await probeLog(request, a, [rename]);
  const previous = structuredClone(a);
  for (const status of [401, 403, 429, 503]) {
    await assert.rejects(probeLog(async (_url, options) => {
      assert.equal(options.method, 'GET');
      return new Response(null, { status });
    }, a, [sortA]), new RegExp(String(status)));
    assert.deepEqual(a, previous);
  }
  await assert.rejects(probeLog(request, a, [{ ...redirect, after: 'file:///invalid' }]), /无效/);
  assert.equal(calls.length, 3);
});
