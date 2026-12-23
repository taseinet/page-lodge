import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { extensionVersion, output } from './build.mjs';
import { nextVersion, versionFields } from './version.mjs';

test('Q09 交付当天从 1 逐次累加，跨日重置，显示和更新使用同一版本号', () => {
  let current = '26.12.22.7';
  for (let n = 1; n <= 10; n++) {
    const fields = nextVersion(current, new Date(2026, 11, 23, n));
    assert.deepEqual(fields, { version: '26.12.23.' + n });
    current = fields.version;
  }
  assert.deepEqual(nextVersion(current, new Date(2026, 11, 24)), { version: '26.12.24.1' });
  assert.deepEqual(nextVersion('26.12.31.4', new Date(2027, 0, 5)), { version: '27.1.5.1' });
  assert.deepEqual(nextVersion('27.9.30.9', new Date(2027, 9, 1)), { version: '27.10.1.1' });
  assert.deepEqual(nextVersion('27.1.9.2', new Date(2027, 0, 10)), { version: '27.1.10.1' });
  assert.deepEqual(versionFields('28.2.29.10'), { version: '28.2.29.10' });
  for (const invalid of ['26.23.12.1', '26.2.29.1', '26.12.23.0', '26.01.01.1', '26.12.23.65536']) {
    assert.throws(() => versionFields(invalid), /扩展版本号/);
  }
  assert.throws(() => nextVersion('26.12.23.1', new Date(2026, 11, 22)), /系统日期/);
});

test('Q09 扩展清单、三语资源、标志尺寸及首版文件范围', async () => {
  const read = name => readFile(join(output, name), 'utf8');
  const manifest = JSON.parse(await read('manifest.json'));
  assert.equal(manifest.version, extensionVersion.version);
  assert.equal(manifest.version_name, undefined);
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.chrome_url_overrides, { newtab: 'index.html' });
  assert.deepEqual(manifest.permissions, ['favicon']);
  for (const field of ['host_permissions', 'oauth2', 'background', 'content_scripts']) {
    assert.equal(manifest[field], undefined);
  }
  for (const lang of ['zh_CN', 'ja', 'en']) {
    const { name, description } = JSON.parse(await read('_locales/' + lang + '/messages.json'));
    assert.ok(name.message && description.message);
  }
  for (const size of [16, 32, 48, 128]) {
    const icon = await readFile(join(output, manifest.icons[size]));
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
  }
  const files = await readdir(output, { recursive: true });
  for (const name of files) {
    assert.doesNotMatch(name, /\.(woff2?|[ot]tf|ttc|eot)$|guide|sync-messages|reload\.js|dev\.mjs/i);
    if (!/\.(html|css|m?js|svg|json)$/.test(name)) continue;
    assert.doesNotMatch(await read(name),
      /@font-face|@import\s|data:font|fonts\.(googleapis|gstatic)|#future|待办|便签|模拟同步|恢复示例数据|EventSource/);
  }
  const html = await read('index.html');
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /font-src 'none'/);
  const css = await read('style.css');
  for (const [, family] of css.matchAll(/(?:font-family|--font-(?:display|ui)):\s*([^;}]+)/g)) {
    assert.ok(['sans-serif', 'serif', 'var(--font-display)', 'var(--font-ui)'].includes(family.trim()));
  }
});
