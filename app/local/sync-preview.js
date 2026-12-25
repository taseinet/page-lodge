// 单插件验证只使用一个虚构账号。模拟表和本机书签分别保存，不读取旧联调包的绑定和表格。
import { checkLibrary, emptyLibrary, participates, uid } from './bookmarks.js';
import { firstSync, nextSync } from './sync-library.js';

export const testAccount = 'demo@example.invalid';
const tableKey = ['offline-preview', testAccount];

export const binding = 'simulation';
export const offline = true;
export function connect(db, read, write) {
  return {
    table: () => readTable(db.transaction('libraries').store),
    confirm: (revision, edit, table, noteChoices) => write(revision, edit, undefined, table, noteChoices),
    flush: () => flushSync(db)
  };
}

export async function readTable(store) {
  const table = await store.get(tableKey);
  if (table === undefined) return null;
  if (table.account !== testAccount || !table.fileId || !Number.isSafeInteger(table.version) || table.version < 1) {
    throw new Error('模拟表标识异常');
  }
  checkLibrary(table.shared);
  return table;
}

export function planSync(local, table, noteChoices) {
  if (local.simulation) {
    const { fileId, version, groupIds } = local.simulation;
    if (!table || table.fileId !== fileId || table.version !== version) throw new Error('原模拟表已变化');
    const shared = nextSync(local, table.shared, groupIds);
    return { library: local, shared, counts: { total: Object.keys(shared.books).length } };
  }
  return firstSync(local, table?.shared ?? emptyLibrary(), noteChoices);
}

// 同一 IndexedDB 事务内核对预览、写入模拟表并更新本机状态。真实网络不能依赖这种原子性。
export async function applySync(store, local, preview, noteChoices = {}) {
  const table = await readTable(store);
  if (preview !== undefined && JSON.stringify(preview) !== JSON.stringify(table)) {
    throw new Error('预览已过期');
  }
  if (preview !== undefined && local.groups.length && !local.groups.some(g => participates(local, g))) {
    throw new Error('未选择分类');
  }
  const { library, shared } = planSync(local, table, noteChoices);
  checkLibrary(shared);
  const fileId = table?.fileId ?? uid();
  let version = table?.version ?? 0;
  if (!table || JSON.stringify(shared) !== JSON.stringify(table.shared)) {
    version++;
    await store.put({ account: testAccount, fileId, version, shared }, tableKey);
  }
  const present = new Set(library.groups.map(g => g.id));
  library.simulation = {
    active: true, pending: false, fileId, version,
    groupIds: shared.groups.filter(g => present.has(g.id)).map(g => g.id)
  };
  return library;
}

// 断网时只写本机。每次重试重新读取最新内容，已解绑的旧标签页不能恢复同步。
export async function flushSync(db) {
  const tx = db.transaction('libraries', 'readwrite', { durability: 'strict' });
  try {
    const local = await tx.store.get('local');
    if (!local?.simulation?.active) return;
    checkLibrary(local);
    if (!local.simulation.pending) {
      const table = await readTable(tx.store);
      if (table?.fileId !== local.simulation.fileId || table.version !== local.simulation.version) {
        throw new Error('原模拟表已变化');
      }
      return;
    }
    const updated = await applySync(tx.store, local);
    await tx.store.put(updated, 'local');
    await tx.done;
    return updated;
  } catch (error) {
    try { tx.abort(); } catch { /* 事务也可能已自动中止。 */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

export const copy = {
  "noteScope": "保存后，新勾选分类中的本机书签及备注将同步到模拟表。",
  "notice": "离线验证仅使用虚构账号，不会连接 Google 或上传数据。",
  "paused": "模拟 · 已暂停",
  "pending": "模拟 · 待同步",
  "synced": "模拟 · 已同步",
  "account": "模拟账号 {0}",
  "waiting": "正在核对模拟表…",
  "unsafe": "无法核对模拟表，已暂停同步。本机修改已保留。",
  "active": "已开启离线模拟，修改会自动保存到本机模拟表。",
  "merging": "本机 {0} 条，模拟表 {1} 条，重复 {2} 条，合并后 {3} 条。重复网址保留模拟表中的名称和顺序。",
  "total": "确认后，模拟表中将有 {0} 条书签。"
};
globalThis.PageLodgeI18n?.register({
    '保存后，新勾选分类中的本机书签及备注将同步到模拟表。': ['保存すると、今回選択したカテゴリのブックマークとメモがテスト用シートに同期されます。', 'When you save, local bookmarks and notes in newly selected categories will sync to the test sheet.'],
    '离线验证仅使用虚构账号，不会连接 Google 或上传数据。': ['オフライン検証では架空のアカウントを使います。Google への接続やアップロードは行いません。', 'This offline test uses a fictional account. It won’t contact Google or upload data.'],
    '模拟 · 已暂停': ['テスト・一時停止', 'Test · Paused'],
    '模拟 · 待同步': ['テスト・同期待ち', 'Test · Pending'],
    '模拟 · 已同步': ['テスト・同期済み', 'Test · Synced'],
    '模拟账号 {0}': ['テスト用アカウント {0}', 'Test account {0}'],
    '正在核对模拟表…': ['テスト用シートを確認しています…', 'Checking the test sheet…'],
    '无法核对模拟表，已暂停同步。本机修改已保留。': ['テスト用シートを確認できないため、同期を一時停止しました。変更は端末に残っています。', 'Sync paused because the test sheet could not be verified. Your edits are saved on this device.'],
    '已开启离线模拟，修改会自动保存到本机模拟表。': ['オフライン検証中です。変更は端末内のテスト用シートに自動保存されます。', 'Offline test enabled. Changes are saved automatically to a test sheet on this device.'],
    '本机 {0} 条，模拟表 {1} 条，重复 {2} 条，合并后 {3} 条。重复网址保留模拟表中的名称和顺序。': ['端末に {0} 件、テスト用シートに {1} 件、重複 {2} 件、統合後は {3} 件です。重複する URL はシートの名前と並び順を優先します。', 'On this device: {0}. In the test sheet: {1}. Duplicates: {2}. After merging: {3}. Matching URLs keep the names and order from the test sheet.'],
    '确认后，模拟表中将有 {0} 条书签。': ['確定するとテスト用シートにブックマークが {0} 件保存されます。', 'After confirmation, the test sheet will contain {0} bookmarks.'],
});
