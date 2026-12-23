// 本地验证包只取列出的文件。原型脚本、历史预览和测试依赖不会整体复制。
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sourceManifest from '../local/manifest.json' with { type: 'json' };
import { versionFields } from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const output = resolve(here, '../dist/local');
export const extensionVersion = versionFields(sourceManifest.version);
const source = resolve(here, '../local');
const prototype = resolve(here, '../prototype');
const idb = join(here, 'node_modules/idb');
// 浏览器预览与本地扩展共用同一份页面资源清单。
export const assets = new Map([
  ...['index.html', 'style.css', 'i18n.js', 'workspace.js', 'bookmarks.js', 'storage.js', 'favicons.js']
    .map(name => [name, join(source, name)]),
  ...['lake.svg', 'brand/a.svg', 'sites.js', 'bookmark-view.js', 'import.js'].map(name => [name, join(prototype, name)]),
  ['idb.js', join(idb, 'build/index.js')]
]);
const labels = {
  zh_CN: ['页栈 · 本地开发版', '在新标签页中管理书签，仅保存在此浏览器。'],
  ja: ['PageLodge · ローカル開発版', '新しいタブでブックマークを管理します。このブラウザにのみ保存します。'],
  en: ['PageLodge · Local development build', 'Manage bookmarks on your new tab page. Saved in this browser only.']
};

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

export async function build(destination = output) {
  const files = new Set();
  async function emit(name, data) {
    files.add(name);
    const target = join(destination, name);
    await mkdir(dirname(target), { recursive: true });
    if (typeof data === 'string') await copyFile(data, target);
    else await writeFile(target, data);
  }
  await emit('manifest.json', Buffer.from(JSON.stringify({ ...sourceManifest, ...extensionVersion }, null, 2)));
  for (const [name, path] of assets) await emit(name, path);
  await emit('idb.LICENSE', join(idb, 'LICENSE'));
  for (const [locale, [name, description]] of Object.entries(labels)) {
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
  await build();
  console.log('可在 Chrome 中加载本地开发版', output);
}
