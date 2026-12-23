import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assets } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 仅测试夹具提供空白新标签页，以便使用现有离线 Chrome 工具。单独打开验证页后模拟后台消息。
async function fixture(t, root) {
  await mkdir(join(root, 'brand'));
  for (const name of ['style.css', 'brand/a.svg', 'lake.svg']) await copyFile(assets.get(name), join(root, name));
  for (const name of ['google-page.html', 'google-page.css', 'google-page.js']) {
    await copyFile(new URL(name, import.meta.url), join(root, name));
  }
  await writeFile(join(root, 'index.html'), '<!doctype html>');
  await writeFile(join(root, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: '离线页面测试', version: '1', chrome_url_overrides: { newtab: 'index.html' }
  }));
  const { page } = await openExtension(t, root);
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    window.calls = [];
    window.restores = 0;
    window.replies = [];
    window.waiting = [];
    chrome.runtime.getManifest = () => window.live ? { oauth2: {} } : {};
    chrome.runtime.sendMessage = async message => {
      if (message.action === 'restore') {
        window.restores++;
        return window.previous ?? {};
      }
      calls.push(message);
      return replies.shift() ?? new Promise(resolve => waiting.push(resolve));
    };
  });
  const url = new URL('google-page.html', page.url()).href;
  await page.goto(url);
  return {
    page,
    calls: () => page.evaluate(() => calls),
    queue: (...items) => page.evaluate(items => replies.push(...items), items),
    release: value => page.evaluate(value => waiting.shift()(value), value)
  };
}

const session = { account: '测试用 <账号> ・ テスト', files: [] };
const preview = { counts: { local: 2, cloud: 0, duplicate: 0, total: 2 }, ticket: '不可显示的测试标识' };
const existing = { ...session, files: [{ id: 'example-file', name: '工作表' }] };
const merge = { counts: { local: 2, cloud: 2, duplicate: 1, total: 3 }, ticket: 'merge' };

test('G06、Q07 恢复后直接展示已核对书签，三语切换、查看和返回都不重发请求', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-view-'));
  const { page, calls } = await fixture(t, temp.path);
  const item = { title: '<img src=x> 仕様・' + '示例资料'.repeat(18), url: 'https://example.invalid/' + 'abc'.repeat(50) };
  const group = { name: '工作 <分类>', items: [item] };
  await page.addInitScript(group => {
    window.live = true;
    window.previous = { account: '测试用户', total: 1, syncedGroups: [group] };
  }, group);
  await page.reload();
  await page.locator('#library:visible').waitFor();
  assert.equal(await page.locator('#bookmarks :is(img,a,script)').count(), 0);
  for (const [lang, title, label] of [
    ['zh-CN', '我的书签', '返回同步'], ['ja', 'マイブックマーク', '同期画面に戻る'], ['en', 'My bookmarks', 'Back to sync']
  ]) {
    await page.locator('#settings').click();
    await page.locator('#preferences #language').selectOption(lang);
    await page.keyboard.press('Escape');
    await page.locator('#preferences').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#book-title').textContent(), title);
    for (const [width, zoom, colorScheme] of [[320, 1, 'light'], [960, 2, 'dark']]) {
      await page.setViewportSize({ width, height: 720 });
      await page.emulateMedia({ colorScheme });
      await page.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
      await page.waitForFunction(expected => innerWidth === expected, width / zoom);
      assert.equal(await page.locator('#bookmarks h2').textContent(), group.name);
      assert.equal(await page.locator('#bookmarks strong').textContent(), item.title);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.locator('#bookmarks button.tile').click();
      const detail = page.locator('#detail');
      await detail.waitFor();
      assert.ok((await detail.textContent()).includes(item.title));
      assert.equal(await detail.locator('#detail-url').textContent(), item.url);
      assert.equal(await detail.locator('img,a,script').count(), 0);
      assert.ok(await detail.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.keyboard.press('Escape');
      await detail.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: label }).click();
      assert.equal(await page.locator('#bookmarks').textContent(), '');
      assert.ok(await page.locator('#confirm').isHidden());
      await page.locator('#view').click();
    }
  }
  assert.deepEqual(await calls(), []);
  assert.equal(await page.evaluate(() => restores), 1);
});

test('G06、Q07 我的书签采用本机宽度和五列，分类筛选、搜索和键盘查看只在页面内进行', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-library-'));
  const { page, calls } = await fixture(t, temp.path);
  const work = Array.from({ length: 6 }, (_, i) => ({
    title: '工作资料 ' + (i + 1), url: 'https://example.invalid/project/' + (i + 1)
  }));
  const article = { title: '江南', url: 'https://example.invalid/guide' };
  await page.setViewportSize({ width: 1341, height: 744 });
  await page.addInitScript(syncedGroups => {
    window.live = true;
    window.previous = { account: '测试用户', total: 7, syncedGroups };
  }, [{ name: '项目', items: work }, { name: '阅读', items: [article] }]);
  await page.reload();
  await page.locator('#library:visible').waitFor();
  assert.equal(await page.locator('#book-title').textContent(), '我的书签');
  assert.match(await page.locator('#verified').textContent(), /7/);
  const filters = page.locator('#library .filters .filter');
  assert.deepEqual(await filters.allTextContents(), ['全部', '项目', '阅读']);
  const tiles = page.locator('#bookmarks button.tile:visible'), titles = tiles.locator('strong');
  assert.equal(await tiles.count(), 7);
  assert.equal(await page.locator('#library :is([draggable=true],a,[contenteditable=true])').count(), 0);
  const layout = await page.evaluate(() => {
    const scene = document.querySelector('.scene').getBoundingClientRect();
    const board = document.querySelector('#library').getBoundingClientRect();
    const first = [...document.querySelectorAll('#bookmarks .tile')].map(el => el.getBoundingClientRect());
    return {
      full: Math.abs(scene.width - document.documentElement.clientWidth * .91) < 1,
      aligned: Math.abs(scene.x - board.x) < 1 && Math.abs(scene.width - board.width) < 1,
      columns: first.filter(box => box.y === first[0].y).length
    };
  });
  assert.deepEqual(layout, { full: true, aligned: true, columns: 5 });
  await filters.nth(2).click();
  assert.deepEqual(await titles.allTextContents(), [article.title]);
  await filters.nth(1).click();
  assert.deepEqual(await titles.allTextContents(), work.map(item => item.title));
  await filters.first().click();
  assert.equal(await tiles.count(), 7);
  const query = page.locator('#query');
  for (const [shortcut, term, expected] of [
    ['Control+f', '工作资料 3', work[2]], ['/', 'GUIDE', article], ['/', '阅读', article]
  ]) {
    await page.keyboard.press(shortcut);
    assert.ok(await query.evaluate(el => document.activeElement === el));
    await page.keyboard.type(term);
    assert.deepEqual(await titles.allTextContents(), [expected.title]);
    await page.keyboard.press('Escape');
    assert.equal(await query.inputValue(), '');
    assert.equal(await tiles.count(), 7);
  }
  await tiles.last().press('Enter');
  await page.locator('#detail:visible').waitFor();
  assert.equal(await page.locator('#detail-url').textContent(), article.url);
  await page.keyboard.press('Escape');
  await page.locator('#detail').waitFor({ state: 'hidden' });
  assert.deepEqual(await calls(), []);
  assert.equal(await page.evaluate(() => restores), 1);
});

test('G07、V02 刷新时断网只提供重新检查，授权失效后等待手动连接', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-restore-'));
  const { page, calls } = await fixture(t, temp.path);
  await page.addInitScript(() => {
    window.live = true;
    window.previous = { error: 'network' };
  });
  await page.reload();
  await page.evaluate(() => { window.previous = { error: 'authorization', reason: 'A04' }; });
  await page.getByRole('button', { name: '重新检查' }).click();
  assert.match(await page.locator('#status').textContent(), /重新授权/);
  assert.deepEqual(await calls(), []);
  assert.ok(await page.locator('#library').isHidden());
  assert.ok(await page.locator('#confirm').isHidden());
  await page.getByRole('button', { name: '重新连接' }).click();
  assert.deepEqual(await calls(), [{ action: 'connect' }]);
});

test('G01、G05 主动连接、改选与清空、取消和确认时拒绝过期预览和重复提交', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-verify-'));
  const { page, calls, queue, release } = await fixture(t, temp.path);
  const confirm = page.locator('#confirm');
  assert.match(await page.locator('#mode').textContent(), /离线模拟/);
  assert.deepEqual(await calls(), []);
  await page.locator('#connect').click();
  assert.ok(await page.locator('#connect').isDisabled());
  await release(session);
  await release(preview);
  assert.deepEqual(await calls(), [
    { action: 'connect' }, { action: 'preview', fileId: null, included: ['work', 'read'] }
  ]);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'cancel');
  assert.equal(await confirm.textContent(), '创建并同步');
  assert.ok(await page.locator('#duplicate').isHidden());
  assert.ok(await page.locator('#keep').isHidden());
  assert.doesNotMatch(await page.locator('body').innerText(), /不可显示/);
  const work = page.locator('input[value=work]'), read = page.locator('input[value=read]');
  await work.uncheck();
  assert.ok(await confirm.isDisabled());
  await read.uncheck();
  await release(preview);
  assert.equal((await calls()).length, 3);
  assert.ok(await confirm.isDisabled());
  assert.ok(await page.locator('#counts').isHidden());
  await read.check();
  await queue({});
  await page.locator('#cancel').click();
  await release(preview);
  assert.deepEqual((await calls()).at(-1), { action: 'cancel' });
  assert.ok(await confirm.isHidden());
  await queue(existing, preview);
  await page.locator('#connect').click();
  assert.equal(await confirm.textContent(), '开始同步');
  await work.uncheck();
  await queue({ ...preview, ticket: 'new', counts: { ...preview.counts, local: 1, total: 1 } });
  await work.check();
  await release({ ...preview, ticket: 'old' });
  assert.equal(await page.locator('#total').textContent(), '1');
  await confirm.evaluate(button => { button.click(); button.click(); });
  assert.deepEqual((await calls()).filter(item => item.action === 'confirm'), [{ action: 'confirm', ticket: 'new' }]);
  assert.ok(await page.locator('#cancel').isDisabled());
  await release({ total: 1, account: session.account, syncedGroups: [{ name: '阅读', items: [] }] });
  assert.equal(await page.locator('#status').textContent(), '已核对 1 条书签。');
});

test('G04、Q07 多表需选定再预览，三语长文本、明暗外观、窄屏和缩放不遮挡控件', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-verify-'));
  const { page, calls, queue } = await fixture(t, temp.path);
  const name = '仕事用・読書の参考資料 ' + 'VeryLongSpreadsheetName'.repeat(5);
  const files = ['test-first-file', 'test-second-file'].map(id => ({ id, name }));
  await queue({ ...session, files }, merge);
  await page.locator('#connect').click();
  assert.deepEqual(await calls(), [{ action: 'connect' }]);
  assert.ok(await page.locator('#confirm').isHidden());
  await page.locator('input[type=radio]').last().check();
  assert.ok(await page.locator('#duplicate').isVisible());
  assert.deepEqual((await calls())[1], { action: 'preview', fileId: files[1].id, included: ['work', 'read'] });
  assert.ok(await page.locator('#keep').isVisible());
  assert.match(await page.locator('#keep').textContent(), /云端书签名称，已有顺序不变/);
  for (const [language, label] of [['zh-CN', '确认合并'], ['ja', '統合を確定'], ['en', 'Confirm merge']]) {
    await page.locator('#language').selectOption(language);
    assert.equal(await page.locator('#confirm').textContent(), label);
    assert.equal(await page.locator('#account').textContent(), session.account);
    assert.equal(await page.locator('#files bdi').last().textContent(), name + ' · ' + files[1].id.slice(-8));
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.locator('html[data-theme=' + colorScheme + ']').waitFor();
      for (const [width, height, zoom] of [[320, 640, 1], [1440, 960, 2], [1152, 768, 0.8]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
        await page.waitForFunction(expected => Math.abs(innerWidth - expected) <= 1, width / zoom);
        const issues = await page.evaluate(() => {
          const problems = [];
          if (document.documentElement.scrollWidth > innerWidth) problems.push('横向溢出');
          for (const el of document.querySelectorAll('button:enabled:not([hidden]), select, input')) {
            if (el.closest('[hidden], dialog:not([open])')) continue;
            el.scrollIntoView({ block: 'center' });
            const { x, y, width, height } = el.getBoundingClientRect();
            if (!el.contains(document.elementFromPoint(x + width / 2, y + height / 2))) problems.push(el.outerHTML);
          }
          return problems;
        });
        assert.deepEqual(issues, [], [language, colorScheme, width, zoom].join(' / '));
      }
    }
  }
  assert.equal((await calls()).length, 2, '语言、主题和缩放不会发起同步');
});

test('G05 仅离线模拟允许空本机读取云端，两边皆空时不能提交', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-verify-'));
  const { page, calls, queue } = await fixture(t, temp.path);
  await page.goto(page.url() + '?empty');
  await queue(existing, { ticket: 'read', counts: { local: 0, cloud: 2, duplicate: 0, total: 2 } });
  await page.locator('#connect').click();
  assert.deepEqual(await calls(), [{ action: 'connect', empty: true }, { action: 'preview', fileId: 'example-file', included: [] }]);
  assert.ok(await page.locator('#groups').isHidden());
  assert.equal(await page.locator('#confirm').textContent(), '使用已有书签');
  assert.ok(await page.locator('#confirm').isEnabled());
  await page.reload();
  await queue(session, { ticket: 'none', counts: { local: 0, cloud: 0, duplicate: 0, total: 0 } });
  await page.locator('#connect').click();
  assert.ok(await page.locator('#confirm').isDisabled());
  assert.match(await page.locator('#status').textContent(), /两边都没有书签/);
  await page.addInitScript(() => { window.live = true; });
  await page.reload();
  await queue(session, preview);
  await page.locator('#connect').click();
  assert.deepEqual((await calls())[0], { action: 'connect' });
  assert.ok(await page.locator('#groups').isVisible());
});

test('G01、Q07 授权编号仅显示对应的三语文案，未知编号不回显，重连成功后清除提示', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-verify-'));
  const { page, calls, queue } = await fixture(t, temp.path);
  await page.setViewportSize({ width: 640, height: 960 });
  await page.evaluate(async () => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, 2));
  await page.waitForFunction(() => innerWidth === 320);
  const reasons = Array.from({ length: 14 }, (_, index) => 'A' + String(index).padStart(2, '0'));
  await queue(...[...reasons, 'A99', 'A03 私有内容'].map(reason => ({ error: 'authorization', reason })), session, preview);
  const status = page.locator('#status'), connect = page.locator('#connect');
  for (const reason of reasons) {
    await connect.click();
    const messages = new Set();
    for (const lang of ['zh-CN', 'ja', 'en']) {
      await page.locator('#language').selectOption(lang);
      const message = await status.textContent();
      assert.ok(message.startsWith(reason + ' · '));
      assert.doesNotMatch(message, /undefined/);
      messages.add(message);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(messages.size, 3);
  }
  for (let i = 0; i < 2; i++) {
    await connect.click();
    assert.match(await status.textContent(), /^Authorization failed/);
    assert.doesNotMatch(await status.textContent(), /A99|私有内容/);
  }
  await connect.click();
  assert.equal(await status.textContent(), '');
  assert.ok(await page.locator('#confirm').isEnabled());
  assert.deepEqual((await calls()).map(item => item.action), [...Array(reasons.length + 3).fill('connect'), 'preview']);
});

test('G01、G06 验证错误只显示本地化提示，重试时重新连接核对，不重发确认', async t => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-verify-'));
  const { page, calls, queue } = await fixture(t, temp.path);
  await queue({ error: 'authorization' }, session, { error: 'unsafe' }, session, { error: 'network' });
  for (const reason of ['未能获得授权', '无法安全核对', '连接中断']) {
    await page.locator('#connect').click();
    assert.ok((await page.locator('#status').textContent()).includes(reason));
    assert.ok(await page.locator('#confirm').isHidden());
  }
  for (const error of ['changed', 'pending']) {
    await queue(existing, merge, { error, detail: '不可显示' });
    await page.locator('#connect').click();
    await page.locator('#confirm').click();
    assert.match(await page.locator('#status').textContent(), /本机书签不受影响/);
    assert.doesNotMatch(await page.locator('body').innerText(), /不可显示/);
    assert.ok(await page.locator('#confirm').isHidden());
  }
  assert.equal((await calls()).filter(item => item.action === 'confirm').length, 2);
});
