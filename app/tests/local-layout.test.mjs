import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openExtension } from './chrome.cjs';
import { output } from './build.mjs';

const category = '工作与学习 / 設計・開発の参考資料 / International collaboration and research';
const title = '项目设计规范・長いブックマーク名と句読点の確認。Team reference for accessible bookmarks';
const url = 'https://example.invalid/research/long-name?view=summary#section';

async function addBookmark(page) {
  for (const [action, fields] of [['category', { title: category }], ['book', { url, title }]]) {
    await page.locator(`.book-tools [data-do="${action}"]`).click();
    for (const [name, value] of Object.entries(fields)) {
      await page.locator(`dialog input[name="${name}"]`).fill(value);
    }
    await page.locator('dialog button[type="submit"]').click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
  }
  await page.locator('.tile a').waitFor();
}

// 逐个滚动到可操作位置。允许窄屏下出现纵向滚动，按钮中心不能被其他元素遮挡。
async function checkLayout(page, settings) {
  const problems = await page.evaluate(inSettings => {
    const errors = [];
    const root = inSettings ? document.querySelector('dialog') : document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1) errors.push('内容横向溢出');
    const selector = inSettings
      ? 'button, select, .appearance input'
      : '#tools [data-do="settings"], .book-tools .action, .chunk .title, .tile a';
    for (const el of root.querySelectorAll(selector)) {
      el.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = el.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      if (!width || !height || x < 0 || x + width > innerWidth + 1 || !el.contains(hit)) {
        errors.push(el.outerHTML.slice(0, 140));
      }
    }
    return errors;
  }, settings);
  assert.deepEqual(problems, [], `控件异常，视口宽 ${page.viewportSize().width}`);
}

async function checkContent(page) {
  assert.equal(await page.locator('footer').count(), 0);
  assert.equal(await page.locator('.chunk h2').textContent(), category);
  assert.equal(await page.locator('.tile .ellipsis').textContent(), title);
  assert.equal(await page.locator('.tile a').getAttribute('href'), url);
  assert.equal(await page.locator('.tile a').getAttribute('title'), title + ' · ' + url);
  const lines = await page.locator('.tile .ellipsis').evaluate(el => {
    const style = getComputedStyle(el);
    return [Math.round(el.clientHeight / parseFloat(style.lineHeight)), style.webkitLineClamp,
      el.scrollHeight > el.clientHeight, el.scrollWidth <= el.clientWidth + 1];
  });
  assert.deepEqual(lines, [2, '2', true, true], '长名称在第二行末尾省略，不横向溢出');
}

test('Q07 本地版三语、外观和长文本，切换后重开仍保留偏好及书签原文', async t => {
  // openExtension 在整个离线会话中检查外部请求与未处理错误。
  const { page, context } = await openExtension(t, output);
  page.setDefaultTimeout(5000);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await addBookmark(page);
  // Chrome 不允许通过 tabs.setZoom 调整 chrome:// 地址。先验证新标签页，
  // 再直接打开同一扩展页，在临时配置内测量真正的浏览器缩放。
  await checkContent(page);
  await page.goto(page.url() + '?layout');
  await page.locator('.tile a').waitFor();
  const settings = page.locator('#tools [data-do="settings"]');
  const theme = mode => page.locator(`dialog input[name="theme"][value="${mode}"]`);
  const waitTheme = mode => page.locator(`html[data-theme="${mode}"]`).waitFor();
  for (const [lang, heading, add, appearance] of [
    ['zh-CN', '我的书签', '添加书签', '跟随系统'],
    ['ja', 'マイブックマーク', 'ブックマークを追加', 'システムに合わせる'],
    ['en', 'My bookmarks', 'Add bookmark', 'System']
  ]) {
    await settings.click();
    await page.locator('dialog select[name="language"]').selectOption(lang);
    await page.locator(`html[lang="${lang}"]`).waitFor();
    assert.equal(await page.locator('#book-title').textContent(), heading);
    assert.equal(await page.locator('.book-tools [data-do="book"]').getAttribute('aria-label'), add);
    assert.equal(await page.locator('[name="theme"][value="system"] + span').textContent(), appearance);
    for (const mode of ['light', 'dark']) {
      await theme(mode).check();
      await page.emulateMedia({ colorScheme: mode === 'light' ? 'dark' : 'light' });
      await waitTheme(mode);
      for (const [width, height, zoom, columns] of [
        [1440, 960, 1, 5], [1152, 768, 0.8, 5], [1440, 960, 2, 3], [320, 640, 1, 1]
      ]) {
        await page.setViewportSize({ width, height });
        const actual = await page.evaluate(async factor => {
          const { id } = await chrome.tabs.getCurrent();
          await chrome.tabs.setZoom(id, factor);
          return chrome.tabs.getZoom(id);
        }, zoom);
        assert.ok(Math.abs(actual - zoom) < 0.001);
        await page.waitForFunction(expected => Math.abs(innerWidth - expected) <= 1, width / zoom);
        await checkLayout(page, true);
        await page.keyboard.press('Escape');
        await checkLayout(page, false);
        await checkContent(page);
        const count = await page.locator('.tiles').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
        assert.equal(count, columns, `${lang} / ${mode} / ${width} 的书签列数`);
        await settings.click();
      }
    }
    await theme('system').check();
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme });
      await waitTheme(colorScheme);
    }
    await page.keyboard.press('Escape');
  }
  const next = await context.newPage();
  await next.emulateMedia({ colorScheme: 'dark' });
  await next.goto('chrome://newtab/', { waitUntil: 'domcontentloaded' });
  await next.locator('html[lang="en"][data-theme="dark"] .tile a').waitFor({ timeout: 5000 });
  await checkContent(next);
  await next.locator('#tools [data-do="settings"]').click();
  assert.equal(await next.locator('dialog select[name="language"]').inputValue(), 'en');
  assert.ok(await next.locator('dialog input[value="system"]').isChecked());
});
