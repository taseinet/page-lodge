import assert from 'node:assert/strict';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 只量整页和网格，避免逐条读取屏幕外书签的尺寸，提前触发其内容布局。
const heights = page => page.evaluate(() => ({
  page: document.documentElement.scrollHeight,
  grids: Array.from(document.querySelectorAll('[data-group] .tiles'), el => el.offsetHeight)
}));

test('长列表滚动、折叠和查找后保留各分类的高度，屏幕外的书签滚入后可操作', async t => {
  const { page } = await openExtension(t, output);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  await page.evaluate(async () => {
    const { openLibrary } = await import('./storage.js');
    const { importItems } = await import('./bookmarks.js');
    const db = await openLibrary();
    const items = [['常用', 1], ['资料', 241], ['归档', 7]].flatMap(([folder, count], index) =>
      Array.from({ length: count }, (_, i) => ({
        folder, title: folder + (i + 1), url: 'https://example.invalid/' + index + '/' + (i + 1)
      })));
    await db.write(null, data => importItems(data, items));
    db.close();
  });
  const lastUrl = 'https://example.invalid/2/7';
  const lastIcon = request => new URL(request.url()).searchParams.get('pageUrl') === lastUrl;
  let queried = false;
  page.on('request', request => { if (lastIcon(request)) queried = true; });
  await page.reload();
  const groups = page.locator('[data-group]');
  const large = groups.nth(1);
  const fold = large.locator('[data-do="fold"]');
  await fold.waitFor();
  await page.locator('.scenery').waitFor();
  assert.match(await page.locator('.tile').first().evaluate(el => getComputedStyle(el).backgroundImage), /radial-gradient/);
  assert.deepEqual(await groups.evaluateAll(list => list.map(el => el.querySelectorAll('.tile').length)), [1, 241, 7]);

  const end = groups.last().locator('.tile');
  const lastLink = end.last().locator('a');
  // 确认远处的内容确实跳过了绘制，键盘焦点仍能直接移过去并打开菜单。
  await page.waitForFunction(() => !document.querySelector('[data-group]:last-child .tile:last-child a')
    .checkVisibility({ contentVisibilityAuto: true }));
  assert.equal(queried, false, '首屏提前查询了最末一条的图标');
  await Promise.all([page.waitForEvent('requestfinished', lastIcon), lastLink.focus()]);
  await lastLink.press('Shift+F10');
  await page.locator('#menu [data-do="book"]').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await lastLink.evaluate(el => el === document.activeElement && el.checkVisibility({ contentVisibilityAuto: true })));

  for (const width of [1440, 720, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await page.evaluate(() => scrollTo(0, 0));
    const before = await heights(page);
    assert.ok(before.grids[1] > 3 * 640);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await groups.last().locator('.tile .ellipsis').last().click({ button: 'right' });
    await page.locator('#menu [data-do="book"]').click();
    assert.equal(await page.locator('dialog input[name="title"]').inputValue(), '归档7');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(await heights(page), before, `宽度 ${width} 时滚动到底部后高度改变`);

    await fold.click();
    assert.equal((await heights(page)).grids[1], 0);
    await page.keyboard.press('Control+f');
    await page.locator('#query').fill('资料241');
    const result = page.locator('.tile a');
    await result.locator('.ellipsis').waitFor();
    assert.equal(await result.getAttribute('href'), 'https://example.invalid/1/241');
    await page.keyboard.press('Escape');
    assert.equal(await fold.getAttribute('aria-expanded'), 'false');
    await fold.click();
    assert.deepEqual(await heights(page), before, `宽度 ${width} 时重新展开后高度改变`);
  }

  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await end.last().dragTo(end.nth(5), { targetPosition: { x: 6, y: 8 } });
  await end.nth(5).getByText('归档7').waitFor();
  assert.equal(await end.last().locator('.ellipsis').textContent(), '归档6');
});
