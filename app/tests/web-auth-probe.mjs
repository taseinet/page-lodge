// 手动执行 node app/tests/web-auth-probe.mjs [chrome msedge ego-lite]。只验证浏览器，不连接 Google。
import assert from 'node:assert/strict';
import { mkdtempDisposable, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { extensionId, extensionKey } from './google-config.mjs';

const browsers = {
  chrome: { channel: 'chrome' },
  msedge: { channel: 'msedge' },
  'ego-lite': { executablePath: 'C:/Program Files/Citro Labs/ego lite/Application/ego.exe' }
};
const callback = 'https://' + extensionId + '.chromiumapp.org/callback';

// 在扩展后台运行。只返回检查结果，不输出凭据、会话或回调地址。
async function authorize({ origin, mode, issued }) {
  const state = crypto.randomUUID();
  const url = origin + '/' + mode + '?state=' + state;
  let result;
  try {
    result = await chrome.identity.launchWebAuthFlow({ url, interactive: false });
  } catch {
    return '未完成跳转';
  }
  if (!result?.startsWith(chrome.identity.getRedirectURL('callback') + '#')) return '回调错误';
  const params = new URL(result).hash.slice(1);
  const response = new URLSearchParams(params);
  if (response.get('state') !== state) return '状态不符';
  if (response.has('error')) return response.get('error');
  return response.get('access_token') === 'test-' + (issued + 1) && response.get('expires_in') === '1'
    ? '新凭据' : '凭据错误';
}

async function probe(name, path) {
  assert.ok(Object.hasOwn(browsers, name), '未知浏览器');
  await using profile = await mkdtempDisposable(join(tmpdir(), 'pagelodge-web-profile-'));
  let issued = 0, requests = 0, expires = 0;
  // 回环站点只模拟登录会话与跳转。拒绝代理转发，避免浏览器访问外网。
  await using server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.host !== server.address().address + ':' + server.address().port ||
        !req.url.startsWith('/')) return res.writeHead(403).end();
    if (req.url === '/login') {
      res.setHeader('Set-Cookie', 'session=demo; Path=/; Max-Age=600; HttpOnly; SameSite=Lax');
      return res.end('ok');
    }
    const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
    if (!searchParams.has('state')) return res.writeHead(404).end();
    requests++;
    if (pathname === '/page') return res.end('login');
    const reply = new URLSearchParams({ state: searchParams.get('state') });
    if (req.headers.cookie !== 'session=demo') reply.set('error', 'login_required');
    else if (pathname === '/deny') reply.set('error', 'access_denied');
    else if (pathname === '/mismatch') reply.set('state', 'wrong');
    else {
      reply.set('access_token', 'test-' + ++issued);
      reply.set('expires_in', '1');
      expires = Date.now() + 1000;
    }
    res.writeHead(302, { Location: callback + '#' + reply }).end();
  });
  server.on('connect', (_, socket) => socket.destroy());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  for (const restart of [false, true]) {
    const context = await chromium.launchPersistentContext(profile.path, {
      ...browsers[name], headless: true, ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging', '--disable-background-networking',
        '--proxy-server=' + origin, '--proxy-bypass-list=127.0.0.1',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
    });
    try {
      const cdp = await context.browser().newBrowserCDPSession();
      const { id } = await cdp.send('Extensions.loadUnpacked', { path });
      assert.equal(id, extensionId);
      const predicate = worker => worker.url() === 'chrome-extension://' + id + '/worker.js';
      const worker = context.serviceWorkers().find(predicate) ??
        await context.waitForEvent('serviceworker', { predicate, timeout: 5000 });
      async function check(mode, expected) {
        const before = requests;
        const status = await worker.evaluate(authorize, { origin, mode, issued });
        assert.equal(requests, before + 1, name + ' 未收到预期的授权请求');
        assert.equal(status, expected, name + ' ' + mode + ' 返回 ' + status);
      }
      if (!restart) {
        await check('silent', 'login_required');
        const page = await context.newPage();
        await page.goto(origin + '/login');
        await page.close();
        await check('silent', '新凭据');
      }
      await wait(Math.max(0, expires - Date.now() + 50));
      assert.ok(Date.now() >= expires);
      await check('silent', '新凭据');
      if (restart) {
        await check('deny', 'access_denied');
        await check('mismatch', '状态不符');
        await check('page', '未完成跳转');
        // 只清理这个用例在临时配置中创建的登录会话。
        await context.clearCookies({ name: 'session', domain: '127.0.0.1' });
        await wait(Math.max(0, expires - Date.now() + 50));
        await check('silent', 'login_required');
      }
    } finally {
      await context.close();
    }
  }
  assert.equal(issued, 3);
  console.log(name, '模拟验证通过，静默请求', requests, '次，取得虚构凭据', issued, '次，完整重启 1 次');
}

await using extension = await mkdtempDisposable(join(tmpdir(), 'pagelodge-web-ext-'));
await writeFile(join(extension.path, 'manifest.json'), JSON.stringify({
  manifest_version: 3, name: '页栈网页授权验证', version: '1', key: extensionKey,
  permissions: ['identity'], background: { service_worker: 'worker.js' }
}));
await writeFile(join(extension.path, 'worker.js'), 'chrome.runtime.onInstalled.addListener(() => {});');
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(browsers)) await probe(name, extension.path);
