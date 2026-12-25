import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';
import { addGroup, append, checkLibrary, deleteBook, emptyLibrary, restoreBook } from '../local/bookmarks.js';

const address = 'https://notes.invalid/office';
const original = '先申请\n<预算> & 资料 🐟';
const draft = '引き継ぎ\nInvoice';
const hundred = '🪷'.repeat(98) + '\n終';

test('E12 旧书签不补字段，主动清空保留空串，拒绝错误类型和超长备注', () => {
  const db = emptyLibrary();
  const book = append(db, addGroup(db, '阅读'), '原文', address);
  checkLibrary(db);
  assert.ok(!Object.hasOwn(book, 'note'));
  for (const note of [hundred, '']) {
    book.note = note;
    checkLibrary(db);
    assert.equal(book.note, note);
  }
  for (const note of [hundred + 'a', 5, null, {}]) {
    book.note = note;
    assert.throws(() => checkLibrary(db));
  }
});

test('E12 回收站同网址恢复按原文合并，冲突未选择时保持原状，撤销单个入口沿用最新备注', () => {
  for (const [removed, saved, source, expected] of [
    [undefined, undefined, undefined, undefined], [original, '', undefined, original],
    ['', draft, undefined, draft], [original, original, undefined, original],
    [original, draft, 'current', draft], [original, draft, 'trash', original]
  ]) {
    const db = emptyLibrary();
    const a = addGroup(db, '旧分类'), b = addGroup(db, '新分类');
    const book = append(db, a, '旧书签', address);
    if (removed !== undefined) book.note = removed;
    deleteBook(db, book.id);
    const id = db.trash[0].id;
    const current = append(db, b, '新书签', address);
    if (saved !== undefined) current.note = saved;
    if (source) {
      const snapshot = structuredClone(db);
      assert.match(restoreBook(db, id, { fromTrash: true }), /选择/);
      assert.deepEqual(db, snapshot);
    }
    assert.equal(restoreBook(db, id, { fromTrash: true, noteSource: source }), undefined);
    checkLibrary(db);
    assert.equal(current.title, '新书签');
    assert.equal(current.note, expected);
    assert.equal(a.items[0].bookId, b.items[0].bookId);
    assert.equal(db.trash.length, 0);
    deleteBook(db, current.id, a.items[0].id);
    current.note = '移除后才修改';
    assert.equal(restoreBook(db, db.deletions[0].id), undefined);
    assert.equal(db.books[a.items[0].bookId].note, '移除后才修改');
  }
});

async function exercise(page) {
  page.setDefaultTimeout(5500);
  await page.setViewportSize({ width: 320, height: 540 });
  const dialog = page.locator('dialog'), note = dialog.locator('[name=note]');
  const url = dialog.locator('[name=url]'), title = dialog.locator('[name=title]');
  const group = dialog.locator('[name=group]'), submit = dialog.locator('[type=submit]');
  const add = () => page.locator('.book-tools [data-do=book]').click();
  const links = page.locator('[data-group] a[href="' + address + '"]');
  const manage = async (command = 'book') => {
    await links.first().press('Shift+F10');
    await page.locator('#menu [data-do=' + command + ']').click();
  };
  const save = async () => {
    await submit.click();
    await dialog.waitFor({ state: 'hidden' });
  };
  for (const name of ['甲组', '乙组']) {
    await page.locator('.book-tools [data-do=category]').click();
    await title.fill(name);
    await save();
  }
  await add();
  const initialGroup = await group.inputValue();
  const height = () => note.evaluate(el => el.clientHeight);
  const one = await height();
  await note.fill('一\n二\n三');
  const three = await height();
  await note.press('End');
  await note.press('Enter');
  await note.pressSequentially('four');
  assert.ok(three > one && await height() === three);
  assert.ok(await note.evaluate(el => el.scrollHeight > el.clientHeight));
  await note.fill(hundred + '多');
  assert.equal(await note.inputValue(), hundred + '多');
  assert.ok(await submit.isDisabled());
  assert.ok(await dialog.locator('#note-limit').isVisible());
  await note.fill(hundred);
  assert.ok(await submit.isEnabled());
  await note.fill('');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  for (const [control, value] of [[title, '名称'], [url, address], [note, original], [group, '乙组']]) {
    await add();
    if (control === group) await group.selectOption({ label: value });
    else await control.fill(value);
    if (control === url) await dialog.locator('.head [data-do=close]').click();
    else await page.keyboard.press('Escape');
    assert.equal(await dialog.locator('button:focus').textContent(), '继续编辑');
    await dialog.locator('[data-keep]').click();
    if (control === group) {
      assert.equal(await group.locator('option:checked').textContent(), value);
      await group.selectOption(initialGroup);
    } else {
      assert.equal(await control.inputValue(), value);
      await control.fill('');
    }
    await dialog.locator('.dialog-actions [data-do=close]').click();
    await dialog.waitFor({ state: 'hidden' });
  }

  await add();
  await url.fill(address);
  await title.fill('费用中心');
  await note.fill(hundred);
  await group.selectOption({ label: '甲组' });
  await save();
  await manage();
  assert.equal(await note.inputValue(), hundred);
  await note.fill(original);
  await save();
  await add();
  await note.fill(draft);
  await url.fill(address);
  assert.equal(await note.inputValue(), original);
  assert.ok(!await note.isEditable() && !await title.isEditable());
  await group.selectOption({ label: '甲组' });
  assert.ok(await submit.isDisabled());
  await dialog.locator('[data-edit-original]').click();
  await dialog.locator('[data-append-note]').click();
  assert.equal(await note.inputValue(), original + '\n' + draft);
  await page.keyboard.press('Escape');
  await dialog.locator('[data-discard]').click();
  assert.equal(await note.inputValue(), original);
  await url.fill(address + '2');
  assert.equal(await note.inputValue(), draft);
  await note.fill(hundred);
  await url.fill(address);
  await group.selectOption({ label: '乙组' });
  await dialog.locator('[data-edit-original]').click();
  assert.ok(!await url.isEditable());
  await dialog.locator('[data-append-note]').click();
  assert.ok(await submit.isDisabled());
  assert.equal(await note.inputValue(), original + '\n' + hundred);
  await note.fill(original + '\n' + draft);
  await title.fill('共用名称');
  await submit.click();
  await dialog.locator('[data-edit-original]').waitFor();
  assert.equal(await group.locator('option:checked').textContent(), '乙组');
  assert.ok(!await note.isEditable());
  assert.equal(await links.count(), 1);
  assert.equal(await links.first().locator('.ellipsis').textContent(), '共用名称');
  await save();
  assert.equal(await links.count(), 2);
  await page.reload();
  await manage();
  assert.equal(await note.inputValue(), original + '\n' + draft);
  await note.fill('');
  await save();
  assert.equal(await page.locator('[data-group] a[href="' + address + '"] + .note-toggle').count(), 0);
  await manage();
  await note.fill(original);
  await save();
  await manage('deleteBook');
  await save();
  await add();
  await url.fill(address);
  await title.fill('重新收藏');
  await note.fill(draft);
  await group.selectOption({ label: '甲组' });
  await save();
  await page.locator('#tools [data-do=settings]').click();
  await dialog.locator('[data-do=trash]').click();
  await dialog.locator('[data-do=restore]').click();
  assert.equal(await dialog.locator('input:checked').count(), 0);
  assert.ok((await dialog.innerText()).includes(original));
  await dialog.locator('input[value=trash]').check();
  await submit.click();
  await dialog.locator('.trash-empty').waitFor();
  await page.keyboard.press('Escape');
  await manage();
  assert.equal(await title.inputValue(), '重新收藏');
  assert.equal(await note.inputValue(), original);
  assert.equal(await links.count(), 2);
}

test('E12 离线原型的填写、放弃保护、草稿、原书签、入口、清空和回收站恢复', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.goto(new URL('../prototype/index.html', import.meta.url).href);
  await exercise(page);
});

test('E12 统一书签页的填写、放弃保护、草稿、原书签、入口、清空和回收站恢复', async t => {
  const { page } = await openExtension(t, output);
  await exercise(page);
});

test('E12 原型合并与清空演示只显示选择结果，本机书签原文不变', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 540 } });
  page.setDefaultTimeout(5000);
  await page.goto(new URL('../prototype/index.html', import.meta.url).href);
  await page.locator('a[href="https://mail.google.com/"]').press('Shift+F10');
  await page.locator('#menu [data-do=book]').click();
  const dialog = page.locator('dialog'), submit = dialog.locator('[type=submit]');
  await dialog.locator('[name=note]').fill(original);
  await submit.click();
  const showDemo = async () => {
    await page.locator('#tools [data-do=settings]').click();
    await dialog.locator('[data-do=sync]').click();
  };
  await showDemo();
  await dialog.locator('.merge-notes [value=remote]').check();
  await submit.click();
  assert.ok((await dialog.locator('.merge-list').textContent()).includes('每月核对发票'));
  await page.keyboard.press('Escape');
  await showDemo();
  await dialog.locator('[data-do=editSyncDemo][data-id=note]').click();
  await dialog.locator('[name=note][value=office]').check();
  await submit.click();
  assert.ok((await dialog.innerText()).includes('无备注'));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pagelodge.demo.v2')));
  assert.equal(saved.books['sample-mail.google.com'].note, original);
});

test('E12 添加期间另一页先收藏同网址时保留草稿，不能把本机备注静默带入另一个分类', async t => {
  const { page } = await openExtension(t, output);
  page.setDefaultTimeout(5000);
  await page.locator('.book-tools [data-do=book]').click();
  await page.locator('dialog [name=url]').fill(address);
  await page.locator('dialog [name=note]').fill(draft);
  await page.locator('dialog [name=firstGroup]').fill('工作');
  await page.evaluate(async ({ address, original }) => {
    const { openLibrary } = await import('./storage.js');
    const { append, addGroup } = await import('./bookmarks.js');
    const library = await openLibrary();
    await library.write(null, db => { append(db, addGroup(db, '个人'), '原名', address).note = original; });
    library.close();
  }, { address, original });
  await page.locator('dialog [type=submit]').click();
  assert.match(await page.locator('dialog .error:visible').textContent(), /其他标签页/);
  assert.equal(await page.locator('dialog [name=note]').inputValue(), draft);
  await page.keyboard.press('Escape');
  await page.locator('[data-discard]').click();
  await page.locator('.tile .note-toggle').click();
  assert.deepEqual(await page.locator('.chunk h2').allTextContents(), ['个人']);
  assert.equal(await page.locator('.tile .ellipsis').textContent(), original.replace('\n', ' '));
});

test('E12 本机备注通过副本、拖放或恢复进入已选分类前有提示，合并仅同步选择的原文', async t => {
  const { page } = await openExtension(t, output);
  page.setDefaultTimeout(6000);
  await page.locator('.book-tools').waitFor();
  const data = emptyLibrary();
  const home = addGroup(data, '个人'), work = addGroup(data, '工作');
  const removed = append(data, work, '回收站旧书签', address);
  removed.note = '恢复前需选择';
  deleteBook(data, removed.id);
  data.deletions = [];
  append(data, home, '本机收藏', address).note = original;
  append(data, work, '工作资料', 'https://notes.invalid/work');
  data.includedGroups = [work.id];
  await page.evaluate(async data => {
    const library = await (await import('./storage.js')).openLibrary();
    const saved = await library.write(null, next => Object.assign(next, data));
    await library.preview.confirm(saved.revision, () => {}, null);
    library.close();
  }, data);
  await page.reload();
  await page.locator('a[href="' + address + '"]').first().press('Shift+F10');
  await page.locator('#menu [data-do=copyBook]').click();
  const dialog = page.locator('dialog');
  await dialog.locator('.note-sync').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  const hints = await page.evaluate(({ home, work }) => {
    const source = document.querySelector('[data-group="' + home + '"] [data-book]');
    const target = document.querySelector('[data-group="' + work + '"]');
    const dataTransfer = new DataTransfer();
    function send(element, type) {
      element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      return document.querySelector('#messages').innerText.includes('移入后');
    }
    send(source, 'dragstart');
    return [send(target, 'dragover'), send(source, 'dragover'), send(target, 'dragover'), send(source, 'dragend')];
  }, { home: home.id, work: work.id });
  assert.deepEqual(hints, [true, false, true, false]);
  await page.locator('#tools [data-do=settings]').click();
  await dialog.locator('[data-do=trash]').click();
  assert.match(await dialog.locator('.trash-item').innerText(), /恢复后，此书签及备注将同步到 Google 表格/);
  await dialog.locator('[data-do=restore]').click();
  await dialog.locator('[value=current]').check();
  await dialog.locator('[type=submit]').click();
  await dialog.locator('.trash-empty').waitFor();
  const shared = await page.evaluate(async () => {
    const library = await (await import('./storage.js')).openLibrary();
    try {
      await library.preview.flush();
      return (await library.preview.table()).shared;
    } finally { library.close(); }
  });
  assert.deepEqual(shared.groups.map(g => g.name), ['工作']);
  assert.equal(Object.values(shared.books).find(book => book.url === address).note, original);
  assert.doesNotMatch(JSON.stringify(shared), /个人|恢复前需选择/);
});
