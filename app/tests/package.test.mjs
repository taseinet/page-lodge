import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { output } from './build.mjs';

test('Q09 扩展清单、三语资源、标志尺寸及首版文件范围', async () => {
  const read = name => readFile(join(output, name), 'utf8');
  const manifest = JSON.parse(await read('manifest.json'));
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
    if (!/\.(html|css|js|svg|json)$/.test(name)) continue;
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
