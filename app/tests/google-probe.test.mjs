import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeProbe } from './google-probe.mjs';
import { fakeGoogle } from './google-fake.mjs';
import { scope } from './google-config.mjs';

function memory() {
  const records = new Map();
  return {
    records,
    keys: () => Array.from(records.keys(), key => JSON.parse(key)),
    get: key => structuredClone(records.get(JSON.stringify(key))),
    put: (key, value) => records.set(JSON.stringify(key), structuredClone(value))
  };
}

const work = { title: '示例资料', url: 'https://example.invalid/work' };
const workOnly = { total: 1, account: '测试用户', syncedGroups: [{ name: '工作', items: [work] }] };
const both = {
  total: 2, account: '测试用户',
  syncedGroups: [
    ...workOnly.syncedGroups,
    { name: '阅读', items: [work, { title: '=1+2', url: 'https://example.invalid/read?q=1#sample' }] }
  ]
};

const writes = service => service.calls.filter(call => call.method === 'POST');
const rejects = (result, code) => assert.rejects(result, { code });
function device(service, store = memory(), intercept) {
  const handle = makeProbe({
    ...service, store, offline: true,
    request: async (url, options) => {
      const response = await service.request(url, options);
      return intercept ? intercept(response, service.calls.at(-1), options) : response;
    }
  });
  return {
    store,
    restore: (owner = '窗口甲') => handle({ action: 'restore' }, owner),
    connect: (empty = false, owner = '窗口甲') => handle({ action: 'connect', empty }, owner),
    preview: (fileId = null, included = ['work', 'read']) => handle({ action: 'preview', fileId, included }, '窗口甲'),
    confirm: ticket => handle({ action: 'confirm', ticket }, '窗口甲'),
    cancel: () => handle({ action: 'cancel' }, '窗口甲')
  };
}

async function create(service, included) {
  const d = device(service);
  await d.connect();
  const { ticket } = await d.preview(null, included);
  await d.confirm(ticket);
  return d;
}

test('G01、G02、G05、V05 主动连接才授权，勾选与取消均不写入，过期确认失效', async () => {
  const service = fakeGoogle();
  let prompts = 0;
  const grant = service.identity.getAuthToken;
  service.identity.getAuthToken = options => {
    assert.deepEqual(options, { interactive: true, scopes: [scope] });
    prompts++;
    return grant();
  };
  const d = device(service);
  assert.deepEqual(await d.restore(), {});
  assert.equal(prompts, 0);
  await rejects(d.preview(), 'changed');
  assert.deepEqual(service.calls, []);
  assert.deepEqual(await d.connect(), { account: '测试用户', files: [] });
  assert.equal(prompts, 1);
  const old = await d.preview(null, ['read']);
  assert.deepEqual(old.syncedGroups, []);
  await rejects(d.preview(null, []), 'changed');
  await rejects(d.confirm(old.ticket), 'changed');
  await d.connect();
  const preview = await d.preview();
  await d.cancel();
  await rejects(d.confirm(preview.ticket), 'changed');
  assert.deepEqual(await device(service, d.store).restore(), {});
  assert.equal(prompts, 2);
  assert.deepEqual(writes(service), []);
  assert.equal(d.store.records.size, 0);
});

test('G01、V02 Chrome 授权失败按环节分类，不保留原始异常或发出文件请求', async () => {
  for (const [message, reason] of [
    ['未知错误', 'A00'],
    ['The user is not signed in.', 'A01'],
    ['Only the primary user account is allowed', 'A01'],
    ['The user turned off browser signin', 'A02'],
    ['Invalid OAuth2 Client ID.', 'A03'],
    ['OAuth2 request failed: Service responded with error: bad client id', 'A03'],
    ['The user did not approve access.', 'A04'],
    ['OAuth2 not granted or revoked.', 'A04'],
    ['Authorization page load timed out.', 'A05'],
    ['OAuth2 request failed: Connection failure: net::ERR_FAILED', 'A05'],
    ['User interaction blocked due to user inactivity.', 'A06'],
    ["Couldn't create a browser window to display an authorization page.", 'A06'],
    ['Invalid OAuth2 scopes.', 'A08'],
    ['Identity API is disabled in incognito windows.', 'A12'],
    ['OAuth2 request failed: Service unavailable', 'A13']
  ]) {
    const service = fakeGoogle();
    service.identity.getAuthToken = async () => { throw new Error(message + ' user@example.invalid'); };
    const d = device(service);
    await assert.rejects(d.connect(), error => {
      assert.deepEqual({ ...error }, { code: 'authorization', reason });
      assert.doesNotMatch(error.message, /example.invalid/);
      return true;
    });
    assert.deepEqual(service.calls, []);
    assert.equal(d.store.records.size, 0);
  }
});

test('G01、V02 授权凭据、范围、账号核对失败或服务异常时均不能建表', async () => {
  for (const [result, reason] of [
    [null, 'A07'],
    [{ token: 'test', grantedScopes: [] }, 'A08'],
    [{ token: 'test', grantedScopes: [scope, 'extra'] }, 'A08'],
    [{ token: 'test' }, 'A11']
  ]) {
    const service = fakeGoogle();
    service.identity.getAuthToken = async () => result;
    await assert.rejects(device(service).connect(), { code: 'authorization', reason });
    assert.deepEqual(service.calls, []);
  }
  for (const user of [{ permissionId: 'userA' }, { displayName: '测试用户' }]) {
    const service = fakeGoogle();
    const d = device(service, memory(), () => Response.json({ user }));
    await assert.rejects(d.connect(), { code: 'authorization', reason: 'A09' });
    assert.equal(service.calls.length, 1);
    assert.deepEqual(writes(service), []);
  }
  for (const status of [401, 403, 404, 429, 503]) {
    const service = fakeGoogle();
    let removed = 0;
    service.identity.removeCachedAuthToken = async () => { removed++; };
    const d = device(service, memory(), (r, call) => call.url.includes('/files?') ? new Response(null, { status }) : r);
    if (status === 401) await assert.rejects(d.connect(), { code: 'authorization', reason: 'A10' });
    else await rejects(d.connect(), status >= 429 ? 'network' : 'unsafe');
    assert.equal(removed, Number(status === 401));
    assert.deepEqual(writes(service), []);
  }
});

test('G02–06、V05、V06 新建私有表及编辑警告，读回核对；改名、换机和部分合并不重建', async () => {
  const service = fakeGoogle();
  const first = await create(service, ['work']);
  const [file] = service.files;
  const [newFile, init, append] = writes(service);
  assert.equal(file.name, 'PageLodge - Chrome Extension Bookmarks');
  assert.equal(file.description, 'Bookmark sync data for the PageLodge Chrome extension. Manage bookmarks in PageLodge.');
  assert.equal(newFile.body.description, file.description);
  assert.equal(newFile.body.mimeType, 'application/vnd.google-apps.spreadsheet');
  assert.equal(init.body.requests[2].addProtectedRange.protectedRange.warningOnly, true);
  assert.deepEqual(file.rows[0], ['操作标识', '对象标识', '字段', '变更前后值']);
  assert.deepEqual(append.body.values.map(row => row[2]), ['book', 'group', 'entry']);
  assert.doesNotMatch(JSON.stringify(append.body), /阅读|read\?|clicks|includedGroups|deviceOrders/);
  assert.equal(first.store.get(['userA', file.id]).snapshot.groups.length, 1);
  file.name = '自定义文件名';
  const second = device(service);
  const { files } = await second.connect(true);
  assert.deepEqual(files, [{ id: file.id, name: file.name }]);
  const remote = await second.preview(file.id, []);
  assert.deepEqual(remote.counts, { local: 0, cloud: 1, duplicate: 0, total: 1 });
  assert.deepEqual(remote.syncedGroups, workOnly.syncedGroups);
  assert.deepEqual(await second.confirm(remote.ticket), workOnly);
  assert.equal(writes(service).length, 3);
  const third = device(service);
  await third.connect();
  const merged = await third.preview(file.id);
  assert.deepEqual(merged.counts, { local: 2, cloud: 1, duplicate: 1, total: 2 });
  assert.deepEqual(merged.syncedGroups, workOnly.syncedGroups);
  assert.deepEqual(await third.confirm(merged.ticket), both);
  assert.deepEqual(await device(service, first.store).restore(), both);
  assert.equal(writes(service).length, 4);
  assert.equal(service.files.length, 1);
  assert.match(writes(service)[3].url, /valueInputOption=RAW/);
  assert.equal(file.rows.filter(row => row[2] === 'book').length, 2);
  assert.match(file.rows.find(row => row[3].includes('=1+2'))[3], /^\[null,\[/);
  assert.doesNotMatch(JSON.stringify([...third.store.records]), /offline-test|Bearer/);
  for (const call of service.calls) {
    assert.ok(['https://www.googleapis.com', 'https://sheets.googleapis.com'].includes(new URL(call.url).origin));
    assert.doesNotMatch(JSON.stringify(call), /offline-test|Bearer/);
  }
});

test('G05、G07 首次只同步工作，重启和旧版升级均静默核对原表，不合并其他样例', async () => {
  const service = fakeGoogle(), d = device(service);
  await d.connect();
  const { ticket } = await d.preview(null, ['work']);
  assert.deepEqual(await d.confirm(ticket), workOnly);
  const [file] = service.files;
  assert.deepEqual(d.store.get('lastVerified'), ['userA', file.id]);
  const other = structuredClone(file);
  other.id = 'another';
  other.appProperties.attempt = crypto.randomUUID();
  service.files.unshift(other);
  const grant = service.identity.getAuthToken, requests = [];
  service.identity.getAuthToken = options => {
    requests.push(options);
    return grant();
  };
  for (const legacy of [false, true]) {
    if (legacy) {
      d.store.records.delete(JSON.stringify('lastVerified'));
      file.name = 'PageLodge · 联调';
      delete file.description;
    }
    const restarted = device(service, d.store);
    service.calls.length = requests.length = 0;
    assert.deepEqual(await restarted.restore(), workOnly);
    assert.deepEqual(requests, [{ interactive: false, scopes: [scope] }]);
    assert.ok(service.calls.some(call => call.url.includes('/' + file.id + '/values/')));
    assert.ok(service.calls.every(call => call.method === 'GET' && !call.url.includes('/another')));
    if (legacy) assert.equal(file.name, 'PageLodge · 联调');
    await rejects(restarted.confirm(ticket), 'changed');
  }
});

test('G07、V03 旧版多账号、快照缺失、写入未决或暂停时不自动请求授权', async () => {
  const service = fakeGoogle(), { store } = await create(service, ['work']);
  const key = store.get('lastVerified'), saved = store.get(key);
  store.records.delete(JSON.stringify('lastVerified'));
  service.calls.length = 0;
  let grants = 0;
  service.identity.getAuthToken = async () => { grants++; };
  for (const [change, code] of [
    [{ snapshot: undefined }], [{ snapshot: {} }, 'unsafe'], [{ paused: true }, 'unsafe'],
    [{ pending: [] }, 'pending'], [{ awaiting: true }, 'pending'], [{ spreadsheetId: 'another' }, 'unsafe']
  ]) {
    store.put(key, { ...saved, ...change });
    const result = device(service, store).restore();
    if (code) await rejects(result, code);
    else assert.deepEqual(await result, {});
  }
  store.put(key, saved);
  store.put(['userB'], { fileId: 'another' });
  store.put(['userB', 'another'], { ...saved, accountId: 'userB', spreadsheetId: 'another' });
  assert.deepEqual(await device(service, store).restore(), {});
  assert.equal(grants, 0);
  assert.deepEqual(service.calls, []);
});

test('G07、V02 恢复时同名账号变更或授权失效，不读原表、不展示旧副本', async () => {
  const service = fakeGoogle(), { store } = await create(service, ['work']);
  const before = structuredClone(store.records);
  service.calls.length = 0;
  const switched = device(service, store, (response, { url }) => url.includes('/about?')
    ? Response.json({ user: { permissionId: 'userB', displayName: '测试用户' } }) : response);
  await rejects(switched.restore(), 'accountChanged');
  assert.equal(service.calls.length, 1);
  assert.match(service.calls[0].url, /\/about\?/);
  const requests = [];
  service.identity.getAuthToken = async options => {
    requests.push(options);
    throw new Error('OAuth2 not granted or revoked.');
  };
  await rejects(device(service, store).restore(), 'authorization');
  assert.deepEqual(requests, [{ interactive: false, scopes: [scope] }]);
  assert.equal(service.calls.length, 1);
  assert.deepEqual(store.records, before);
});

test('G07、G08 两个窗口同时恢复只读一次，主动切换账号后丢弃迟到的原表内容', async () => {
  const service = fakeGoogle(), { store } = await create(service, ['work']);
  const delay = Promise.withResolvers();
  let switched = false;
  service.calls.length = 0;
  const d = device(service, store, async (response, { url }) => {
    if (url.includes('/values/')) await delay.promise;
    if (switched && url.includes('/about?')) return Response.json({ user: { permissionId: 'userB', displayName: '乙' } });
    return response;
  });
  const pending = [d.restore(), d.restore('窗口乙')];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(service.calls.filter(call => call.url.includes('/values/')).length, 1);
  switched = true;
  assert.equal((await d.connect(false, '窗口乙')).account, '乙');
  delay.resolve();
  await Promise.all(pending.map(result => rejects(result, 'changed')));
  assert.deepEqual(writes(service), []);
});

test('G04、G06 恢复时原表丢失或损坏，不能改用同名表或覆盖旧副本', async () => {
  const service = fakeGoogle(), { store } = await create(service, ['work']);
  const before = structuredClone(store.records);
  service.calls.length = 0;
  const [file] = service.files;
  file.rows.pop();
  await rejects(device(service, store).restore(), 'unsafe');
  file.id = 'another';
  await rejects(device(service, store).restore(), 'unsafe');
  assert.ok(service.calls.every(call => call.method === 'GET' && !call.url.includes('/another')));
  assert.deepEqual(store.records, before);
});

test('G04、V04 空分页仍往后找，多表要选择，查询不完整或循环分页不允许建表', async () => {
  const service = fakeGoogle();
  await create(service);
  const other = structuredClone(service.files[0]);
  other.id = 'another';
  service.files.push(other);
  const d = device(service, memory(), (r, { url }) => {
    if (!url.includes('/files?')) return r;
    const query = new URL(url).searchParams;
    if (!query.has('pageToken')) return Response.json({ files: [], incompleteSearch: false, nextPageToken: '下一页' });
    assert.equal(query.get('pageToken'), '下一页');
    return r;
  });
  assert.equal((await d.connect()).files.length, 2);
  await rejects(d.preview(), 'changed');
  await rejects(d.preview('unknown'), 'changed');
  await d.preview('another');
  assert.match(service.calls.at(-1).url, /another\/values/);
  for (const page of [{}, { files: [], incompleteSearch: true }, { files: [], incompleteSearch: false, nextPageToken: '重复' }]) {
    const bad = device(service, memory(), (r, { url }) => url.includes('/files?') ? Response.json(page) : r);
    await rejects(bad.connect(), 'unsafe');
  }
  assert.equal(writes(service).length, 3);
});

test('G06、V04 共享、不可编辑、标记不符、缺警告、缺行和表头损坏均不覆盖旧副本', async () => {
  for (const damage of [
    f => { f.shared = true; }, f => { f.ownedByMe = false; }, f => { f.trashed = true; },
    f => { f.capabilities.canEdit = false; }, f => { f.appProperties.version = '2'; },
    f => { f.appProperties = {}; }, f => { f.sheets[0].protectedRanges = []; },
    f => { f.rows.length = 1; }, f => { f.rows[0].pop(); }, f => { f.rows.pop(); },
    f => { f.rows[1][3] = '=1+2'; }
  ]) {
    const service = fakeGoogle();
    const d = await create(service);
    const [file] = service.files;
    const before = structuredClone(d.store.records);
    damage(file);
    await rejects(d.connect().then(() => d.preview(file.id)), 'unsafe');
    assert.deepEqual(d.store.records, before);
    assert.equal(writes(service).length, 3);
  }
});

test('G05 确认前另一端新建或追加，旧预览不得覆盖或重复创建', async () => {
  const service = fakeGoogle(), d = device(service);
  await d.connect();
  const initial = await d.preview();
  await create(service, ['work']);
  await rejects(d.confirm(initial.ticket), 'changed');
  const id = service.files[0].id;
  const another = device(service);
  await d.connect();
  await another.connect();
  const stale = await d.preview(id);
  await another.confirm((await another.preview(id)).ticket);
  await rejects(d.confirm(stale.ticket), 'changed');
  assert.equal(service.files.length, 1);
  assert.equal(writes(service).length, 4);
});

test('G02、V03 建表、初始化或写入后断网，重启只核对原操作，不重复建表或追加', async () => {
  for (const stop of [1, 2, 3]) {
    const service = fakeGoogle();
    const store = memory();
    const d = device(service, store, (response, call) => {
      if (call.method === 'POST' && writes(service).length === stop) throw new Error('断网');
      return response;
    });
    await d.connect();
    await rejects(d.confirm((await d.preview()).ticket), 'network');
    assert.equal(service.files.length, 1);
    const resume = device(service, store);
    const files = (await resume.connect()).files;
    const view = await resume.preview(files[0].id);
    assert.deepEqual(await resume.confirm(view.ticket), both);
    assert.equal(writes(service).length, 3);
    assert.equal(service.files.length, 1);
    const saved = store.get(['userA', files[0].id]);
    assert.deepEqual(saved.known, service.files[0].rows);
    assert.equal(saved.pending, undefined);
  }
});

test('V03 创建结果不可见、已绑定表消失或未确认的变更缺行，都不能再次写入', async () => {
  for (const stop of [1, 3, 0]) {
    const service = fakeGoogle(), store = memory();
    const d = device(service, store, (r, call) => {
      if (call.method === 'POST' && writes(service).length === stop) throw new Error('中断');
      return r;
    });
    await d.connect();
    const result = d.confirm((await d.preview()).ticket);
    if (stop) await rejects(result, 'network');
    else await result;
    const id = service.files[0].id;
    if (stop === 3) service.files[0].rows.length = 1;
    else service.files.length = 0;
    const restored = device(service, store);
    const before = structuredClone(store.records);
    await rejects(restored.connect().then(() => restored.preview(id)), stop ? 'pending' : 'unsafe');
    assert.deepEqual(store.records, before);
    assert.equal(writes(service).length, stop || 3);
  }
});

test('G07、G08 旧窗口确认和取消后迟到的查询不影响其他账号', async () => {
  const service = fakeGoogle(), store = memory();
  let user = 'userA', delay;
  const d = device(service, store, async (response, { url }) => {
    if (url.includes('/about?')) return Response.json({ user: { permissionId: user, displayName: '同名' } });
    if (delay && url.includes('/files?')) await delay.promise;
    return response;
  });
  await d.connect();
  const first = await d.preview();
  user = 'userB';
  await d.connect(false, '窗口乙');
  await rejects(d.confirm(first.ticket), 'changed');
  delay = Promise.withResolvers();
  const late = d.connect();
  await new Promise(resolve => setImmediate(resolve));
  await d.cancel();
  delay.resolve();
  await rejects(late, 'changed');
  assert.equal(store.records.size, 0);
  assert.equal(writes(service).length, 0);
});

test('G06 新电脑改选分类不能忘记刚读过的云端记录', async () => {
  const service = fakeGoogle();
  await create(service, ['work']);
  const d = device(service);
  const id = (await d.connect()).files[0].id;
  assert.equal((await d.preview(id)).counts.cloud, 1);
  service.files[0].rows.length = 1;
  await rejects(d.preview(id, ['read']), 'unsafe');
  assert.equal(writes(service).length, 3);
});

test('G02 两端同时建表并发现重复文件，未选定前不得发送书签', async () => {
  const service = fakeGoogle();
  const devices = [device(service), device(service)];
  const tickets = await Promise.all(devices.map(async d => {
    await d.connect();
    return (await d.preview()).ticket;
  }));
  const results = await Promise.allSettled(devices.map((d, i) => d.confirm(tickets[i])));
  assert.equal(service.files.length, 2);
  assert.ok(results.every(r => r.reason?.code === 'changed'));
  assert.ok(service.files.every(f => f.rows.length === 1));
  for (const d of devices) assert.equal((await d.connect()).files.length, 2);
  const view = await devices[0].preview(service.files[1].id);
  await devices[0].confirm(view.ticket);
  assert.equal(service.files[0].rows.length, 1);
});

test('G05、C01 两台设备同时补齐同样的分类、书签和入口，第三端只读到一份', async () => {
  const service = fakeGoogle();
  await create(service, ['work']);
  const id = service.files[0].id;
  const devices = [device(service), device(service)];
  const tickets = await Promise.all(devices.map(async d => {
    await d.connect();
    return (await d.preview(id)).ticket;
  }));
  const results = await Promise.all(devices.map((d, i) => d.confirm(tickets[i])));
  assert.deepEqual(results, [both, both]);
  const third = device(service);
  await third.connect(true);
  await third.confirm((await third.preview(id, [])).ticket);
  const data = third.store.get(['userA', id]).snapshot;
  assert.deepEqual(data.groups.map(g => [g.name, g.items.length]), [['工作', 1], ['阅读', 2]]);
  assert.equal(Object.keys(data.books).length, 2);
});

test('V02 明确拒绝写入的 401 可以重新授权，写后读取遇到 401 仍须核对', async () => {
  for (const failAt of [1, 2, 3, 4]) {
    const service = fakeGoogle(), store = memory();
    let sent = 0;
    const d = device({ ...service, async request(url, options) {
      if (options.method === 'POST') sent++;
      else if (sent === 3) sent++;
      if (sent === failAt) return new Response(null, { status: 401 });
      return service.request(url, options);
    } }, store);
    await d.connect();
    await rejects(d.confirm((await d.preview()).ticket), 'authorization');
    const retry = device(service, store);
    const id = (await retry.connect()).files[0]?.id ?? null;
    assert.deepEqual(await retry.confirm((await retry.preview(id)).ticket), both);
    assert.equal(writes(service).length, 3);
  }
});
