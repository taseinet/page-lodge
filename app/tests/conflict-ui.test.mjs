import assert from 'node:assert/strict';
import { copyFile, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from './build.mjs';
import { openExtension } from './chrome.cjs';
import { addGroup, append, emptyLibrary } from '../local/bookmarks.js';

const site = 'https://example.invalid/';

async function openMock(t, path) {
  await build(path, '000000000000-offline-test.apps.googleusercontent.com');
  for (const name of ['google-fake.mjs', 'google-config.mjs']) {
    await copyFile(new URL(name, import.meta.url), join(path, name));
  }
  // 仅替换临时扩展的授权和传输。另一端用独立客户端读写同一张虚构表。
  const background = join(path, 'google-background.js');
  const source = await readFile(background, 'utf8');
  const code = source.replace('db, identity, request: fetch', 'db, identity: provider.identity, request: provider.request');
  assert.notEqual(code, source);
  await writeFile(background, `
    import { fakeGoogle } from './google-fake.mjs';
    import { authorize } from './google-api.mjs';
    const provider = fakeGoogle();
    globalThis.peer = (interactive = false) => authorize({
      identity: provider.identity, request: provider.request, current: () => true, interactive
    });
  ` + code);
  const { page, context } = await openExtension(t, path);
  context.setDefaultTimeout(7000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const state = page.locator('#tools [data-do=syncOptions]');
  const synced = state.filter({ hasText: /已同步|同期済み|Synced/ });
  const dialog = page.locator('dialog');
  const submit = dialog.locator('button[type=submit]');
  const review = dialog.locator('form.conflict-review');
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  return { page, worker, state, synced, dialog, submit, review };
}

async function connected(t, path, language = 'zh-CN') {
  const { page, worker, state, synced, dialog, submit, review } = await openMock(t, path);
  await page.locator('.book-tools [data-do=book]').click();
  await dialog.locator('input[name=url]').fill(site + 'original');
  await dialog.locator('input[name=title]').fill('示例书签');
  await dialog.locator('input[name=firstGroup]').fill('示例分类');
  await submit.click();
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  await submit.click();
  await synced.waitFor();
  if (language !== 'zh-CN') {
    await page.locator('#tools [data-do=settings]').click();
    await dialog.locator('[name=language]').selectOption(language);
    await page.locator(`html[lang="${language}"]`).waitFor();
    await page.keyboard.press('Escape');
  }

  const remote = patch => worker.evaluate(async changes => {
    const api = await globalThis.peer();
    const [file] = await api.list();
    const current = await api.read(file);
    if (changes === undefined) return current;
    const next = structuredClone(current.shared);
    const group = next.groups[0];
    const id = group.items[0].bookId;
    if (changes === null) {
      group.items.shift();
      delete next.books[id];
    } else Object.assign(next.books[id], changes);
    const batch = crypto.randomUUID();
    const result = await api.append(file, current.head, batch, current.shared, next);
    if (result.head !== batch) throw new Error('模拟另一端修改失败');
    return result;
  }, patch);

  async function editBoth(local, other) {
    await page.locator('.tile a').click({ button: 'right' });
    await page.locator('#menu [data-do=book]').click();
    for (const [name, value] of Object.entries(local)) await dialog.locator(`[name=${name}]`).fill(value);
    const written = await remote(other);
    await submit.click();
    return written;
  }

  async function verifySynced(expected) {
    await dialog.waitFor({ state: 'hidden' });
    await synced.waitFor();
    const before = await remote();
    assert.deepEqual(Object.values(before.shared.books).map(({ title, url }) => ({ title, url })), expected);
    const result = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'manual' }));
    assert.ok(result.ok);
    assert.deepEqual(await remote(), before, '再次同步不重复追加');
    const local = await readLocal(page);
    assert.deepEqual(local.books, before.shared.books);
    assert.ok(!local.google.pending && !local.google.issue && !local.google.review);
    assert.ok(await review.isHidden());
  }
  return { page, state, submit, review, remote, editBoth, verifySynced };
}

async function readLocal(page) {
  return page.evaluate(async () => {
    const { openLibrary } = await import('./storage.js');
    const library = await openLibrary();
    try { return await library.read(); }
    finally { library.close(); }
  });
}

test('E12 首次合并通过扩展后台确认所选备注，保留云端名称，不传未勾选的分类', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-first-notes-'));
  const { page, worker, dialog, submit, synced } = await openMock(t, tmp.path);
  const cloud = emptyLibrary(), note = '本机\n' + '🌱'.repeat(97);
  append(cloud, addGroup(cloud, '资料'), '云端名称', site);
  const [book] = Object.values(cloud.books);
  book.note = '云端备注';
  await worker.evaluate(async data => {
    const api = await globalThis.peer(true);
    const file = await api.create(crypto.randomUUID());
    await api.initialize(file);
    await api.append(file, '', 'first', (await api.read(file)).shared, data);
  }, cloud);
  await page.locator('.book-tools [data-do=book]').click();
  await dialog.locator('[name=url]').fill(site);
  await dialog.locator('[name=title]').fill('本机名称');
  await dialog.locator('[name=note]').fill(note);
  await dialog.locator('[name=firstGroup]').fill('仅本机');
  await submit.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.book-tools [data-do=category]').click();
  await dialog.locator('[name=title]').fill('工作');
  await submit.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await dialog.locator('.sync-group').filter({ hasText: '仅本机' }).locator('input').uncheck();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.match(await dialog.locator('#sync-notes .notice').innerText(), /未勾选分类/);
  assert.ok(await submit.isDisabled());
  await dialog.locator('#sync-notes [value=local]').check();
  assert.ok(await submit.isEnabled());
  await submit.click();
  await synced.waitFor();
  const local = await readLocal(page);
  const shared = await worker.evaluate(async () => {
    const api = await globalThis.peer();
    return (await api.read((await api.list())[0])).shared;
  });
  assert.deepEqual(shared.groups.map(g => g.name), ['资料', '工作']);
  assert.deepEqual(local.books, shared.books);
  assert.deepEqual(shared.books[book.id], { ...book, note });
  assert.equal(local.groups.find(g => g.name === '仅本机').items[0].bookId, book.id);
});

test('E12 日语窄屏选择备注并主动删空，冲突中保留换行、显示空值，已选范围变化有提示', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-note-conflict-'));
  const { page, state, submit, review, remote, editBoth } = await connected(t, tmp.path, 'ja');
  const synced = state.filter({ hasText: '同期済み' });
  const local = '請求書\n' + '上'.repeat(96);
  const cloud = '<b>純粋なテキスト</b>\n保存';
  await page.setViewportSize({ width: 320, height: 640 });
  await editBoth({ note: local }, { note: cloud });
  await review.waitFor();
  const row = review.locator('[data-kind=note]');
  assert.match(await row.locator('legend').textContent(), /ブックマークのメモ/);
  assert.deepEqual(await row.locator('label bdi').allTextContents(), [local, cloud]);
  assert.equal(await row.locator('label b').count(), 0);
  assert.ok(await submit.isDisabled());
  await row.locator('[value=local]').check();
  await submit.click();
  await synced.waitFor();
  assert.equal(Object.values((await remote()).shared.books)[0].note, local);
  await editBoth({ note: '' }, { note: '再編集' });
  await review.waitFor();
  assert.match(await row.locator('label').first().innerText(), /メモなし/);
  await row.locator('[value=remote]').check();
  await submit.click();
  await synced.waitFor();
  assert.equal(Object.values((await readLocal(page)).books)[0].note, '再編集');
  await state.click();
  const included = page.locator('dialog [name=included]');
  await included.uncheck();
  await submit.click();
  await synced.waitFor();
  await state.click();
  const hint = page.locator('#sync-note-scope');
  assert.ok(await hint.isHidden());
  await included.check();
  assert.match(await hint.innerText(), /Google スプレッドシート/);
  await included.uncheck();
  assert.ok(await hint.isHidden());
});

test('不同字段自动合并，同字段冲突自动弹出，可取消、重开并在批量选择后逐项改选', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-conflict-'));
  const { page, state, submit, review, remote, editBoth, verifySynced } = await connected(t, tmp.path);
  await editBoth({ title: '新名称' }, { url: site + 'new' });
  await page.locator(`.tile a[href="${site}new"]`).waitFor();
  await verifySynced([{ title: '新名称', url: site + 'new' }]);

  const local = { title: '本机名称', url: site + 'local' };
  const other = { title: '云端名称', url: site + 'remote' };
  const written = await editBoth(local, other);
  await review.waitFor();
  assert.equal(await review.locator('.conflict-item').count(), 2);
  const progress = review.locator('#conflict-progress');
  assert.match(await progress.innerText(), /0\s*\/\s*2/);
  assert.ok(await submit.isDisabled());
  await review.locator('[data-kind=url] input[value=local]').check();
  assert.match(await progress.innerText(), /1\s*\/\s*2/);
  assert.ok(await submit.isDisabled());
  await review.locator('[data-do=chooseRemote]').click();
  assert.match(await progress.innerText(), /2\s*\/\s*2/);
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  const saved = await readLocal(page);
  assert.deepEqual(Object.values(saved.books).map(({ title, url }) => ({ title, url })), [local]);
  assert.ok(saved.google.review && saved.google.pending);
  assert.deepEqual(await remote(), written, '取消后云端版本和历史均不变');
  await page.locator('.book-tools [data-do=category]').click();
  await page.locator('dialog [name=title]').fill('新建的无关分类');
  await submit.click();
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await state.filter({ hasText: '同步已暂停' }).waitFor();
  const refreshed = await readLocal(page);
  assert.equal(refreshed.google.review.id, saved.google.review.id);
  assert.ok(refreshed.google.review.revision > saved.google.review.revision);
  assert.ok(await review.isHidden(), '其他编辑未改变冲突时，不重复打断用户');
  await state.click();
  await page.locator('dialog [data-do=reviewConflicts]').click();
  await review.locator('[data-do=chooseLocal]').click();
  assert.equal(await review.locator('input[value=local]:checked').count(), 2);
  await review.locator('[data-kind=url] input[value=remote]').check();
  assert.ok(await review.locator('[data-kind=title] input[value=local]').isChecked());
  await submit.click();
  await verifySynced([{ title: local.title, url: other.url }]);
});

test('日语窄屏下批量选到删除，改选后须重新确认，已删除的书签不会复活', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-conflict-'));
  const { page, review, submit, editBoth, verifySynced } = await connected(t, tmp.path, 'ja');
  await editBoth({ title: '参考資料'.repeat(30) }, null);
  await review.waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.match(await review.locator('h2').innerText(), /[ぁ-んァ-ヶ]/);
  await review.locator('[data-do=chooseRemote]').click();
  const confirm = review.locator('#confirm-deletions');
  assert.match(await review.locator('label:has(#confirm-deletions)').innerText(), /1/);
  const overflow = await page.locator('dialog, .conflict-list, .conflict-item, dialog button, dialog label').evaluateAll(elements =>
    elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.tagName, el.className, el.clientWidth, el.scrollWidth]));
  assert.deepEqual(overflow, [], '冲突处理窗口、列表和控件不应横向溢出');
  assert.ok(await submit.isDisabled());
  await confirm.check();
  assert.ok(await submit.isEnabled());
  await review.locator('[data-kind=delete] input[value=local]').check();
  assert.ok(await confirm.isHidden());
  await review.locator('[data-kind=delete] input[value=remote]').check();
  assert.ok(!await confirm.isChecked() && await submit.isDisabled());
  await confirm.check();
  await submit.click();
  await verifySynced([]);
  assert.equal(await page.locator('.tile').count(), 0);
});

test('英语界面提交单项选择时云端已更新，保留双方修改并要求重新核对', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-conflict-'));
  const { page, review, submit, remote, editBoth, verifySynced } = await connected(t, tmp.path, 'en');
  await editBoth({ title: '本机名称' }, { title: '云端旧名称' });
  await review.waitFor();
  assert.match(await review.locator('h2').innerText(), /^[a-zA-Z]/);
  await review.locator('[data-kind=title] input[value=local]').check();
  const written = await remote({ title: '云端新名称' });
  await submit.click();
  await review.getByText('云端新名称', { exact: true }).waitFor();
  assert.ok(await submit.isDisabled());
  assert.equal(await review.locator('input:checked').count(), 0);
  assert.equal(Object.values((await readLocal(page)).books)[0].title, '本机名称');
  assert.deepEqual(await remote(), written);
  await review.locator('[data-kind=title] input[value=remote]').check();
  await submit.click();
  await verifySynced([{ title: '云端新名称', url: site + 'original' }]);
});

test('跨版本删除分类和移除副本的提示只针对所选内容，三语窄屏确认后保留其他入口', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-extensions-'));
  const { page, worker, synced, submit, review } = await openMock(t, tmp.path);
  const data = emptyLibrary();
  const book = append(data, addGroup(data, '工作'), '书签', site);
  append(data, addGroup(data, '阅读'), '书签', site);
  const group = addGroup(data, '归档');
  const entry = data.groups[0].items[0];
  await worker.evaluate(async data => {
    const api = await globalThis.peer(true);
    const file = await api.create(crypto.randomUUID());
    await api.initialize(file);
    await api.append(file, '', 'first', (await api.read(file)).shared, data);
  }, data);
  await page.locator('#sync-welcome [data-do=connectGoogle]').click();
  await page.locator('#sync-summary').waitFor();
  await submit.click();
  await synced.waitFor();
  const fields = { [entry.id]: { detail: '入口' }, [group.id]: { detail: '分类' } };
  await worker.evaluate(async extensions => {
    const api = await globalThis.peer();
    const [file] = await api.list();
    const current = await api.read(file);
    await api.append(file, current.head, 'fields', current.shared, { ...current.shared, extensions });
  }, fields);
  await page.evaluate(async () => {
    const { openLibrary } = await import('./storage.js');
    const lib = await openLibrary();
    try {
      await lib.write((await lib.read()).revision, local => {
        local.groups.pop();
        local.groups[0].items.shift();
      });
    } finally { lib.close(); }
    await chrome.runtime.sendMessage({ type: 'manual' });
  });
  await review.waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [language, text] of [['zh-CN', /删除分类.*移除分类入口/s], ['ja', /カテゴリの削除.*カテゴリからの削除/s],
    ['en', /Delete category.*Remove from category/s]]) {
    if (language !== 'zh-CN') {
      await page.keyboard.press('Escape');
      await page.locator('#tools [data-do=settings]').click();
      await page.locator('dialog [name=language]').selectOption(language);
      await page.locator('dialog [data-do=syncOptions]').click();
      await page.locator('dialog [data-do=reviewConflicts]').click();
    }
    assert.match(await review.innerText(), text);
    await review.locator('[data-do=chooseLocal]').click();
    assert.match(await review.locator('label:has(#confirm-deletions)').innerText(), /2/);
    assert.ok(await submit.isDisabled());
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await review.locator('[value=remote]').first().check();
  await review.locator('#confirm-deletions').check();
  await submit.click();
  await synced.waitFor();
  const shared = await worker.evaluate(async () => {
    const api = await globalThis.peer();
    return (await api.read((await api.list())[0])).shared;
  });
  assert.deepEqual(shared.extensions, { [group.id]: fields[group.id] });
  assert.deepEqual(shared.books[book.id], book);
  assert.deepEqual(shared.groups.map(g => g.items.length), [0, 1, 0]);
});

test('暂停分类期间双方编辑，后台读表并重启页栈，重新勾选后自动合并或只显示真正的冲突', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-resume-'));
  const { page, state, submit, review, editBoth, verifySynced } = await connected(t, tmp.path);
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { value: true }));
  const synced = state.filter({ hasText: '已同步' });
  await page.locator('.book-tools [data-do=category]').click();
  await page.locator('dialog [name=title]').fill('工作');
  await submit.click();
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await synced.waitFor();
  async function include(checked) {
    await state.click();
    await page.locator('dialog .sync-group').filter({ hasText: '示例分类' }).locator('input').setChecked(checked);
    await submit.click();
    await page.locator('dialog .sync-groups').waitFor({ state: 'hidden' });
  }
  for (const conflict of [false, true]) {
    await include(false);
    await synced.waitFor();
    await editBoth({ title: conflict ? '本机名称' : '双方共用新名' },
      conflict ? { title: '另一个名称' } : { url: site + 'changed' });
    // 等本机保存事务完成后再发起人工核对，避免与仍在提交的窗口争抢同一版本。
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert.ok((await page.evaluate(() => chrome.runtime.sendMessage({ type: 'manual' }))).ok);
    assert.ok((await readLocal(page)).syncBases);
    await page.reload();
    await synced.waitFor();
    await include(true);
    if (conflict) {
      await review.waitFor();
      assert.equal(await review.locator('.conflict-item').count(), 1);
      await review.locator('[data-kind=title] input[value=remote]').check();
      await submit.click();
    }
    await verifySynced([{ title: conflict ? '另一个名称' : '双方共用新名', url: site + 'changed' }]);
    assert.equal((await readLocal(page)).syncBases, undefined);
  }
});
