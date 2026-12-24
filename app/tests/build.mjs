// 本地验证包只取列出的文件。原型脚本、历史预览和测试依赖不会整体复制。
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { chromium } from 'playwright';
import sourceManifest from '../local/manifest.json' with { type: 'json' };
import { versionFields } from './version.mjs';
import { extensionKey } from './google-config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const output = resolve(here, 'build/fixture');
export const release = resolve(here, '../dist/pagelodge');
export const extensionVersion = versionFields(sourceManifest.version);
const source = resolve(here, '../local');
const prototype = resolve(here, '../prototype');
const idb = join(here, 'node_modules/idb');
// 浏览器预览与本地扩展共用同一份页面资源清单。
export const assets = new Map([
  ...['index.html', 'style.css', 'i18n.js', 'workspace.js', 'bookmarks.js', 'storage.js', 'favicons.js',
    'sync-library.js', 'first-merge.mjs', 'lake-motion.js', 'lake-motion.css']
    .map(name => [name, join(source, name)]),
  ['sync-service.js', join(source, 'sync-preview.js')],
  ...['lake.svg', 'brand/a.svg', 'sites.js', 'bookmark-view.js', 'import.js'].map(name => [name, join(prototype, name)]),
  ['idb.js', join(idb, 'build/index.js')]
]);
const labels = {
  zh_CN: ['页栈 · 离线验证', '在新标签页管理书签，使用虚构账号在本机模拟 Google 同步。'],
  ja: ['PageLodge · オフライン検証', '新しいタブでブックマークを管理し、架空のアカウントで Google 同期を端末内で試せます。'],
  en: ['PageLodge · Offline test', 'Manage bookmarks on the new tab page. Simulate Google sync locally with a test account.']
};
const productLabels = {
  zh_CN: ['页栈 PageLodge', '在新标签页整理书签。可仅在本机使用，也可以连接自己的 Google 表格同步。'],
  ja: ['PageLodge', '新しいタブでブックマークを整理。端末だけで使うことも、自分の Google スプレッドシートと同期することもできます。'],
  en: ['PageLodge', 'Organize bookmarks in every new tab. Keep them on this device or sync with your own Google Sheet.']
};

// 网页客户端和旧 Chrome 扩展客户端的回调方式不同，不回退到旧安装的标识。
async function clientId() {
  if (process.env.PAGELODGE_GOOGLE_WEB_CLIENT_ID) return process.env.PAGELODGE_GOOGLE_WEB_CLIENT_ID;
  try {
    return parseEnv(await readFile(join(here, '.env.local'), 'utf8')).PAGELODGE_GOOGLE_WEB_CLIENT_ID;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function icons() {
  const svg = await readFile(join(prototype, 'brand/a.svg'), 'base64');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    const pngs = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + data;
      await img.decode();
      return [16, 32, 48, 128].map(size => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, 0, 0, size, size);
        return [size, canvas.toDataURL().split(',')[1]];
      });
    }, svg);
    return pngs;
  } finally {
    await browser.close();
  }
}

export async function build(destination = output, client) {
  if (destination === release && !client) throw new Error('请配置 PAGELODGE_GOOGLE_WEB_CLIENT_ID');
  if (client !== undefined && !/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(client)) {
    throw new Error('请配置 Google 网页应用的 OAuth 公开客户端标识');
  }
  const manifest = { ...sourceManifest, ...extensionVersion, key: extensionKey };
  const resources = new Map(assets);
  if (client) {
    Object.assign(manifest, {
      permissions: ['favicon', 'identity', 'alarms', 'storage', 'contextMenus'],
      host_permissions: ['https://www.googleapis.com/*', 'https://sheets.googleapis.com/*'],
      action: { default_icon: manifest.icons, default_title: manifest.name },
      background: { service_worker: 'google-background.js', type: 'module' },
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'none'; font-src 'none'; connect-src https://www.googleapis.com https://sheets.googleapis.com"
      }
    });
    resources.set('sync-service.js', join(source, 'sync-client.js'));
    resources.set('google-client.js', Buffer.from('export const clientId = ' + JSON.stringify(client) + ';\n'));
    for (const name of ['reconcile.js', 'google-api.mjs', 'google-transport.mjs', 'google-engine.js', 'google-background.js', 'web-identity.mjs']) {
      resources.set(name, join(source, name));
    }
  }
  const files = new Set();
  async function emit(name, data) {
    files.add(name);
    const target = join(destination, name);
    await mkdir(dirname(target), { recursive: true });
    if (typeof data === 'string') await copyFile(data, target);
    else await writeFile(target, data);
  }
  await emit('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  for (const [name, path] of resources) await emit(name, path);
  await emit('idb.LICENSE', join(idb, 'LICENSE'));
  for (const [locale, [name, description]] of Object.entries(client ? productLabels : labels)) {
    const messages = { name: { message: name }, description: { message: description } };
    await emit('_locales/' + locale + '/messages.json', Buffer.from(JSON.stringify(messages, null, 2)));
  }
  for (const [size, png] of await icons()) await emit('brand/' + size + '.png', Buffer.from(png, 'base64'));

  // 不清空已有目录，防止误删文件。发现旧文件时拒绝把它当成可加载的包。
  const paths = await readdir(destination, { recursive: true, withFileTypes: true });
  for (const path of paths) {
    if (path.isDirectory()) continue;
    const name = join(path.parentPath, path.name).slice(destination.length + 1).replaceAll('\\', '/');
    if (!files.has(name)) throw new Error('开发包内有未登记的文件，请检查：' + name);
  }
}

if (import.meta.main) {
  if (process.argv.includes('--fixture')) await build();
  else {
    await build(release, await clientId());
    console.log('已生成页栈扩展', release);
  }
}
