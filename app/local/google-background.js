import { openDatabase } from './storage.js';
import { createEngine } from './google-engine.js';
import { webIdentity } from './web-identity.mjs';
import { clientId } from './google-client.js';

const page = chrome.runtime.getURL('index.html');
const alarm = 'pagelodge-sync';
const updates = new BroadcastChannel('pagelodge-local');
const identity = webIdentity({ identity: chrome.identity, session: chrome.storage?.session, clientId });
const database = openDatabase(() => { database.then(db => db.close()); });
const service = database.then(db => createEngine({
  db, identity, request: fetch, notify: revision => updates.postMessage(revision)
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

// 浏览器重启或扩展更新会清空会话，立即核对，避免沿用之前的「已同步」状态。
chrome.runtime.onStartup.addListener(() => sync(false, true).catch(() => {}));
chrome.runtime.onInstalled.addListener(() => sync(false, true).catch(() => {}));
chrome.alarms.onAlarm.addListener(event => {
  if (event.name === alarm) sync().catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.documentId || sender.url !== page) return;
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
    const codes = ['authorization', 'network', 'changed', 'accountChanged', 'pending', 'multiple', 'folder', 'conflict', 'missingBase'];
    const reason = /^A\d{2}$/.test(error?.reason) ? error.reason : undefined;
    reply({ ok: false, error: codes.includes(error?.code) ? error.code : 'unsafe', reason });
  });
  return true;
});
