import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtempDisposable, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, extensionVersion } from './build.mjs';
import { extensionId, scope } from './google-config.mjs';
import { openExtension } from './chrome.cjs';

const client = '000000000000-offline-test.apps.googleusercontent.com';
test('统一交付包的权限、资源和真实后台启动，未点击连接不请求授权', async t => {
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
  assert.deepEqual(manifest.permissions.sort(), ['alarms','favicon','identity']);
  assert.deepEqual(manifest.host_permissions, ['https://www.googleapis.com/*','https://sheets.googleapis.com/*']);
  assert.deepEqual(manifest.oauth2, { client_id: client, scopes: [scope] });
  assert.equal(manifest.chrome_url_overrides.newtab, 'index.html');
  assert.equal(manifest.background.service_worker, 'google-background.js');
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 5000 });
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 0);
  await page.locator('[data-do=localOnly]').click();
  await page.reload();
  await page.locator('[data-do=syncOptions]').waitFor();
  assert.equal(await page.locator('#sync-welcome').count(), 0);
});

test('统一新标签页实际运行扩展后台，模拟授权与表格，确认后首次写入、编辑、停止同步', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-mock-'));
  await build(tmp.path, client);
  for (const file of ['google-fake.mjs','google-config.mjs']) {
    await copyFile(new URL(file, import.meta.url), join(tmp.path, file));
  }
  const bg = join(tmp.path, 'google-background.js');
  const source = await readFile(bg, 'utf8');
  const mock = "import { fakeGoogle } from './google-fake.mjs';\nconst provider = globalThis.provider = fakeGoogle();\n";
  const code = source.replace('identity: chrome.identity, request: fetch', 'identity: provider.identity, request: provider.request');
  assert.notEqual(code, source);
  await writeFile(bg, mock + code);
  const { page, context } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(7000);
  const state = page.locator('#tools [data-do=syncOptions]');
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
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const writes = () => worker.evaluate(() => provider.calls.filter(item => item.method === 'POST').length);
  assert.equal(await writes(), 0);
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  assert.match(await page.locator('.sync-connection').innerText(), /测试用户/);
  assert.equal(await writes(), 0);
  await submit();
  await state.filter({ hasText: '已同步' }).waitFor();
  assert.equal(await writes(), 3);
  await add('two');
  await state.filter({ hasText: '已同步' }).waitFor();
  assert.equal(await writes(), 4);
  assert.equal(await worker.evaluate(() => provider.files.length), 1);
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 1);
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
  assert.equal(await writes(), 4);
  assert.equal(await page.locator('.tile').count(), 3);
});
