import assert from 'node:assert/strict';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

const category = '工作与学习 / 設計・開発の参考資料「同期の確認」 / International collaboration and research';
const title = '示例书签・ブックマークのテスト。A long bookmark title for the first sync preview';

// 比对当前系统绘制的字形和缺字符号，异常替换或没有绘制出字形时列出具体字符。
async function checkGlyphs(region) {
  const missing = await region.evaluate(el => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.font = '28px sans-serif';
    function draw(char) {
      ctx.clearRect(0, 0, 48, 48);
      ctx.fillText(char, 4, 34);
      return canvas.toDataURL();
    }
    const fallback = new Set(['', '\uFFFD', '\u{10FFFF}'].map(draw));
    return [...new Set(el.innerText)].filter(c => !/\s/u.test(c) && fallback.has(draw(c)));
  });
  assert.deepEqual(missing, []);
}

async function checkLayout(page, preview) {
  await checkGlyphs(page.locator(preview ? 'dialog' : '#sync-welcome'));
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.locator(`html[data-theme="${colorScheme}"]`).waitFor();
    for (const [width, height, zoom] of [[1440, 960, 1], [1152, 768, 0.8], [1440, 960, 2], [320, 640, 1]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async factor => chrome.tabs.setZoom((await chrome.tabs.getCurrent()).id, factor), zoom);
      await page.waitForFunction(expected => Math.abs(innerWidth - expected) <= 1, width / zoom);
      const errors = await page.evaluate(inDialog => {
        const problems = [];
        const root = inDialog ? document.querySelector('dialog') : document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) problems.push('内容横向溢出');
        const selector = inDialog ? 'button, input' : '#sync-welcome button, #tools button, .book-tools .action, .tile a';
        for (const el of root.querySelectorAll(selector)) {
          if (el.closest('[hidden]')) continue;
          el.scrollIntoView({ block: 'center' });
          const { x, y, width, height } = el.getBoundingClientRect();
          const hit = document.elementFromPoint(x + width / 2, y + height / 2);
          if (!width || !height || x < -1 || x + width > innerWidth + 1 || !el.contains(hit) ||
              (el.matches('button') && el.scrollWidth > el.clientWidth + 1)) {
            problems.push(el.outerHTML.slice(0, 140));
          }
        }
        return problems;
      }, preview);
      assert.deepEqual(errors, [], [preview ? '首次确认' : '首页提示', colorScheme, width, zoom].join(' / '));
    }
  }
}

for (const [lang, script] of [['zh-CN', /\p{Script=Han}/u], ['ja', /[ぁ-んァ-ヶ]/u], ['en', /^[^\p{Script=Han}]+$/u]]) {
  test(`Q07 单插件首页选择及首次同步确认，${lang} 明暗外观、长文本和缩放`, async t => {
    // chrome:// 地址无法直接调节实际缩放，在全新的临时配置直接打开同一个扩展页。
    const { page } = await openExtension(t, output, 'index.html?layout');
    page.setDefaultTimeout(5000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#tools [data-do=settings]').click();
    await page.locator('dialog [name=language]').selectOption(lang);
    await page.locator(`html[lang="${lang}"]`).waitFor();
    await page.locator('dialog [name=theme][value=system]').check();
    await page.keyboard.press('Escape');
    const welcome = page.locator('#sync-welcome');
    const connect = welcome.locator('[data-do=connectGoogle]');
    assert.match(await welcome.locator('[data-do=localOnly]').innerText(), script);
    assert.match(await connect.innerText(), script);
    assert.match(await connect.innerText(), /Google/);
    await checkLayout(page, false);

    await page.locator('.book-tools [data-do=book]').click();
    await page.locator('dialog [name=url]').fill('https://example.invalid/layout');
    await page.locator('dialog [name=title]').fill(title);
    await page.locator('dialog [name=firstGroup]').fill(category);
    await page.locator('dialog button[type=submit]').click();
    await page.locator('.tile a').waitFor();
    await connect.click();
    await page.locator('dialog [name=included]').waitFor();
    assert.equal(await page.locator('.sync-group .ellipsis').textContent(), category);
    assert.equal(await page.locator('dialog [name=order]').count(), 2);
    assert.ok(await page.locator('dialog button[type=submit]').isEnabled());
    await checkLayout(page, true);
    await page.keyboard.press('Escape');
    await welcome.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.tile .ellipsis').textContent(), title);
  });
}
