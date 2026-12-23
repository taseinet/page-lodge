import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openExtension } from './chrome.cjs';
import { assets } from './build.mjs';
import { extensionKey, extensionId } from './google-config.mjs';

const originalId = 'gejbblbpgldaecodigmmgomjhnhhpfbl';
const script = await readFile(new URL('./transfer-local.js', import.meta.url), 'utf8');
const tool = 'transfer-local.html';
const dbName = 'pagelodge-local';

async function setup(t, root) {
  const old = join(root, 'local'), next = join(root, 'google');
  for (const dir of [old, next]) {
    await mkdir(join(dir, 'local'), { recursive: true });
    const manifest = { manifest_version: 3, name: '页栈离线传递测试', version: '1',
      content_security_policy: { extension_pages: "default-src 'self'; script-src 'self'; object-src 'none'; connect-src 'none'" },
      ...dir === old ? { chrome_url_overrides: { newtab: 'index.html' } } : { key: extensionKey } };
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(join(dir, 'index.html'), '<!doctype html><title>测试</title>');
    await copyFile(new URL('./transfer-local.html', import.meta.url), join(dir, tool));
    await copyFile(assets.get('idb.js'), join(dir, 'idb.js'));
    await copyFile(assets.get('bookmarks.js'), join(dir, dir === old ? '' : 'local', 'bookmarks.js'));
  }
  const { page: source, context } = await openExtension(t, old, 'index.html');
  // 临时路径会产生独立的旧版标识。仅在这份临时副本内替换，接收端使用原公开标识。
  const sourceId = new URL(source.url()).hostname;
  assert.notEqual(sourceId, originalId);
  for (const dir of [old, next]) {
    await writeFile(join(dir, 'transfer-local.js'), script.replace(originalId, sourceId));
  }
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: next });
  assert.equal(id, extensionId);
  const target = await context.newPage();
  const violations = [];
  for (const tab of [source, target]) tab.on('console', message => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.type());
  });
  t.after(() => assert.deepEqual(violations, [], '迁移工具不能触发旧扩展的内容安全策略'));
  const url = 'chrome-extension://' + id + '/';
  await source.goto(new URL(tool, source.url()).href);
  await target.goto(url + tool);
  const run = async (state, button = 'copy') => {
    await target.locator('#' + button).click();
    await target.locator('#status[data-state="' + state + '"]').waitFor({ timeout: 3000 });
  };
  return { source, target, context, run, url, sourceId };
}

async function seed(page) {
  await page.evaluate(async name => {
    const { openDB } = await import('./idb.js');
    const { emptyLibrary, addGroup, append, deleteBook, refreshOrders } = await import('./bookmarks.js');
    const db = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('libraries');
        db.createObjectStore('pending').createIndex('byLibrary', 'library');
      }
    });
    const data = emptyLibrary();
    Object.assign(data, { revision: 5, compact: true, independentOrder: true });
    const a = addGroup(data, '资料 · 資料 · Links'), b = addGroup(data, '留存');
    append(data, a, '虚构书签', 'https://example.test/');
    append(data, b, '虚构书签', 'https://example.test/');
    append(data, b, '回收站测试', 'https://trash.example.test/');
    data.includedGroups = [b.id];
    refreshOrders(data);
    deleteBook(data, b.items[1].bookId);
    refreshOrders(data);
    await db.add('libraries', data, 'local');
    db.close();
    localStorage.setItem('pagelodge.local.language', 'ja');
    localStorage.setItem('pagelodge.local.theme', 'dark');
    localStorage.setItem('pagelodge.local.filter', a.id);
    localStorage.setItem('pagelodge.local.clicks', JSON.stringify([[a.items[0].bookId, 7]]));
    localStorage.setItem('pagelodge.local.unknown', '不可传递');
  }, dbName);
}

async function read(page) {
  return page.evaluate(async name => {
    const { openDB } = await import('./idb.js');
    const db = await openDB(name);
    const data = await db.get('libraries', 'local');
    const pending = await db.count('pending');
    db.close();
    return { data: JSON.stringify(data), pending, prefs: { ...localStorage } };
  }, dbName);
}

test('本机传递只允许两份工具页，拒绝冲突、重复写入及其他页签，复制后重新核对两端', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-transfer-'));
  const { source, target, run, context, url, sourceId } = await setup(t, temp.path);
  await seed(source);
  const original = await read(source);
  const other = await context.newPage();
  await other.goto(url + 'index.html');
  assert.equal(await other.evaluate(id => chrome.runtime.sendMessage(id, 'pagelodge-local-copy')
    .then(value => value === undefined, () => true), sourceId), true);
  await run('tabs');
  await other.goto('chrome-extension://' + sourceId + '/index.html');
  await run('tabs');
  await other.close();

  await target.evaluate(() => localStorage.setItem('pagelodge.local.theme', 'light'));
  await run('conflict');
  assert.deepEqual(await read(target), { data: undefined, pending: 0, prefs: { 'pagelodge.local.theme': 'light' } });
  await target.evaluate(() => localStorage.removeItem('pagelodge.local.theme'));
  await run('verified');
  const expected = structuredClone(original);
  delete expected.prefs['pagelodge.local.unknown'];
  assert.deepEqual(await read(target), expected);
  assert.deepEqual(await read(source), original);
  await run('conflict');
  await run('verified', 'verify');
  await source.evaluate(() => localStorage.setItem('pagelodge.local.theme', 'system'));
  await run('failed', 'verify');
  assert.deepEqual(await read(target), expected);
  await context.close();
});

test('拒绝模拟库，空白书签库只迁移本机偏好，不生成同步记录', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-transfer-'));
  const { source, target, run, context } = await setup(t, temp.path);
  await seed(source);
  await source.evaluate(async name => {
    const { openDB } = await import('./idb.js');
    const db = await openDB(name);
    const data = await db.get('libraries', 'local');
    await db.put('libraries', { ...data, simulation: { active: true } }, 'local');
    db.close();
  }, dbName);
  await run('failed');
  assert.equal(await target.evaluate(async () => (await indexedDB.databases()).length), 0);
  await source.evaluate(async name => {
    const { openDB } = await import('./idb.js');
    const db = await openDB(name);
    await db.delete('libraries', 'local');
    db.close();
    localStorage.removeItem('pagelodge.local.clicks');
    localStorage.removeItem('pagelodge.local.filter');
  }, dbName);
  await run('verified');
  assert.deepEqual(await read(target), {
    data: undefined, pending: 0,
    prefs: { 'pagelodge.local.language': 'ja', 'pagelodge.local.theme': 'dark' }
  });
  await context.close();
});
