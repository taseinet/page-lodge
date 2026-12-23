import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { assets } from './build.mjs';
import { preview } from './dev.mjs';

test('网页预览只提供界面文件，样式热更新保留草稿，脚本更新后页面自动重载', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pagelodge-preview-'));
  const files = new Map(assets);
  for (const name of ['style.css', 'workspace.js']) {
    const copy = join(root, name);
    await writeFile(copy, await readFile(files.get(name)));
    files.set(name, copy);
  }
  const server = preview(files).listen(0, '127.0.0.1');
  let browser;
  t.after(async () => {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  for (const path of ['/_private/', '/AGENTS.md', '/tests/dev.mjs', '/%2e%2e%2fREADME.md']) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await page.locator('.book-tools [data-do="book"]').click();
  await page.locator('[name="title"]').fill('临时输入');
  await page.waitForFunction(() => performance.getEntriesByName(location.origin + '/reload.js').length > 0);
  await writeFile(files.get('style.css'), '\n:root{--preview-test:1}', { flag: 'a' });
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--preview-test') === '1');
  assert.equal(await page.locator('dialog[open] [name="title"]').inputValue(), '临时输入');
  await writeFile(files.get('workspace.js'), '\ndocument.body.dataset.reloaded = "yes";', { flag: 'a' });
  await page.locator('body[data-reloaded=yes] .board').waitFor();
  assert.deepEqual(errors, []);
});

test('网页预览仅向缺图书签的原站请求根图标，推荐复用图标且不影响打开', async t => {
  const server = preview().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(async () => {
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  const page = await browser.newPage();
  const icons = [], errors = [];
  // Chrome 会对 /favicon.ico 做特殊处理，使用独立回环站点接收真实图片请求。
  const panelSite = createServer((request, response) => {
    if (request.url === '/login?key=demo') {
      return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<link rel="icon" href="data:,">');
    }
    icons.push([request.url, request.headers.referer]);
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="green"/></svg>');
  }).listen(0, '127.0.0.1');
  await once(panelSite, 'listening');
  t.after(() => panelSite.close());
  const opened = 'http://127.0.0.1:' + panelSite.address().port + '/login?key=demo#section';
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await page.locator('[data-do="settings"]').click();
  await page.locator('dialog [data-do="import"]').click();
  const body = `<DL><DT><A HREF="${opened}">面板</A><DT><A HREF="https://chatgpt.com/">内置</A>
    <DT><A HREF="${origin}/a">未命中</A></DL>`;
  await page.locator('dialog input[type="file"]').setInputFiles({
    name: '图标.html', mimeType: 'text/html', buffer: Buffer.from(body)
  });
  await page.locator('dialog button[type="submit"]').click();
  const panel = page.locator('[data-group] a').first();
  await panel.locator('.site img').waitFor();
  const popup = page.waitForEvent('popup');
  await panel.click();
  assert.equal((await popup).url(), opened);
  await page.locator('.recommendations .site img').waitFor();
  assert.equal(await page.locator('.tile canvas').count(), 2);
  assert.equal(await page.locator('.tile .initial').innerText(), '未');
  assert.deepEqual(icons, [['/favicon.ico', undefined]]);
  assert.deepEqual(errors, []);
});
