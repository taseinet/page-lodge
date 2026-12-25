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

test('E12 导出默认不带备注，主动勾选则每个入口携带转义原文，空白扩展重新导入仍共用', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-notes-'));
  await build(tmp.path);
  const { page } = await openExtension(t, tmp.path);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  const data = sample();
  const note = '  续费 & 期限\n\n</DD><img src="https://example.invalid/image">\n請求書 😄\n ';
  const book = Object.values(data.books).find(item => item.url === url);
  book.note = note;
  await page.evaluate(async data => {
    const library = await (await import('./storage.js')).openLibrary();
    await library.write(null, next => Object.assign(next, data));
    library.close();
  }, data);
  await page.reload();
  await page.setViewportSize({ width: 320, height: 540 });
  const exportHTML = async (language, label, withNotes) => {
    await settings(page);
    await page.locator('dialog select[name=language]').selectOption(language);
    await exportButton(page).click();
    const checkbox = page.getByRole('checkbox', { name: label });
    assert.ok(!await checkbox.isChecked());
    if (withNotes) await checkbox.check();
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('dialog button[type=submit]').click()]);
    return readFile(await file.path(), 'utf8');
  };
  const plain = await exportHTML('zh-CN', '包含书签备注', false);
  assert.doesNotMatch(plain, /<DD>|续费|請求書/);
  const html = await exportHTML('ja', 'ブックマークのメモを含める', true);
  assert.equal(html.match(/<DD>/g).length, 2);
  assert.doesNotMatch(html, /<img|<script|回收站内容|deviceOrders|includedGroups/);
  assert.equal(await exportHTML('en', 'Include bookmark notes', false), plain);

  const other = (await openExtension(t, tmp.path)).page;
  other.setDefaultTimeout(6000);
  await other.locator('.book-tools').waitFor();
  const submit = other.locator('dialog button[type=submit]');
  const choose = async file => {
    await settings(other);
    await other.locator('dialog [data-do=import]').click();
    await other.locator('dialog input[type=file]').setInputFiles({
      name: '往返验证.html', mimeType: 'text/html', buffer: Buffer.from(file)
    });
    await other.locator('dialog section .notice').first().waitFor();
  };
  const read = () => other.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    try { return await library.read(); } finally { library.close(); }
  });
  await choose(html);
  assert.ok(await other.locator('[name=importNotes]').isChecked());
  assert.ok(await other.locator('.import-notes details').isHidden());
  await submit.click();
  await other.locator('dialog').waitFor({ state: 'hidden' });
  const restored = await read();
  const copies = restored.groups.flatMap(group => group.items).map(item => restored.books[item.bookId]).filter(item => item.url === url);
  assert.equal(copies.length, 2);
  assert.equal(copies[0].id, copies[1].id);
  assert.equal(copies[0].note, note);
  assert.equal(copies[0].title, title);
  assert.doesNotMatch(JSON.stringify(restored), /includeNotes|importNotes|source-0/);
  await choose(plain);
  assert.ok(await other.locator('[name=importNotes]').isHidden());
  assert.ok(await submit.isDisabled());
  await other.keyboard.press('Escape');
  assert.deepEqual(await read(), restored);
});

test('E12 导入使本机备注进入模拟同步时提前提示，后续只补空备注也能同步', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-import-'));
  await build(tmp.path);
  const { page } = await openExtension(t, tmp.path);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  const data = emptyLibrary();
  const home = addGroup(data, '个人'), work = addGroup(data, '工作');
  append(data, home, '本机收藏', url);
  data.books[home.items[0].bookId].note = '只在本机填写';
  append(data, work, '工作资料', 'https://example.invalid/work');
  data.includedGroups = [work.id];
  await page.evaluate(async data => {
    const library = await (await import('./storage.js')).openLibrary();
    const saved = await library.write(null, next => Object.assign(next, data));
    await library.preview.confirm(saved.revision, () => {}, null);
    library.close();
  }, data);
  await page.reload();
  const shared = () => page.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    try {
      await library.preview.flush();
      return (await library.preview.table()).shared;
    } finally { library.close(); }
  });
  const preview = async entry => {
    await settings(page);
    await page.locator('dialog [data-do=import]').click();
    await page.locator('dialog input[type=file]').setInputFiles({
      name: '工作.html', mimeType: 'text/html', buffer: Buffer.from('<DL><DT><H3>工作</H3><DL><DT>' + entry + '</DL></DL>')
    });
    await page.locator('dialog section .notice').first().waitFor();
  };
  const submit = page.locator('dialog button[type=submit]');
  const warning = page.locator('dialog .sync-warning');
  const include = page.locator('dialog [name=importNotes]');
  const original = await shared();
  assert.doesNotMatch(JSON.stringify(original), /个人|只在本机填写/);
  await preview(`<A HREF="${url}">文件标题</A><DD>文件备注</DD>`);
  assert.ok(await warning.isVisible());
  await include.uncheck();
  assert.ok(await warning.isVisible());
  await page.keyboard.press('Escape');
  assert.deepEqual(await shared(), original);
  await preview(`<A HREF="${url}">文件标题</A>`);
  assert.ok(await include.isHidden());
  assert.ok(await warning.isVisible());
  await submit.click();
  await page.locator('dialog').waitFor({ state: 'hidden' });
  const moved = await shared();
  assert.deepEqual(moved.groups.map(g => g.name), ['工作']);
  assert.equal(Object.values(moved.books).find(b => b.url === url).note, '只在本机填写');
  await preview('<A HREF="https://example.invalid/work">同网址</A><DD>補足&#10;確認済み</DD>');
  assert.ok(await warning.isHidden());
  assert.ok(await include.isChecked());
  await include.uncheck();
  assert.ok(await submit.isDisabled());
  await include.check();
  await submit.click();
  await page.locator('dialog').waitFor({ state: 'hidden' });
  const filled = await shared();
  assert.deepEqual(filled.groups, moved.groups);
  assert.equal(Object.values(filled.books).find(b => b.url.endsWith('/work')).note, '補足\n確認済み');
  assert.doesNotMatch(JSON.stringify(filled), /个人|importNotes|includeNotes|文件备注/);
});
