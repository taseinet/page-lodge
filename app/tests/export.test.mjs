import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempDisposable, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { addGroup, append, deleteBook, emptyLibrary } from '../local/bookmarks.js';
import { build } from './build.mjs';
import { openExtension } from './chrome.cjs';

const settings = page => page.locator('#tools [data-do="settings"]').click();
const exportButton = page => page.locator('dialog [data-do="export"]');
const folder = '工作 / A & B <資料>';
const title = '一份 "文档" & <script>测试</script>';
const url = 'https://example.invalid/path?a=1&b=2#part';

function sample() {
  const data = emptyLibrary();
  const work = addGroup(data, folder), home = addGroup(data, 'Home');
  append(data, work, title, url);
  append(data, work, '日本語', 'http://example.invalid/ja');
  append(data, home, title, url);
  append(data, home, '回收站内容', 'https://example.invalid/removed');
  deleteBook(data, home.items[1].bookId);
  data.independentOrder = true;
  data.deviceGroupOrder = [home.id, work.id];
  data.deviceOrders[work.id] = work.items.map(item => item.id).reverse();
  data.includedGroups = [home.id];
  return data;
}

async function download(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
  assert.match(file.suggestedFilename(), /\.html$/);
  const html = await readFile(await file.path(), 'utf8');
  assert.match(html, /^<!DOCTYPE NETSCAPE-Bookmark-file-1>/);
  assert.doesNotMatch(html, /<script|回收站内容|\/removed|deviceOrders|includedGroups/i);
  const parsed = await page.evaluate(text => window.parseBookmarkHTML(text), html);
  assert.deepEqual(parsed, { invalid: 0, items: [
    { title, url, folder: 'Home' },
    { title: '日本語', url: 'http://example.invalid/ja', folder },
    { title, url, folder }
  ] });
  return html;
}

test('E26 扩展导出按本机两级顺序保留全部入口，原型可导入并再次导出', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-export-'));
  await build(tmp.path, '000000000000-offline-test.apps.googleusercontent.com');
  const { page } = await openExtension(t, tmp.path);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  await settings(page);
  await exportButton(page).click();
  assert.match(await page.locator('dialog .error:visible').textContent(), /还没有可导出的书签/);
  await page.evaluate(async data => {
    const library = await (await import('./storage.js')).openLibrary();
    await library.write(null, next => Object.assign(next, data));
    library.close();
  }, sample());
  await page.reload();
  await page.locator('.filter').getByText('Home').click();
  await page.locator('#query').fill('没有匹配的词');
  await settings(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [lang, label] of [['zh-CN', '导出书签 HTML'], ['ja', 'ブックマークを HTML に書き出す'], ['en', 'Export bookmarks as HTML']]) {
    await page.locator('dialog select[name=language]').selectOption(lang);
    assert.equal(await exportButton(page).innerText(), label);
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const html = await download(page);
  assert.equal(await page.locator('#query').inputValue(), '没有匹配的词');
  assert.equal(await page.locator('.filter.active').textContent(), 'Home');

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const prototype = await browser.newPage({ offline: true, viewport: { width: 320, height: 640 } });
  prototype.setDefaultTimeout(6000);
  await prototype.goto(new URL('../prototype/index.html', import.meta.url).href);
  await prototype.evaluate(data => localStorage.setItem('pagelodge.demo.v2', JSON.stringify(data)), emptyLibrary());
  await prototype.reload();
  await settings(prototype);
  await exportButton(prototype).click();
  assert.ok(await prototype.locator('dialog .error:visible').evaluate(el =>
    el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom + 1));
  await prototype.keyboard.press('Escape');
  const choose = async () => {
    await settings(prototype);
    await prototype.locator('dialog [data-do="import"]').click();
    await prototype.locator('dialog input[type=file]').setInputFiles({
      name: '测试.html', mimeType: 'text/html', buffer: Buffer.from(html)
    });
    return prototype.locator('dialog .notice:visible').textContent();
  };
  assert.match(await choose(), /待导入 3 条.*重复 0 条/);
  await prototype.locator('dialog button[type=submit]').click();
  await settings(prototype);
  assert.equal(await download(prototype), html);
  assert.match(await choose(), /待导入 0 条.*重复 3 条/);
});
