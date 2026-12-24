import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { openExtension } from './chrome.cjs';
import { output } from './build.mjs';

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
