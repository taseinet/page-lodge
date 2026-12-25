// 真实同步与旧联调使用不同的文件标记和表头。所有变更仅追加，不改写已存在的行。
import { checkLibrary } from './bookmarks.js';
import { appendSuffix, fail, logEndpoint, openGoogle, readSuffix } from './google-transport.mjs';

const header = ['Batch ID', 'Parent & Checksum', 'Record ID', 'Change Details'];
const legacyHeader = ['批次标识', '前驱及校验值', '记录标识', '序号、总数及变更前后值'];
const encoder = new TextEncoder();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const batchId = id => typeof id === 'string' && /^[a-zA-Z0-9][\w-]{0,127}$/.test(id);
const recordId = id => typeof id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id);
function requireSafe(ok) {
  if (!ok) fail('unsafe');
}

// 只取共享字段。前一项标识表示同级顺序，拖动一条不需要传整组，书签字典的键顺序无关。
function records(data) {
  // 调用方必须先按范围生成共享副本，不能把带有绑定信息或分类白名单的本机库当成共享库。
  requireSafe(data && data.google === undefined && data.simulation === undefined && data.includedGroups === undefined);
  try {
    checkLibrary(data);
  } catch {
    fail('unsafe');
  }
  const result = new Map();
  let previousGroup = '';
  for (const group of data.groups) {
    result.set(group.id, ['group', group.name, previousGroup]);
    previousGroup = group.id;
    let previousItem = '';
    for (const entry of group.items) {
      const book = data.books[entry.bookId];
      // 没有备注的旧记录保持三项，避免改变历史校验值。第四项可以是主动清空的空串。
      const value = ['book', book.title, book.url];
      if (book.note !== undefined) value.push(book.note);
      result.set(book.id, value);
      result.set(entry.id, ['entry', group.id, book.id, previousItem]);
      previousItem = entry.id;
    }
  }
  return result;
}

// 已经携带备注的记录不能退回三项。整条删除仍然使用 null。
function checkNoteTransition(from, to) {
  if (from?.[0] === 'book' && from.length === 4 && to?.[0] === 'book') requireSafe(to.length === 4);
}

function changesBetween(before, after) {
  const changes = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(key) ?? null, to = after.get(key) ?? null;
    if (!equal(from, to)) {
      checkNoteTransition(from, to);
      changes.push([key, from, to]);
    }
  }
  return changes;
}

// 同一位置不能有多个后继，断链、循环、孤立入口都不能被静默丢弃。
function ordered(pairs) {
  const next = new Map(pairs);
  const result = [];
  let previous = '';
  for (let i = 0; i < pairs.length; i++) {
    const item = next.get(previous);
    requireSafe(item);
    result.push(item);
    next.delete(previous);
    previous = item.id;
  }
  return result;
}

function library(rows) {
  const categories = [], entries = new Map(), books = {};
  for (const [id, [kind, a, b, extra]] of rows) {
    if (kind === 'book') {
      books[id] = { id, title: a, url: b };
      if (extra !== undefined) books[id].note = extra;
    } else if (kind === 'group') categories.push([b, { id, name: a, items: [] }]);
    else {
      if (!entries.has(a)) entries.set(a, []);
      entries.get(a).push([extra, { id, bookId: b }]);
    }
  }
  const groups = ordered(categories);
  for (const group of groups) {
    group.items = ordered(entries.get(group.id) ?? []);
    entries.delete(group.id);
  }
  requireSafe(!entries.size);
  const shared = { revision: 0, books, groups, deletions: [] };
  // 重新编码同时检查网址、引用、重复项和未知字段，拒绝非规范记录。
  requireSafe(!changesBetween(records(shared), rows).length);
  return shared;
}

// 摘要用于识别误改、缺行及乱序。整个尾批缺失还须调用方核对上次保留的生效历史。
async function checksum(fileId, predecessor, parent, id, changes) {
  const payload = JSON.stringify([fileId, predecessor, parent, id, changes]);
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(payload));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function payload(text) {
  requireSafe(typeof text === 'string' && text.length <= 45000);
  try {
    const values = JSON.parse(text);
    requireSafe(Array.isArray(values) && values.length === 4 && JSON.stringify(values) === text);
    return values;
  } catch {
    fail('unsafe');
  }
}

async function replay(fileId, rows) {
  const applied = new Map([['', '']]), seen = new Map(), values = new Map();
  const result = { shared: library(values), head: '', history: [] };
  for (let index = 1; index < rows.length;) {
    const first = rows[index];
    requireSafe(Array.isArray(first) && batchId(first[0]) && typeof first[1] === 'string');
    const [id, signature] = first;
    const parent = signature.split(':')[0];
    requireSafe(applied.has(parent) && parent !== id);
    const [, count] = payload(first[3]);
    requireSafe(Number.isSafeInteger(count) && count > 0 && count <= rows.length - index);
    const changes = [], keys = new Set();
    for (let n = 0; n < count; n++) {
      const row = rows[index++];
      requireSafe(Array.isArray(row) && row.length === 4 && row[0] === id && row[1] === signature &&
        recordId(row[2]) && !keys.has(row[2]));
      const [position, total, from, to] = payload(row[3]);
      requireSafe(position === n + 1 && total === count && !equal(from, to) &&
        (from === null || Array.isArray(from)) && (to === null || Array.isArray(to)));
      keys.add(row[2]);
      changes.push([row[2], from, to]);
    }
    const hash = await checksum(fileId, applied.get(parent), parent, id, changes);
    requireSafe(signature === parent + ':' + hash);
    if (seen.has(id)) {
      requireSafe(seen.get(id) === signature);
      continue;
    }
    seen.set(id, signature);
    // 两台设备可能在读完同一个前驱后同时追加。先到的生效，另一端保留修改，按最新版本重算。
    if (parent !== result.head) continue;
    for (const [key, from, to] of changes) {
      requireSafe(equal(values.get(key) ?? null, from));
      checkNoteTransition(from, to);
      if (to === null) values.delete(key);
      else values.set(key, to);
    }
    result.shared = library(values);
    result.head = id;
    result.history.push(id);
    applied.set(id, hash);
  }
  return { result, rows, seen, applied, values };
}

export async function authorize({ identity, request, current, interactive = false }) {
  const { openLog, ...api } = await openGoogle({ identity, request, current, interactive }, {
    marker: 'pagelodge-sync-v1', header, singleLine: true, silentAppend: true,
    folders: [
      { name: 'PageLodge', marker: 'pagelodge-root-v2' },
      { name: 'Bookmarks', marker: 'pagelodge-bookmarks-v2' }
    ]
  });

  async function inspect(file) {
    const send = await openLog(file);
    const data = await send(logEndpoint(file.id) + readSuffix, { method: 'GET' });
    requireSafe(data?.majorDimension === 'ROWS' && /^Operations!A1:D[1-9]\d*$/.test(data.range) &&
      Array.isArray(data.values) && (equal(data.values[0], header) || equal(data.values[0], legacyHeader)));
    const state = await replay(file.id, data.values);
    if (!current()) fail('changed');
    return { ...state, send };
  }

  async function append(file, parent, id, before, after) {
    requireSafe((parent === '' || batchId(parent)) && batchId(id) && id !== parent);
    const base = records(before);
    const changes = changesBetween(base, records(after));
    const prior = await inspect(file);
    if (prior.seen.has(id)) {
      requireSafe(prior.applied.has(parent) && prior.seen.get(id) === parent + ':' +
        await checksum(file.id, prior.applied.get(parent), parent, id, changes));
      return prior.result;
    }
    if (prior.result.head !== parent) return prior.result;
    requireSafe(!changesBetween(base, prior.values).length);
    if (!changes.length) return prior.result;
    const signature = parent + ':' + await checksum(file.id, prior.applied.get(parent), parent, id, changes);
    const values = changes.map(([key, from, to], index) => {
      const text = JSON.stringify([index + 1, changes.length, from, to]);
      requireSafe(text.length <= 45000);
      return [id, signature, key, text];
    });
    const body = JSON.stringify({ majorDimension: 'ROWS', values });
    // 整批一次提交，超出本地安全上限时保留待处理内容，不能把一批拆成半份写入。
    requireSafe(encoder.encode(body).length <= 2000000);
    const receipt = await prior.send(logEndpoint(file.id) + appendSuffix, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body
    });
    requireSafe(receipt?.spreadsheetId === file.id && receipt.updates?.spreadsheetId === file.id &&
      receipt.updates.updatedRows === values.length && receipt.updates.updatedColumns === header.length);
    const verified = await inspect(file);
    // 两次读取已各自核对完整表头。切换表头语言不改变第 2 行开始的历史记录。
    requireSafe(equal(verified.rows.slice(1, prior.rows.length), prior.rows.slice(1)) && verified.seen.get(id) === signature);
    return verified.result;
  }

  return { ...api, read: async file => (await inspect(file)).result, append };
}
