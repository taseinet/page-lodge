import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addGroup, append, checkLibrary, deleteBook, emptyLibrary, moveEntry, refreshOrders, removeGroup, restoreBook } from '../local/bookmarks.js';
import { authorize } from '../local/google-api.mjs';
import { createEngine } from '../local/google-engine.js';
import { fakeGoogle } from './google-fake.mjs';

const book = data => data.books[data.groups[0].items[0].bookId];
const add = (data, title) => append(data, data.groups[0], title, 'https://example.invalid/' + title);
const appends = google => google.calls.filter(call => call.url.includes(':append'));

function checkNewTable(google) {
  assert.deepEqual(google.folders.map(folder => folder.name), ['PageLodge', 'Bookmarks']);
  const [home, bookmarks] = google.folders;
  assert.deepEqual(home.parents, ['root']);
  assert.deepEqual(bookmarks.parents, [home.id]);
  assert.equal(google.files.length, 1);
  assert.deepEqual(google.files[0].parents, [bookmarks.id]);
}

function sample() {
  const local = emptyLibrary();
  addGroup(local, '工作');
  add(local, 'a');
  addGroup(local, '归档');
  return local;
}

// 每台设备一份隔离的内存数据。只模拟本轮使用的存取接口，不能据此证明浏览器事务行为。
function device(google, initial = emptyLibrary()) {
  const data = new Map([['local', structuredClone(initial)]]);
  const store = {
    async get(key) { return structuredClone(data.get(key)); },
    async put(value, key) { data.set(key, structuredClone(value)); },
    async delete(key) { data.delete(key); }
  };
  const db = {
    get: (_, key) => store.get(key),
    put: (_, value, key) => store.put(value, key),
    delete: (_, key) => store.delete(key),
    transaction(name) {
      assert.equal(name, 'libraries');
      return { store, done: Promise.resolve() };
    }
  };
  const tab = crypto.randomUUID();
  const dev = {
    request: google.request,
    read: () => structuredClone(data.get('local')),
    edit(change) {
      const local = dev.read();
      change(local);
      refreshOrders(local);
      checkLibrary(local);
      local.revision++;
      if (local.google?.active) local.google.pending = true;
      data.set('local', local);
    },
    restart(version) {
      dev.engine = createEngine({
        db, version, identity: google.identity, request: (url, options) => dev.request(url, options),
        notify(revision) { assert.equal(revision, data.get('local').revision); }
      });
    },
    preview: () => dev.engine.preview(tab),
    confirm: (preview, options = {}) => dev.engine.confirm({
      revision: dev.read().revision, ticket: preview.ticket, independentOrder: false, ...options
    }, tab),
    sync: () => dev.engine.run(true),
    async connect(options) {
      await dev.confirm(await dev.preview(), options);
      await dev.sync();
      assert.equal(dev.read().google.pending, false);
      assert.equal(dev.read().google.issue || '', '');
    }
  };
  dev.restart();
  return dev;
}

// 直接用同步接口模拟能编辑新字段的另一版本。普通设备只认识原有功能。
async function futureClient(google) {
  const api = await authorize({ ...google, current: () => true, interactive: true });
  const [file] = await api.list();
  return {
    async read() { return (await api.read(file)).shared; },
    async edit(change) {
      const { shared, head } = await api.read(file);
      const next = structuredClone(shared);
      change(next);
      await api.append(file, head, crypto.randomUUID(), shared, next);
    }
  };
}

test('跨版本首次合并、离线编辑、入口移动和丢回执重试，沿用原表最新字段且不上传本机属性', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  await a.connect();
  const other = await futureClient(google);
  const [group] = a.read().groups, [entry] = group.items;
  const fields = {
    [group.id]: { label: '工作分类' }, [entry.id]: { number: 0 },
    [entry.bookId]: { text: '旧值', cleared: '先前值' }
  };
  await other.edit(data => { data.extensions = fields; book(data).note = '备注'; });
  const local = sample();
  local.extensions = { [entry.bookId]: { text: '本机私有' } };
  const b = device(google, local);
  const before = appends(google).length;
  await b.connect();
  assert.equal(appends(google).length, before);
  assert.equal(book(b.read()).note, '备注');
  assert.equal(book(b.read()).text, undefined);
  b.edit(data => {
    book(data).title = '离线名称';
    book(data).url = 'https://example.invalid/changed';
    book(data).clicks = '本机私有';
    data.groups[0].name = '改名';
    moveEntry(data, entry.id, data.groups[1].id);
    add(data, 'other');
  });
  await other.edit(data => {
    data.extensions[entry.bookId] = { text: '最新值', cleared: null };
    data.extensions[entry.id].number = 2;
    book(data).note = '新版备注';
  });
  const latest = (await other.read()).extensions;
  b.request = async (url, options) => {
    const response = await google.request(url, options);
    if (url.includes(':append')) throw new Error('写入后断网');
    return response;
  };
  await b.sync();
  assert.equal(b.read().google.issue, 'network');
  b.restart();
  b.request = google.request;
  await b.sync();
  await a.sync();
  assert.equal(b.read().google.pending, false);
  assert.equal(appends(google).length, before + 2);
  const shared = await other.read();
  assert.deepEqual(shared.extensions, latest);
  assert.deepEqual(shared.books[entry.bookId], {
    id: entry.bookId, title: '离线名称', url: 'https://example.invalid/changed', note: '新版备注'
  });
  assert.deepEqual(a.read().books, shared.books);
  assert.deepEqual(shared.groups[1].items, [entry]);
  assert.equal(shared.groups[0].name, '改名');
  assert.doesNotMatch(JSON.stringify(google.calls), /本机私有/);
});

test('跨版本暂停分类后删除书签，远端只改扩展也要选择，恢复同一标识才带回字段', async () => {
  const google = fakeGoogle(), dev = device(google, sample());
  await dev.connect();
  const other = await futureClient(google);
  const { id, bookId } = dev.read().groups[0].items[0];
  const remove = data => { deleteBook(data, bookId); data.deletions = []; };
  dev.edit(data => { data.includedGroups = [data.groups[1].id]; });
  await dev.sync();
  dev.edit(remove);
  const fields = { [bookId]: { value: '新版内容' }, [id]: { hint: true } };
  await other.edit(data => { data.extensions = fields; });
  await dev.sync();
  assert.equal(dev.read().google.issue, '');
  assert.ok(dev.read().syncBases);
  dev.restart();
  dev.edit(data => { delete data.includedGroups; });
  await dev.sync();
  assert.deepEqual(dev.read().google.review.conflicts.map(c => c.kind), ['delete']);
  await dev.engine.resolve(answer(dev, 'remote'));
  assert.deepEqual((await other.read()).extensions, fields);
  assert.equal(book(dev.read()).id, bookId);
  dev.edit(remove);
  await dev.sync();
  assert.equal((await other.read()).extensions, undefined);
  dev.restart();
  dev.edit(data => assert.equal(restoreBook(data, data.trash[0].id, { fromTrash: true }), undefined));
  await dev.sync();
  assert.deepEqual((await other.read()).extensions, fields);
  dev.edit(remove);
  await dev.sync();
  dev.edit(data => add(data, 'a'));
  await dev.sync();
  assert.notEqual(book(await other.read()).id, bookId);
  assert.equal((await other.read()).extensions, undefined);
});

test('跨版本遇到更高的必需格式保留原表和待同步修改，同版不反复重试，升级后复查一次', async () => {
  const google = fakeGoogle(), dev = device(google, sample());
  await dev.connect();
  dev.restart('26.12.25.1');
  dev.edit(data => { book(data).title = '本机待上传'; });
  google.files[0].appProperties.version = '2';
  const before = structuredClone(google.files);
  await dev.sync();
  assert.equal(dev.read().google.issue, 'upgrade');
  assert.equal(dev.read().google.pending, true);
  assert.equal(book(dev.read()).title, '本机待上传');
  await assert.rejects(device(google).preview(), { code: 'upgrade' });
  const calls = google.calls.length;
  await dev.engine.run(false, true);
  assert.equal(google.calls.length, calls);
  dev.restart('26.12.25.2');
  await dev.engine.run();
  assert.equal(dev.read().google.issueVersion, '26.12.25.2');
  assert.ok(google.calls.length > calls);
  assert.deepEqual(google.files, before);
  google.files[0].appProperties.version = '1';
  await dev.sync();
  assert.equal(dev.read().google.issueVersion, undefined);
  assert.equal(book(await (await futureClient(google)).read()).title, '本机待上传');
});

test('拒绝授权、取消预览、更换预览或本机版本变化时不建目录、不建表也不发送书签', async () => {
  const google = fakeGoogle();
  const dev = device(google, sample());
  const getToken = google.identity.getAuthToken;
  google.identity.getAuthToken = async () => { throw new Error('User did not approve access.'); };
  await assert.rejects(dev.preview(), { code: 'authorization' });
  google.identity.getAuthToken = getToken;
  const cancelled = await dev.preview();
  dev.restart();
  await dev.sync();
  assert.equal(dev.read().google, undefined);
  const next = await dev.preview();
  await assert.rejects(dev.confirm(cancelled), { code: 'changed' });
  dev.edit(local => add(local, 'b'));
  await assert.rejects(dev.confirm(next), { code: 'changed' });
  assert.equal(google.folders.length, 0);
  assert.equal(google.files.length, 0);
  assert.ok(google.calls.every(call => call.method === 'GET'));
  assert.equal(dev.read().groups[0].items.length, 2);
});

test('E12 首次合并按同网址比较备注。无冲突自动合并，选择前不改动双方，始终保留云端名称', async () => {
  for (const [localNote, remoteNote, choice] of [
    [undefined, undefined], ['', undefined], ['本机', undefined], ['', '云端'], ['同值', '同值'],
    ['本机\n备注', '云端', 'local'], ['本机', '云端\n备注', 'remote']
  ]) {
    const google = fakeGoogle(), local = sample(), remote = sample();
    if (localNote !== undefined) book(local).note = localNote;
    if (remoteNote !== undefined) book(remote).note = remoteNote;
    book(remote).title = '云端名称';
    append(local, local.groups[1], book(local).title, book(local).url);
    const a = device(google, remote), b = device(google, local);
    await a.connect();
    const before = structuredClone(google.files);
    const preview = await b.preview();
    if (choice) {
      for (const noteChoices of [undefined, {}, { [book(remote).id]: 'other' }, { stale: 'local' }]) {
        await assert.rejects(b.confirm(preview, { noteChoices }), { code: 'changed' });
      }
    }
    assert.deepEqual(google.files, before);
    assert.deepEqual(b.read(), local);
    await b.confirm(preview, { noteChoices: choice ? { [book(remote).id]: choice } : {} });
    b.restart();
    await b.sync();
    await a.sync();
    assert.equal(book(a.read()).title, '云端名称');
    assert.equal(book(a.read()).note, choice === 'local' ? localNote : remoteNote || localNote || undefined);
    assert.equal(a.read().groups[1].items[0].bookId, book(a.read()).id);
    assert.deepEqual(a.read().books, b.read().books);
    assert.equal(b.read().google.pending, false);
  }
});

test('E12 旧记录和离线修改在重启后逐字段合并，冲突中的清空可选，之后不再补回旧值', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  const old = structuredClone(google.files[0].rows);
  a.edit(data => { book(data).title = '旧设备改名'; });
  a.request = async () => { throw new Error('断网'); };
  await a.sync();
  assert.ok(a.read().google.pending);
  b.edit(data => { book(data).note = '新设备\n记录🌱'; });
  await b.sync();
  a.restart();
  a.request = google.request;
  await a.sync();
  await b.sync();
  assert.deepEqual(google.files[0].rows.slice(0, old.length), old);
  assert.equal(book(a.read()).title, '旧设备改名');
  assert.equal(book(a.read()).note, '新设备\n记录🌱');
  assert.deepEqual(a.read().books, b.read().books);
  a.edit(data => { book(data).note = ''; });
  b.edit(data => { book(data).note = '不同修改'; });
  await b.sync();
  await a.sync();
  assert.deepEqual(a.read().google.review.conflicts.map(c => [c.kind, c.local, c.remote]), [['note', '', '不同修改']]);
  a.restart();
  await a.engine.resolve(answer(a, 'local'));
  await a.sync();
  await b.sync();
  assert.equal(book(b.read()).note, '');
  assert.deepEqual(a.read().books, b.read().books);
  const written = appends(google).length;
  await a.sync();
  await b.sync();
  assert.equal(appends(google).length, written);
});

test('E12 仅本机的书签及草稿不上传，添加已选分类副本后仅同步共用备注和已选入口', async () => {
  const google = fakeGoogle(), local = sample();
  local.groups[0].name = '私有分类';
  book(local).note = '不公开备注';
  book(local).draft = '尚未保存';
  local.includedGroups = [local.groups[1].id];
  const a = device(google, local), b = device(google);
  await a.connect({ includedGroups: local.includedGroups });
  await b.connect();
  assert.doesNotMatch(JSON.stringify(google.calls), /私有分类|不公开备注|尚未保存/);
  a.edit(data => append(data, data.groups[1], book(data).title, book(data).url));
  await a.sync();
  await b.sync();
  assert.equal(book(b.read()).note, '不公开备注');
  a.edit(data => { book(data).note = '从未勾选入口更新'; });
  await a.sync();
  await b.sync();
  assert.equal(book(b.read()).note, '从未勾选入口更新');
  assert.equal(b.read().groups.length, 1);
  assert.doesNotMatch(JSON.stringify(google.calls), /私有分类|尚未保存/);
});

test('空库确认后才在根目录的 PageLodge/Bookmarks 建表，第二台设备和后台核对均沿用原表', async () => {
  const google = fakeGoogle(), a = device(google), b = device(google);
  const preview = await a.preview();
  assert.equal(preview.exists, false);
  assert.equal(google.folders.length, 0);
  assert.equal(google.files.length, 0);
  await a.confirm(preview);
  checkNewTable(google);
  assert.equal(google.files[0].rows.length, 1);
  google.calls.length = 0;
  await b.connect();
  await a.sync();
  assert.equal(b.read().google.fileId, a.read().google.fileId);
  assert.ok(google.calls.every(call => call.method === 'GET'));
});

test('已有空表或非空表位于根目录、个人目录或旧版中文目录时，沿用原表及原位置', async () => {
  for (const initial of [emptyLibrary(), sample()]) {
    const source = fakeGoogle();
    await device(source, initial).connect();
    const [root, books] = source.folders;
    root.name = '页栈';
    root.appProperties.pageLodge = 'pagelodge-root-v1';
    books.name = '书签';
    books.appProperties.pageLodge = 'pagelodge-bookmarks-v1';
    for (const parent of ['root', 'personal', books.id]) {
      // 个人文件夹可能不在插件授权范围内，仍应能按文件标识找回同步表。
      const folders = parent === books.id ? source.folders : [];
      const file = structuredClone(source.files[0]);
      file.parents = [parent];
      const google = fakeGoogle({ files: [file], folders: structuredClone(folders) });
      const dev = device(google);
      await dev.connect();
      assert.equal(dev.read().google.fileId, file.id);
      assert.deepEqual(dev.read().books, initial.books);
      assert.ok(google.calls.every(call => call.method === 'GET'));
      dev.edit(data => addGroup(data, '新分类'));
      await dev.sync();
      assert.equal(dev.read().google.pending, false);
      assert.equal(appends(google).length, 1);
      assert.ok(appends(google)[0].url.includes('/' + file.id + '/'));
      assert.deepEqual(google.folders, folders);
      assert.equal(google.files.length, 1);
      assert.deepEqual(file.parents, [parent]);
    }
  }
});

test('预览空库后另一台设备先建表，原预览不能再建目录或建表', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  const preview = await a.preview();
  await device(google).connect();
  google.calls.length = 0;
  await assert.rejects(a.confirm(preview), { code: 'changed' });
  assert.ok(google.calls.every(call => call.method === 'GET'));
  assert.equal(a.read().google, undefined);
  checkNewTable(google);
});

test('准备目录期间另一台设备建表，停止本次创建，重新连接后沿用对方的表', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  a.request = async (url, options) => {
    const response = await google.request(url, options);
    if (options.method === 'POST' && google.folders.length === 2) {
      a.request = google.request;
      await b.connect();
    }
    return response;
  };
  await assert.rejects(a.confirm(await a.preview()), { code: 'changed' });
  checkNewTable(google);
  assert.equal(appends(google).length, 0);
  await a.connect();
  assert.equal(a.read().google.fileId, b.read().google.fileId);
  assert.equal(appends(google).length, 1);
});

test('两级目录分别丢失创建回执，重启后再次确认可复用已建目录并完成同步', async () => {
  for (const name of ['PageLodge', 'Bookmarks']) {
    const google = fakeGoogle(), dev = device(google, sample());
    dev.request = async (url, options) => {
      const response = await google.request(url, options);
      const { method, body } = google.calls.at(-1);
      if (method === 'POST' && body.mimeType === 'application/vnd.google-apps.folder' && body.name === name) {
        throw new Error('目录创建回执丢失');
      }
      return response;
    };
    await assert.rejects(dev.confirm(await dev.preview()), { code: 'network' });
    assert.equal(google.folders.at(-1).name, name);
    assert.equal(google.files.length, 0);
    assert.equal(dev.read().google, undefined);
    const ids = google.folders.map(folder => folder.id);
    dev.restart();
    dev.request = google.request;
    google.calls.length = 0;
    const preview = await dev.preview();
    assert.equal(preview.exists, false);
    assert.ok(google.calls.every(call => call.method === 'GET'));
    await dev.confirm(preview);
    await dev.sync();
    checkNewTable(google);
    assert.deepEqual(google.folders.slice(0, ids.length).map(folder => folder.id), ids);
    assert.equal(dev.read().google.pending, false);
    assert.equal(appends(google).length, 1);
  }
});

test('创建首级目录时本机发生编辑，停止后续写入，重新确认后同步新内容', async () => {
  const google = fakeGoogle(), dev = device(google, sample());
  dev.request = async (url, options) => {
    const response = await google.request(url, options);
    if (options.method === 'POST') {
      dev.request = google.request;
      dev.edit(data => add(data, 'b'));
    }
    return response;
  };
  await assert.rejects(dev.confirm(await dev.preview()), { code: 'changed' });
  assert.equal(google.folders.length, 1);
  assert.equal(google.files.length, 0);
  await dev.connect();
  checkNewTable(google);
  const other = device(google);
  await other.connect();
  assert.equal(other.read().groups[0].items.length, 2);
});

test('首次仅同步已选分类，第二台设备取回并双向合并离线改名、网址与新增', async () => {
  const google = fakeGoogle();
  const local = sample();
  append(local, local.groups[1], '私有内容', 'https://example.invalid/secret');
  const a = device(google, local), b = device(google);
  await a.connect({ includedGroups: [local.groups[0].id] });
  await b.connect();
  assert.equal(google.files.length, 1);
  assert.equal(b.read().groups.length, 1);
  assert.equal(appends(google).length, 1);
  a.edit(data => { book(data).title = '电脑甲'; });
  a.request = async () => { throw new Error('模拟断网'); };
  await a.sync();
  assert.equal(a.read().google.issue, 'network');
  assert.equal(a.read().google.pending, true);
  b.edit(data => {
    book(data).url = 'https://example.invalid/changed';
    add(data, 'b');
  });
  await b.sync();
  a.restart();
  a.request = google.request;
  await a.sync();
  await b.sync();
  assert.deepEqual(book(a.read()), book(b.read()));
  assert.equal(book(b.read()).title, '电脑甲');
  assert.equal(book(b.read()).url, 'https://example.invalid/changed');
  assert.equal(a.read().groups[0].items.length, 2);
  assert.equal(a.read().groups[1].items.length, 1);
  assert.doesNotMatch(JSON.stringify(google.calls), /私有内容|secret/);
});

test('确认已有表时远端版本已改变，旧预览不得上传或改变本机书签', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google, sample());
  await a.connect();
  const preview = await b.preview();
  a.edit(data => add(data, 'new'));
  await a.sync();
  const initial = structuredClone({ files: google.files, local: b.read() });
  await assert.rejects(b.confirm(preview), { code: 'changed' });
  assert.deepEqual({ files: google.files, local: b.read() }, initial);
});

test('建表和追加分别丢回执，重启后按原标识找回，后来的编辑继续上传', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  a.request = async (url, options) => {
    const response = await google.request(url, options);
    const { method, body } = google.calls.at(-1);
    if (method === 'POST' && body.mimeType === 'application/vnd.google-apps.spreadsheet') {
      throw new Error('建表回执丢失');
    }
    return response;
  };
  await assert.rejects(a.confirm(await a.preview()), { code: 'network' });
  checkNewTable(google);
  assert.equal(google.files[0].rows.length, 0);
  const original = google.files[0].id;
  a.restart();
  a.request = google.request;
  // 建表结果不明时，不能在已经移出目标目录的空文件中继续初始化。
  google.files[0].parents = ['root'];
  await assert.rejects(async () => a.confirm(await a.preview()), { code: 'folder' });
  assert.equal(google.files[0].rows.length, 0);
  google.files[0].parents = [google.folders[1].id];
  await a.confirm(await a.preview());
  a.request = async (url, options) => {
    const response = await google.request(url, options);
    if (url.includes(':append')) throw new Error('书签写入回执丢失');
    return response;
  };
  await a.sync();
  assert.equal(a.read().google.issue, 'network');
  assert.equal(appends(google).length, 1);
  a.request = google.request;
  a.restart();
  a.edit(data => { book(data).title = '后来的编辑'; });
  await a.sync();
  await a.sync();
  const b = device(google);
  await b.connect();
  assert.equal(book(b.read()).title, '后来的编辑');
  assert.equal(appends(google).length, 2);
  checkNewTable(google);
  assert.equal(a.read().google.fileId, original);
  assert.equal(a.read().google.pending, false);
});

test('另一台设备在追加前先写成功，本机重读并重算后双方都能看到两条新增', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  a.edit(data => add(data, 'b'));
  b.edit(data => add(data, 'c'));
  a.request = async (url, options) => {
    if (url.includes(':append')) {
      a.request = google.request;
      await b.sync();
    }
    return google.request(url, options);
  };
  await a.sync();
  assert.equal(a.read().google.pending, true);
  await a.sync();
  await b.sync();
  assert.equal(a.read().google.pending, false);
  assert.deepEqual(a.read().books, b.read().books);
  assert.deepEqual(Object.values(a.read().books).map(item => item.title).sort(), ['a', 'b', 'c']);
});

test('同字段冲突保留双方，暂停自动重试，原表异常也不当作空库写回', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  a.edit(data => { book(data).title = '甲'; });
  b.edit(data => { book(data).title = '乙'; });
  await a.sync();
  await b.sync();
  assert.equal(b.read().google.issue, 'conflict');
  assert.equal(book(b.read()).title, '乙');
  const requests = google.calls.length;
  await b.engine.run();
  assert.equal(google.calls.length, requests);
  google.files[0].rows.splice(1);
  await a.sync();
  assert.equal(a.read().google.issue, 'unsafe');
  assert.equal(book(a.read()).title, '甲');
  assert.equal(google.files[0].rows.length, 1);
});

test('后台收到 401 后重启仍保留本机编辑，主动重新授权后才向原表追加一次', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  await a.connect();
  const original = a.read().google.fileId;
  const grant = google.identity.getAuthToken, modes = [];
  let removed = 0;
  google.identity.getAuthToken = options => {
    modes.push(options.interactive);
    return grant(options);
  };
  google.identity.removeCachedAuthToken = async () => { removed++; };
  google.calls.length = 0;
  a.edit(data => { book(data).title = '等待恢复'; });
  a.request = async () => new Response(null, { status: 401 });
  await a.engine.run(false, true);
  assert.equal(removed, 1);
  assert.equal(a.read().google.issue, 'authorization');
  a.request = google.request;
  a.restart();
  // 跳过时间间隔，确认暂停来自授权状态。
  await a.engine.run(false, true);
  assert.deepEqual(modes, [false]);
  assert.equal(a.read().google.pending, true);
  assert.equal(book(a.read()).title, '等待恢复');
  assert.equal(google.calls.length, 0);
  await a.engine.reauthorize();
  assert.deepEqual(modes, [false, true, false]);
  assert.equal(a.read().google.fileId, original);
  assert.equal(a.read().google.pending, false);
  assert.equal(google.files.length, 1);
  assert.equal(appends(google).length, 1);
  assert.ok(appends(google)[0].url.includes('/' + original + '/'));
});

test('重新授权期间出现待撤销操作，保留等待时间，到期后后台可自行继续', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  await a.connect();
  a.edit(data => { data.google.issue = 'authorization'; book(data).title = '待发送'; });
  const grant = google.identity.getAuthToken;
  google.identity.getAuthToken = options => {
    if (options.interactive) a.edit(data => { data.google.defer = Date.now() + 7000; });
    return grant(options);
  };
  google.calls.length = 0;
  await a.engine.reauthorize();
  assert.equal(a.read().google.issue, '');
  assert.ok(await a.engine.run() > 0);
  assert.equal(appends(google).length, 0);
  a.edit(data => { data.google.defer = 0; });
  await a.engine.run();
  assert.equal(appends(google).length, 1);
  assert.equal(a.read().google.pending, false);
});

test('后台核对到其他账号立即暂停，不向该账号找表或写入，未同步编辑仍在', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  await a.connect();
  a.edit(data => add(data, 'b'));
  const requests = [];
  a.request = async url => {
    requests.push(url);
    return Response.json({ user: { permissionId: 'userB', displayName: '另一账号' } });
  };
  await a.sync();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /\/about\?/);
  assert.equal(a.read().google.accountId, 'userA');
  assert.equal(a.read().google.issue, 'accountChanged');
  assert.equal(a.read().google.pending, true);
  assert.equal(a.read().groups[0].items.length, 2);
  a.request = google.request;
  await a.sync();
  assert.equal(a.read().google.pending, false);
  assert.equal(appends(google).length, 2);
});

test('追加期间本机又有编辑，迟到的回执不能清除较新的待同步内容', async () => {
  const google = fakeGoogle(), a = device(google, sample());
  await a.connect();
  a.edit(data => { book(data).title = '较早的修改'; });
  a.request = async (url, options) => {
    const response = await google.request(url, options);
    if (url.includes(':append')) {
      a.request = google.request;
      a.edit(data => { book(data).title = '较新的修改'; });
    }
    return response;
  };
  await a.sync();
  assert.equal(book(a.read()).title, '较新的修改');
  assert.equal(a.read().google.pending, true);
  await a.sync();
  assert.equal(a.read().google.pending, false);
  const b = device(google);
  await b.connect();
  assert.equal(book(b.read()).title, '较新的修改');
  assert.equal(appends(google).length, 3);
});

test('停止同步后不发请求，重连原表时同步解绑期间删除的分类，写入失败后仍可重试', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  const calls = google.calls.length;
  a.edit(data => {
    data.google.active = false;
    data.google.epoch = crypto.randomUUID();
    removeGroup(data, data.groups[1].id);
  });
  a.restart();
  await a.sync();
  assert.equal(google.calls.length, calls);
  await a.confirm(await a.preview());
  a.request = async (url, options) => {
    if (url.includes(':append')) throw new Error('写入前断线');
    return google.request(url, options);
  };
  await a.sync();
  assert.equal(a.read().google.pending, true);
  a.request = google.request;
  await a.sync();
  await b.sync();
  assert.equal(b.read().groups.length, 1);
  assert.equal(a.read().google.pending, false);
});

function answer(dev, side) {
  const { revision, head, conflicts } = dev.read().google.review;
  return { revision, head, choices: Object.fromEntries(conflicts.map(c => [c.key, side])) };
}

test('分类暂停期间多次核对并重启，重选后合并两端改动，临时对照只在本机', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  a.edit(data => { data.includedGroups = [data.groups[1].id]; });
  await a.sync();
  a.edit(data => { book(data).title = '本机新标题'; add(data, 'local'); });
  b.edit(data => { book(data).url = 'https://example.invalid/remote'; });
  await b.sync();
  await a.sync();
  const paused = a.read();
  assert.ok(paused.syncBases);
  assert.equal(book(paused).url, 'https://example.invalid/a');
  assert.doesNotMatch(JSON.stringify(google.files), /本机新标题/);
  a.restart();
  b.edit(data => add(data, 'remote-new'));
  await b.sync();
  await a.sync();
  assert.deepEqual(a.read().syncBases, paused.syncBases);
  a.edit(data => { delete data.includedGroups; });
  await a.sync();
  await b.sync();
  assert.equal(a.read().google.issue, '');
  assert.equal(a.read().syncBases, undefined);
  assert.equal(book(a.read()).title, '本机新标题');
  assert.equal(book(b.read()).url, 'https://example.invalid/remote');
  assert.equal(Object.keys(b.read().books).length, 3);
  assert.deepEqual(a.read().books, b.read().books);
  assert.doesNotMatch(JSON.stringify(google.calls), /syncBases|syncExcluded|conflicts|confirmedDeletes/);
});

test('其他电脑新增同步入口不能直接上传暂停期间的本机改名，只有明确选择后才生效', async () => {
  for (const choice of ['local', 'remote']) {
    const google = fakeGoogle(), a = device(google, sample()), b = device(google);
    await a.connect();
    await b.connect();
    a.edit(data => { data.includedGroups = [data.groups[1].id]; });
    await a.sync();
    a.edit(data => { book(data).title = '尚未分享的本机名称'; });
    b.edit(data => {
      append(data, data.groups[1], book(data).title, book(data).url);
      book(data).url = 'https://example.invalid/new';
    });
    await b.sync();
    const writes = appends(google).length;
    await a.sync();
    const before = a.read();
    assert.deepEqual(before.google.review.conflicts.map(c => [c.kind, c.returning]), [['title', true]]);
    assert.equal(book(before).title, '尚未分享的本机名称');
    assert.doesNotMatch(JSON.stringify(google.files), /尚未分享的本机名称/);
    assert.equal(appends(google).length, writes);
    a.restart();
    await a.engine.resolve(answer(a, choice));
    await a.sync();
    await b.sync();
    assert.equal(book(b.read()).title, choice === 'local' ? '尚未分享的本机名称' : 'a');
    assert.equal(book(a.read()).url, 'https://example.invalid/new');
    assert.deepEqual(a.read().books, b.read().books);
    assert.equal(appends(google).length, writes + Number(choice === 'local'));
    assert.deepEqual(a.read().includedGroups, [before.groups[1].id]);
  }
});

test('重新勾选后一次处理多项冲突，拒绝部分答复、重复提交与未确认的删除，重启后继续上传', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  a.edit(data => add(data, 'extra'));
  await a.connect();
  await b.connect();
  a.edit(data => { data.includedGroups = [data.groups[1].id]; });
  await a.sync();
  a.edit(data => {
    book(data).title = '本机';
    data.books[data.groups[0].items[1].bookId].title = '本机第二条';
    add(data, 'unrelated');
  });
  b.edit(data => {
    book(data).title = '云端';
    book(data).url = 'https://example.invalid/other';
    deleteBook(data, data.groups[0].items[1].bookId);
    data.deletions = [];
  });
  await b.sync();
  await a.sync();
  a.edit(data => { delete data.includedGroups; });
  await a.sync();
  assert.deepEqual(a.read().google.review.conflicts.map(c => c.kind), ['title', 'delete']);
  const before = a.read(), written = appends(google).length;
  const choice = answer(a, 'remote');
  choice.choices['title:' + book(before).id] = 'local';
  a.restart();
  for (const bad of [{ choices: {} }, { confirmedDeletes: 0 }, { confirmedDeletes: 2 }]) {
    await assert.rejects(a.engine.resolve({ ...choice, ...bad }), { code: 'changed' });
    assert.deepEqual(a.read(), before);
  }
  choice.confirmedDeletes = 1;
  await a.engine.resolve(choice);
  await assert.rejects(a.engine.resolve(choice), { code: 'changed' });
  assert.equal(appends(google).length, written);
  assert.equal(a.read().google.pending, true);
  assert.equal(a.read().google.review, undefined);
  a.restart();
  await a.sync();
  await b.sync();
  await a.sync();
  assert.equal(appends(google).length, written + 1);
  assert.equal(a.read().google.issue, '');
  assert.equal(book(b.read()).title, '本机');
  assert.equal(book(b.read()).url, 'https://example.invalid/other');
  assert.deepEqual(Object.values(b.read().books).map(b => b.title), ['本机', 'unrelated']);
  assert.deepEqual(a.read().books, b.read().books);
});

test('恢复原绑定后先核对冲突，授权、本机版本或云端版本变更都不能套用旧选择', async () => {
  const google = fakeGoogle(), a = device(google, sample()), b = device(google);
  await a.connect();
  await b.connect();
  a.edit(data => { data.google.active = false; book(data).title = '本机修改'; });
  b.edit(data => { book(data).title = '云端修改'; });
  await b.sync();
  await a.confirm(await a.preview());
  assert.ok(a.read().google.active);
  const review = a.read().google.review;
  a.request = async () => { throw new Error('断网'); };
  await a.sync();
  assert.equal(a.read().google.issue, 'network');
  a.request = google.request;
  await a.sync();
  assert.equal(a.read().google.review.id, review.id);
  assert.ok(a.read().google.review.revision > review.revision);
  const original = answer(a, 'local');
  const writes = appends(google).length;
  const auth = google.identity.getAuthToken;
  google.identity.getAuthToken = async () => { throw new Error('User did not approve access.'); };
  await assert.rejects(a.engine.resolve(original), { code: 'authorization' });
  assert.equal(a.read().google.issue, 'authorization');
  assert.equal(a.read().google.review, undefined);
  assert.equal(book(a.read()).title, '本机修改');
  google.identity.getAuthToken = auth;
  b.edit(data => { book(data).title = '又一次云端更新'; });
  await b.sync();
  await a.engine.reauthorize();
  await assert.rejects(a.engine.resolve(original), { code: 'changed' });
  assert.equal(a.read().google.review.conflicts[0].remote, '又一次云端更新');
  const current = answer(a, 'remote');
  a.edit(data => { book(data).title = '另一个标签页修改'; });
  await assert.rejects(a.engine.resolve(current), { code: 'changed' });
  assert.equal(book(a.read()).title, '另一个标签页修改');
  assert.equal(appends(google).length, writes + 1);
  await a.sync();
  await a.engine.resolve(answer(a, 'remote'));
  await a.sync();
  assert.equal(book(a.read()).title, '又一次云端更新');
  assert.equal(appends(google).length, writes + 1);
});
