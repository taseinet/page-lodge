import assert from 'node:assert/strict';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 只量整页和网格，避免逐条读取屏幕外书签的尺寸，提前触发其内容布局。
const heights = page => page.evaluate(() => ({
  page: document.documentElement.scrollHeight,
  grids: Array.from(document.querySelectorAll('[data-group] .tiles'), el => el.offsetHeight)
}));

async function prepareList(t, folders = [['常用', 1], ['资料', 241], ['归档', 7]]) {
  const { page } = await openExtension(t, output);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  await page.evaluate(async folders => {
    const { openLibrary } = await import('./storage.js');
    const { importItems } = await import('./bookmarks.js');
    const db = await openLibrary();
    const items = folders.flatMap(([folder, count], index) =>
      Array.from({ length: count }, (_, i) => ({
        folder, title: folder + (i + 1), url: 'https://example.invalid/' + index + '/' + (i + 1)
      })));
    await db.write(null, data => importItems(data, items));
    db.close();
  }, folders);
  return page;
}

test('分类栏随长列表吸顶，两个操作按钮和分类筛选仍可用，回到页首后复位', async t => {
  const page = await prepareList(t);
  await page.reload();
  const tools = page.locator('.book-tools');
  const button = name => tools.getByRole('button', { name, exact: true });
  await button('资料').waitFor();
  for (const width of [1440, 720, 320]) {
    await page.setViewportSize({ width, height: 640 });
    const start = await tools.boundingBox();
    assert.ok(start.y > 0);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    assert.ok(Math.abs((await tools.boundingBox()).y) <= 1, `宽度 ${width} 时分类栏未吸顶`);
    for (const name of ['新建分类', '添加书签']) {
      const box = await button(name).boundingBox();
      // 按屏幕坐标点击，避免自动滚动把屏幕外的按钮带回视口。
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.getByRole('dialog', { name }).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('dialog').waitFor({ state: 'hidden' });
    }
    await button('资料').click();
    const heading = page.locator('[data-group] h2');
    assert.equal(await heading.innerText(), '资料');
    const bar = await tools.boundingBox();
    const title = await heading.boundingBox();
    assert.ok(Math.abs(bar.y) <= 1, '切换至长分类后分类栏应保持吸顶');
    assert.ok(title.y >= bar.y + bar.height && title.y + title.height <= 640, '切换分类后首组标题应在吸顶栏下方可见');
    await button('全部').click();
    await page.evaluate(() => scrollTo(0, 0));
    assert.deepEqual(await tools.boundingBox(), start);
  }
});

test('窄屏多行分类栏保留列表空间，反向键盘导航时焦点不会被挡住', async t => {
  const folders = Array.from({ length: 20 }, (_, i) => ['项目资料・設計ノート・Design ' + i, 1]);
  const page = await prepareList(t, folders);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await page.locator('.tile a').last().focus();
  const tools = page.locator('.book-tools');
  assert.ok((await tools.boundingBox()).height < 320);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Shift+Tab');
    const focus = await page.locator('.chunk :focus').boundingBox();
    assert.ok(focus.y >= (await tools.boundingBox()).height && focus.y + focus.height <= 640);
  }
  await page.locator('.filter').last().click();
  await page.waitForFunction(() => {
    const active = document.querySelector('.filter.active:focus');
    if (!active) return false;
    const { x, y, width, height } = active.getBoundingClientRect();
    return active.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  assert.equal(await page.locator('[data-group] h2').innerText(), folders.at(-1)[0]);
});

test('长列表滚动、折叠和查找后保留各分类的高度，屏幕外的书签滚入后可操作', async t => {
  const page = await prepareList(t);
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
