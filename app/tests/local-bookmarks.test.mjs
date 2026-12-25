import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openExtension } from './chrome.cjs';
import { output } from './build.mjs';
import { addGroup, append, checkLibrary, deleteBook, emptyLibrary, restoreBook } from '../local/bookmarks.js';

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
  await page.locator('[data-group] .tile a').nth(index).click({ button: 'right' });
  await page.locator('#menu [data-do="' + command + '"]').click();
}

async function openTrash(page, count) {
  await action(page, 'settings');
  await page.locator('dialog [data-do="trash"]').click();
  const rows = page.locator('dialog .trash-item');
  assert.equal(await rows.count(), count);
  return rows;
}

async function restoreFromTrash(page, name) {
  const row = await openTrash(page, 1);
  assert.ok((await row.innerText()).includes(name));
  await row.locator('[data-do="restore"]').click();
  await row.waitFor({ state: 'detached' });
  assert.ok(await page.locator('dialog').isVisible());
  assert.equal(await page.locator('.deletion').count(), 0);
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

test('E23 Ctrl + F 聚焦并选中筛选词，保留单斜线和弹窗输入', async t => {
  const { page } = await start(t);
  const query = page.locator('#query');
  const hint = page.locator('.search kbd');
  await page.locator('#tools [data-do="settings"]').focus();
  await page.keyboard.press('Control+/');
  assert.ok(!await query.evaluate(el => el === document.activeElement));
  await page.evaluate(() => window.addEventListener('keydown', event => {
    if (event.key === 'f' && event.ctrlKey) window.findPrevented = event.defaultPrevented;
  }));
  await page.keyboard.press('Control+f');
  assert.ok(await page.evaluate(() => window.findPrevented));
  assert.ok(await query.evaluate(el => el === document.activeElement));
  assert.equal(await query.inputValue(), '');
  assert.equal(await hint.textContent(), 'Ctrl + F');
  assert.equal(await query.getAttribute('aria-keyshortcuts'), 'Control+F /');
  assert.ok(await hint.isVisible());
  await page.keyboard.type('work/docs');
  assert.equal(await query.inputValue(), 'work/docs');
  assert.ok(await hint.isHidden());
  await page.locator('.brand').focus();
  await page.keyboard.press('Control+f');
  assert.deepEqual(await query.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 9]);
  await page.keyboard.type('new');
  assert.equal(await query.inputValue(), 'new');
  await page.keyboard.press('Escape');
  assert.equal(await query.inputValue(), '');
  await page.keyboard.press('/');
  assert.ok(await query.evaluate(el => el === document.activeElement));
  await action(page, 'book');
  await title(page).fill('资料');
  await page.keyboard.press('Control+f');
  assert.equal(await page.evaluate(() => window.findPrevented), false);
  assert.ok(await title(page).evaluate(el => el === document.activeElement));
  assert.equal(await title(page).inputValue(), '资料');
});

test('B02–06、L03 新安装为空，副本联动、阻止冲突、跨重载撤销和离线重启', async t => {
  const { page, restart } = await start(t);
  assert.deepEqual(await groups(page), []);
  await action(page, 'book');
  await url(page).fill('javascript:void(0)');
  await submit(page);
  assert.match(await error(page), /HTTP/);
  await cancel(page);
  await page.locator('[data-discard]').click();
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
  assert.match(await page.locator('dialog .notice:visible').textContent(), /1 条重复.*2 条书签/);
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
  await other.locator('[data-discard]').click();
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

test('B06、E11 单入口删除满 7 秒后不能撤销，重开仍可从回收站恢复', async t => {
  const { page, restart } = await start(t);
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
  const next = (await restart()).page;
  await next.locator('.book-tools').waitFor();
  assert.deepEqual(await titles(next), []);
  await restoreFromTrash(next, '临时书签');
  assert.deepEqual(await titles(next), ['临时书签']);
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

test('记住上次选择的分类，刷新、重启和改名后保留，选择全部或删除后回到全部', async t => {
  const { page, restart } = await start(t);
  const select = (tab, name) => tab.locator('.filters').getByRole('button', { name, exact: true }).click();
  const check = async (tab, name, visible = [name]) => {
    assert.equal(await tab.locator('.filter.active').textContent(), name);
    assert.deepEqual(await groups(tab), visible);
  };
  await preview(page, folder('阅读', link('read', '文章')) + folder('工作', link('work', '邮箱')));
  await submit(page);
  await closed(page);
  await select(page, '工作');
  await check(page, '工作');
  await page.reload();
  await check(page, '工作');
  const next = (await restart()).page;
  await check(next, '工作');
  await action(next, 'catMenu');
  await next.locator('#menu [data-do="category"]').click();
  await title(next).fill('办公');
  await submit(next);
  await closed(next);
  await check(next, '办公');
  await next.reload();
  await check(next, '办公');
  await select(next, '全部');
  const reopened = (await restart()).page;
  await check(reopened, '全部', ['阅读', '办公']);
  await select(reopened, '办公');
  await action(reopened, 'catMenu');
  await action(reopened, 'deleteCategory');
  await submit(reopened);
  await closed(reopened);
  await check(reopened, '全部', ['阅读']);
  await reopened.reload();
  await check(reopened, '全部', ['阅读']);
});

test('推荐按本机打开次数和最近点击排序，跨分类共用计数，重启保留前十条', async t => {
  const { page, restart } = await start(t);
  const links = Array.from({ length: 11 }, (_, i) => link(i + 1, '资料' + (i + 1))).join('');
  await preview(page, folder('工作', links) + folder('阅读', link(1, '资料1')));
  await submit(page);
  await closed(page);
  assert.equal(await page.locator('.recommendations').count(), 0);

  // 让页面先处理真实点击，再阻止浏览器跳转到测试网址。
  await page.evaluate(() => {
    const block = event => { if (event.target.closest('a[href]')) event.preventDefault(); };
    window.addEventListener('click', block);
    window.addEventListener('auxclick', block);
  });
  const select = name => page.locator('.filters').getByRole('button', { name, exact: true }).click();
  const book = n => page.locator('.chunk[data-group] a[href="' + site + n + '"]');
  const check = async (tab, order) => {
    const urls = order.map(n => site + n);
    await tab.waitForFunction(first => document.querySelector('.recommendations a')?.href === first,
      urls[0], { timeout: 5000 });
    assert.deepEqual(await tab.locator('.recommendations a').evaluateAll(list => list.map(a => a.href)), urls);
  };

  await select('工作');
  await book(11).dispatchEvent('auxclick', { button: 2 });
  await book(1).click();
  await check(page, [1]);
  assert.equal(await page.locator('.book-tools ~ .recommendations h2').innerText(), '推荐');
  assert.equal(await page.locator('.recommendations ~ .chunk[data-group]').count(), 1);
  await book(2).click({ modifiers: ['Control'] });
  await book(3).press('Enter');
  await book(4).click({ button: 'middle' });
  await check(page, [4, 3, 2, 1]);
  await select('阅读');
  await check(page, [4, 3, 2, 1]);
  await book(1).click();
  await check(page, [1, 4, 3, 2]);
  await page.locator('.recommendations a[href="' + site + '2"]').click();
  await check(page, [2, 1, 4, 3]);
  await page.locator('#query').fill('资料');
  assert.ok(await page.locator('.recommendations').isHidden());
  await page.locator('#query').fill('');
  await check(page, [2, 1, 4, 3]);
  await select('工作');
  for (let n = 5; n <= 11; n++) await book(n).click();
  const top = [2, 1, 11, 10, 9, 8, 7, 6, 5, 4];
  await page.locator('.recommendations a[href="' + site + '11"]').waitFor();
  await check(page, top);
  await check((await restart()).page, top);
});

test('不同标签页共用推荐，切换分类不互相覆盖，删除和撤销同步更新推荐', async t => {
  const { page, context } = await start(t);
  await preview(page, folder('工作', link(1, '项目')) + folder('阅读', link(2, '文章')));
  await submit(page);
  await closed(page);
  await page.locator('.filters').getByText('工作').click();
  const other = await context.newPage();
  other.setDefaultTimeout(5000);
  await other.goto('chrome://newtab/');
  assert.equal(await other.locator('.filter.active').innerText(), '工作');
  await other.locator('.filters').getByText('阅读').click();
  await page.evaluate(() => window.addEventListener('click', e => e.preventDefault(), { once: true }));
  await page.locator('[data-group] a').click();
  for (const tab of [page, other]) {
    assert.equal(await tab.locator('.recommendations .ellipsis').innerText(), '项目');
  }
  assert.equal(await page.locator('.filter.active').innerText(), '工作');
  await page.locator('.recommendations a').click({ button: 'right' });
  await action(page, 'deleteBook');
  await other.locator('.recommendations').waitFor({ state: 'detached' });
  await action(page, 'undo');
  await other.locator('.recommendations').waitFor();
  await page.reload();
  assert.equal(await page.locator('.filter.active').innerText(), '阅读');
  assert.equal(await page.locator('.recommendations .ellipsis').innerText(), '项目');
});

test('推荐区右键拦截浏览器菜单，优先管理当前分类入口，否则按本机显示顺序选择', async t => {
  const { page } = await start(t);
  const project = link(1, '项目');
  await preview(page, folder('工作', project) + folder('阅读', project) + folder('个人', link(2, '文章')));
  await submit(page);
  await closed(page);
  // 让本机的第一个所属分类与导入顺序不同。
  await page.locator('#tools [data-do="syncOptions"]').click();
  await page.locator('dialog [value="local"]').check();
  await submit(page);
  await closed(page);
  await action(page, 'catMenu');
  await action(page, 'moveDown');
  await page.locator('[data-group] h2').first().filter({ hasText: '阅读' }).waitFor();

  await page.evaluate(() => {
    window.addEventListener('click', e => { if (e.target.closest('a[href]')) e.preventDefault(); });
    // 仅观察事件，是否阻止原生菜单由页面决定。
    window.addEventListener('contextmenu', e => { window.lastMenu = e; }, { capture: true });
  });
  await page.locator('[data-group] a[href="' + site + '1"]').first().click();
  await page.locator('.recommendations a').waitFor();
  await page.locator('[data-group] a[href="' + site + '2"]').click();
  const names = page.locator('.recommendations .ellipsis');
  await names.nth(1).waitFor();
  const recommended = page.locator('.recommendations a[href="' + site + '1"]');
  assert.ok(await recommended.evaluate(a => !a.draggable && !a.closest('.tile').draggable));
  const choose = async command => {
    await recommended.click({ button: 'right' });
    assert.ok(await page.evaluate(() => window.lastMenu?.isTrusted && window.lastMenu.defaultPrevented),
      '推荐区右键没有拦截浏览器菜单');
    await page.locator('#menu [data-do="' + command + '"]').click();
  };
  for (const [filter, expected] of [['全部', '阅读'], ['个人', '阅读'], ['工作', '工作']]) {
    await page.locator('.filters').getByText(filter, { exact: true }).click();
    await choose('deleteBook');
    assert.equal(await page.locator('dialog [data-do="removeEntry"]').innerText(), '仅从「' + expected + '」移除');
    await cancel(page);
    await choose('book');
    assert.equal(await page.locator('dialog option:checked').textContent(), expected);
    if (filter !== '工作') await cancel(page);
  }
  await title(page).fill('项目资料');
  await submit(page);
  await closed(page);
  await choose('copyBook');
  assert.deepEqual(await page.locator('dialog option').allTextContents(), ['个人']);
  await submit(page);
  await closed(page);
  await page.locator('.filters').getByText('全部', { exact: true }).click();
  assert.equal(await page.locator('[data-group]').getByText('项目资料', { exact: true }).count(), 3);
  assert.deepEqual(await names.allTextContents(), ['文章', '项目资料'], '右键不应增加打开次数');
  await choose('deleteBook');
  await submit(page);
  await closed(page);
  assert.deepEqual(await names.allTextContents(), ['文章']);
  assert.equal(await page.locator('[data-group] a[href="' + site + '1"]').count(), 0);
});

test('书签卡片不再预留三点按钮，右键和 Shift+F10 打开菜单且不触发访问', async t => {
  const { page, context } = await start(t);
  await preview(page, folder('工作', link('one', '资料') + link('two', '项目开发参考资料')));
  await submit(page);
  await closed(page);
  await page.setViewportSize({ width: 390, height: 480 });
  const card = page.locator('[data-group] .tile').last();
  const anchor = card.locator('a');
  const popup = page.locator('#menu');
  const initial = page.url();
  const opened = [];
  context.on('page', tab => opened.push(tab.url()));
  await anchor.hover();
  await anchor.focus();
  assert.equal(await page.locator('.tile button, .tile .more').count(), 0);
  assert.equal(await page.locator('[data-do="catMenu"]').count(), 1);
  assert.ok(await anchor.evaluate(el => {
    const style = getComputedStyle(el);
    return style.paddingLeft === style.paddingRight;
  }), '悬停或聚焦时右侧仍为三点按钮留空');

  for (const part of ['.site', '.ellipsis']) {
    await card.locator(part).click({ button: 'right' });
    await popup.waitFor();
    assert.deepEqual(await popup.getByRole('menuitem').allInnerTexts(), ['编辑书签', '添加副本', '删除书签']);
    assert.ok(await popup.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
    }), '菜单超出视口');
    await page.mouse.click(5, 5);
    assert.ok(await popup.isHidden());
  }
  await anchor.press('Shift+F10');
  await popup.locator('[data-do="book"]').waitFor();
  // 菜单打开前的滚动通知延迟到达时，页面位置没有改变。
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  assert.ok(await popup.isVisible());
  await cancel(page);
  assert.ok(await popup.isHidden());
  assert.ok(await anchor.evaluate(el => el === document.activeElement));
  await page.setViewportSize({ width: 320, height: 320 });
  await anchor.click({ button: 'right' });
  await popup.waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await popup.waitFor({ state: 'hidden' });
  assert.equal(page.url(), initial);
  assert.deepEqual(opened, []);
  assert.equal(await page.locator('.recommendations').count(), 0);
});

test('B06 仅从所点分类移除，保留推荐，刷新撤销后恢复原位置并沿用最新书签', async t => {
  const { page } = await start(t);
  const shared = link('admin', '管理台');
  await preview(page, folder('工作', shared) +
    folder('服务器', link('before', '监控') + shared + link('after', '日志')));
  await submit(page);
  await closed(page);
  const cards = page.locator('[data-group] .tile');
  const names = cards.locator('.ellipsis');
  const recommended = page.locator('.recommendations .ellipsis');
  const entry = await cards.nth(2).getAttribute('data-book');
  await page.evaluate(() => window.addEventListener('click', e => e.preventDefault(), { once: true }));
  await cards.nth(2).locator('a').click();
  assert.equal(await recommended.innerText(), '管理台');

  const remove = page.locator('dialog [data-do="removeEntry"]');
  await menu(page, 2, 'deleteBook');
  assert.equal(await page.locator('dialog button:focus').innerText(), '全都不删除');
  assert.equal(await remove.innerText(), '仅从「服务器」移除');
  await remove.click();
  await closed(page);
  assert.deepEqual(await names.allTextContents(), ['管理台', '监控', '日志']);
  assert.equal(await recommended.innerText(), '管理台');

  await menu(page, 0, 'book');
  await title(page).fill('新管理台');
  await url(page).fill(site + 'new');
  await submit(page);
  await closed(page);
  await page.reload();
  await page.locator('.deletion').waitFor();
  await action(page, 'undo');
  await page.locator('.deletion').waitFor({ state: 'hidden' });
  assert.deepEqual(await names.allTextContents(), ['新管理台', '监控', '新管理台', '日志']);
  assert.equal(await cards.nth(2).getAttribute('data-book'), entry);
  assert.equal(await recommended.innerText(), '新管理台');
  assert.equal(await page.locator('.tile a[href="' + site + 'new"]').count(), 3);

  // 再移除这个入口，剩下的单入口书签仍应直接删除。
  await menu(page, 2, 'deleteBook');
  await remove.click();
  await closed(page);
  await openTrash(page, 0);
  await cancel(page);
  await menu(page, 0, 'deleteBook');
  assert.ok(await page.locator('dialog').isHidden());
  await recommended.waitFor({ state: 'detached' });
  assert.deepEqual(await names.allTextContents(), ['监控', '日志']);
});

test('B06 过期的移除请求不能删掉最后一个入口，撤销也不能关联后来新建的同网址书签', () => {
  const data = emptyLibrary();
  const work = addGroup(data, '工作');
  const server = addGroup(data, '服务器');
  append(data, work, '管理台', site);
  append(data, server, '管理台', site);
  const { id, bookId } = server.items[0];
  deleteBook(data, bookId, id);
  const partial = data.deletions[0];
  assert.throws(() => deleteBook(data, bookId, work.items[0].id), /无法单独移除/);
  assert.equal(work.items.length, 1);
  deleteBook(data, bookId);
  append(data, work, '新书签', site);
  assert.equal(restoreBook(data, partial.id), '书签已删除，无法恢复此分类中的副本');
  assert.equal(data.books[bookId], undefined);
  assert.equal(server.items.length, 0);
  checkLibrary(data);
});

test('E11 同时删除只进回收站一次，撤销同步移出，恢复时找回各分类原位置和推荐', async t => {
  const { page, context } = await start(t);
  const shared = link('shared', '共享资料');
  await preview(page, folder('工作', link('mail', '邮箱') + shared + link('tool', '工具')) +
    folder('阅读', shared + link('news', '新闻')));
  await submit(page);
  await closed(page);
  await page.evaluate(() => window.addEventListener('click', e => e.preventDefault(), { once: true }));
  await page.locator('[data-group] a').nth(1).click();
  const recommended = page.locator('.recommendations .ellipsis');
  await recommended.waitFor();

  const removeAll = async () => {
    await menu(page, 1, 'deleteBook');
    await submit(page);
    await closed(page);
    assert.deepEqual(await titles(page), ['邮箱', '工具', '新闻']);
  };
  await removeAll();
  await openTrash(page, 1);
  await cancel(page);
  await action(page, 'undo');
  await page.locator('.deletion').waitFor({ state: 'detached' });
  await openTrash(page, 0);
  await cancel(page);

  await removeAll();
  const other = await context.newPage();
  await other.goto('chrome://newtab/');
  await other.locator('.book-tools').waitFor();
  const otherRows = await openTrash(other, 1);
  await restoreFromTrash(page, '共享资料');
  await otherRows.waitFor({ state: 'detached', timeout: 5000 });
  assert.deepEqual(await recommended.allTextContents(), ['共享资料']);
  const sections = page.locator('.chunk[data-group]');
  assert.deepEqual(await titles(sections.nth(0)), ['邮箱', '共享资料', '工具']);
  assert.deepEqual(await titles(sections.nth(1)), ['共享资料', '新闻']);
});

test('E11 恢复时沿用同网址的新内容，原分类全无时才归入待整理', () => {
  const data = emptyLibrary();
  const work = addGroup(data, '工作');
  const read = addGroup(data, '阅读');
  append(data, work, '旧名称', site);
  append(data, read, '旧名称', site);
  deleteBook(data, work.items[0].bookId);
  const removal = data.trash[0].id;
  append(data, read, '新名称', site);
  const current = read.items[0].bookId;
  assert.equal(restoreBook(data, removal, { fromTrash: true }), undefined);
  assert.equal(read.items.length, 1);
  assert.equal(work.items[0].bookId, current);
  assert.equal(data.books[current].title, '新名称');
  assert.equal(restoreBook(data, removal, { fromTrash: true }), '这条记录已不在回收站中');
  deleteBook(data, current);
  data.groups = [];
  assert.equal(restoreBook(data, data.trash[0].id, { fromTrash: true }), undefined);
  assert.equal(data.groups[0].name, '待整理');
  assert.deepEqual(data.groups[0].items.map(e => e.bookId), [current]);
  checkLibrary(data);
});

test('E11 每天首次打开只清理超过 15 天的记录，多标签页不重复清理，不动同网址的新书签', async t => {
  const { page, context } = await start(t);
  const now = new Date(2026, 11, 19, 10).getTime();
  await page.clock.setFixedTime(now);
  const revision = await page.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    const { addGroup, append, deleteBook } = await import('./bookmarks.js');
    const data = await library.write(null, next => {
      const g = addGroup(next, '资料');
      const limit = 15 * 86400000;
      for (const [name, age] of [['过期', limit + 1], ['恰好十五天', limit], ['昨天', 86400000]]) {
        append(next, g, name, 'https://example.invalid/');
        deleteBook(next, g.items[0].bookId);
        next.trash.at(-1).deletedAt = Date.now() - age;
      }
      next.deletions = [];
      append(next, g, '后来添加', 'https://example.invalid/');
    });
    library.close();
    return data.revision;
  });
  const check = async (expected, changes) => {
    await page.locator('.tile').waitFor();
    await page.waitForFunction(async () => {
      const library = await (await import('./storage.js')).openLibrary();
      const data = await library.read();
      library.close();
      return data.lastTrashCheck === new Date().toDateString();
    });
    const data = await page.evaluate(async () => {
      const library = await (await import('./storage.js')).openLibrary();
      const result = await library.read();
      library.close();
      return result;
    });
    assert.equal(data.revision, revision + changes);
    assert.deepEqual(data.trash.map(r => r.book.title), expected);
    assert.deepEqual(await titles(page), ['后来添加']);
  };
  const other = await context.newPage();
  await Promise.all([page.reload(), other.goto('chrome://newtab/')]);
  await check(['恰好十五天', '昨天'], 1);
  await page.clock.setFixedTime(now + 60000);
  await page.reload();
  await check(['恰好十五天', '昨天'], 1);
  await page.clock.setFixedTime(now + 86400000);
  await page.reload();
  await check(['昨天'], 2);
});

test('E11 一次清空多条回收记录，只保留分类副本的撤销，刷新后仍为空', async t => {
  const { page } = await start(t);
  const shared = link('shared', '共享资料');
  await preview(page, folder('工作', link('a', '草稿') + link('b', '旧版') + shared) +
    folder('阅读', shared + link('news', '新闻')));
  await submit(page);
  await closed(page);
  await page.clock.setFixedTime(Date.now());
  const notices = page.locator('.deletion');
  for (let i = 0; i < 2; i++) {
    await menu(page, 0, 'deleteBook');
    await notices.nth(i).waitFor();
  }
  await menu(page, 1, 'deleteBook');
  await action(page, 'removeEntry');
  await closed(page);
  assert.equal(await notices.count(), 3);
  const rows = await openTrash(page, 2);
  const empty = page.locator('dialog [data-do="emptyTrash"]');
  assert.equal(await empty.innerText(), '立刻马上清理');
  await empty.click();
  await rows.first().waitFor({ state: 'detached' });
  assert.ok(await empty.isVisible());
  assert.ok(await empty.isDisabled());
  assert.equal(await notices.count(), 1);
  await cancel(page);
  assert.deepEqual(await titles(page), ['共享资料', '新闻']);
  await action(page, 'undo');
  await notices.waitFor({ state: 'detached' });
  await page.reload();
  await openTrash(page, 0);
  assert.ok(await empty.isDisabled());
  assert.deepEqual(await titles(page), ['共享资料', '共享资料', '新闻']);
});
