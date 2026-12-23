// 独立联调包通过工具栏打开，未配置客户端时只使用本机模拟接口。
import { openDB } from '../idb.js';
import { fakeGoogle } from './google-fake.mjs';
import { makeProbe } from './google-probe.mjs';
import { extensionId } from './google-config.mjs';

const page = chrome.runtime.getURL('google-page.html');
const offline = !chrome.runtime.getManifest().oauth2;
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: page }));

async function start() {
  if (chrome.runtime.id !== extensionId) throw new Error('联调标识不匹配');
  // 用户点击后先向 Chrome 请求授权，首个请求无需等待数据库打开。
  let db;
  const name = offline ? 'verification-offline' : 'verification-google';
  const database = () => db ??= openDB(name, 1, {
    upgrade(database) { database.createObjectStore('records'); }
  });
  const store = {
    async keys() {
      if (!db && !(await indexedDB.databases()).some(item => item.name === name)) return [];
      return (await database()).getAllKeys('records');
    },
    async get(key) { return (await database()).get('records', key); },
    async put(key, value) { return (await database()).put('records', value, key); }
  };
  if (!offline) return makeProbe({ identity: chrome.identity, request: fetch, store, offline });
  const data = await store.get('simulation') ?? {};
  const service = fakeGoogle(data);
  return makeProbe({
    identity: service.identity, store, offline,
    async request(url, options) {
      const response = await service.request(url, options);
      if (options.method === 'POST') await store.put('simulation', data);
      return response;
    }
  });
}

let service;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== extensionId || !sender.documentId ||
      !(sender.url === page || (offline && sender.url === page + '?empty'))) return;
  service ??= start();
  service.then(handle => handle(message, sender.documentId)).then(reply, error => {
    const allowed = ['authorization', 'network', 'unsafe', 'pending', 'changed', 'accountChanged'];
    const failure = { error: allowed.includes(error?.code) ? error.code : 'unsafe' };
    if (failure.error === 'authorization' && typeof error.reason === 'string' && /^A\d{2}$/.test(error.reason)) {
      failure.reason = error.reason;
    }
    reply(failure);
  });
  return true;
});
