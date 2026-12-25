import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { test } from 'node:test';
import { addGroup, append, emptyLibrary, moveEntry, moveGroup } from '../local/bookmarks.js';
import { authorize } from '../local/google-api.mjs';
import { authorize as legacy } from './google-connection.mjs';
import { fakeGoogle } from './google-fake.mjs';

const current = () => true;
const connect = (service, options) => authorize({ ...service, current, interactive: true, ...options });
const unsafe = promise => assert.rejects(promise, { code: 'unsafe' });
const writes = service => service.calls.filter(c => c.method === 'POST');
const batches = service => writes(service).filter(c => c.url.includes(':append'));
const englishHeader = ['Batch ID', 'Parent & Checksum', 'Record ID', 'Change Details'];
const chineseHeader = ['批次标识', '前驱及校验值', '记录标识', '序号、总数及变更前后值'];

async function start(service = fakeGoogle()) {
  const api = await connect(service);
  const file = await api.create(crypto.randomUUID());
  await api.initialize(file);
  const { shared: empty } = await api.read(file);
  assert.deepEqual(empty, { revision: 0, books: {}, groups: [], deletions: [] });
  const data = structuredClone(empty);
  const group = addGroup(data, '工作');
  append(data, group, '=1+2', 'https://example.invalid/a');
  append(data, group, '资料', 'https://example.invalid/b');
  append(data, addGroup(data, '阅读'), '资料', 'https://example.invalid/b');
  return { service, api, file, empty, data, remote: service.files.find(f => f.id === file.id) };
}

test('G02 新表放在根目录的 PageLodge/Bookmarks 中，不接管用户同名目录', async () => {
  const service = fakeGoogle();
  const personal = { name: 'PageLodge', id: 'personal', parents: ['root'], shared: true };
  service.folders.push(personal);
  const { api, file } = await start(service);
  const [, root, books] = service.folders;
  assert.deepEqual(service.folders.map(folder => folder.name), ['PageLodge', 'PageLodge', 'Bookmarks']);
  assert.equal(root.appProperties.pageLodge, 'pagelodge-root-v2');
  assert.equal(books.appProperties.pageLodge, 'pagelodge-bookmarks-v2');
  assert.deepEqual(root.parents, ['root']);
  assert.deepEqual(books.parents, [root.id]);
  assert.deepEqual(file.parents, [books.id]);
  assert.equal(file.name, 'PageLodge - Chrome Extension Bookmarks');
  assert.deepEqual(await api.list(), [file]);
  assert.deepEqual(writes(service).slice(0, 3).map(call => call.body.name), ['PageLodge', 'Bookmarks', file.name]);
  assert.equal(service.calls.some(call => call.url.includes('personal')), false);
});

test('G02 已有 software 及旧版中文目录时，保留原目录并在根目录新建英文目录', async () => {
  const folder = {
    mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false, trashed: false,
    capabilities: { canAddChildren: true }
  };
  const old = [
    { ...folder, id: 'personal', name: 'software', parents: ['root'] },
    { ...folder, id: 'old-root', name: '页栈', parents: ['root'], appProperties: { pageLodge: 'pagelodge-root-v1' } },
    { ...folder, id: 'old-books', name: '书签', parents: ['old-root'], appProperties: { pageLodge: 'pagelodge-bookmarks-v1' } }
  ];
  const { service, file } = await start(fakeGoogle({ folders: structuredClone(old) }));
  assert.deepEqual(service.folders.slice(0, old.length), old);
  const created = service.folders.slice(old.length);
  assert.deepEqual(created.map(f => f.name), ['PageLodge', 'Bookmarks']);
  const [home, books] = created;
  assert.deepEqual(home.parents, ['root']);
  assert.deepEqual(books.parents, [home.id]);
  assert.deepEqual(file.parents, [books.id]);
});

test('G02 目录共享、归属异常、不可写、父目录不符或标记重复时不创建同步表', async () => {
  const { service } = await start();
  for (const damage of [
    folders => { folders[0].shared = true; },
    folders => { folders[0].parents = ['moved']; },
    folders => { folders[1].ownedByMe = false; },
    folders => { folders[1].capabilities.canAddChildren = false; },
    folders => { folders[1].mimeType = 'application/vnd.google-apps.shortcut'; },
    folders => { folders[1].parents = ['wrong']; },
    folders => { folders.push({ ...folders[0], id: 'extra' }); }
  ]) {
    const folders = structuredClone(service.folders);
    damage(folders);
    const remote = fakeGoogle({ folders });
    const api = await connect(remote);
    await assert.rejects(api.create('retry'), { code: 'folder' });
    assert.deepEqual(writes(remote), []);
  }
});

test('G03 新建正式表的 A:D 连同英文表头单行截断，固定行高，追加不改写原文', async () => {
  const { remote, service, api, file, empty, data } = await start();
  assert.deepEqual(remote.rows, [englishHeader]);
  const init = writes(service).find(call => call.url.endsWith(':batchUpdate'));
  const [, { updateCells }, , clip, height] = init.body.requests;
  assert.equal(updateCells.fields, 'userEnteredValue');
  assert.equal(updateCells.rows.length, 1);
  assert.deepEqual(clip, { repeatCell: {
    range: { sheetId: 1123, startColumnIndex: 0, endColumnIndex: 4 },
    cell: { userEnteredFormat: { wrapStrategy: 'CLIP' } },
    fields: 'userEnteredFormat.wrapStrategy'
  } });
  assert.deepEqual(height, { updateDimensionProperties: {
    range: { sheetId: 1123, dimension: 'ROWS', startIndex: 0 },
    properties: { pixelSize: 21 }, fields: 'pixelSize'
  } });
  Object.values(data.books)[0].title = '第一行\r\n第二行' + '长标题'.repeat(50);
  service.calls.length = 0;
  await api.append(file, '', 'first', empty, data);
  assert.deepEqual((await api.read(file)).shared, data);
  assert.ok(remote.rows.every(row => row.every(value => !/[\r\n]/.test(value))));
  assert.equal(writes(service).length, 1);
});

test('G03、G06 正式表沿用完整中文表头可读写，换成英文后继续读取原文件和全部批次', async () => {
  const { api, service, file, empty, data, remote } = await start();
  await api.append(file, '', 'first', empty, data);
  remote.rows[0] = [...chineseHeader];
  const before = structuredClone(remote.rows);
  service.calls.length = 0;
  const resumed = await connect(service, { interactive: false });
  assert.deepEqual(await resumed.read(file), { shared: data, head: 'first', history: ['first'] });
  const next = structuredClone(data);
  next.groups[0].name = '办公';
  const expected = { shared: next, head: 'second', history: ['first', 'second'] };
  assert.deepEqual(await resumed.append(file, 'first', 'second', data, next), expected);
  assert.deepEqual(remote.rows.slice(0, before.length), before);
  assert.equal(batches(service).length, 1);
  assert.equal(writes(service).length, 1);

  remote.rows[0] = [...englishHeader];
  const original = structuredClone(remote);
  service.calls.length = 0;
  const reopened = await connect(service, { interactive: false });
  assert.deepEqual(await reopened.list(), [file]);
  assert.deepEqual(await reopened.read(file), expected);
  assert.deepEqual(service.files, [original]);
  assert.deepEqual(writes(service), []);
});

test('G06 中英文混排、错字、错序或缺列的表头均拒绝读写，不自动修补', async () => {
  const { api, service, file, empty, data, remote } = await start();
  await api.append(file, '', 'first', empty, data);
  service.calls.length = 0;
  for (const header of [
    ...englishHeader.map((_, i) => englishHeader.with(i, chineseHeader[i])),
    ...chineseHeader.map((_, i) => chineseHeader.with(i, englishHeader[i])),
    englishHeader.with(1, 'Parent and Checksum'), chineseHeader.with(0, '批次编号'),
    englishHeader.toReversed(), chineseHeader.toReversed(),
    englishHeader.slice(0, 3), chineseHeader.slice(0, 3)
  ]) {
    remote.rows[0] = header;
    const before = structuredClone(remote);
    await unsafe(api.read(file));
    await unsafe(api.append(file, 'first', 'second', data, empty));
    assert.deepEqual(remote, before);
  }
  assert.deepEqual(writes(service), []);
});

test('G06 追加和回读之间只更换完整表头时不误报历史改动', async () => {
  const { service, file, remote, empty, data } = await start();
  remote.rows[0] = [...chineseHeader];
  const api = await connect(service, { request: async (url, options) => {
    const response = await service.request(url, options);
    if (url.includes(':append')) remote.rows[0] = [...englishHeader];
    return response;
  } });
  assert.deepEqual((await api.append(file, '', 'first', empty, data)).shared, data);
  assert.equal(batches(service).length, 1);
});

test('G01–04 新旧应用标记互不识别，伪造文件信息也不能读写旧表', async () => {
  const service = fakeGoogle();
  const old = await legacy({ ...service, current });
  const oldFile = await old.create('old');
  assert.deepEqual(service.folders, []);
  await old.initialize(oldFile);
  const oldTable = structuredClone(service.files[0]);
  const { api, file, empty, data } = await start(service);
  assert.notEqual(file.appProperties.pageLodge, oldFile.appProperties.pageLodge);
  assert.deepEqual(await api.list(), [file]);
  assert.deepEqual(await old.list(), [oldFile]);
  service.calls.length = 0;
  for (const target of [oldFile, { ...oldFile, appProperties: file.appProperties }]) {
    await unsafe(api.initialize(target));
    await unsafe(api.read(target));
    await unsafe(api.append(target, '', 'a', empty, data));
  }
  assert.deepEqual(service.files[0], oldTable);
  assert.ok(service.calls.every(c => c.method === 'GET' && !c.url.includes('sheets.googleapis.com')));
});

test('G01、G06 静默授权不能创建或初始化，核对已绑定文件后允许追加，过期会话立即停止', async () => {
  const { service, file, empty, data } = await start();
  let valid = true;
  const api = await connect(service, { interactive: false, current: () => valid });
  service.calls.length = 0;
  await unsafe(api.create('forbidden'));
  await unsafe(api.initialize(file));
  assert.deepEqual(service.calls, []);
  const result = await api.append(file, '', 'first', empty, data);
  assert.deepEqual(result, { shared: data, head: 'first', history: ['first'] });
  valid = false;
  await assert.rejects(api.read(file), { code: 'changed' });
  assert.equal(writes(service).length, 1);
});

test('G05–06 批量新增、改名、排序、跨分类移动和删除按差量追加，不传本机字段', async () => {
  const { api, service, file, empty, data } = await start();
  const extra = structuredClone(data);
  extra.deviceOrders = { secret: ['隐私'] };
  extra.books[Object.keys(data.books)[0]].clicks = 1234;
  const first = await api.append(file, '', 'a', empty, extra);
  assert.deepEqual(first.shared, data);
  const [post] = batches(service);
  assert.match(post.url, /valueInputOption=RAW/);
  assert.doesNotMatch(JSON.stringify(post.body), /deviceOrders|隐私|clicks|deletions/);
  assert.ok(post.body.values.every(row => row.length === 4 && row[3].startsWith('[')));
  assert.ok(post.body.values.some(row => row[3].includes('=1+2')));
  const before = structuredClone(data);
  before.books = Object.fromEntries(Object.entries(data.books).reverse());
  const renamed = structuredClone(data);
  renamed.books[data.groups[0].items[1].bookId].title = '资料更名';
  const second = await api.append(file, 'a', 'b', before, renamed);
  assert.equal(batches(service)[1].body.values.length, 1);
  assert.deepEqual(second.shared, renamed);
  const changed = structuredClone(renamed);
  const [work, reading] = changed.groups;
  reading.name = '研读';
  moveGroup(changed, reading.id, work.id, false);
  moveEntry(changed, work.items[0].id, reading.id, reading.items[0].id, false);
  assert.deepEqual((await api.append(file, 'b', 'c', renamed, changed)).shared, changed);
  const cleared = await api.append(file, 'c', 'd', changed, empty);
  assert.deepEqual(cleared, { shared: empty, head: 'd', history: ['a', 'b', 'c', 'd'] });
  assert.deepEqual(await api.read(file), cleared);
  assert.ok(service.calls.filter(c => c.url.includes('/values/') && c.method === 'GET')
    .every(c => c.url.includes('valueRenderOption=FORMULA')));
});

test('G06、V03 丢失回执后只核对同批，重复物理行不重复生效，同标识不同内容被拒绝', async () => {
  const { service, file, empty, data, remote } = await start();
  const broken = await connect(service, { request: async (url, options) => {
    const response = await service.request(url, options);
    if (url.includes(':append')) throw new Error('回执丢失');
    return response;
  } });
  await assert.rejects(broken.append(file, '', 'a', empty, data), { code: 'network' });
  const recovered = await connect(service, { interactive: false });
  const expected = { shared: data, head: 'a', history: ['a'] };
  assert.deepEqual(await recovered.append(file, '', 'a', empty, data), expected);
  remote.rows.push(...structuredClone(remote.rows.slice(1)));
  assert.deepEqual(await recovered.read(file), expected);
  const different = structuredClone(data);
  different.groups[0].name = '其他';
  await unsafe(recovered.append(file, '', 'a', empty, different));
  assert.equal(batches(service).length, 1);
});

test('并发追加只应用前驱吻合的批次，重试过期前驱不再发送', async () => {
  const { service, file, api, empty, data } = await start();
  const other = structuredClone(data);
  other.groups[0].name = '另一端';
  const competing = await connect(service, { request: async (url, options) => {
    if (url.includes(':append')) await api.append(file, '', 'first', empty, data);
    return service.request(url, options);
  } });
  const result = await competing.append(file, '', 'second', empty, other);
  assert.deepEqual(result, { shared: data, head: 'first', history: ['first'] });
  assert.deepEqual(await api.append(file, '', 'second', empty, other), result);
  assert.deepEqual(await api.append(file, '', 'third', empty, other), result);
  assert.equal(batches(service).length, 2);
  const updated = await api.append(file, 'first', 'fresh', data, other);
  assert.deepEqual(updated, { shared: other, head: 'fresh', history: ['first', 'fresh'] });
});

test('G06、V06 头部损坏、缺行、乱序、原值误改、公式、共享权限变动均停止写入', async () => {
  const { api, service, remote, file, empty, data } = await start();
  await api.append(file, '', 'a', empty, data);
  const updated = structuredClone(data);
  updated.groups[0].name = '新名称';
  await api.append(file, 'a', 'b', data, updated);
  const initial = structuredClone(remote);
  for (const damage of [
    f => { f.rows[0].pop(); },
    f => { f.rows.splice(1, 1); },
    f => { f.rows.splice(1, f.rows.length - 2); },
    f => { [f.rows[1], f.rows[2]] = [f.rows[2], f.rows[1]]; },
    f => { f.rows[1][3] = f.rows[1][3].replace('工作', '故障'); },
    f => { f.rows[1][3] = '=1+2'; },
    f => { f.shared = true; },
    f => { f.sheets[0].protectedRanges = []; }
  ]) {
    Object.assign(remote, structuredClone(initial));
    damage(remote);
    await unsafe(api.read(file));
    await unsafe(api.append(file, 'b', 'next', updated, empty));
    assert.equal(batches(service).length, 2);
  }
});

test('空批、起点内容不符、无效引用、超长变更均不追加', async () => {
  const { api, file, service, empty, data } = await start();
  assert.deepEqual(await api.append(file, '', 'noop', empty, empty), { shared: empty, head: '', history: [] });
  await unsafe(api.append(file, '', 'a', data, empty));
  const invalid = structuredClone(data);
  invalid.groups[0].items[0].bookId = '缺失';
  await unsafe(api.append(file, '', 'b', empty, invalid));
  const huge = structuredClone(data);
  huge.groups[0].name = '长'.repeat(50000);
  await unsafe(api.append(file, '', 'c', empty, huge));
  await unsafe(api.append(file, '', 'd', empty, { ...data, includedGroups: [data.groups[0].id] }));
  await unsafe(api.append(file, '', 'e', empty, { ...data, google: { active: true } }));
  const many = emptyLibrary();
  for (let i = 0; i < 20; i++) addGroup(many, i + '长'.repeat(40000));
  await unsafe(api.append(file, '', 'f', empty, many));
  assert.deepEqual(batches(service), []);
});

test('E12 旧版历史原样重放，仅为有备注或主动清空的书签追加第四项，拒绝缺字段回退', async () => {
  const { api, file, service, remote, empty, data } = await start();
  const id = data.groups[0].items[1].bookId;
  await api.append(file, '', 'old', empty, data);
  const history = structuredClone(remote.rows);
  assert.equal(JSON.parse(history.find(row => row[2] === id)[3])[3].length, 3);
  const after = structuredClone(data);
  const note = '=1+2\n<纯文本>\n日本語' + '🌱'.repeat(86);
  assert.equal(Array.from(note).length, 100);
  after.books[id].note = note;
  const updated = await api.append(file, 'old', 'note', data, after);
  assert.deepEqual(updated.shared, after);
  assert.deepEqual(remote.rows.slice(0, history.length), history);
  assert.equal(remote.rows.length, history.length + 1);
  assert.equal(JSON.parse(remote.rows.at(-1)[3])[3][3], note);
  for (const bad of [null, {}, note + '🌱', undefined]) {
    const damaged = structuredClone(after);
    if (bad === undefined) delete damaged.books[id].note;
    else damaged.books[id].note = bad;
    await unsafe(api.append(file, 'note', 'bad', after, damaged));
  }
  assert.equal(batches(service).length, 2);
  const cleared = structuredClone(after);
  cleared.books[id].note = '';
  await api.append(file, 'note', 'clear', after, cleared);
  assert.equal(JSON.parse(remote.rows.at(-1)[3])[3][3], '');
  assert.deepEqual((await api.read(file)).shared, cleared);
  assert.equal((await api.append(file, 'clear', 'remove', cleared, empty)).head, 'remove');
});

test('G05、G06 三类记录按标识保留扩展字段，旧书签和备注原样重放，重试不重复追加', async () => {
  const { api, file, service, remote, empty, data } = await start();
  const [group] = data.groups;
  const [entry, other] = group.items;
  const plain = data.books[entry.bookId], noted = data.books[other.bookId];
  noted.note = '原备注';
  await api.append(file, '', 'old', empty, data);
  const history = structuredClone(remote.rows);
  const extensions = {
    [group.id]: { 'test.label': '甲\n乙' }, [entry.id]: { visible: false },
    [plain.id]: { count: 0, value: null }, [noted.id]: { score: 1.5 }
  };
  const extended = { ...data, extensions };
  const result = await api.append(file, 'old', 'fields', data, extended);
  assert.deepEqual(result.shared, extended);
  assert.deepEqual(remote.rows.slice(0, history.length), history);
  const changes = Object.fromEntries(remote.rows.slice(history.length).map(row => [row[2], JSON.parse(row[3]).slice(2)]));
  const book = ['book', plain.title, plain.url], note = ['book', noted.title, noted.url, noted.note];
  const category = ['group', group.name, ''], item = ['entry', group.id, plain.id, ''];
  assert.deepEqual(changes, {
    [group.id]: [category, [...category, extensions[group.id]]],
    [entry.id]: [item, [...item, extensions[entry.id]]],
    [plain.id]: [book, [...book, null, extensions[plain.id]]],
    [noted.id]: [note, [...note, extensions[noted.id]]]
  });
  const edited = structuredClone(result.shared);
  edited.books[noted.id].note = '';
  edited.books[plain.id].title = '新名称';
  edited.extensions[plain.id].count = 1;
  const edit = await api.append(file, 'fields', 'edit', extended, edited);
  assert.deepEqual(edit.shared, edited);
  assert.deepEqual(await api.read(file), edit);
  assert.deepEqual(await api.append(file, 'fields', 'edit', extended, edited), edit);
  edited.extensions[plain.id].count = 2;
  await unsafe(api.append(file, 'fields', 'edit', extended, edited));
  assert.equal(batches(service).length, 3);
});

test('G06 拒绝无主字段、非法键值、漏传既有字段和误清备注，允许整条删除', async () => {
  const { api, file, service, empty, data } = await start();
  const id = data.groups[0].items[0].bookId;
  data.books[id].note = '保留';
  for (const fields of [null, {}, [], { constructor: true }, { ['__proto__']: 1 }, { '字段': '甲' },
    { ['a'.repeat(65)]: 1 }, { key: [] }, { key: {} }, { key: undefined }, { key: Infinity },
    { key: Number.MAX_SAFE_INTEGER + 1 }, { key: '长'.repeat(4096) }]) {
    await unsafe(api.append(file, '', 'bad', empty, { ...data, extensions: { [id]: fields } }));
  }
  await unsafe(api.append(file, '', 'bad', empty, { ...data, extensions: { [crypto.randomUUID()]: { key: 1 } } }));
  const extended = { ...data, extensions: { [id]: { a: true, b: null } } };
  await api.append(file, '', 'fields', empty, extended);
  const missing = structuredClone(extended);
  delete missing.books[id].note;
  for (const after of [data, missing, { ...data, extensions: { [id]: { a: true } } }]) {
    await unsafe(api.append(file, 'fields', 'bad', extended, after));
  }
  assert.equal(batches(service).length, 1);
  assert.deepEqual((await api.append(file, 'fields', 'remove', extended, empty)).shared, empty);
  const removed = new Map();
  assert.deepEqual((await api.read(file, removed)).shared, empty);
  assert.deepEqual(removed, new Map([[id, { kind: 'book', fields: extended.extensions[id] }]]));
});

test('G06、S08 仅完整的新记录类型提示升级，损坏历史、非法扩展和丢键仍按异常处理', async () => {
  const { api, file, service, remote, empty, data } = await start();
  const { id, name } = data.groups[0];
  data.extensions = { [id]: { a: 1, b: 2 } };
  await api.append(file, '', 'base', empty, data);
  const previous = remote.rows.at(-1)[1].split(':')[1];
  const from = ['group', name, '', data.extensions[id]];
  // 模拟其他客户端按日志协议追加单行，单独验证摘要通过后的内容检查。
  for (const [key, before, after, code = 'unsafe'] of [
    [crypto.randomUUID(), null, ['future', '新版记录'], 'upgrade'],
    [crypto.randomUUID(), null, [null, '类型不合法']],
    [id, from, ['group', name, '', { a: 1 }]],
    [id, from, ['group', name, '', { a: 1, b: [] }]],
    [id, null, ['future', '前值不符']]
  ]) {
    const payload = JSON.stringify([file.id, previous, 'base', 'next', [[key, before, after]]]);
    remote.rows.push(['next', 'base:' + hash('sha256', payload), key, JSON.stringify([1, 1, before, after])]);
    await assert.rejects(api.read(file), { code });
    await assert.rejects(api.append(file, 'base', 'edit', data, empty), { code });
    remote.rows.at(-1)[3] = JSON.stringify([1, 1, before, ['future', '摘要不符']]);
    await unsafe(api.read(file));
    remote.rows.pop();
  }
  assert.equal(batches(service).length, 1);
});

test('V03 写入回执不符或回读缺失时不报成功，也不再次发送', async () => {
  for (const rejected of ['receipt', 'missing']) {
    const { service, remote, file, empty, data } = await start();
    const api = await connect(service, { request: async (url, options) => {
      const response = await service.request(url, options);
      if (url.includes(':append')) {
        if (rejected === 'receipt') return Response.json({ spreadsheetId: '其他文件' });
        remote.rows.length = 1;
      }
      return response;
    } });
    await unsafe(api.append(file, '', 'first', empty, data));
    assert.equal(batches(service).length, 1);
  }
});

test('状态过期时的请求拦截保留 changed，传输异常转换成 network', async () => {
  const service = fakeGoogle();
  for (const code of ['changed', 'network']) {
    const api = await connect(service, { request(url, options) {
      if (options.method === 'POST') throw Object.assign(new Error('内部错误'), { code });
      return service.request(url, options);
    } });
    await assert.rejects(api.create('create'), { code });
  }
  assert.deepEqual(writes(service), []);
});

test('G02 仅建表收到明确拒绝允许撤销意图，服务端故障或结果不明仍须查找', async () => {
  for (const status of [400, 403, 404, 413, 429, 500, 503]) {
    const service = fakeGoogle();
    const api = await connect(service, { request(url, options) {
      if (options.method === 'POST' && JSON.parse(options.body).mimeType === 'application/vnd.google-apps.spreadsheet') {
        return new Response(null, { status });
      }
      return service.request(url, options);
    } });
    await assert.rejects(api.create('test'), {
      code: status < 429 ? 'unsafe' : 'network',
      reason: status < 500 ? 'rejected' : undefined
    });
  }
});

test('多次追加后删除旧批次或破坏更新值，已有前驱和摘要能识别异常', async () => {
  const { api, file, empty, remote, data } = await start();
  await api.append(file, '', 'a', empty, data);
  const before = structuredClone(data);
  for (const key of ['b', 'c']) {
    const after = structuredClone(before);
    after.groups[1].name = '修改' + key;
    await api.append(file, key === 'b' ? 'a' : 'b', key, before, after);
    Object.assign(before, after);
  }
  const saved = structuredClone(remote.rows);
  remote.rows.splice(-2, 1);
  await unsafe(api.read(file));
  remote.rows = saved;
  remote.rows.at(-1)[3] = remote.rows.at(-1)[3].replace('修改c', '误改');
  await unsafe(api.read(file));
});
