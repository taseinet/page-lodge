// 旧联调包保留工具栏入口，与统一验证包共用开发标识。无客户端配置时只运行离线模拟。
import { copyFile, lstat, mkdir, mkdtempDisposable, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assets, build, extensionVersion } from './build.mjs';
import { extensionKey, scope } from './google-config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(here, 'build/legacy');
const labels = {
  zh_CN: ['页栈 · Google 表格验证版', '仅用示例书签验证 Google 表格同步。不会读取本机版书签。'],
  ja: ['PageLodge · Google スプレッドシート検証版', 'サンプルだけで同期を検証します。ローカル版のブックマークは読み取りません。'],
  en: ['PageLodge · Google Sheets test', 'Test Google Sheets sync with sample bookmarks. Bookmarks from the local build stay separate.']
};
const json = value => Buffer.from(JSON.stringify(value, null, 2));

export async function buildGoogle(destination = output, clientId) {
  if (clientId !== undefined && clientId !== '' && (typeof clientId !== 'string' ||
      !/^\d+-[a-z0-9]+(?:-[a-z0-9]+)*\.apps\.googleusercontent\.com$/.test(clientId))) {
    throw new Error('请使用 Chrome 扩展的 Google OAuth 客户端标识');
  }
  const manifest = {
    manifest_version: 3, ...extensionVersion, key: extensionKey,
    name: '__MSG_name__', description: '__MSG_description__', default_locale: 'zh_CN',
    action: {}, background: { service_worker: 'tests/google-worker.mjs', type: 'module' },
    icons: {}, permissions: [],
    content_security_policy: {
      extension_pages: "default-src 'self'; script-src 'self'; object-src 'none'; font-src 'none'; connect-src " +
        (clientId ? 'https://www.googleapis.com https://sheets.googleapis.com' : "'none'") + ';'
    }
  };
  if (clientId) {
    manifest.permissions.push('identity');
    manifest.host_permissions = ['https://www.googleapis.com/*', 'https://sheets.googleapis.com/*'];
    manifest.oauth2 = { client_id: clientId, scopes: [scope] };
  }

  // 复用已有的图标生成流程，临时目录与日常使用的本机包分开。
  await using temp = await mkdtempDisposable(join(tmpdir(), 'pagelodge-google-build-'));
  await build(temp.path);
  const files = new Map();
  for (const size of [16, 32, 48, 128]) {
    const name = 'brand/' + size + '.png';
    manifest.icons[size] = name;
    files.set(name, join(temp.path, name));
  }
  for (const [locale, [name, description]] of Object.entries(labels)) {
    files.set('_locales/' + locale + '/messages.json', json({ name: { message: name }, description: { message: description } }));
  }
  for (const name of ['style.css', 'brand/a.svg', 'lake.svg', 'idb.js']) files.set(name, assets.get(name));
  files.set('idb.LICENSE', join(temp.path, 'idb.LICENSE'));
  files.set('local/bookmarks.js', assets.get('bookmarks.js'));
  files.set('local/first-merge.mjs', assets.get('first-merge.mjs'));
  files.set('local/google-transport.mjs', join(here, '../local/google-transport.mjs'));
  for (const name of ['google-page.html', 'google-page.js', 'google-page.css']) files.set(name, join(here, name));
  for (const name of ['google-worker', 'google-probe', 'google-connection', 'google-fake', 'google-config', 'first-merge', 'sheets-log']) {
    files.set('tests/' + name + '.mjs', join(here, name + '.mjs'));
  }
  files.set('manifest.json', json(manifest));

  // 写入前检查已有内容，误选本机版目录或混入无关文件时不覆盖、不删除。
  const root = resolve(destination);
  await mkdir(root, { recursive: true });
  if (!(await lstat(root)).isDirectory()) throw new Error('联调包必须使用独立目录');
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const name = relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/');
    if (entry.isDirectory() && [...files.keys()].some(file => file.startsWith(name + '/'))) continue;
    if (!entry.isFile() || !files.has(name)) throw new Error('联调包内有未登记的内容，请检查：' + name);
  }
  for (const [name, source] of files) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    if (typeof source === 'string') await copyFile(source, path);
    else await writeFile(path, source);
  }
}

if (import.meta.main) {
  const clientId = process.env.PAGELODGE_GOOGLE_CLIENT_ID;
  await buildGoogle(output, clientId);
  console.log(clientId ? '已生成 Google 表格联调包' : '已生成离线模拟包', output);
}
