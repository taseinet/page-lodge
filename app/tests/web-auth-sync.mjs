// 手动执行 node app/tests/web-auth-sync.mjs [chrome msedge ego-lite]。不带参数时额外核对三款浏览器共享同一模拟表。
import assert from 'node:assert/strict';
import { copyFile, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build } from './build.mjs';
import { extensionId, scope } from './google-config.mjs';

const client = '000000000000-offline-test.apps.googleusercontent.com';
const browsers = {
  chrome: { channel: 'chrome' },
  msedge: { channel: 'msedge' },
  'ego-lite': { executablePath: 'C:/Program Files/Citro Labs/ego lite/Application/ego.exe' }
};

// 在后台模块加载前替换两个外部接口，保留实际的授权校验、会话存取和同步引擎。
function simulate(provider, client, scope) {
  const states = new Set();
  let invalid = false;
  chrome.identity.launchWebAuthFlow = async ({ url, interactive }) => {
    const auth = new URL(url), params = auth.searchParams;
    const redirect = chrome.identity.getRedirectURL('callback');
    const state = params.get('state');
    if (!interactive || auth.origin + auth.pathname !== 'https://accounts.google.com/o/oauth2/v2/auth' ||
        params.get('prompt') !== 'select_account' || params.get('redirect_uri') !== redirect ||
        params.get('client_id') !== client || params.get('response_type') !== 'token' ||
        params.get('scope') !== scope || !state || states.has(state)) {
      invalid = true;
      throw new Error('网页授权参数不符');
    }
    states.add(state);
    return redirect + '#' + new URLSearchParams({
      state, token_type: 'Bearer', access_token: 'test-' + states.size, expires_in: '3600', scope
    });
  };
  globalThis.fetch = async (url, options) => {
    if (new Headers(options.headers).get('Authorization') !== 'Bearer test-' + states.size) invalid = true;
    const response = await provider.request(url, options);
    // 第二次授权选错账号，只能读取账号信息。第三次选回原账号。
    if (states.size === 2 && new URL(url).pathname === '/drive/v3/about') {
      return Response.json({ user: { permissionId: 'userB', displayName: '另一个测试用户' } });
    }
    return response;
  };
  globalThis.stats = () => ({
    invalid, grants: states.size, requests: provider.calls.length, files: provider.files.length,
    writes: provider.calls.filter(call => call.method === 'POST').length
  });
  globalThis.remote = { files: provider.files, folders: provider.folders };
}

async function verify(name, path, previous) {
  assert.ok(Object.hasOwn(browsers, name), '未知浏览器');
  await using profile = await mkdtempDisposable(join(tmpdir(), 'pagelodge-web-sync-'));
  const context = await chromium.launchPersistentContext(profile.path, {
    ...browsers[name], headless: true, offline: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']
  });
  try {
    context.setDefaultTimeout(8000);
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path });
    assert.equal(id, extensionId);
    const page = await context.newPage();
    await page.goto('chrome-extension://' + id + '/index.html');
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
    const predicate = worker => worker.url() === 'chrome-extension://' + id + '/google-background.js';
    const worker = context.serviceWorkers().find(predicate) ?? await context.waitForEvent('serviceworker', { predicate });
    const stats = () => worker.evaluate(() => globalThis.stats());
    const hasGrant = () => worker.evaluate(async () => !!(await chrome.storage.session.get('google-web-auth'))['google-web-auth']);
    const state = page.locator('#tools [data-do=syncOptions]');
    const synced = state.filter({ hasText: '已同步' });
    async function submit() {
      await page.locator('dialog button[type=submit]').click();
      await page.locator('dialog').waitFor({ state: 'hidden' });
    }
    async function add(index) {
      await page.locator('.book-tools [data-do=book]').click();
      await page.locator('dialog input[name=url]').fill('https://example.invalid/' + index);
      await page.locator('dialog input[name=title]').fill('测试书签' + index);
      if (index === 1) await page.locator('dialog input[name=firstGroup]').fill('测试分类');
      await submit();
    }

    // 顺序接力只传递模拟服务的表格和目录，各端的本机库和授权凭据始终隔离。
    const snapshot = () => worker.evaluate(() => globalThis.remote);
    const receive = remote => worker.evaluate(input => {
      for (const key of ['files', 'folders']) {
        const items = globalThis.remote[key];
        items.splice(0, items.length, ...input[key]);
      }
    }, remote);
    const existing = !!previous?.files.length;
    await page.locator('#sync-welcome').waitFor();
    assert.equal(await page.locator('.tile').count(), 0);
    if (existing) await receive(previous);
    else await add(1);
    assert.deepEqual(await stats(), { invalid: false, grants: 0, requests: 0, writes: 0, files: Number(existing) });
    await page.locator('#sync-welcome [data-do=connectGoogle]').click();
    await page.locator('#sync-summary').waitFor();
    assert.equal(await page.locator('dialog button[type=submit]').innerText(), existing ? '使用已有书签' : '创建并同步');
    assert.equal((await stats()).writes, 0);
    if (!existing) assert.deepEqual(await stats(), { invalid: false, grants: 1, requests: 2, writes: 0, files: 0 });
    await submit();
    await synced.waitFor();
    assert.equal((await stats()).writes, existing ? 0 : 5);
    const { folders, files: tables } = await snapshot();
    assert.deepEqual(folders.map(f => f.name), ['PageLodge', 'Bookmarks']);
    assert.deepEqual(folders[0].parents, ['root']);
    assert.deepEqual(folders[1].parents, [folders[0].id]);
    assert.deepEqual(tables.map(f => f.parents), [[folders[1].id]]);
    if (existing) assert.deepEqual(folders, previous.folders);

    if (previous) {
      const titles = () => page.locator('.tile a .ellipsis').allTextContents();
      const both = ['测试书签1', '测试书签2'];
      assert.deepEqual(await titles(), name === 'ego-lite' ? both : both.slice(0, 1));
      if (name === 'chrome') {
        const updated = await verify('msedge', path, await snapshot());
        await verify('ego-lite', path, updated);
        await receive(updated);
        await state.click();
        await page.locator('dialog [data-do=manualSync]').click();
        await page.locator('.tile a[href="https://example.invalid/2"]').waitFor();
        assert.deepEqual(await snapshot(), updated);
      } else if (name === 'msedge') {
        await add(2);
      }
      await synced.waitFor();
      assert.deepEqual(await titles(), both);
      const remote = await snapshot();
      const { files } = remote;
      assert.equal(files.length, 1);
      assert.deepEqual(remote.folders, folders);
      if (existing) {
        const [original] = previous.files;
        assert.equal(files[0].id, original.id);
        assert.deepEqual(files[0].appProperties, original.appProperties);
        const oldRows = original.rows;
        assert.deepEqual(files[0].rows.slice(0, oldRows.length), oldRows);
        if (name === 'msedge') assert.ok(files[0].rows.length > oldRows.length);
        else assert.deepEqual(remote, previous);
      }
      const audit = await stats();
      assert.equal(audit.invalid, false);
      assert.equal(audit.grants, 1);
      assert.equal(audit.writes, { chrome: 5, msedge: 1, 'ego-lite': 0 }[name]);
      return remote;
    }

    await add(2);
    await synced.waitFor();
    const before = await stats();
    assert.equal(before.grants, 1);
    assert.equal(before.writes, 6);
    assert.equal(before.files, 1);
    assert.ok(await hasGrant());

    await worker.evaluate(() => chrome.storage.session.remove('google-web-auth'));
    await add(3);
    await state.filter({ hasText: '已暂停' }).waitFor();
    assert.deepEqual(await stats(), before);
    await state.click();
    const retry = page.locator('dialog [data-do=reauthorize]');
    await retry.click();
    await page.locator('dialog .error:visible').filter({ hasText: '账号' }).waitFor();
    assert.deepEqual(await stats(), { ...before, grants: 2, requests: before.requests + 1 });
    await retry.click();
    await synced.waitFor();
    const after = await stats();
    assert.equal(after.invalid, false);
    assert.equal(after.grants, 3);
    assert.equal(after.writes, 7);
    assert.equal(after.files, 1);

    await state.click();
    await page.locator('dialog [data-do=disconnect]').click();
    await state.filter({ hasText: '本地模式' }).waitFor();
    await add(4);
    await page.evaluate(() => chrome.runtime.sendMessage({ type: 'sync' }));
    assert.equal(await page.locator('.tile').count(), 4);
    assert.deepEqual(await stats(), after);
    assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 0);
    assert.equal(await hasGrant(), false);
    console.log(name, '模拟验证通过，已核对首次确认、目录层级、凭据复用、会话失效、账号隔离、恢复和停止同步');
  } finally {
    await context.close();
  }
}

await using extension = await mkdtempDisposable(join(tmpdir(), 'pagelodge-web-build-'));
await build(extension.path, client);
for (const file of ['google-fake.mjs', 'google-config.mjs']) {
  await copyFile(new URL(file, import.meta.url), join(extension.path, file));
}
await writeFile(join(extension.path, 'simulate.mjs'), `
  import { fakeGoogle } from './google-fake.mjs';
  (${simulate})(fakeGoogle(), '${client}', '${scope}');
`);
const bg = join(extension.path, 'google-background.js');
await writeFile(bg, "import './simulate.mjs';\n" + await readFile(bg, 'utf8'));
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(browsers)) await verify(name, extension.path);
if (!names.length) {
  await verify('chrome', extension.path, { files: [], folders: [] });
  console.log('同表模拟验证通过，Chrome 建表，Edge 追加，ego-lite 和原 Chrome 均读回两条书签');
}
