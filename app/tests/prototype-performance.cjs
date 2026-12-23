// 默认测本地原型，--local 测扩展开发版。每组预热一次，再逐个新开标签页。
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const local = process.argv.includes('--local');
const url = local ? 'chrome://newtab/' : pathToFileURL(path.resolve(__dirname, '../prototype/index.html')).href;
const repeats = 7;
const viewport = { width: 1440, height: 960 };

function sampleData(count) {
  // 每类 25 条。轮换三种本地绘制的站点图标和一种首字占位，不访问网址。
  const sites = ['mail.google.com', 'github.com', 'slack.com', 'sample.invalid'];
  const books = {};
  const groups = [];
  for (let i = 0; i < count; i++) {
    if (i % 25 === 0) {
      groups.push({ id: 'g' + i, name: '分类 ' + (groups.length + 1), glyph: 'folder', items: [] });
    }
    const id = 'b' + i;
    books[id] = { id, title: '测试书签 ' + (i + 1), url: 'https://' + sites[i % sites.length] + '/' + i };
    groups.at(-1).items.push({ id: 'e' + i, bookId: id });
  }
  return JSON.stringify({ books, groups, sampleLocale: 'zh-CN', landscape: true, compact: false });
}

async function measure(context, count) {
  const page = await context.newPage();
  try {
    if (local) await page.setViewportSize(viewport);
    await page.goto(url);
    const ms = await page.evaluate(() => window.bookmarkReady);
    assert.equal(await page.locator('[data-book]').count(), count, '渲染的书签数量不符');

    // 计时后才接入调试会话，手动回收一次。此处仅统计当前页面的脚本堆。
    const cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return { ms, mib: usedSize / 2 ** 20 };
  } finally {
    await page.close();
  }
}

function summarize(values) {
  values.sort((a, b) => a - b);
  return [values[Math.floor(values.length / 2)], values[0], values.at(-1)];
}

async function seedLibrary(data) {
  const { openLibrary } = await import('./storage.js');
  const { importItems } = await import('./bookmarks.js');
  const { books, groups } = JSON.parse(data);
  const items = groups.flatMap(g => g.items.map(e => ({ ...books[e.bookId], folder: g.name })));
  const db = await openLibrary();
  await db.write(null, draft => {
    draft.books = {};
    draft.groups = [];
    importItems(draft, items);
  });
  db.close();
}

async function main(t) {
  let browser, context;
  try {
    if (local) {
      const { openExtension } = require('./chrome.cjs');
      const { output } = await import('./build.mjs');
      const session = await openExtension(t, output);
      context = session.context;
      await session.page.close();
    } else {
      browser = await chromium.launch({ channel: 'chrome', headless: true });
      context = await browser.newContext({ offline: true, viewport, locale: 'zh-CN' });
    }
    const errors = [];
    context.on('weberror', event => errors.push(event.error().message));
    context.on('request', request => {
      if (/^https?:/.test(request.url())) errors.push('页面尝试访问外部网址');
    });
    console.log(os.type(), os.release(), os.arch(), os.cpus()[0].model, Math.round(os.totalmem() / 2 ** 30), 'GiB');
    console.log('无头 Chrome', context.browser().version(), 'Node.js', process.version, 'Playwright', require('playwright/package.json').version);
    console.log(local ? '离线扩展新标签页，读取 IndexedDB。' : '离线原型文件，读取 localStorage。');
    console.log('简体中文，浅色，1440 × 960，同时一个测试页面。每组预热一次，测量', repeats, '次。');
    console.log('统计顺序为中位数、最小值、最大值。耗时从页面导航开始，不含创建标签页。');

    // 在页面内取时间，避免把自动化工具等待和通信时间计入首屏。
    await context.addInitScript(local => {
      window.bookmarkReady = new Promise(resolve => {
        document.addEventListener('DOMContentLoaded', () => {
          const check = () => requestAnimationFrame(() => requestAnimationFrame(() => {
            const tile = document.querySelector('[data-book]');
            const link = tile?.querySelector('a[href]');
            if (!link) return resolve(null);
            const { x, y, width, height } = link.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            if (!link.contains(hit)) return resolve(null);
            link.dispatchEvent(new MouseEvent('contextmenu', {
              bubbles: true, cancelable: true, button: 2, clientX: x + width / 2, clientY: y + height / 2
            }));
            const opened = document.querySelector('#menu:not([hidden]) [data-do="book"]');
            resolve(opened ? performance.now() : null);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          }));
          // 扩展在 IndexedDB 返回后才渲染。等待时间也计入导航耗时。
          if (!local || document.querySelector('.board')) return check();
          const timeout = setTimeout(() => resolve(null), 10000);
          const observer = new MutationObserver(() => {
            if (!document.querySelector('.board')) return;
            clearTimeout(timeout);
            observer.disconnect();
            check();
          });
          observer.observe(document.querySelector('#workspace'), { childList: true });
        }, { once: true });
      });
    }, local);

    for (const count of [50, 200, 500, 1000]) {
      const seed = await context.newPage();
      await seed.goto(url);
      await seed.evaluate(local ? seedLibrary : data => localStorage.setItem('pagelodge.demo.v2', data), sampleData(count));
      await seed.close();
      const samples = [];
      for (let i = 0; i <= repeats; i++) {
        const result = await measure(context, count);
        assert.ok(result.ms > 0, '首张书签不可点击或管理菜单未打开');
        assert.deepEqual(errors, [], '页面出现脚本错误或外部请求');
        if (i > 0) samples.push(result);
      }
      const times = summarize(samples.map(item => item.ms)).map(Math.round);
      const heap = summarize(samples.map(item => item.mib)).map(n => n.toFixed(1));
      console.log(count, '条，导航到管理菜单可用（毫秒）', times.join(' / '), '回收后脚本堆（MiB）', heap.join(' / '));
    }
    console.log('全部样本已核对书签数量和首张书签交互，页面外部请求为零。');
  } finally {
    await browser?.close();
  }
}

if (local) require('node:test').test('本地开发版首屏与脚本堆测量', main);
else main().catch(error => {
  console.error('原型验证失败', error);
  process.exitCode = 1;
});
