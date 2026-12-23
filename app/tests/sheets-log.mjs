// Google 表格追加试验。每端独立保留一份核对依据，只使用调用方提供的模拟请求。
// 假设各端读到相同的追加顺序。这里验证传输，不处理冲突决策或确认本地任务已完成。
import { isDeepStrictEqual } from 'node:util';

const header = ['操作标识', '对象标识', '字段', '变更前后值'];
const identifier = value => typeof value === 'string' && /^[\p{L}\p{N}_-]+$/u.test(value);

function valid(field, value) {
  if (field === 'order') {
    return Array.isArray(value) && value.every(identifier) && new Set(value).size === value.length;
  }
  if (typeof value !== 'string' || !value.trim()) return false;
  if (field === 'title') return true;
  return field === 'url' && ['https:', 'http:'].includes(URL.parse(value)?.protocol);
}

function encode({ id, key, field, before, after }) {
  if (!identifier(id) || !identifier(key) || !valid(field, before) || !valid(field, after)) {
    throw new Error('操作内容无效');
  }
  // 仅选取试验需要的共享字段。字符串封装在数组里，公式样式的标题也按纯文本处理。
  return [id, key, field, JSON.stringify([before, after])];
}

function decode(row) {
  if (!Array.isArray(row) || row.length !== header.length) throw new Error('操作行不完整');
  const [id, key, field, text] = row;
  const [before, after] = JSON.parse(text);
  const operation = { id, key, field, before, after };
  if (!isDeepStrictEqual(encode(operation), row)) throw new Error('操作格式异常');
  return operation;
}

// 同一份本地状态串行调用。普通失败保留原操作供下次核对，异常暂停时仅允许主动复查。
export async function probeLog(request, state, pending = [], recheck = false) {
  const { spreadsheetId } = state;
  if (state.paused && !recheck) throw new Error('同步已暂停');
  if (typeof spreadsheetId !== 'string' || !/^[\w-]+$/.test(spreadsheetId)) throw new Error('表格标识无效');
  if (recheck && pending.length) throw new Error('重新检查只允许读取');
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Operations!A%3AD`;
  const batch = pending.map(encode);

  function pause(reason) {
    state.paused = true;
    throw new Error(reason);
  }

  async function send(suffix, options) {
    const response = await request(endpoint + suffix, options);
    if (!response.ok) throw new Error(`表格请求失败（${response.status}）`);
    return response.json();
  }

  async function read() {
    const known = state.awaiting?.prefix ?? state.known;
    const result = await send('?majorDimension=ROWS&valueRenderOption=FORMULA', { method: 'GET' });
    const rows = result?.values;
    if (result?.majorDimension !== 'ROWS' || !/^Operations!A1:D\d+$/.test(result.range)
        || !Array.isArray(rows) || !isDeepStrictEqual(rows[0], header)) pause('工作表或表头异常');
    if (!isDeepStrictEqual(rows.slice(0, known.length), known)) pause('已核对的操作缺失、变动或移位');
    const seen = new Map();
    for (const row of rows.slice(1)) {
      try {
        decode(row);
      } catch {
        pause('无法识别操作内容');
      }
      const id = row[0];
      if (seen.has(id) && !isDeepStrictEqual(seen.get(id), row)) pause('相同操作标识对应不同内容');
      if (!seen.has(id)) seen.set(id, row);
    }
    // 写后读取可能断网或发现异常。下一次核对（含用户主动复查）仍须找到已回执的那批操作。
    for (const row of state.awaiting?.appended ?? []) {
      if (!isDeepStrictEqual(seen.get(row[0]), row)) pause('未能核实已追加的操作');
    }
    return { rows, seen };
  }

  let { rows, seen } = await read();
  const missing = new Map();
  for (const row of batch) {
    const id = row[0];
    const previous = seen.get(id) ?? missing.get(id);
    if (previous && !isDeepStrictEqual(previous, row)) pause('待发送操作标识冲突');
    if (!previous) missing.set(id, row);
  }
  if (missing.size) {
    const appended = [...missing.values()];
    const receipt = await send(':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ majorDimension: 'ROWS', values: appended }),
    });
    state.awaiting = { prefix: rows, appended };
    if (receipt?.spreadsheetId !== spreadsheetId || receipt.updates?.spreadsheetId !== spreadsheetId
        || receipt.updates.updatedRows !== missing.size
        || receipt.updates.updatedColumns !== header.length) pause('追加回执异常');
    // 另一端可能在两次读取之间追加。用标识和内容查找本批操作，不能只看行数或响应时间。
    ({ rows, seen } = await read());
  }
  delete state.awaiting;
  state.known = rows;
  state.paused = false;
  return [...seen.values()].map(decode);
}
