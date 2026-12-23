import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { output } from './build.mjs';
import { openExtension } from './chrome.cjs';

// 只验证扩展的本机数据库。账号和文件均为虚构标识，不执行授权或上传。
const first = { accountId: randomUUID(), fileId: randomUUID() };
const copies = [first, { ...first, accountId: randomUUID() }, { ...first, fileId: randomUUID() }];

async function snapshots(page) {
  await page.locator('.board').waitFor({ state: 'attached' });
  return page.evaluate(async keys => {
    const { openLibrary } = await import('./storage.js');
    return Promise.all(keys.map(async key => {
      const db = await openLibrary(key);
      try {
        return { data: await db.read(), pending: await db.pending() };
      } finally {
        db.close();
      }
    }));
  }, copies);
}

test('G08、L03、L06 离线重启后，各账号和表格分别保留同网址书签及其待处理操作', async t => {
  const { page, restart } = await openExtension(t, output);
  const titles = ['甲的工作资料', '乙的工作资料', '甲的另一个表'];
  // 故意复用书签和操作标识，检验账号、文件两个维度都参与隔离。
  const id = randomUUID(), operationId = randomUUID();
  const url = 'https://example.invalid/work';
  const expected = titles.map((title, i) => {
    const book = { id, title, url };
    const group = { id: randomUUID(), name: '工作', items: [{ id: randomUUID(), bookId: id }] };
    const operation = { id: operationId, book };
    return { key: copies[i], book, group, operation };
  });
  await page.evaluate(async fixtures => {
    const { openLibrary } = await import('./storage.js');
    for (const { key, book, group, operation } of fixtures) {
      const db = await openLibrary(key);
      await db.write(0, data => {
        data.books[book.id] = book;
        data.groups.push(group);
      }, operation);
      db.close();
    }
  }, expected);

  const saved = await snapshots(page);
  for (const [i, { key, book, group, operation }] of expected.entries()) {
    const { data, pending } = saved[i];
    assert.equal(data.revision, 1);
    assert.deepEqual(data.books, { [id]: book });
    assert.deepEqual(data.groups, [group]);
    assert.deepEqual(pending, [{ library: [key.accountId, key.fileId], revision: 1, operation }]);
  }

  const errors = await page.evaluate(async ({ key, book, operation }) => {
    const { openLibrary, StaleRevision } = await import('./storage.js');
    const db = await openLibrary(key);
    const rename = data => { data.books[book.id].title = '不可覆盖原名'; };
    const duplicate = await db.write(1, rename, operation).catch(error => error.name);
    const stale = await db.write(0, rename, { ...operation, id: crypto.randomUUID() })
      .catch(error => error instanceof StaleRevision);
    db.close();
    return { duplicate, stale };
  }, expected[0]);
  assert.deepEqual(errors, { duplicate: 'ConstraintError', stale: true });
  assert.deepEqual(await snapshots(page), saved, '入队失败或版本过期应回滚整笔修改');
  assert.deepEqual(await snapshots((await restart()).page), saved);
});

test('本机模式允许离线保存，拒绝将未连接的修改加入待上传队列', async t => {
  const { page } = await openExtension(t, output);
  const result = await page.evaluate(async () => {
    const { openLibrary } = await import('./storage.js');
    const db = await openLibrary();
    const group = { id: crypto.randomUUID(), name: '本机', items: [] };
    const saved = await db.write(0, data => data.groups.push(group));
    const error = await db.write(saved.revision, data => data.groups.pop(), { id: crypto.randomUUID() })
      .catch(error => error.message);
    const data = await db.read(), pending = await db.pending();
    db.close();
    return { error, data, saved, pending };
  });
  assert.match(result.error, /未连接/);
  assert.equal(result.saved.groups[0].name, '本机');
  assert.deepEqual(result.data, result.saved);
  assert.deepEqual(result.pending, []);
});
