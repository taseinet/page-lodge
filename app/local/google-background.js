import { openDatabase } from './storage.js';
import { createEngine } from './google-engine.js';
import { webIdentity } from './web-identity.mjs';
import { clientId } from './google-client.js';
import { web } from './bookmarks.js';

const page = chrome.runtime.getURL('index.html');
const alarm = 'pagelodge-sync';
const updates = new BroadcastChannel('pagelodge-local');
const identity = webIdentity({ identity: chrome.identity, session: chrome.storage?.session, clientId });
const database = openDatabase(() => { database.then(db => db.close()); });
const service = database.then(db => createEngine({
  db, identity, request: fetch, version: chrome.runtime.getManifest().version, notify: revision => updates.postMessage(revision)
}));
let queue = Promise.resolve(), timer;
function serialize(action) {
  const work = queue.then(() => service).then(action);
  queue = work.catch(() => {});
  return work;
}

async function schedule() {
  const db = await database;
  const active = (await db.get('libraries', 'local'))?.google?.active;
  if (!active) {
    clearTimeout(timer);
    await chrome.alarms.clear(alarm);
    await identity.clear();
    return false;
  }
  if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 1 });
  return true;
}

function sync(manual = false, retry = false) {
  return serialize(async engine => {
    if (!await schedule()) return;
    const delay = await engine.run(manual, retry);
    if (delay > 0) {
      clearTimeout(timer);
      timer = setTimeout(() => sync(false, true).catch(() => {}), Math.min(delay + 50, 10000));
    }
  });
}

// 工具栏直接打开本窗口的书签页，保留当前网页。
chrome.action.onClicked.addListener(tab => chrome.tabs.create({ windowId: tab.windowId, url: page, active: true }));

// 网页地址仅在后台内存和对应的收藏窗口之间交接一次，不写入窗口地址或浏览器存储。
const collectMenu = 'pagelodge-collect';
const menuTitles = { 'zh-CN': '收藏到页栈', ja: 'PageLodge に保存', en: 'Save to PageLodge' };
const drafts = new Map();
chrome.runtime.onInstalled.addListener(async () => {
  const { menuLanguage } = await chrome.storage.local.get('menuLanguage');
  chrome.contextMenus.create({
    id: collectMenu, title: menuTitles[menuLanguage] ?? menuTitles['zh-CN'],
    contexts: ['page'], documentUrlPatterns: ['http://*/*', 'https://*/*']
  });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.menuLanguage) return;
  const title = menuTitles[changes.menuLanguage.newValue] ?? menuTitles['zh-CN'];
  chrome.contextMenus.update(collectMenu, { title });
});
// 按触发右键的窗口定位，保留左侧或上方副屏的负坐标。窗口已关闭时沿用浏览器默认位置。
async function collectionBounds(windowId) {
  const size = { width: 500, height: 570 };
  if (!Number.isInteger(windowId) || windowId < 0) return size;
  const source = await chrome.windows.get(windowId).catch(() => null);
  if (!source || source.state === 'minimized') return size;
  const { left, top, width, height } = source;
  if (![left, top, width, height].every(Number.isInteger) || width <= 0 || height <= 0) return size;
  return {
    ...size,
    left: left + Math.round((width - size.width) / 2),
    top: top + Math.round((height - size.height) / 2)
  };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== collectMenu || !/^https?:\/\//i.test(info.pageUrl)) return;
  const url = web(info.pageUrl);
  if (!url) return;
  const bounds = await collectionBounds(tab?.windowId);
  const target = page + '?collect=' + crypto.randomUUID();
  drafts.set(target, url);
  setTimeout(() => drafts.delete(target), 30000);
  try {
    await chrome.windows.create({ url: target, type: 'popup', focused: true, ...bounds });
  } catch {
    // 某些环境禁止弹窗，仍给用户一个手动确认的入口。
    try { await chrome.tabs.create({ url: target, active: true }); }
    catch { drafts.delete(target); }
  }
});

// 浏览器重启或扩展更新会清空会话，立即核对，避免沿用之前的「已同步」状态。
chrome.runtime.onStartup.addListener(() => sync(false, true).catch(() => {}));
chrome.runtime.onInstalled.addListener(() => sync(false, true).catch(() => {}));
chrome.alarms.onAlarm.addListener(event => {
  if (event.name === alarm) sync().catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.documentId) return;
  if (sender.url !== page) {
    if (!sender.url?.startsWith(page + '?collect=')) return;
    if (message?.type === 'collect') {
      const url = drafts.get(sender.url);
      drafts.delete(sender.url);
      reply({ ok: true, data: url ?? null });
      return;
    }
    // 收藏窗口仅在保存后通知后台核对，不允许从这里发起授权或更改同步配置。
    if (message?.type !== 'sync') return;
  }
  let operation;
  switch (message?.type) {
    case 'preview':
      operation = serialize(engine => engine.preview(sender.documentId));
      break;
    case 'confirm':
      operation = serialize(engine => engine.confirm(message, sender.documentId));
      operation.then(() => sync()).catch(() => {});
      break;
    case 'resolve':
      operation = serialize(engine => engine.resolve(message));
      operation.then(() => sync()).catch(() => {});
      break;
    case 'reauthorize':
      operation = serialize(engine => engine.reauthorize());
      operation.then(() => sync()).catch(() => {});
      break;
    case 'manual': operation = sync(true); break;
    case 'sync': operation = sync(); break;
    default: return;
  }
  operation.then(data => reply({ ok: true, data }), error => {
    const codes = ['authorization', 'network', 'changed', 'accountChanged', 'pending', 'multiple', 'folder', 'conflict', 'missingBase', 'upgrade'];
    const reason = /^A\d{2}$/.test(error?.reason) ? error.reason : undefined;
    reply({ ok: false, error: codes.includes(error?.code) ? error.code : 'unsafe', reason });
  });
  return true;
});
