import assert from 'node:assert/strict';
import { once } from 'node:events';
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
