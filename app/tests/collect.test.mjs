import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 测试包保留 Chrome 的真实注册、窗口、消息和持久化。仅模拟浏览器菜单的点击事件。
async function instrument(path) {
  await build(path, '000000000000-offline-test.apps.googleusercontent.com');
  const file = join(path, 'google-background.js');
  await writeFile(file, `
    const menus = chrome.contextMenus;
    const create = menus.create.bind(menus), update = menus.update.bind(menus);
    const listen = menus.onClicked.addListener.bind(menus.onClicked);
    menus.create = options => create(options, () => {
      globalThis.testMenu = chrome.runtime.lastError?.message ?? options;
      globalThis.menuTitle = options.title;
    });
    menus.update = (id, properties) => update(id, properties, () => {
      globalThis.menuTitle = chrome.runtime.lastError?.message ?? properties.title;
    });
    menus.onClicked.addListener = handler => {
      globalThis.collect = handler;
      return listen(handler);
    };
  ` + await readFile(file, 'utf8'));
}

const title = page => page.locator('dialog [name=title]');
const url = page => page.locator('dialog [name=url]');
const save = page => page.locator('dialog button[type=submit]').click();
const dismiss = (page, action) => Promise.all([page.waitForEvent('close'), action()]);
const state = page => page.evaluate(async () => {
  const library = await (await import('./storage.js')).openLibrary();
  const data = await library.read();
  library.close();
  return data;
});

test('E15 收藏小窗相对触发右键的窗口居中，保留左侧和上方副屏的负坐标', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-collect-position-'));
  await instrument(tmp.path);
  const screens = '{1920x1080}{-1600,0 1600x900}{0,-900 1600x900}';
  const { page, context } = await openExtension(t, tmp.path, 'index.html', screens);
  context.setDefaultTimeout(6500);
  await page.locator('.book-tools').waitFor();
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const first = await page.evaluate(async () => {
    const { id } = await chrome.windows.getCurrent();
    return chrome.windows.update(id, { left: 82, top: 64, width: 1100, height: 820 });
  });
  const [other, second] = await Promise.all([
    context.waitForEvent('page'),
    page.evaluate(() => chrome.windows.create({
      url: 'about:blank', left: -1470, top: 42, width: 1237, height: 777, focused: true
    }))
  ]);
  const open = async windowId => {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      worker.evaluate(windowId => globalThis.collect({
        menuItemId: 'pagelodge-collect', pageUrl: 'https://example.invalid/test'
      }, { windowId }), windowId)
    ]);
    await url(popup).waitFor();
    return popup;
  };
  const check = async parent => {
    const popup = await open(parent.id);
    const actual = await popup.evaluate(() => chrome.windows.getCurrent());
    assert.equal(actual.type, 'popup');
    assert.deepEqual([actual.width, actual.height], [500, 570]);
    assert.ok(Math.abs(actual.left + actual.width / 2 - parent.left - parent.width / 2) <= 0.5);
    assert.ok(Math.abs(actual.top + actual.height / 2 - parent.top - parent.height / 2) <= 0.5);
    await popup.close();
  };
  assert.ok(second.left < 0);
  await check(first);
  await check(second);
  const above = await page.evaluate(id => chrome.windows.update(id,
    { left: 96, top: -842, width: 1100, height: 750 }), second.id);
  assert.ok(above.top < 0);
  await check(above);
  await other.close();
  const fallback = await open(second.id);
  assert.equal(await url(fallback).inputValue(), 'https://example.invalid/test');
  await dismiss(fallback, () => fallback.locator('dialog .dialog-actions [data-do=close]').click());
});

test('E15 网页右键仅带入网址，三语菜单，取消和过期不写入，同时打开各自保存', async t => {
  await using tmp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-collect-'));
  await instrument(tmp.path);
  const { page, context } = await openExtension(t, tmp.path);
  context.setDefaultTimeout(6500);
  await page.locator('.book-tools').waitFor();
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const waitForMenu = async expected => {
    for (let i = 0; i < 80; i++) {
      if (await worker.evaluate(() => globalThis.menuTitle) === expected) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.equal(await worker.evaluate(() => globalThis.menuTitle), expected);
  };
  await waitForMenu('收藏到页栈');
  const menu = await worker.evaluate(() => globalThis.testMenu);
  assert.equal(typeof menu, 'object', String(menu));
  assert.deepEqual(menu.contexts, ['page']);
  assert.deepEqual(menu.documentUrlPatterns, ['http://*/*', 'https://*/*']);
  const click = pageUrl => worker.evaluate(info => globalThis.collect(info), { menuItemId: menu.id, pageUrl });
  for (const bad of ['chrome://settings/', 'file:///example', 'javascript:void(0)', 'https://']) await click(bad);
  assert.equal(await page.evaluate(() => chrome.windows.getAll().then(w => w.length)), 1);
  const open = async pageUrl => {
    const [popup] = await Promise.all([context.waitForEvent('page'), click(pageUrl)]);
    assert.equal(await url(popup).inputValue(), pageUrl);
    assert.ok(!popup.url().includes('example.invalid'));
    assert.equal(await popup.locator('header').isVisible(), false);
    return popup;
  };
  const first = 'https://example.invalid/page?a=1&b=2#part';
  const second = 'http://example.invalid/page?b=2&a=1';
  const cancel = await open(first);
  assert.equal(await title(cancel).inputValue(), '');
  assert.ok(await title(cancel).evaluate(el => el === document.activeElement));
  await title(cancel).fill('放弃输入');
  await cancel.keyboard.press('Escape');
  assert.equal(await cancel.locator('button:focus').innerText(), '继续编辑');
  await dismiss(cancel, () => cancel.locator('[data-discard]').click());
  const expired = await open(second);
  await expired.reload();
  assert.match(await expired.locator('dialog [role=alert]:visible').innerText(), /重新收藏/);
  await dismiss(expired, () => expired.locator('dialog [data-do=close]').click());
  assert.equal((await state(page)).revision, 0);
  // 直接关小窗由 Chrome 提供离开提示，取消后仍可继续编辑。
  const leaving = await open(first);
  const unsaved = leaving.locator('[name=note]');
  await unsaved.click();
  await unsaved.fill('尚未保存的备注');
  const [warning] = await Promise.all([leaving.waitForEvent('dialog'), leaving.close({ runBeforeUnload: true })]);
  assert.equal(warning.type(), 'beforeunload');
  await warning.dismiss();
  assert.equal(await unsaved.inputValue(), '尚未保存的备注');
  await unsaved.fill('');
  await dismiss(leaving, () => leaving.close({ runBeforeUnload: true }));
  assert.equal((await state(page)).revision, 0);
  for (const [locale, label] of [['en','Save to PageLodge'], ['ja','PageLodge に保存'], ['zh-CN','收藏到页栈']]) {
    await page.locator('#tools [data-do=settings]').click();
    await page.locator('dialog [name=language]').selectOption(locale);
    await page.keyboard.press('Escape');
    await waitForMenu(label);
    const popup = await open(first);
    assert.equal(await popup.locator('#dialog-title').innerText(), label);
    await popup.setViewportSize({ width: 320, height: 480 });
    const note = popup.locator('textarea[name=note]');
    const labelText = { en: 'Note (optional)', ja: 'メモ（任意）', 'zh-CN': '备注（选填）' };
    assert.equal(await popup.getByLabel(labelText[locale]).count(), 1);
    const content = '🪷'.repeat(96) + '\n日\n本';
    await note.fill(content + '語');
    assert.ok(await popup.locator('[type=submit]').isDisabled());
    assert.equal(await note.inputValue(), content + '語');
    await note.fill(content);
    assert.ok(await popup.locator('[type=submit]').isEnabled());
    await popup.keyboard.press('Escape');
    assert.equal(await popup.locator('button:focus').textContent(),
      { en: 'Keep editing', ja: '編集を続ける', 'zh-CN': '继续编辑' }[locale]);
    await popup.keyboard.press('Escape');
    assert.equal(await note.inputValue(), content);
    await note.fill('');
    assert.ok(await popup.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    await dismiss(popup, () => popup.locator('dialog .dialog-actions [data-do=close]').click());
  }
  const a = await open(first), b = await open(second);
  await title(a).fill('自填名称');
  const savedNote = '🪷'.repeat(98) + '\n读';
  await a.locator('[name=note]').fill(savedNote);
  await a.locator('[name=firstGroup]').fill('阅读');
  await b.locator('[name=firstGroup]').fill('办公');
  await dismiss(b, () => save(b));
  await dismiss(a, () => save(a));
  await page.locator('.tile').nth(1).waitFor();
  const data = await state(page);
  assert.deepEqual(Object.values(data.books).map(book => [book.title, book.url]), [
    ['example.invalid', second], ['自填名称', first]
  ]);
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(null)), { menuLanguage: 'zh-CN' });
  assert.equal(await worker.evaluate(async () => (await chrome.alarms.getAll()).length), 0);
  const duplicate = await open(first);
  assert.equal(await duplicate.locator('[name=note]').inputValue(), savedNote);
  await dismiss(duplicate, () => duplicate.keyboard.down('Escape'));
  const again = await open(first);
  assert.match(await again.locator('.duplicate').innerText(), /自填名称.*阅读/);
  await again.locator('[name=group]').selectOption({ label: '办公' });
  await url(again).fill('https://example.invalid/draft');
  await again.locator('[name=note]').fill('追加草稿');
  await url(again).fill(first);
  await again.locator('[data-edit-original]').click();
  await again.locator('[data-append-note]').click();
  assert.equal(await again.locator('[name=note]').inputValue(), savedNote + '\n追加草稿');
  assert.ok(await again.locator('[type=submit]').isDisabled());
  await again.locator('[name=note]').fill('修改后\n追加草稿');
  await save(again);
  await again.locator('[data-edit-original]').waitFor();
  assert.equal(await again.locator('[name=group] option:checked').textContent(), '办公');
  const changed = await state(page);
  assert.equal(Object.values(changed.books).find(book => book.url === first).note, '修改后\n追加草稿');
  assert.equal(changed.groups.flatMap(g => g.items).length, 2);
  await dismiss(again, () => save(again));
  await page.locator('.tile').nth(2).waitFor();
  assert.equal(Object.keys((await state(page)).books).length, 2);
  const clear = await open(first);
  await clear.locator('[data-edit-original]').click();
  await clear.locator('[name=note]').fill('');
  await save(clear);
  await clear.locator('[data-edit-original]').waitFor();
  await dismiss(clear, () => clear.keyboard.down('Escape'));
  assert.equal(Object.values((await state(page)).books).find(book => book.url === first).note, '');
});
