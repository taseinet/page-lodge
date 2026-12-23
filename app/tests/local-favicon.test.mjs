import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { output } from './build.mjs';

const customPixel = [255, 0, 85, 255], pathPixel = [0, 170, 85, 255], rootPixel = [34, 85, 255, 255];

// 仅让临时浏览器访问回环站点。图标由测试页声明，地址与默认的 /favicon.ico 不同。
async function fixture(t, tab) {
  const icons = await tab.evaluate(colors => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const result = { '/blank.png': canvas.toDataURL().split(',')[1] };
    for (const [name, [r, g, b]] of Object.entries(colors)) {
      ctx.fillStyle = 'rgb(' + [r, g, b].join(',') + ')';
      ctx.fillRect(0, 0, 32, 32);
      result['/' + name + '.png'] = canvas.toDataURL().split(',')[1];
    }
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = '#222';
    ctx.fillRect(8, 8, 16, 16);
    result['/mono.png'] = canvas.toDataURL().split(',')[1];
    ctx.fillStyle = '#df4444';
    ctx.fillRect(8, 8, 10, 16);
    ctx.fillStyle = '#479961';
    ctx.fillRect(18, 8, 6, 16);
    result['/multi.png'] = canvas.toDataURL().split(',')[1];
    return result;
  }, { custom: customPixel, path: pathPixel, root: rootPixel });
  const pages = { '/blank': 'blank', '/custom?q=1': 'custom', '/custom': 'path', '/': 'root',
    '/mono': 'mono', '/multi': 'multi' };
  const server = createServer((req, res) => {
    if (Object.hasOwn(icons, req.url)) {
      res.writeHead(200, { 'Content-Type': 'image/png' }).end(Buffer.from(icons[req.url], 'base64'));
    } else if (Object.hasOwn(pages, req.url)) {
      const path = '/' + pages[req.url] + '.png';
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<link rel="icon" href="${path}">`);
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  server.unref();
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

// Chrome 异步写入图标库，且会复用同一张缺图占位图。每次查询换一个本机参数，等到真实像素可读。
async function cacheIcon(tab, page, url, pixel) {
  await tab.goto(url);
  await page.waitForFunction(async ({ url, pixel }) => {
    const src = new URL(chrome.runtime.getURL('/_favicon/'));
    src.search = new URLSearchParams({ pageUrl: url, size: 32, fallbackToHost: 0, probe: performance.now() });
    const img = new Image();
    img.src = src.href;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    return pixel ? pixel.every((v, i) => data[i] === v) : data.every(v => v === 0);
  }, { url, pixel }, { polling: 100, timeout: 5000 });
}

async function open(t) {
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
  const attempts = [], errors = [];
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
  page.on('request', request => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname !== '/_favicon/' || searchParams.has('probe')) return;
    if (searchParams.get('fallbackToHost') !== '0') errors.push('未禁用 Chrome 按主机回退');
    attempts.push(searchParams.get('pageUrl'));
  });
  await page.goto('chrome://newtab/');
  return { context, page, tab, origin, attempts, errors };
}

async function importLinks(page, links, fallback = []) {
  await page.locator('#tools [data-do="settings"]').click();
  await page.locator('dialog [data-do="import"]').click();
  const list = links.map(([url, title, folder]) => {
    const link = `<DT><A HREF="${url}">${title}</A>`;
    return folder ? `<DT><H3>${folder}</H3><DL>${link}</DL>` : link;
  }).join('');
  await page.locator('dialog input[type="file"]').setInputFiles({
    name: '图标测试.html', mimeType: 'text/html', buffer: Buffer.from('<DL>' + list + '</DL>')
  });
  const expected = new Set([...links.map(([url]) => url), ...fallback]);
  const requests = [...expected].map(url => page.waitForEvent('requestfinished', request => {
    const target = new URL(request.url());
    return target.pathname === '/_favicon/' && target.searchParams.get('pageUrl') === url;
  }));
  await Promise.all([...requests, page.locator('dialog button[type="submit"]').click()]);
  // 等待最后一张缓存图片解码并完成绘制，避免把加载中的首字误判成最终结果。
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function checkPixel(image, expected) {
  await image.waitFor();
  const pixel = await image.evaluate(img => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(pixel, expected);
}

test('B08、Q04 本机图标按完整网址命中，无根路径缓存时未访问和全透明图标回退到首字', async t => {
  const { context, page, tab, origin, errors } = await open(t);
  const custom = origin + '/custom?q=1#part', blank = origin + '/blank', missing = origin + '/other';
  await cacheIcon(tab, page, custom, customPixel);
  await cacheIcon(tab, page, blank, null);
  await tab.close();
  await context.setOffline(true);
  await importLinks(page, [[custom, '本地图标'], [blank, '透明图标'], [missing, '未访问']]);
  await checkPixel(page.locator('.tile .site img:visible'), customPixel);
  assert.deepEqual(await page.locator('.tile .site .initial:visible').allTextContents(), ['透', '未']);
  assert.deepEqual(errors, []);
});

test('B08 精确缓存优先，依次去锚点、去查询串、查根路径，不跨协议或端口', async t => {
  const { context, page, tab, origin, attempts, errors } = await open(t);
  const other = await fixture(t, tab);
  const exact = origin + '/custom?q=1', path = origin + '/custom', root = origin + '/';
  await cacheIcon(tab, page, exact, customPixel);
  await cacheIcon(tab, page, path, pathPixel);
  await cacheIcon(tab, page, root, rootPixel);
  await tab.close();
  await context.setOffline(true);
  const links = [
    [exact, '精确'], [exact + '#part', '去锚点'], [path + '?q=2#part', '去查询串'],
    [origin + '/deep?a=1#part', '根路径'], [other + '/other', '端口不同'],
    [origin.replace('http:', 'https:') + '/other', '协议不同']
  ];
  await importLinks(page, links, [root, other + '/', root.replace('http:', 'https:')]);
  for (const [i, pixel] of [customPixel, customPixel, pathPixel, rootPixel].entries()) {
    await checkPixel(page.locator('.tile a[href="' + links[i][0] + '"] .site img'), pixel);
  }
  assert.deepEqual(attempts.filter(url => url.startsWith(origin + '/deep') || url === root),
    [origin + '/deep?a=1#part', origin + '/deep?a=1', origin + '/deep', root]);
  assert.deepEqual(await page.locator('.tile .site .initial:visible').allTextContents(), ['端', '协']);
  assert.deepEqual(errors, []);
});

test('B08 初次未命中后在另一标签访问，返回页栈时两个分类入口共用刷新后的本机图标', async t => {
  const { page, tab, origin, attempts, errors } = await open(t);
  const url = origin + '/custom?q=1';
  await importLinks(page, [[url, '示例', '工作'], [url, '示例', '阅读']], [origin + '/']);
  assert.deepEqual(await page.locator('.tile .site .initial:visible').allTextContents(), ['示', '示']);
  assert.equal(attempts.filter(value => value === url).length, 1);
  await page.evaluate(() => document.addEventListener('visibilitychange', () => {
    if (!document.hidden) window.returned = true;
  }));
  await tab.bringToFront();
  await cacheIcon(tab, page, url, customPixel);
  await page.bringToFront();
  // 无头 Chrome 可能让两个标签都保持可见，补发一次返回前台通知。
  await page.evaluate(() => {
    if (!window.returned) document.dispatchEvent(new Event('visibilitychange'));
  });
  const images = page.locator('.tile .site img');
  await checkPixel(images.nth(0), customPixel);
  await checkPixel(images.nth(1), customPixel);
  assert.equal(attempts.filter(value => value === url).length, 2);
  assert.deepEqual(errors, []);
});

test('B08、V09 图标白底不参与取色，彩色、黑白和双色图标随外观切换保留各自的底色', async t => {
  const { page, tab, context, origin, errors } = await open(t);
  const links = [['/custom', '绿色'], ['/mono', '黑白'], ['/multi', '双色']].map(([path, title]) => [origin + path, title]);
  for (const [url] of links) await cacheIcon(tab, page, url, url === links[0][0] ? pathPixel : [255, 255, 255, 255]);
  await tab.close();
  await context.setOffline(true);
  await importLinks(page, links);
  await page.locator('.tile .site img').nth(2).waitFor();
  const tiles = page.locator('.tile');
  const backgrounds = () => tiles.evaluateAll(cards => cards.map(card => getComputedStyle(card).backgroundImage));
  const light = await backgrounds();
  const paints = await tiles.evaluateAll(cards => cards.map(card => card.style.getPropertyValue('--paint')));
  assert.match(paints[0], /rgb\(0 170 85\)/);
  assert.match(paints[1], /#656f70/);
  assert.match(paints[2], /rgb\(223 68 68\).*rgb\(71 153 97\)/s);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const dark = await backgrounds();
  for (const [i, count] of [1, 1, 2].entries()) {
    assert.equal(light[i].match(/radial-gradient/g)?.length, count);
    assert.equal(dark[i].match(/radial-gradient/g)?.length, count);
    assert.notEqual(light[i], dark[i]);
  }
  assert.deepEqual(errors, []);
});
