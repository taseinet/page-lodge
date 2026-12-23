import assert from 'node:assert/strict';
import { cp, mkdtempDisposable, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { extensionVersion, output } from './build.mjs';
import { openExtension } from './chrome.cjs';
import { extensionId, extensionKey, scope } from './google-config.mjs';
import { buildGoogle } from './build-google.mjs';

// 仅在临时副本中试验清单。浏览器离线运行，检查接口是否存在，不调用授权接口。
async function inspect(t, path, entry) {
  const { page, context } = await openExtension(t, path, entry);
  try {
    const state = await page.evaluate(() => ({
      id: chrome.runtime.id,
      manifest: chrome.runtime.getManifest(),
      canRequestToken: typeof chrome.identity?.getAuthToken === 'function',
      canRemoveToken: typeof chrome.identity?.removeCachedAuthToken === 'function'
    }));
    assert.equal(state.id, new URL(page.url()).hostname);
    return state;
  } finally {
    await context.close();
  }
}

test('G01、Q08 单插件验证沿用固定开发标识，无授权权限。旧本机版无 key 时换目录会换标识', async t => {
  await using copy = await mkdtempDisposable(join(tmpdir(), 'pagelodge-local-'));
  const path = join(copy.path, 'first');
  await cp(output, path, { recursive: true });
  const original = await inspect(t, output);
  assert.equal(original.id, extensionId);
  assert.equal((await inspect(t, path)).id, extensionId);
  assert.equal(original.manifest.key, extensionKey);
  assert.equal(original.manifest.oauth2, undefined);
  assert.equal(original.canRequestToken, false);
  const manifest = JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8'));
  delete manifest.key;
  await writeFile(join(path, 'manifest.json'), JSON.stringify(manifest));
  const second = join(copy.path, 'second');
  await cp(path, second, { recursive: true });
  const legacy = await inspect(t, path);
  assert.notEqual(legacy.id, extensionId);
  assert.notEqual(legacy.id, (await inspect(t, second)).id);
});

test('G01、Q08 独立联调包在两处目录使用固定扩展标识，Chrome 识别仅含 drive.file 的授权配置', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-oauth-'));
  const client_id = '000000000000-offline-test.apps.googleusercontent.com';
  await assert.rejects(buildGoogle(temp.path, '无效标识'), /客户端标识/);
  await buildGoogle(join(temp.path, 'first'), client_id);
  await cp(join(temp.path, 'first'), join(temp.path, 'second'), { recursive: true });
  for (const name of ['first', 'second']) {
    const path = join(temp.path, name);
    const state = await inspect(t, path, 'google-page.html');
    assert.equal(state.id, extensionId);
    assert.equal(state.manifest.version, extensionVersion.version);
    assert.equal(state.manifest.version_name, undefined);
    assert.equal(state.manifest.key, extensionKey);
    assert.equal(state.manifest.chrome_url_overrides, undefined);
    assert.deepEqual(state.manifest.permissions, ['identity']);
    assert.deepEqual(state.manifest.host_permissions, ['https://www.googleapis.com/*', 'https://sheets.googleapis.com/*']);
    assert.deepEqual(state.manifest.oauth2, { client_id, scopes: [scope] });
    assert.deepEqual(state.manifest.oauth2.scopes, ['https://www.googleapis.com/auth/drive.file']);
    assert.equal(state.canRequestToken, true);
    assert.equal(state.canRemoveToken, true);
  }
  t.diagnostic('两个独立目录的联调扩展标识均为 ' + extensionId);
});

test('G01、V02 Chrome 拒绝弹窗时只返回安全编号，换语言不重试，主动重连才重新请求', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-auth-'));
  await buildGoogle(temp.path, '000000000000-offline-test.apps.googleusercontent.com');
  // 仅在临时包启动前替换授权接口，整个用例不调用真实登录。
  const worker = join(temp.path, 'tests/google-worker.mjs');
  await writeFile(worker, `
    let attempts = 0;
    chrome.identity.getAuthToken = async () => {
      if (++attempts === 1) throw new Error('The user is not signed in.');
      throw new Error('私有内容 user@example.invalid');
    };
  ` + await readFile(worker, 'utf8'));
  const { page } = await openExtension(t, temp.path, 'google-page.html');
  page.setDefaultTimeout(5000);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('#connect').click();
  const status = page.locator('#status.error');
  for (const [lang, hint] of [['zh-CN', '测试账号'], ['ja', 'テスト用アカウント'], ['en', 'test account']]) {
    await page.locator('#language').selectOption(lang);
    const message = await status.textContent();
    assert.match(message, /A01/);
    assert.ok(message.includes(hint));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await page.locator('#confirm').isHidden());
  }
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  await page.locator('#connect').click();
  assert.match(await status.textContent(), /A00/);
  assert.doesNotMatch(await page.locator('body').innerText(), /私有内容|example.invalid/);
  const reply = await page.evaluate(() => chrome.runtime.sendMessage({ action: 'connect' }));
  assert.deepEqual(reply, { error: 'authorization', reason: 'A00' });
});

test('G01、G07 已配置客户端的临时包首次不请求授权，成功后刷新仅静默核对原表', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-restore-'));
  await buildGoogle(temp.path, '000000000000-offline-test.apps.googleusercontent.com');
  const worker = join(temp.path, 'tests/google-worker.mjs');
  // 只在临时包中使用虚构的身份与文件，走和已配置客户端相同的数据库、消息与页面路径。
  await writeFile(worker, `
    const simulated = fakeGoogle();
    const interactive = [];
    chrome.identity.getAuthToken = async options => {
      interactive.push(options.interactive);
      return simulated.identity.getAuthToken();
    };
    globalThis.fetch = simulated.request;
    globalThis.audit = () => [interactive, simulated.calls.map(call => call.method)];
  ` + await readFile(worker, 'utf8'));
  const { page, context } = await openExtension(t, temp.path, 'google-page.html');
  page.setDefaultTimeout(5000);
  await page.locator('#connect:visible').waitFor();
  const background = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const audit = () => background.evaluate(() => globalThis.audit());
  assert.deepEqual(await audit(), [[], []]);
  await page.locator('#connect').click();
  await page.locator('#confirm:enabled').waitFor();
  await page.locator('input[value=read]').uncheck();
  await page.locator('#confirm:enabled').click();
  await page.locator('#view:visible').waitFor();
  const [modes, methods] = await audit();
  assert.deepEqual(modes, [true]);
  assert.equal(methods.filter(method => method === 'POST').length, 3);
  await page.reload();
  await page.locator('#library:visible').waitFor();
  assert.deepEqual(await page.locator('#bookmarks h2').allTextContents(), ['工作']);
  const [after, requests] = await audit();
  assert.deepEqual(after, [true, false]);
  assert.ok(requests.length > methods.length);
  assert.ok(requests.slice(methods.length).every(method => method === 'GET'));
});

test('G01–06、Q09 离线联调包在 Chrome 中建表回读，重启后找回，再合并缺少的分类', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-probe-'));
  await buildGoogle(temp.path);
  for (const name of await readdir(temp.path, { recursive: true })) {
    assert.doesNotMatch(name, /\.(woff2?|[ot]tf|ttc|eot)$|storage\.js|workspace\.js|\.test\./);
    if (/\.(html|css|js|mjs)$/.test(name)) {
      assert.doesNotMatch(await readFile(join(temp.path, name), 'utf8'),
        /@font-face|@import\s|data:font|fonts\.(googleapis|gstatic)|EventSource/);
    }
  }
  const { page, restart } = await openExtension(t, temp.path, 'google-page.html');
  const manifest = await page.evaluate(() => chrome.runtime.getManifest());
  assert.deepEqual(manifest.permissions, []);
  assert.equal(manifest.oauth2, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.chrome_url_overrides, undefined);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/);
  async function review(tab, label, total) {
    tab.setDefaultTimeout(5000);
    await tab.locator('#connect').click();
    await tab.locator('#confirm:enabled').waitFor();
    assert.equal(await tab.locator('#confirm').textContent(), label);
    assert.equal(await tab.locator('#total').textContent(), String(total));
  }
  async function confirm(tab, total) {
    await tab.locator('#confirm').click();
    await tab.getByText('已核对 ' + total + ' 条书签。').waitFor();
  }
  await review(page, '创建并同步', 2);
  await page.locator('#cancel').click();
  await review(page, '创建并同步', 2);
  await page.locator('input[value=read]').uncheck();
  await page.locator('#confirm:enabled').waitFor();
  await confirm(page, 1);
  const visibleButtons = await page.locator('button:visible:enabled').allTextContents();
  assert.ok(visibleButtons.includes('查看测试书签'), '完成页缺少查看书签入口，当前可用按钮为 ' + JSON.stringify(visibleButtons));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'view');
  async function viewWork(tab) {
    await tab.getByRole('button', { name: '查看测试书签' }).click();
    assert.deepEqual(await tab.locator('#bookmarks h2').allTextContents(), ['工作']);
    assert.deepEqual(await tab.locator('#bookmarks .tile strong').allTextContents(), ['示例资料']);
    await tab.locator('#bookmarks .tile').click();
    assert.equal(await tab.locator('#detail-url').textContent(), 'https://example.invalid/work');
    await tab.locator('#detail button').click();
    assert.ok(await tab.locator('#confirm').isHidden());
    await tab.locator('#back').click();
    assert.equal(await tab.evaluate(() => document.activeElement.id), 'view');
  }
  await viewWork(page);
  await page.reload();
  await page.locator('#library:visible').waitFor();
  assert.deepEqual(await page.locator('#bookmarks h2').allTextContents(), ['工作']);
  assert.equal(await page.locator('#verified').textContent(), '已核对 1 条书签。');
  await page.locator('#back').click();
  await page.getByRole('button', { name: '返回连接页' }).click();
  assert.ok(await page.locator('#connect').isVisible());
  assert.ok(await page.locator('#view').isHidden());
  const { page: second } = await restart();
  const url = second.url();
  // 重启后先自动展示原表，主动回到连接页再验证合并确认前的只读查看。
  second.setDefaultTimeout(5000);
  await second.locator('#library:visible').waitFor();
  assert.deepEqual(await second.locator('#bookmarks h2').allTextContents(), ['工作']);
  await second.locator('#back').click();
  await second.locator('#finish').click();
  await review(second, '确认合并', 2);
  await viewWork(second);
  assert.equal(await second.locator('#cloud').textContent(), '1');
  await second.locator('#cancel').click();
  await second.goto(url + '?empty');
  await review(second, '使用已有书签', 1);
  await confirm(second, 1);
  await second.goto(url);
  await second.locator('#back').click();
  await second.locator('#finish').click();
  await review(second, '确认合并', 2);
  assert.equal(await second.locator('#duplicate').textContent(), '1');
  await confirm(second, 2);
  await second.locator('#view').click();
  assert.deepEqual(await second.locator('#bookmarks h2').allTextContents(), ['工作', '阅读']);
  assert.deepEqual(await second.locator('#bookmarks .tile strong').allTextContents(), ['示例资料', '示例资料', '=1+2']);
});
