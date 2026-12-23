import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { output } from './build.mjs';

// 仅让临时浏览器访问回环站点。图标由测试页声明，地址与默认的 /favicon.ico 不同。
async function fixture(t, tab) {
  const icons = await tab.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const blank = canvas.toDataURL().split(',')[1];
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff0055';
    ctx.fillRect(0, 0, 32, 32);
    return { '/blank.png': blank, '/custom.png': canvas.toDataURL().split(',')[1] };
  });
  const server = createServer((req, res) => {
    if (Object.hasOwn(icons, req.url)) {
      res.writeHead(200, { 'Content-Type': 'image/png' }).end(Buffer.from(icons[req.url], 'base64'));
    } else if (req.url === '/blank' || req.url === '/custom?q=1') {
      const path = req.url === '/blank' ? '/blank.png' : '/custom.png';
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<link rel="icon" href="${path}">`);
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

// Chrome 异步写入图标库，且会复用同一张缺图占位图。每次查询换一个本机参数，等到真实像素可读。
async function cacheIcon(tab, page, url, transparent) {
  await tab.goto(url);
  await page.waitForFunction(async ({ url, transparent }) => {
    const src = new URL(chrome.runtime.getURL('/_favicon/'));
    src.search = new URLSearchParams({ pageUrl: url, size: 32, probe: performance.now() });
    const img = new Image();
    img.src = src.href;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    return transparent ? data.every(v => v === 0) : data[0] === 255 && data[2] === 85;
  }, { url, transparent }, { polling: 100, timeout: 5000 });
}

test('B08、Q04 本机图标按完整网址命中，未访问和全透明图标离线回退到首字', async t => {
  // Windows 沙箱的临时路径较长，缩短配置目录名称，给 IndexedDB 文件名留出空间。
  const root = resolve(tmpdir());
  const profile = await mkdtemp(join(root, 'pl-'));
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally {
      assert.equal(dirname(profile), root);
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging']
  });
  const tab = context.pages()[0];
  const origin = await fixture(t, tab);
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  await context.route(/^https?:/, route => {
    if (route.request().frame().page() === tab && route.request().url().startsWith(origin + '/')) {
      return route.continue();
    }
    errors.push('请求了测试站点以外的网址');
    return route.abort();
  });
  const cdp = await context.browser().newBrowserCDPSession();
  await cdp.send('Extensions.loadUnpacked', { path: output });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto('chrome://newtab/');
  const custom = origin + '/custom?q=1#part', blank = origin + '/blank', missing = origin + '/other';
  await cacheIcon(tab, page, custom, false);
  await cacheIcon(tab, page, blank, true);
  await tab.close();
  await context.setOffline(true);

  await page.locator('#tools [data-do="settings"]').click();
  await page.locator('dialog [data-do="import"]').click();
  const links = [[custom, '本地图标'], [blank, '透明图标'], [missing, '未访问']];
  const list = links.map(([url, title]) => `<DT><A HREF="${url}">${title}</A>`).join('');
  await page.locator('dialog input[type="file"]').setInputFiles({
    name: '图标测试.html', mimeType: 'text/html', buffer: Buffer.from('<DL>' + list + '</DL>')
  });
  const requests = links.map(([url]) => page.waitForEvent('requestfinished', request => {
    const target = new URL(request.url());
    return target.pathname === '/_favicon/' && target.searchParams.get('pageUrl') === url;
  }));
  await Promise.all([...requests, page.locator('dialog button[type="submit"]').click()]);
  const image = page.locator('.tile .site img:visible');
  await image.first().waitFor();
  const pixel = await image.evaluate(img => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(pixel, [255, 0, 85, 255]);
  assert.deepEqual(await page.locator('.tile .site .initial:visible').allTextContents(), ['透', '未']);
  assert.deepEqual(errors, []);
});
