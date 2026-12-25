import assert from 'node:assert/strict';
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { openExtension } from './chrome.cjs';
import { build, output } from './build.mjs';

const research = '研究・設計 / International collaboration and reference materials';
const dev = '研究・開発';
const url = 'https://example.invalid/Specs/2026';
const title = '设计手册・概要';

async function checkSearch(page) {
  page.setDefaultTimeout(5000);
  const dialog = page.locator('dialog');
  const submit = dialog.locator('button[type=submit]');
  const search = dialog.locator('input[type=search]');
  const group = dialog.locator('select[name=group]');
  const chosen = () => group.locator('option:checked').textContent();
  const save = async () => {
    await submit.click();
    await dialog.waitFor({ state: 'hidden' });
  };
  for (const name of [dev, research]) {
    await page.locator('.book-tools [data-do=category]').click();
    await dialog.locator('[name=title]').fill(name);
    await save();
  }
  await page.setViewportSize({ width: 320, height: 600 });
  await page.locator('.chunk').filter({ hasText: dev }).locator('.head [data-do=quickAdd]').click();
  await dialog.locator('[name=url]').fill(url);
  await dialog.locator('[name=title]').focus();
  await dialog.locator('[name=title]').fill(title);
  assert.equal(await chosen(), dev);
  assert.equal(await search.getAttribute('aria-label'), '查找分类');
  await search.fill('不存在的分类');
  assert.ok(await group.isDisabled());
  assert.equal(await chosen(), '没有匹配的分类');
  await submit.click();
  assert.ok(await dialog.isVisible());
  await search.press('Escape');
  assert.equal(await chosen(), dev);
  await search.fill('REFERENCE　設計');
  assert.deepEqual(await group.locator('option').allTextContents(), [research]);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await search.press('Enter');
  assert.ok(await group.evaluate(el => el === document.activeElement));
  await save();

  const query = page.locator('#query');
  const matches = page.locator('[data-group] .tile a .ellipsis');
  const terms = '  SPECS　 研究  概要  设计 ';
  await query.fill(terms);
  assert.deepEqual(await matches.allTextContents(), [title]);
  await query.fill(terms + ' 缺少');
  assert.equal(await matches.count(), 0);
  await query.fill(terms);
  await page.locator('.filter').filter({ hasText: dev }).click();
  assert.equal(await matches.count(), 0);
  await page.locator('.filter').first().click();
  assert.equal(await query.inputValue(), terms);
  assert.deepEqual(await matches.allTextContents(), [title]);
  await page.locator('[data-group] .tile a').press('Shift+F10');
  await page.locator('#menu [data-do=book]').click();
  assert.equal(await chosen(), research);
  await search.fill('開発');
  await search.press('ArrowDown');
  assert.equal(await chosen(), dev);
  await save();
  assert.equal(await page.locator('.chunk').filter({ hasText: dev }).locator('.tile a').getAttribute('href'), url);

  for (const [locale, label, empty] of [
    ['ja', 'カテゴリを検索', '一致するカテゴリがありません'],
    ['en', 'Find a category', 'No matching categories']
  ]) {
    await page.locator('#tools [data-do=settings]').click();
    await dialog.locator('[name=language]').selectOption(locale);
    await page.keyboard.press('Escape');
    await page.locator('.book-tools [data-do=book]').click();
    assert.equal(await search.getAttribute('aria-label'), label);
    await search.fill('研究');
    assert.deepEqual(await group.locator('option').allTextContents(), [dev, research]);
    await search.fill('不一致');
    assert.equal(await chosen(), empty);
    await search.fill('');
    assert.ok(await group.isEnabled());
    await search.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
}

test('E05、E42 扩展按多关键词筛选书签，添加与编辑时用键盘查找分类', async t => {
  const { page } = await openExtension(t, output);
  await checkSearch(page);
});

test('E05、E42 离线原型保留分类范围、三语筛选和原文', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.goto(new URL('../prototype/index.html', import.meta.url).href);
  await checkSearch(page);
});

test('E06 保存前按完整网址列出全部分类，保留草稿并避免重复入口', async t => {
  const { page } = await openExtension(t, output);
  page.setDefaultTimeout(5000);
  const dialog = page.locator('dialog');
  const name = dialog.locator('[name=title]');
  const address = dialog.locator('[name=url]');
  const hint = dialog.locator('.duplicate');
  const save = async () => {
    await dialog.locator('button[type=submit]').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const original = '内部 <示例> & 説明';
  const target = 'https://example.invalid/a?p=1&b=2#top';
  const add = () => page.locator('.book-tools [data-do=book]').click();
  await add();
  await address.fill(target);
  await name.fill(original);
  await dialog.locator('[name=firstGroup]').fill('办公');
  await save();
  for (const label of ['资料', '調査']) {
    await page.locator('.book-tools [data-do=category]').click();
    await name.fill(label);
    await save();
  }
  await add();
  await address.fill(target);
  await dialog.locator('[name=group]').selectOption({ label: '资料' });
  await save();
  await add();
  await name.fill('临时名称');
  await dialog.locator('input[type=search]').fill('办公');
  await address.fill('https://EXAMPLE.invalid:443/a?p=1&b=2#top');
  assert.match(await hint.innerText(), /内部 <示例> & 説明.*办公.*资料.*添加副本/);
  assert.equal(await name.inputValue(), original);
  assert.ok(!await name.isEditable());
  for (const other of [target + '-2', target.replace('p=1', 'p=2')]) {
    await address.fill(other);
    assert.ok(await hint.isHidden());
    assert.equal(await name.inputValue(), '临时名称');
    assert.ok(await name.isEditable());
  }
  await address.fill(target);
  const addCopy = dialog.getByRole('button', { name: '添加副本' });
  assert.ok(await addCopy.isDisabled());
  await dialog.locator('input[type=search]').fill('調査');
  assert.ok(await addCopy.isEnabled());
  await save();
  assert.deepEqual(await page.locator('.tile a .ellipsis').allTextContents(), Array(3).fill(original));
  await add();
  await address.fill(target);
  assert.match(await hint.innerText(), /办公.*资料.*調査.*所有分类都已有/);
  assert.ok(await addCopy.isDisabled());
});

const host = 'www.guide.invalid';
const incoming = `https://${host}/guide?v=1#top`;
const shared = `https://${host}/index?a=1&b=2#intro`;
const relatedUrls = [shared, `http://${host}/chapter`, `https://${host}:8443/start`, `https://${host}/guide/help`];

async function checkRelated(page) {
  const dialog = page.locator('dialog');
  const address = dialog.locator('[name=url]');
  const name = dialog.locator('[name=title]');
  const related = dialog.locator('.related');
  const rows = related.locator('li:visible');
  const toggle = related.locator('button');
  const save = async () => {
    await dialog.locator('button[type=submit]').click();
    await dialog.waitFor({ state: 'hidden' });
  };

  // 两个分类共用首条书签。其余干扰项只改变参数、锚点或主机名。
  const excluded = [incoming.replace('v=1', 'v=2'), incoming.replace('#top', '#end'),
    'https://guide.invalid/other', 'https://news.guide.invalid/other', 'https://www.guide.invalid.example/other'];
  const link = (href, text) => `<DT><A HREF="${href.replaceAll('&', '&amp;')}">${text}</A>`;
  const first = link(shared, '索引 &lt;mark&gt;原文&lt;/mark&gt; &amp; "案内"');
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
    <DT><H3>阅读 &amp; 资料</H3><DL><p>${first}
    ${[...relatedUrls.slice(1), ...excluded].map((href, i) => link(href, '示例' + i)).join('')}</DL><p>
    <DT><H3>分類 &lt;二&gt;</H3><DL><p>${first}</DL><p></DL><p>`;
  await page.locator('#tools [data-do=settings]').click();
  await dialog.locator('[data-do=import]').click();
  await dialog.locator('input[type=file]').setInputFiles({
    name: '同域示例.html', mimeType: 'text/html', buffer: Buffer.from(html)
  });
  await save();
  await page.locator('.book-tools [data-do=book]').click();
  const draft = '自填名称 & 手册';
  await name.fill(draft);
  await address.fill(incoming);
  await related.waitFor();
  assert.equal(await rows.count(), 3);
  assert.match(await toggle.innerText(), /查看全部/);
  await toggle.click();
  assert.match(await toggle.innerText(), /收起/);
  assert.equal(await rows.count(), 4);
  const targets = await rows.locator('a[target="_blank"]').evaluateAll(links => links.map(a => a.href));
  assert.deepEqual(targets.sort(), [...relatedUrls].sort());
  const index = rows.filter({ hasText: '索引' });
  const text = await index.innerText();
  for (const value of ['索引 <mark>原文</mark> & "案内"', '阅读 & 资料', '分類 <二>']) {
    assert.ok(text.includes(value), text);
  }
  assert.equal(await index.locator('mark').count(), 0);
  await toggle.click();
  assert.equal(await rows.count(), 3);
  assert.equal(await name.inputValue(), draft);

  await address.fill(shared);
  await dialog.locator('.duplicate').waitFor();
  assert.ok(await related.isHidden());
  assert.ok(!await name.isEditable());
  await address.fill('https://other.invalid/');
  assert.ok(await related.isHidden());
  assert.ok(await dialog.locator('.duplicate').isHidden());
  await address.fill(incoming);
  await related.waitFor();
  assert.equal(await name.inputValue(), draft);
  assert.ok(await name.isEditable());
  await dialog.locator('[name=group]').selectOption({ label: '分類 <二>' });
  await save();
  const saved = page.locator(`[data-group] .tile a[href="${incoming}"]`);
  assert.equal(await saved.locator('.ellipsis').textContent(), draft);
  await saved.press('Shift+F10');
  await page.locator('#menu [data-do=book]').click();
  await address.fill(`https://${host}/edit`);
  assert.ok(await related.isHidden(), '编辑书签时不显示同域推荐');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: '放弃修改' }).click();
  await dialog.waitFor({ state: 'hidden' });
}

test('E06 同域不同路径仅在添加和右键收藏时提示，按完整网址去重并保留草稿', async t => {
  // 只在临时统一包中捕获菜单回调，沿用真实的收藏窗口和扩展消息。
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-related-'));
  await build(tmp.path, '000000000000-offline-test.apps.googleusercontent.com');
  const bg = join(tmp.path, 'google-background.js');
  await writeFile(bg, `
    const clicks = chrome.contextMenus.onClicked;
    const listen = clicks.addListener.bind(clicks);
    clicks.addListener = handler => { globalThis.collect = handler; listen(handler); };
  ` + await readFile(bg, 'utf8'));
  const { page, context } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(6500);
  await checkRelated(page);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const pageUrl = `https://${host}/from-menu`;
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    worker.evaluate(pageUrl => globalThis.collect({ menuItemId: 'pagelodge-collect', pageUrl }), pageUrl)
  ]);
  await popup.setViewportSize({ width: 484, height: 504 });
  assert.equal(await popup.locator('dialog [name=url]').inputValue(), pageUrl);
  await popup.locator('dialog .related').waitFor();
  assert.equal(await popup.locator('dialog .related li:visible').count(), 3);
  assert.ok(await popup.locator('dialog').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
  await popup.locator('dialog [name=title]').fill('从网页收藏');
  await Promise.all([popup.waitForEvent('close'), popup.locator('dialog button[type=submit]').click()]);
  await page.locator(`[data-group] .tile a[href="${pageUrl}"]`).waitFor();
});

test('E06 离线原型的同域提示区分 www、路径与完整网址，分类和名称按原文显示', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(6500);
  await page.goto(new URL('../prototype/index.html', import.meta.url).href);
  await checkRelated(page);
  // 在本机拦截新标签页的导航，不访问外部网站。
  await page.context().route('https://www.guide.invalid/**', route =>
    route.fulfill({ contentType: 'text/html;charset=utf-8', body: '<title>测试书签</title>' }));
  await page.locator('.book-tools [data-do=book]').click();
  const draft = '尚未保存的输入';
  await page.locator('dialog [name=url]').fill('https://www.guide.invalid/anything');
  await page.locator('dialog [name=title]').fill(draft);
  const [opened] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 5000 }),
    page.locator('dialog .related a').first().click()
  ]);
  await opened.waitForLoadState('domcontentloaded');
  assert.equal(await opened.title(), '测试书签');
  assert.equal(await opened.evaluate(() => window.opener), null);
  await opened.close();
  assert.equal(await page.locator('dialog [name=title]').inputValue(), draft);
  assert.ok(await page.locator('dialog').isVisible());
});
