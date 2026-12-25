import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtempDisposable, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, extensionVersion } from './build.mjs';
import { extensionId } from './google-config.mjs';
import { openExtension } from './chrome.cjs';

const client = '000000000000-offline-test.apps.googleusercontent.com';
test('统一交付包的权限、资源和真实后台启动，工具栏打开书签页且不请求授权', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-package-'));
  await build(tmp.path, client);
  const paths = await readdir(tmp.path, { recursive: true });
  for (const name of paths) {
    assert.doesNotMatch(name, /\.(woff2?|ttf|otf|ttc|eot)$|transfer-local|preview|fake|google-page|reload|google-probe/i);
    if (!/\.(css|js|mjs|svg|html|json)$/.test(name)) continue;
    const source = await readFile(join(tmp.path, name), 'utf8');
    assert.doesNotMatch(source, /@font-face|@import\s|data:font|fonts\.(googleapis|gstatic)|demo@example|离线验证|模拟表|pagelodge-probe/);
  }
  const { page, context } = await openExtension(t, tmp.path);
  await page.locator('#sync-welcome').waitFor({ timeout: 5000 });
  const manifest = await page.evaluate(() => chrome.runtime.getManifest());
  assert.equal(new URL(page.url()).hostname, extensionId);
  assert.equal(manifest.version, extensionVersion.version);
  assert.deepEqual(manifest.permissions.sort(), ['alarms','contextMenus','favicon','identity','storage']);
  assert.deepEqual(manifest.host_permissions, ['https://www.googleapis.com/*','https://sheets.googleapis.com/*']);
  assert.equal(manifest.oauth2, undefined);
  assert.equal(await readFile(join(tmp.path, 'google-client.js'), 'utf8'), 'export const clientId = "' + client + '";\n');
  assert.equal(manifest.chrome_url_overrides.newtab, 'index.html');
  assert.deepEqual(manifest.action, { default_icon: manifest.icons, default_title: manifest.name });
  assert.equal(manifest.background.service_worker, 'google-background.js');
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 5000 });
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 0);
  await page.locator('[data-do=localOnly]').click();
  await page.reload();
  await page.locator('[data-do=syncOptions]').waitFor();
  assert.equal(await page.locator('#sync-welcome').count(), 0);

  // 从浏览器管理页触发实际的工具栏操作，确认保留原标签并打开同一份书签。
  await page.goto('chrome://extensions/');
  const before = context.pages().length;
  const browser = await context.browser().newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const target = targetInfos.find(item => item.url === page.url());
  assert.ok(target, '未找到扩展管理标签页');
  assert.ok(await worker.evaluate(() => chrome.action.isEnabled()));
  const [bookmarks] = await Promise.all([
    context.waitForEvent('page', { timeout: 5000 }),
    browser.send('Extensions.triggerAction', { id: extensionId, targetId: target.targetId })
  ]);
  await bookmarks.locator('.book-tools').waitFor({ timeout: 5000 });
  assert.equal(bookmarks.url(), 'chrome-extension://' + extensionId + '/index.html');
  assert.equal(await bookmarks.evaluate(async () => (await chrome.tabs.getCurrent()).active), true);
  assert.equal(context.pages().length, before + 1);
  assert.equal(page.url(), 'chrome://extensions/');
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 0);
});

async function buildMock(path) {
  await build(path, client);
  for (const file of ['google-fake.mjs','google-config.mjs']) {
    await copyFile(new URL(file, import.meta.url), join(path, file));
  }
  const bg = join(path, 'google-background.js');
  const source = await readFile(bg, 'utf8');
  // 跨浏览器进程只保留模拟云端文件。令牌交给真实的会话存储管理。
  await writeFile(bg, `
    import { fakeGoogle } from './google-fake.mjs';
    const provider = globalThis.provider = fakeGoogle();
    globalThis.fetch = provider.request;
    globalThis.grants = 0;
    chrome.identity.launchWebAuthFlow = async ({ url }) => {
      globalThis.grants++;
      const params = new URL(url).searchParams;
      return params.get('redirect_uri') + '#' + new URLSearchParams({
        state: params.get('state'), scope: params.get('scope'), token_type: 'Bearer',
        access_token: 'offline-test', expires_in: '3600'
      });
    };
  ` + source);
}

test('原地升级后重新核对旧版暂停的原表，授权前不写入，异常未解除时继续保护本机修改', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-upgrade-'));
  await buildMock(tmp.path);
  const path = join(tmp.path, 'manifest.json');
  const current = await readFile(path, 'utf8');
  await writeFile(path, JSON.stringify({ ...JSON.parse(current), version: '26.12.24.4' }));
  let { page, context, restart } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(7000);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const state = () => page.locator('#tools [data-do=syncOptions]');
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  await page.locator('dialog button[type=submit]').click();
  await state().filter({ hasText: '已同步' }).waitFor();
  // 临时包仅改变清单版本。让模拟表头不完整，产生与旧版不识别新字段相同的暂停状态。
  const table = await worker.evaluate(() => {
    const saved = structuredClone(provider.files[0]);
    provider.files[0].rows[0].pop();
    return saved;
  });
  await page.locator('.book-tools [data-do=category]').click();
  await page.locator('dialog [name=title]').fill('本机待上传');
  await page.locator('dialog button[type=submit]').click();
  await state().filter({ hasText: '已暂停' }).waitFor();
  await state().click();
  await page.getByText(/无法核对原表/).waitFor();

  await writeFile(path, current);
  ({ page, context } = await restart());
  context.setDefaultTimeout(7000);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await page.waitForFunction(async () => {
    const { openLibrary } = await import('./storage.js');
    const library = await openLibrary();
    try { return (await library.read()).google.issue === 'authorization'; }
    finally { library.close(); }
  });
  await state().click();
  await page.locator('dialog [data-do=reauthorize]').waitFor();
  assert.deepEqual(await worker.evaluate(() => [grants, provider.calls.length]), [0, 0]);
  await worker.evaluate(file => {
    file.rows[0].pop();
    provider.files.push(file);
  }, table);
  await page.locator('dialog [data-do=reauthorize]').click();
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await state().click();
  await page.getByText(/无法核对原表/).waitFor();
  assert.equal(await worker.evaluate(() => provider.calls.some(c => c.method !== 'GET')), false);
  await worker.evaluate(file => { provider.files[0] = file; }, table);
  await page.locator('dialog [data-do=manualSync]').click();
  await state().filter({ hasText: '已同步' }).waitFor();
  const [saved] = await worker.evaluate(() => provider.files);
  assert.equal(saved.id, table.id);
  assert.equal(saved.rows.length, 2);
  assert.match(saved.rows[1][3], /本机待上传/);
});

test('跨版本遇到不支持的表格式，三语提示更新并保留本机修改', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-format-'));
  await buildMock(tmp.path);
  const { page, context } = await openExtension(t, tmp.path, 'index.html');
  context.setDefaultTimeout(7000);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  await page.locator('dialog button[type=submit]').click();
  const state = page.locator('#tools [data-do=syncOptions]');
  await state.filter({ hasText: '已同步' }).waitFor();
  await worker.evaluate(() => {
    provider.files[0].appProperties.version = '2';
    provider.calls.length = 0;
  });
  await state.click();
  await page.locator('dialog [data-do=manualSync]').click();
  await state.filter({ hasText: '已暂停' }).waitFor();
  for (const [language, text] of [['zh-CN', /请更新页栈.*本机修改已保留/],
    ['ja', /PageLodge を更新.*端末に保存/], ['en', /Update PageLodge.*saved on this device/]]) {
    await page.locator('#tools [data-do=settings]').click();
    await page.locator('dialog [name=language]').selectOption(language);
    await page.locator('dialog [data-do=syncOptions]').click();
    await page.locator('.sync-connection').filter({ hasText: text }).waitFor();
    for (const [width, zoom] of [[320, 1], [1152, 0.8], [1440, 2]]) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
      await page.waitForFunction(expected => Math.abs(innerWidth - expected) <= 1, width / zoom);
      assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.ok(await page.locator('dialog [data-do=manualSync]').isEnabled());
    }
    await page.keyboard.press('Escape');
  }
  assert.ok(await worker.evaluate(() => provider.calls.every(call => call.method === 'GET')));
});

test('E15 关闭书签页后，快捷收藏取消不上传，保存后按选定范围同步', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-collect-sync-'));
  await buildMock(tmp.path);
  const bg = join(tmp.path, 'google-background.js');
  const source = await readFile(bg, 'utf8');
  await writeFile(bg, source.replace('chrome.contextMenus.onClicked.addListener(',
    'chrome.contextMenus.onClicked.addListener(globalThis.collect = '));
  const { page, context } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(7000);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  for (const name of ['云端', '本地']) {
    await page.locator('.book-tools [data-do=category]').click();
    await page.locator('dialog [name=title]').fill(name);
    await page.locator('dialog button[type=submit]').click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
  }
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  await page.locator('dialog .sync-group').filter({ hasText: '本地' }).locator('input').uncheck();
  await page.locator('dialog button[type=submit]').click();
  await page.locator('#tools [data-do=syncOptions]').filter({ hasText: '已同步' }).waitFor();
  await page.goto('chrome://extensions/');
  const writes = () => worker.evaluate(() => provider.calls.filter(item => item.method === 'POST').length);
  const before = await writes();
  for (const name of ['取消', '本地', '云端']) {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      worker.evaluate(() => globalThis.collect({ menuItemId: 'pagelodge-collect', pageUrl: 'https://example.invalid/test' }))
    ]);
    const title = popup.locator('dialog [name=title]');
    if (name !== '云端') await title.fill('临时收藏');
    else assert.equal(await title.inputValue(), '临时收藏');
    assert.equal(await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'preview' })), undefined);
    if (name !== '云端') await popup.locator('textarea[name=note]').fill('本机备注\n续费与发票');
    if (name !== '取消') await popup.locator('dialog [name=group]').selectOption({ label: name });
    else await popup.locator('dialog .dialog-actions [data-do=close]').click();
    assert.equal(await popup.locator('.note-sync').isVisible(), name === '云端');
    assert.equal(await writes(), before);
    await Promise.all([popup.waitForEvent('close'), name === '取消'
      ? popup.locator('[data-discard]').click() : popup.locator('dialog button[type=submit]').click()]);
  }
  for (let i = 0; i < 100 && await writes() === before; i++) await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(await writes(), before + 1);
  assert.equal(await worker.evaluate(() => globalThis.grants), 1);
});

test('首次建表三语提示实际目录，目录已共享时拒绝写入并保留重试入口', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-folders-'));
  await buildMock(tmp.path);
  const { page, context } = await openExtension(t, tmp.path, 'index.html');
  context.setDefaultTimeout(7000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await worker.evaluate(() => provider.folders.push({
    id: 'home', name: 'PageLodge', parents: ['root'], mimeType: 'application/vnd.google-apps.folder',
    appProperties: { pageLodge: 'pagelodge-root-v2' }, capabilities: { canAddChildren: true },
    ownedByMe: true, shared: true, trashed: false
  }));
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [language, notice, error] of [
    ['zh-CN', /确认后/, /无法确认/], ['ja', /確認後/, /確認できません/], ['en', /Once you confirm/, /Couldn’t verify/]
  ]) {
    await page.locator('#tools [data-do=settings]').click();
    await page.locator('dialog [name=language]').selectOption(language);
    await page.locator('dialog [data-do=syncOptions]').click();
    await page.locator('dialog [data-do=connectGoogle]').click();
    await page.locator('#sync-summary').waitFor();
    const message = await page.locator('.sync-connection').innerText();
    assert.match(message, notice);
    assert.match(message, /PageLodge\/Bookmarks/);
    const submit = page.locator('dialog button[type=submit]');
    await submit.click();
    const warning = page.locator('dialog .error:visible').filter({ hasText: error });
    await warning.waitFor();
    assert.match(await warning.innerText(), /PageLodge\/Bookmarks/);
    assert.ok(await submit.isEnabled());
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.keyboard.press('Escape');
  }
  assert.equal(await worker.evaluate(() => provider.calls.some(item => item.method !== 'GET')), false);
});

test('统一新标签页模拟授权与表格，确认后写入，浏览器重启后重新授权找回原表并停止同步', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-mock-'));
  await buildMock(tmp.path);
  let { page, context, restart } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(7000);
  let state = page.locator('#tools [data-do=syncOptions]');
  const submit = async () => {
    await page.locator('dialog button[type=submit]').click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
  };
  const add = async (name, first = false) => {
    await page.locator('.book-tools [data-do=book]').click();
    await page.locator('dialog input[name=url]').fill('https://example.invalid/' + name);
    await page.locator('dialog input[name=title]').fill(name);
    if (first) await page.locator('dialog input[name=firstGroup]').fill('测试用分类');
    await submit();
  };
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  await add('one', true);
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const writes = () => worker.evaluate(() => provider.calls.filter(item => item.method === 'POST').length);
  assert.equal(await writes(), 0);
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  assert.match(await page.locator('.sync-connection').innerText(), /测试用户/);
  assert.match(await page.locator('.sync-connection').innerText(), /PageLodge\/Bookmarks/);
  assert.equal(await writes(), 0);
  await submit();
  await state.filter({ hasText: '已同步' }).waitFor();
  assert.equal(await writes(), 5);
  await add('two');
  await state.filter({ hasText: '已同步' }).waitFor();
  assert.equal(await writes(), 6);
  assert.equal(await worker.evaluate(() => provider.files.length), 1);
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 1);
  assert.equal(await worker.evaluate(() => globalThis.grants), 1);
  const existing = await worker.evaluate(() => provider.files);
  ({ page, context } = await restart());
  context.setDefaultTimeout(7000);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  state = page.locator('#tools [data-do=syncOptions]');
  await state.filter({ hasText: '已暂停' }).waitFor();
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  assert.equal(await worker.evaluate(() => globalThis.grants), 0);
  assert.equal(await worker.evaluate(() => provider.calls.length), 0);
  await worker.evaluate(files => { provider.files.push(...files); }, existing);
  assert.equal(await page.locator('.tile').count(), 2);
  await state.click();
  await page.locator('dialog [data-do=reauthorize]').click();
  await state.filter({ hasText: '已同步' }).waitFor();
  assert.equal(await worker.evaluate(() => globalThis.grants), 1);
  assert.deepEqual(await worker.evaluate(() => provider.files), existing);
  assert.equal(await writes(), 0);
  await state.click();
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const aligned = await page.locator('.sync-connection').evaluate(section => {
      const left = section.querySelector('[data-do=manualSync]').getBoundingClientRect();
      const right = section.querySelector('[data-do=disconnect]').getBoundingClientRect();
      return left.top === right.top && left.right < right.left && right.right <= section.getBoundingClientRect().right;
    });
    assert.ok(aligned, `视口宽 ${width} 时「立即同步」和「停止同步」应从左到右并排`);
  }
  await page.locator('dialog [data-do=disconnect]').click();
  await state.filter({ hasText: '本地模式' }).waitFor();
  await add('three');
  assert.equal(await writes(), 0);
  assert.equal(await page.locator('.tile').count(), 3);
});
