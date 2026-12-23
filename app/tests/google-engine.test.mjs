import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addGroup, append, checkLibrary, emptyLibrary, refreshOrders, removeGroup } from '../local/bookmarks.js';
import { createEngine } from '../local/google-engine.js';
import { fakeGoogle } from './google-fake.mjs';

const book = data => data.books[data.groups[0].items[0].bookId];
const add = (data, title) => append(data, data.groups[0], title, 'https://example.invalid/' + title);
const appends = google => google.calls.filter(call => call.url.includes(':append'));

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
    restart() {
      dev.engine = createEngine({
        db, identity: google.identity, request: (url, options) => dev.request(url, options),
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

test('拒绝授权、取消预览、更换预览或本机版本变化时不建表也不发送书签', async () => {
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
  assert.equal(google.files.length, 0);
  assert.ok(google.calls.every(call => call.method === 'GET'));
  assert.equal(dev.read().groups[0].items.length, 2);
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
    if (options.method === 'POST') throw new Error('建表回执丢失');
    return response;
  };
  await assert.rejects(a.confirm(await a.preview()), { code: 'network' });
  assert.equal(google.files.length, 1);
  a.restart();
  a.request = google.request;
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
  assert.equal(google.files.length, 1);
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
