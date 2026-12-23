import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openExtension } from './chrome.cjs';
import { output } from './build.mjs';

const site = 'https://example.invalid/';
const titles = page => page.locator('.tile a .ellipsis').allTextContents();
const groups = page => page.locator('.chunk h2').allTextContents();
const action = (page, name) => page.locator('[data-do="' + name + '"]:visible').first().click();
const submit = page => page.locator('dialog button[type="submit"]').click();
const closed = page => page.locator('dialog').waitFor({ state: 'hidden' });
const cancel = page => page.keyboard.press('Escape');
const title = page => page.locator('dialog input[name="title"]');
const url = page => page.locator('dialog input[name="url"]');
const error = page => page.locator('dialog .error:visible').textContent();

async function start(t) {
  const instance = await openExtension(t, output);
  instance.page.setDefaultTimeout(5000);
  await instance.page.locator('.book-tools').waitFor();
  return instance;
}

async function add(page, name, path, firstGroup) {
  await page.locator('.book-tools [data-do="book"]').click();
  await url(page).fill(site + path);
  await title(page).fill(name);
  if (firstGroup) await page.locator('[name="firstGroup"]').fill(firstGroup);
  await submit(page);
  await closed(page);
}

async function menu(page, index, command) {
  const tile = page.locator('.tile').nth(index);
  await tile.hover();
  await tile.locator('[data-do="bookMenu"]').click();
  await page.locator('#menu [data-do="' + command + '"]').click();
}

async function preview(page, body) {
  await action(page, 'settings');
  await action(page, 'import');
  await page.locator('dialog input[type="file"]').setInputFiles({
    name: '虚构书签.html', mimeType: 'text/html',
    buffer: Buffer.from('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>' + body + '</DL>')
  });
  return page.locator('dialog .notice:visible').textContent();
}

const folder = (name, body) => '<DT><H3>' + name + '</H3><DL><p>' + body + '</DL><p>';
const link = (path, name) => '<DT><A HREF="' + site + path + '">' + name + '</A>';

test('B02–06、L03 新安装为空，副本联动、阻止冲突、跨重载撤销和离线重启', async t => {
  const { page, restart } = await start(t);
  assert.deepEqual(await groups(page), []);
  await action(page, 'book');
  await url(page).fill('javascript:void(0)');
  await submit(page);
  assert.match(await error(page), /HTTP/);
  await cancel(page);
  await add(page, '工作邮箱', 'mail', '工作');
  await add(page, '工具', 'tool');
  await action(page, 'category');
  await title(page).fill('阅读');
  await submit(page);
  await closed(page);
  await menu(page, 0, 'copyBook');
  assert.deepEqual(await page.locator('dialog option').allTextContents(), ['阅读']);
  await submit(page);
  await closed(page);
  await menu(page, 2, 'book');
  await title(page).fill('收件箱');
  await url(page).fill('https://EXAMPLE.invalid:443/tool');
  await submit(page);
  assert.match(await error(page), /工作/);
  assert.equal(await title(page).inputValue(), '收件箱');
  assert.deepEqual(await titles(page), ['工作邮箱', '工具', '工作邮箱']);
  await url(page).fill(site + 'inbox');
  await submit(page);
  await closed(page);
  assert.equal(await page.locator('a[href="' + site + 'inbox"]').count(), 2);
  assert.deepEqual(await titles(page), ['收件箱', '工具', '收件箱']);

  await menu(page, 0, 'deleteBook');
  assert.equal(await page.locator('dialog button:focus').textContent(), '全都不删除');
  assert.match(await page.locator('dialog .notice').textContent(), /阅读/);
  await cancel(page);
  await menu(page, 2, 'deleteBook');
  await submit(page);
  await closed(page);
  assert.deepEqual(await titles(page), ['工具']);
  await page.reload();
  await page.locator('.deletion').waitFor();
  await add(page, '新书签', 'new');
  await action(page, 'undo');
  await page.locator('.deletion').waitFor({ state: 'hidden' });
  assert.deepEqual(await titles(page), ['收件箱', '工具', '新书签', '收件箱']);
  await menu(page, 1, 'deleteBook');
  await page.locator('.deletion').waitFor();
  assert.ok(!await page.locator('dialog').isVisible());
  const next = (await restart()).page;
  await next.locator('.book-tools').waitFor();
  assert.deepEqual(await groups(next), ['工作', '阅读']);
  assert.deepEqual(await titles(next), ['收件箱', '新书签', '收件箱']);
});

test('I01–02、B11 取消、非法网址、重复导入及分类迁移都保留已有内容和顺序', async t => {
  const { page } = await start(t);
  const sample = folder('甲', link('a', '一') + link('b', '二')) +
    folder('乙', link('c', '三') + link('a', '一的别名') + link('d', '&lt;四&gt;')) +
    '<DT><A HREF="javascript:void(0)">无效</A>';
  assert.match(await preview(page, sample), /待导入 5 条.*无效 1 条/);
  await cancel(page);
  assert.deepEqual(await groups(page), []);
  await preview(page, sample);
  await submit(page);
  await closed(page);
  assert.deepEqual(await titles(page), ['一', '二', '三', '一', '<四>']);
  assert.match(await preview(page, sample), /待导入 0 条.*重复 5 条/);
  assert.ok(await page.locator('dialog [type="submit"]').isDisabled());
  await cancel(page);
  await page.locator('[data-do="catMenu"]').nth(1).click();
  await action(page, 'deleteCategory');
  assert.match(await page.locator('dialog .notice').textContent(), /1 条重复.*2 条书签/);
  await submit(page);
  await closed(page);
  await page.reload();
  await page.locator('.tile').first().waitFor();
  assert.deepEqual(await groups(page), ['甲']);
  assert.deepEqual(await titles(page), ['一', '二', '三', '<四>']);
});

test('L04–05 多个标签页同时添加均保留，旧表单拒绝覆盖且输入可找回', async t => {
  const { page, context } = await start(t);
  const other = await context.newPage();
  other.setDefaultTimeout(5000);
  await other.goto('chrome://newtab/');
  await Promise.all([add(page, '甲', 'a', '资料'), add(other, '乙', 'b', '资料')]);
  for (const tab of [page, other]) {
    await tab.locator('.tile').nth(1).waitFor();
    assert.deepEqual((await titles(tab)).sort(), ['乙', '甲']);
    assert.deepEqual(await groups(tab), ['资料']);
    await menu(tab, 0, 'book');
  }
  await title(page).fill('已提交的修改');
  await title(other).fill('旧窗口草稿');
  await submit(page);
  await closed(page);
  await submit(other);
  assert.match(await error(other), /其他标签页/);
  assert.equal(await title(other).inputValue(), '旧窗口草稿');
  await cancel(other);
  await other.getByText('已提交的修改', { exact: true }).waitFor();
  assert.deepEqual(await titles(other), await titles(page));
});

test('B12–13 书签和分类顺序在重开后保留，本机独立顺序与共享顺序互不覆盖', async t => {
  const { page } = await start(t);
  await preview(page, folder('甲', link('a', '一') + link('b', '二')) + folder('乙', link('c', '三')));
  await submit(page);
  await closed(page);
  const tile = page.locator('.tile');
  const order = async mode => {
    await page.locator('#tools [data-do="syncOptions"]').click();
    await page.locator('dialog [value="' + mode + '"]').check();
    await submit(page);
    await closed(page);
  };
  const drag = async (from, to) => {
    await tile.nth(from).dragTo(tile.nth(to), { targetPosition: { x: 6, y: 8 } });
    await page.locator('#toast').filter({ hasText: '已调整顺序' }).waitFor();
  };
  await order('local');
  await drag(1, 0);
  assert.deepEqual(await titles(page), ['二', '一', '三']);
  await action(page, 'catMenu');
  await action(page, 'moveDown');
  await page.locator('.chunk h2').first().filter({ hasText: '乙' }).waitFor();
  await page.reload();
  await tile.first().waitFor();
  assert.deepEqual(await titles(page), ['三', '二', '一']);
  await order('shared');
  assert.deepEqual(await titles(page), ['一', '二', '三']);
  await drag(0, 2);
  assert.deepEqual(await titles(page), ['二', '一', '三']);
  await page.reload();
  await tile.first().waitFor();
  assert.equal(await page.locator('.chunk').nth(1).locator('.tile').count(), 2);
});

test('B06 单入口删除满 7 秒后不能撤销，重开仍为删除状态', async t => {
  const { page } = await start(t);
  await add(page, '临时书签', 'short', '阅读');
  const startTime = Date.now();
  await menu(page, 0, 'deleteBook');
  await page.locator('.deletion').waitFor();
  assert.deepEqual(await titles(page), []);
  await page.locator('.deletion').waitFor({ state: 'detached', timeout: 11000 });
  assert.ok(Date.now() - startTime >= 7000);
  await page.reload();
  await page.locator('.book-tools').waitFor();
  assert.deepEqual(await titles(page), []);
  assert.equal(await page.locator('.deletion').count(), 0);
  const removed = await page.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    const data = await library.read();
    library.close();
    return data.deletions;
  });
  assert.deepEqual(removed, []);
});

test('L04 写入中断时不关闭表单或误报成功，再次提交只写入一份', async t => {
  const { page } = await start(t);
  await action(page, 'category');
  await title(page).fill('待保存');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = original;
      const request = original.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
  await submit(page);
  assert.match(await error(page), /保存失败/);
  assert.equal(await title(page).inputValue(), '待保存');
  assert.deepEqual(await groups(page), []);
  await submit(page);
  await closed(page);
  await page.reload();
  await page.locator('.chunk').waitFor();
  assert.deepEqual(await groups(page), ['待保存']);
});

test('G01、G05 范围未设置时全选，主动全不选后重开仍不选，不影响本地书签', async t => {
  const { page } = await start(t);
  await add(page, '本机', 'local', '工作');
  const open = () => page.locator('#tools [data-do="syncOptions"]').click();
  const selected = page.locator('dialog [name="included"]');
  await open();
  assert.ok(await selected.isChecked());
  await selected.uncheck();
  await cancel(page);
  await open();
  assert.ok(await selected.isChecked());
  await selected.uncheck();
  await submit(page);
  await closed(page);
  await page.reload();
  await open();
  assert.equal(await selected.isChecked(), false);
  assert.deepEqual(await titles(page), ['本机']);
});
