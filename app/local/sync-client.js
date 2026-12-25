// 书签页只使用扩展内消息。Google 凭据和网络访问只在后台。
import { firstSync } from './sync-library.js';
import { reconcile } from './reconcile.js';

export const binding = 'google';
export const offline = false;
export function applySync() { throw new Error('真实连接由后台确认'); }

export function planSync(local, table) {
  if (!local.google) return firstSync(local, table.shared);
  const result = reconcile(local, table.base, table.shared, local.google.groupIds);
  result.counts = { total: Object.keys(result.shared.books).length };
  return result;
}

export async function send(type, fields = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...fields });
  if (result?.ok !== true) throw Object.assign(new Error('同步未完成'), { code: result?.error, reason: result?.reason });
  return result.data;
}

export function connect(db, read) {
  return {
    async table() {
      return send('preview');
    },
    async confirm(revision, edit, table, noteChoices) {
      const draft = await read();
      if (draft.revision !== revision) throw Object.assign(new Error('本机已变动'), { code: 'changed' });
      edit(draft);
      await send('confirm', { revision, ticket: table.ticket, noteChoices,
        independentOrder: draft.independentOrder, includedGroups: draft.includedGroups });
      return read();
    },
    async flush(force = false) {
      await send(force ? 'manual' : 'sync');
    }
  };
}

export const copy = {
  "noteScope": "保存后，新勾选分类中的本机书签及备注将同步到 Google 表格。",
  "notice": "确认同步范围后，页栈才会把所选书签保存到你的 Google 表格。",
  "paused": "同步已暂停",
  "pending": "待同步",
  "synced": "已同步",
  "account": "Google 账号 {0}",
  "waiting": "正在核对 Google 账号和表格…",
  "unsafe": "无法核对原表，已暂停同步。本机修改已保留。",
  "active": "已开启 Google 同步，所选分类的修改会自动同步。",
  "merging": "本机 {0} 条，云端 {1} 条，重复 {2} 条，合并后 {3} 条。重复网址保留云端名称和顺序。",
  "total": "确认后，Google 表格中将有 {0} 条书签。"
};
