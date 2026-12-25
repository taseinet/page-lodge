import assert from 'node:assert/strict';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

const button = page => page.locator('dialog button[type=submit]');
const mode = page => page.locator('#tools [data-do=syncOptions]');
const welcome = page => page.locator('#sync-welcome');
const titles = page => page.locator('.tile .ellipsis').allTextContents();
const closed = page => page.locator('dialog').waitFor({ state: 'hidden' });
const synced = page => mode(page).filter({ hasText: '模拟 · 已同步' }).waitFor();
const names = library => Object.values(library.books).map(book => book.title);

// Chrome 和扩展始终断网，只改变当前页面感知的联网状态，触发本机模拟表的读写。
async function online(page, value = true) {
  await page.evaluate(flag => {
    Object.defineProperty(navigator, 'onLine', { value: flag, configurable: true });
    window.dispatchEvent(new Event(flag ? 'online' : 'offline'));
  }, value);
}

async function start(t) {
  const session = await openExtension(t, output);
  session.context.setDefaultTimeout(5000);
  await welcome(session.page).waitFor();
  await online(session.page);
  return session;
}

function state(page) {
  return page.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    try {
      return { local: await library.read(), table: await library.preview.table() };
    } finally {
      library.close();
    }
  });
}

async function submit(page) {
  await button(page).click();
  await closed(page);
}

async function add(page, title, path, group, note) {
  await page.locator('.book-tools [data-do=book]').click();
  await page.locator('dialog [name=url]').fill('https://example.invalid/' + path);
  await page.locator('dialog [name=title]').fill(title);
  if (note) await page.locator('dialog [name=note]').fill(note);
  if (group) await page.locator('dialog [name=firstGroup]').fill(group);
  await submit(page);
}

async function rename(page, title) {
  await page.locator('.tile a').first().click({ button: 'right' });
  await page.locator('#menu [data-do=book]').click();
  await page.locator('dialog [name=title]').fill(title);
  await submit(page);
}

async function connect(page, fromWelcome = false) {
  if (!fromWelcome) {
    await page.locator('#tools [data-do=settings]').click();
    await page.locator('dialog [data-do=syncOptions]').click();
  }
  await page.locator((fromWelcome ? '#sync-welcome' : 'dialog') + ' [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  assert.match(await page.locator('.sync-connection').innerText(), /demo@example\.invalid/);
}

test('B02、G01 跳过提示照常添加，下一张新标签不再提示，取消连接不建表', async t => {
  const { page, context } = await start(t);
  await add(page, '先存本机', 'one', '工作');
  const before = await state(page);
  assert.equal(before.table, null);
  const next = await context.newPage();
  await next.goto('chrome://newtab/');
  await next.locator('.tile a').waitFor();
  assert.equal(next.url(), page.url());
  assert.ok(await welcome(next).isHidden());
  assert.deepEqual(await titles(next), ['先存本机']);
  await connect(page, true);
  await page.getByRole('button', { name: '取消连接' }).click();
  await closed(page);
  assert.ok(await welcome(page).isHidden());
  assert.deepEqual(await state(page), before);
});

test('G01、G05 仅本机时保存排序和勾选不连接，主动全不选后可从设置改选再确认', async t => {
  const { page } = await start(t);
  await welcome(page).locator('[data-do=localOnly]').click();
  await welcome(page).waitFor({ state: 'hidden' });
  await add(page, '工作资料', 'work', '工作');
  await page.locator('.book-tools [data-do=category]').click();
  await page.locator('dialog [name=title]').fill('私人');
  await submit(page);
  await mode(page).click();
  const boxes = page.locator('dialog [name=included]');
  await page.locator('dialog [name=order][value=local]').check();
  for (const box of await boxes.all()) await box.uncheck();
  await submit(page);
  const saved = await state(page);
  assert.equal(saved.local.simulation, undefined);
  assert.equal(saved.table, null);
  assert.deepEqual(saved.local.includedGroups, []);
  assert.equal(saved.local.independentOrder, true);
  await page.reload();
  await online(page);
  await connect(page);
  assert.equal(await page.locator('dialog [name=included]:checked').count(), 0);
  assert.ok(await button(page).isDisabled());
  await boxes.first().check();
  assert.deepEqual(await state(page), saved);
  await submit(page);
  await synced(page);
  const { local, table } = await state(page);
  assert.deepEqual(local.groups.map(g => g.name), ['工作', '私人']);
  assert.deepEqual(table.shared.groups.map(g => g.name), ['工作']);
  assert.deepEqual(names(table.shared), ['工作资料']);
  assert.ok(await welcome(page).isHidden());
});

test('G02、G06、G07 空白首次确认、自动同步、断网编辑与重启恢复、停止和主动重连', async t => {
  const { page, restart } = await start(t);
  await connect(page, true);
  assert.equal(await button(page).textContent(), '创建并同步');
  assert.equal((await state(page)).table, null);
  await online(page, false);
  await button(page).click();
  await page.locator('dialog .error:visible').waitFor();
  await online(page);
  assert.equal((await state(page)).table, null, '恢复联网不能代替用户确认');
  await submit(page);
  await synced(page);
  await add(page, '起始书签', 'start', '阅读');
  await synced(page);
  const first = (await state(page)).table;
  assert.deepEqual(names(first.shared), ['起始书签']);
  await page.reload();
  await synced(page);
  assert.ok(await welcome(page).isHidden());
  await online(page, false);
  await rename(page, '离线修改');
  await add(page, '离线新增', 'new');
  const pending = await state(page);
  assert.equal(pending.local.simulation.pending, true);
  assert.deepEqual(pending.table, first);
  const next = (await restart()).page;
  next.setDefaultTimeout(5000);
  await mode(next).filter({ hasText: '模拟 · 待同步' }).waitFor();
  assert.deepEqual(await titles(next), ['离线修改', '离线新增']);
  await online(next);
  await synced(next);
  const resumed = (await state(next)).table;
  assert.equal(resumed.fileId, first.fileId);
  assert.deepEqual(names(resumed.shared), ['离线修改', '离线新增']);
  await mode(next).click();
  await next.locator('dialog [data-do=disconnect]').click();
  await closed(next);
  await rename(next, '停止后修改');
  await next.reload();
  await mode(next).filter({ hasText: '本地模式' }).waitFor();
  await online(next);
  await connect(next);
  assert.equal(await button(next).textContent(), '恢复同步');
  assert.deepEqual((await state(next)).table, resumed);
  await submit(next);
  await synced(next);
  const restored = (await state(next)).table;
  assert.equal(restored.fileId, first.fileId);
  assert.deepEqual(names(restored.shared), ['停止后修改', '离线新增']);
});

// 向另一个独立配置只复制虚构的表记录，不复制本机书签、偏好或连接状态。
async function copyTable(t, page) {
  const { table } = await state(page);
  const session = await start(t);
  await session.page.evaluate(async record => {
    const db = await (await import('./idb.js')).openDB('pagelodge-local');
    try {
      await db.put('libraries', record, ['offline-preview', record.account]);
    } finally {
      db.close();
    }
  }, table);
  return session;
}

test('G04、G05 空白新配置确认前不载入，确认后可从同一新标签页继续编辑', async t => {
  const { page } = await start(t);
  await add(page, '模拟表书签', 'saved', '工作');
  await connect(page, true);
  await submit(page);
  const { page: other } = await copyTable(t, page);
  await connect(other, true);
  assert.equal(await button(other).textContent(), '使用已有书签');
  assert.deepEqual(names((await state(other)).local), []);
  await submit(other);
  await synced(other);
  assert.deepEqual(await titles(other), ['模拟表书签']);
  assert.deepEqual((await state(other)).table, (await state(page)).table);
  await rename(other, '新配置编辑');
  await synced(other);
  assert.deepEqual(names((await state(other)).table.shared), ['新配置编辑']);
});

test('G05 预览重复网址和合并数量，取消时双方不变，确认一次沿用模拟表名称和顺序', async t => {
  const { page } = await start(t);
  await add(page, '表内名称', 'same', '工作');
  await connect(page, true);
  await submit(page);
  const { page: other } = await copyTable(t, page);
  await add(other, '本机独有', 'extra', '工作');
  await add(other, '本机名称', 'same');
  const before = await state(other);
  await connect(other, true);
  assert.equal(await button(other).textContent(), '确认合并');
  assert.match(await other.locator('#sync-summary').innerText(), /本机 2 条，模拟表 1 条，重复 1 条，合并后 2 条/);
  await other.keyboard.press('Escape');
  await closed(other);
  assert.deepEqual(await state(other), before);
  await connect(other);
  await submit(other);
  await synced(other);
  assert.deepEqual(await titles(other), ['表内名称', '本机独有']);
  assert.deepEqual(names((await state(other)).table.shared), ['表内名称', '本机独有']);
});

test('E12 首次合并在确认前选择备注，取消保留双方。只改备注离线重启后继续同步', async t => {
  const { page } = await start(t);
  const local = '本机\n' + '原'.repeat(97), cloud = '云端\n<原文>';
  await add(page, '表内名称', 'same', '工作', cloud);
  await connect(page, true);
  await submit(page);
  const { page: other, restart } = await copyTable(t, page);
  await other.setViewportSize({ width: 320, height: 640 });
  await add(other, '本机名称', 'same', '工作', local);
  const before = await state(other);
  await connect(other, true);
  const notes = other.locator('#sync-notes');
  assert.ok(await button(other).isDisabled());
  assert.deepEqual(await notes.locator('label bdi').allTextContents(), [local, cloud]);
  assert.ok(await other.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await notes.locator('[value=remote]').check();
  assert.ok(await button(other).isEnabled());
  await other.keyboard.press('Escape');
  await closed(other);
  assert.deepEqual(await state(other), before);
  await connect(other);
  assert.ok(await button(other).isDisabled());
  await notes.locator('[value=local]').check();
  await submit(other);
  await synced(other);
  const saved = await state(other);
  assert.equal(Object.values(saved.table.shared.books)[0].note, local);
  assert.deepEqual(names(saved.local), ['表内名称']);
  await online(other, false);
  await other.locator('.tile a').first().click({ button: 'right' });
  await other.locator('#menu [data-do=book]').click();
  await other.locator('dialog [name=note]').fill('');
  await submit(other);
  const waiting = await state(other);
  assert.ok(waiting.local.simulation.pending);
  assert.deepEqual(waiting.table, saved.table);
  const { page: next } = await restart();
  next.setDefaultTimeout(5000);
  await mode(next).filter({ hasText: '模拟 · 待同步' }).waitFor();
  await online(next);
  await synced(next);
  assert.equal(Object.values((await state(next)).table.shared.books)[0].note, '');
});

test('G01、G06 离线删除按删除时的勾选状态处理，保存排序不扩大已设范围', async t => {
  const { page } = await start(t);
  async function addCategory(name) {
    await page.locator('.book-tools [data-do=category]').click();
    await page.locator('dialog [name=title]').fill(name);
    await submit(page);
  }
  await add(page, '初始', 'start', '工作');
  await addCategory('仅本机删除');
  await addCategory('重新勾选');
  await connect(page, true);
  await submit(page);
  await online(page, false);
  const included = page.locator('dialog [name=included]');
  await mode(page).click();
  await included.nth(1).uncheck();
  await included.nth(2).uncheck();
  await submit(page);
  await mode(page).click();
  await included.nth(2).check();
  await submit(page);
  for (const name of ['仅本机删除', '重新勾选']) {
    await page.locator('.chunk').filter({ hasText: name }).locator('[data-do=catMenu]').click();
    await page.locator('#menu [data-do=deleteCategory]').click();
    await submit(page);
  }
  await online(page);
  await synced(page);
  await rename(page, '已更新');
  await synced(page);
  const { table } = await state(page);
  assert.deepEqual(table.shared.groups.map(g => g.name), ['工作', '仅本机删除']);
  await mode(page).click();
  await page.locator('dialog [value=local]').check();
  await submit(page);
  await synced(page);
  await online(page, false);
  await addCategory('新建私人分类');
  const after = await state(page);
  assert.deepEqual(after.local.includedGroups, [after.local.groups[0].id]);
  assert.equal(after.local.simulation.pending, false);
  assert.deepEqual(after.table, table);
});

test('G05、G06 预览后另一页更新时不能提交，原表异常要保留本机编辑并暂停', async t => {
  const { page, context } = await start(t);
  await connect(page, true);
  const next = await context.newPage();
  await next.goto('chrome://newtab/');
  await add(next, '另一页新增', 'other', '工作');
  await button(page).click();
  await page.locator('dialog .error:visible').waitFor();
  assert.equal((await state(page)).table, null);
  await page.keyboard.press('Escape');
  await page.locator('.tile a').waitFor();
  await connect(page);
  await submit(page);
  await synced(page);
  await next.close();
  const { table } = await state(page);
  await page.evaluate(async record => {
    const db = await (await import('./idb.js')).openDB('pagelodge-local');
    await db.put('libraries', { ...record, version: record.version + 1 }, ['offline-preview', record.account]);
    db.close();
  }, table);
  await page.reload();
  await mode(page).waitFor();
  await online(page);
  const paused = mode(page).filter({ hasText: '模拟 · 已暂停' });
  await paused.waitFor();
  await mode(page).click();
  await page.locator('dialog [value=local]').check();
  await submit(page);
  assert.ok(await paused.isVisible(), '保存本机排序不能把暂停状态改成已同步');
  await rename(page, '本机保留');
  await paused.waitFor();
  const after = await state(page);
  assert.deepEqual(names(after.local), ['本机保留']);
  assert.equal(after.local.simulation.pending, true);
  assert.deepEqual(after.table.shared, table.shared);
});
