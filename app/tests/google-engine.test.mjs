import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addGroup, append, checkLibrary, deleteBook, emptyLibrary, refreshOrders, removeGroup } from '../local/bookmarks.js';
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
