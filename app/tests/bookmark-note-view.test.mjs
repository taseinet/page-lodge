import assert from 'node:assert/strict';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build } from './build.mjs';
import { openExtension } from './chrome.cjs';
import { addGroup, append, deleteBook, emptyLibrary } from '../local/bookmarks.js';

const title = '费用中心・請求書と支払い方法の確認・Billing and payment information';
const url = 'https://guide.invalid/billing';
const note = '续费 😺\n<em>原文</em> & 费用\n' + '研究资料・支払い方法 '.repeat(6) + '优惠券 发票';
const oneLine = note.replaceAll('\n', ' ');
const groupTitle = '服务器・開発用サーバー';

async function prepare(page) {
  page.setDefaultTimeout(6000);
  const data = emptyLibrary();
  const first = addGroup(data, groupTitle), second = addGroup(data, '续费');
  first.glyph = second.glyph = 'folder';
  append(data, first, title, url).note = note;
  append(data, second, title, url);
  append(data, first, '帮助中心', 'https://guide.invalid/help').note = '按月\n结算';
  append(data, first, '无备注', 'https://guide.invalid/other');
  const removed = append(data, first, title, 'https://guide.invalid/trash');
  removed.note = note;
  deleteBook(data, removed.id);
  data.deletions = [];
  await page.locator('.book-tools').waitFor();
  await page.evaluate(async data => {
    if (location.protocol === 'file:') localStorage.setItem('pagelodge.demo.v2', JSON.stringify(data));
    else {
      const { openLibrary } = await import('./storage.js');
      const library = await openLibrary();
      await library.write(null, next => { Object.assign(next, data); });
      library.close();
    }
  }, data);
  await page.reload();
  await page.locator('[data-group] .note-toggle').first().waitFor();
}

async function checkCards(page) {
  const query = page.locator('#query');
  const tiles = page.locator('[data-group] .tile');
  const shared = tiles.filter({ has: page.locator(`a[href="${url}"]`) });
  const labels = shared.locator('.ellipsis');
  const first = shared.first(), toggle = first.locator('.note-toggle');
  assert.deepEqual(await labels.allTextContents(), [title, title]);
  assert.equal(await tiles.locator('.note-toggle').count(), 3);
  assert.ok(await tiles.nth(2).locator('a').evaluate(a => getComputedStyle(a).paddingRight === getComputedStyle(a).paddingLeft));
  await toggle.press('Space');
  assert.deepEqual(await labels.allTextContents(), [oneLine, title]);
  assert.equal(await first.locator('em').count(), 0);
  assert.equal(await toggle.getAttribute('aria-label'), '显示书签名称');
  assert.ok(await toggle.evaluate(button => button === document.activeElement));
  await tiles.nth(1).locator('.note-toggle').click();
  assert.equal(await tiles.nth(1).locator('.ellipsis').textContent(), '按月 结算');
  assert.equal(await page.locator('.recommendations').count(), 0);
  await first.locator('a').press('Shift+F10');
  await page.locator('#menu [data-do=book]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await first.locator('a').getAttribute('title'), title + ' · ' + url);

  await query.fill('费用');
  assert.deepEqual(await labels.allTextContents(), [title, title]);
  await query.fill('续费');
  assert.equal(await shared.first().locator('mark').textContent(), '续费');
  assert.equal(await labels.last().textContent(), title, '第二个入口仅靠分类名就能匹配');
  await query.fill('费用 发票');
  assert.equal(await shared.locator('[aria-pressed=true]').count(), 2);
  await query.fill('发票 续费 续费');
  assert.deepEqual(await first.locator('mark').allTextContents(), ['续费', '发票']);
  assert.match(await labels.first().textContent(), /^续费.*….*发票$/);
  await toggle.press('Enter');
  assert.equal(await labels.first().textContent(), title);
  await page.locator('.filter').filter({ hasText: groupTitle }).click();
  assert.deepEqual(await labels.allTextContents(), [title]);
  await query.fill('服务器　BILLING 费用 发票 优惠券');
  assert.match(await labels.first().textContent(), /优惠券 发票/);
  await query.fill('😺 <em>');
  assert.deepEqual(await first.locator('mark').allTextContents(), ['😺', '<em>']);
  assert.equal(await first.locator('em').count(), 0);
  await query.fill('发票 不存在');
  assert.equal(await tiles.count(), 0);
  await query.fill('');
  await page.locator('.filter').first().click();
  assert.deepEqual(await labels.allTextContents(), [oneLine, title]);
  assert.equal(await tiles.nth(1).locator('.ellipsis').textContent(), '按月 结算');
  await page.reload();
  await toggle.waitFor();
  assert.deepEqual(await labels.allTextContents(), [title, title]);
}

test('E12 原型卡片、推荐和相关列表独立切换，主体仍打开原网址，展开回收站可复制原文', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 640 } });
  await page.goto(new URL('../prototype/index.html', import.meta.url).href);
  await prepare(page);
  await checkCards(page);
  await page.context().route('https://guide.invalid/**', route =>
    route.fulfill({ contentType: 'text/html;charset=utf-8', body: '<title>本地测试</title>' }));
  const open = async link => {
    const [tab] = await Promise.all([page.context().waitForEvent('page', { timeout: 5000 }), link.click()]);
    await tab.waitForLoadState('domcontentloaded', { timeout: 5000 });
    assert.equal(tab.url(), url);
    assert.equal(await tab.title(), '本地测试');
    await tab.close();
  };
  const tile = page.locator('[data-group] .tile').first();
  await tile.locator('.note-toggle').click();
  await open(tile.locator('a'));
  const recommendation = page.locator('.recommendations .tile');
  assert.equal(await recommendation.locator('.ellipsis').textContent(), title);
  await recommendation.locator('.note-toggle').click();
  await tile.locator('.note-toggle').click();
  assert.equal(await recommendation.locator('.ellipsis').textContent(), oneLine);
  const counts = () => page.evaluate(() => JSON.parse(localStorage.getItem('pagelodge.demo.v2.clicks'))[0][1]);
  assert.equal(await counts(), 1);
  // Chrome 后台标签的首个请求不会经过 Playwright 路由。核对事件到达窗口时仍可导航，再阻止默认跳转。
  for (const [event, options, total] of [['auxclick', { button: 'middle' }, 2], ['click', { modifiers: ['Control'] }, 3]]) {
    await page.evaluate(type => window.addEventListener(type, event => {
      window.openAllowed = !event.defaultPrevented && event.target.closest('a')?.href;
      event.preventDefault();
    }, { once: true }), event);
    await recommendation.locator('a').click(options);
    assert.equal(await page.evaluate(() => window.openAllowed), url);
    await page.waitForFunction(total => JSON.parse(localStorage.getItem('pagelodge.demo.v2.clicks'))[0][1] === total, total);
  }
  assert.equal(await recommendation.locator('.ellipsis').textContent(), oneLine);

  await page.locator('#tools [data-do=settings]').click();
  await page.locator('dialog [data-do=trash]').click();
  const row = page.locator('.trash-item');
  const text = row.locator('.trash-note');
  assert.ok(await text.isHidden());
  await row.locator('.note-toggle').press('Enter');
  assert.equal(await text.innerText(), note);
  assert.ok(await text.evaluate(p => getComputedStyle(p).userSelect === 'text' && !p.isContentEditable));
  assert.ok(await row.evaluate(li => li.scrollWidth <= li.clientWidth + 1));
  await row.getByRole('button', { name: '收起备注' }).click();
  assert.ok(await text.isHidden());
  await page.keyboard.press('Escape');

  await page.locator('.book-tools [data-do=book]').click();
  await page.locator('dialog [name=url]').fill('https://guide.invalid/new');
  const related = page.locator('.related li');
  assert.equal(await related.count(), 3);
  assert.equal(await related.locator('.note-toggle').count(), 2);
  await related.first().locator('.note-toggle').click();
  await related.nth(1).locator('.note-toggle').press('Space');
  assert.deepEqual(await related.locator('a').allTextContents(), [oneLine, '按月 结算', '无备注']);
  assert.match(await related.first().locator('span').textContent(), /服务器.*续费/);
  assert.ok(await related.first().locator('a').evaluate(a => a.scrollWidth > a.clientWidth && getComputedStyle(a).textOverflow === 'ellipsis'));
  await open(related.first().locator('a'));
  assert.equal(await page.locator('dialog [name=url]').inputValue(), 'https://guide.invalid/new');
});

test('E12 离线扩展三语、明暗外观、两种密度、窄屏及浏览器缩放下的备注和搜索', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-note-view-'));
  await build(temp.path);
  const { page, context } = await openExtension(t, temp.path, 'index.html?layout');
  await prepare(page);
  await checkCards(page);
  const tile = page.locator('[data-group] .tile').first();
  const toggle = tile.locator('.note-toggle');
  for (const [locale, show, back] of [
    ['zh-CN', '显示备注', '显示书签名称'], ['ja', 'メモを表示', 'ブックマーク名を表示'], ['en', 'Show note', 'Show bookmark name']
  ]) {
    for (const theme of ['light', 'dark']) {
      for (const compact of [false, true]) {
        await page.locator('#tools [data-do=settings]').click();
        await page.locator('dialog [name=language]').selectOption(locale);
        await page.locator(`dialog [name=theme][value=${theme}]`).check();
        await page.locator('dialog [name=compact]').setChecked(compact);
        await page.locator(compact ? 'body.compact' : 'body:not(.compact)').waitFor();
        await page.keyboard.press('Escape');
        const [width, zoom] = theme === 'light' ? [320, 1] : [1440, compact ? 2 : 0.8];
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
        await page.waitForFunction(w => Math.abs(innerWidth - w) <= 1, width / zoom);
        assert.equal(await toggle.getAttribute('aria-label'), show);
        await toggle.press('Space');
        assert.equal(await toggle.getAttribute('aria-label'), back);
        assert.equal(await tile.locator('.ellipsis').textContent(), oneLine);
        const dimensions = await tile.evaluate(card => {
          const button = card.querySelector('button');
          const label = card.querySelector('.ellipsis');
          const { left, top, width, height } = button.getBoundingClientRect();
          return [card.offsetHeight, getComputedStyle(label).webkitLineClamp, label.getBoundingClientRect().right <= left,
            button.contains(document.elementFromPoint(left + width / 2, top + height / 2)),
            document.documentElement.scrollWidth <= innerWidth + 1];
        });
        assert.deepEqual(dimensions, [compact ? 42 : 50, '2', true, true, true], `${locale} / ${theme} / ${zoom}`);
        await toggle.click();
      }
    }
  }
  await toggle.click();
  const next = await context.newPage();
  await next.goto('chrome://newtab/');
  assert.equal(await next.locator('[data-group] .tile .ellipsis').first().textContent(), title);
});
