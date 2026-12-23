// 仅在两边手动打开临时工具页时有效。不注册后台任务，不访问账号或云端存储。
import { openDB } from './idb.js';

const source = 'gejbblbpgldaecodigmmgomjhnhhpfbl';
const target = 'eeldgkhlaonfbbhdapngddldphhpdpfh';
const pageURL = id => 'chrome-extension://' + id + '/transfer-local.html';
const receiver = chrome.runtime.id === target;
const keys = ['language', 'theme', 'filter', 'clicks'].map(name => 'pagelodge.local.' + name);
const locales = ['zh-CN', 'ja', 'en'];
const index = chrome.i18n.getUILanguage().startsWith('ja') ? 1 : chrome.i18n.getUILanguage().startsWith('zh') ? 0 : 2;
const text = {
  source: ['原本机版已就绪。请保留此页，在接收页操作。', '旧版の準備ができました。このページを開いたまま、受信側で操作してください。', 'The original library is ready. Keep this page open and use the receiving tab.'],
  target: ['请保留原本机版工具页，关闭其他页栈页面。仅复制本机书签和偏好。', '旧版の移行ページを残し、他の PageLodge ページを閉じてください。端末内のブックマークと設定のみをコピーします。', 'Keep the original transfer tab open and close other PageLodge pages. Only local bookmarks and preferences will be copied.'],
  copy: ['复制并核对', 'コピーして照合', 'Copy and verify'],
  verify: ['只核对', '照合のみ', 'Verify only'],
  busy: ['正在核对，请勿打开新标签页。', '照合中は新しいタブを開かないでください。', 'Verifying. Please do not open new tabs.'],
  verified: ['两边本机书签和偏好已核对一致。', '両方のブックマークと設定が一致しました。', 'Local bookmarks and preferences match.'],
  tabs: ['请关闭其他页栈页面，仅保留两个工具页，然后重试。', '移行用の 2 ページ以外の PageLodge ページを閉じて、やり直してください。', 'Close all other PageLodge pages, keep both transfer tabs open, and retry.'],
  conflict: ['目标已有数据或偏好冲突，未覆盖。请保留原版。', '移行先にデータがあるか、設定が競合しています。上書きしていません。旧版を残してください。', 'The destination contains data or conflicting preferences. Nothing was overwritten. Keep the original extension.'],
  failed: ['未能核对一致。请保留原版，检查两个工具页后重试。', '一致を確認できません。旧版を残し、両方の移行ページを確認してください。', 'Unable to verify. Keep the original extension and check both transfer tabs.']
};
document.documentElement.lang = locales[index];
const status = document.querySelector('#status');
const copy = document.querySelector('#copy');
const verify = document.querySelector('#verify');
function show(state) {
  status.textContent = text[state][index];
  status.dataset.state = state;
}
class Stop extends Error {}
function requireSafe(ok, state = 'failed') {
  if (!ok) throw new Stop(state);
}
const reason = error => error instanceof Stop ? error.message : 'failed';

async function checkPages() {
  const views = (await chrome.runtime.getContexts({})).filter(view => view.contextType !== 'BACKGROUND');
  requireSafe(views.length === 1 && views[0].documentUrl === location.href, 'tabs');
}

const fields = new Set(['revision', 'books', 'groups', 'landscape', 'compact', 'independentOrder',
  'deviceOrders', 'deviceGroupOrder', 'includedGroups', 'deletions', 'trash', 'lastTrashCheck']);
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
async function validate({ library, preferences }) {
  if (library !== null) {
    // 旧 Google 验证包复用的书签模块位于 local/，不加载其登录和联网模块。
    const { checkLibrary } = await import(chrome.runtime.getManifest().chrome_url_overrides?.newtab
      ? './bookmarks.js' : './local/bookmarks.js');
    requireSafe(Object.keys(library).every(field => fields.has(field)));
    checkLibrary(library);
  }
  const [language, theme, filter, clicks] = preferences;
  requireSafe(preferences.length === keys.length && (language === null || locales.includes(language)));
  requireSafe(theme === null || ['light', 'dark', 'system'].includes(theme));
  requireSafe(filter === null || filter === '' || uuid(filter));
  requireSafe(clicks === null || (typeof clicks === 'string' && JSON.parse(clicks).every(pair =>
    Array.isArray(pair) && pair.length === 2 && uuid(pair[0]) && Number.isSafeInteger(pair[1]) && pair[1] > 0)));
}

async function open(create) {
  return openDB('pagelodge-local', 1, {
    upgrade(db, _, __, tx) {
      if (!create) return tx.abort();
      db.createObjectStore('libraries');
      db.createObjectStore('pending').createIndex('byLibrary', 'library');
    }
  });
}

async function snapshot() {
  await checkPages();
  const db = await open(false);
  try {
    const library = await db.get('libraries', 'local');
    requireSafe(library !== null);
    const data = { library: library ?? null, preferences: keys.map(key => localStorage.getItem(key)) };
    await validate(data);
    await checkPages();
    return JSON.stringify(data);
  } finally {
    db.close();
  }
}

async function save({ library, preferences }) {
  await checkPages();
  const db = await open(true);
  const added = [];
  try {
    const tx = db.transaction(['libraries', 'pending'], 'readwrite', { durability: 'strict' });
    try {
      const libraries = tx.objectStore('libraries');
      requireSafe(!await libraries.count() && !await tx.objectStore('pending').count(), 'conflict');
      if (library !== null) await libraries.add(library, 'local');
      // 偏好不在 IndexedDB 内。只补空键，事务失败时只撤回本次补入且未变化的值。
      for (const [i, key] of keys.entries()) {
        const value = localStorage.getItem(key);
        if (value === preferences[i]) continue;
        requireSafe(value === null, 'conflict');
        localStorage.setItem(key, preferences[i]);
        added.push(i);
      }
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* 写入请求失败时浏览器会自动中止。 */ }
      await tx.done.catch(() => {});
      for (const i of added) {
        if (localStorage.getItem(keys[i]) === preferences[i]) localStorage.removeItem(keys[i]);
      }
      throw error;
    }
  } finally {
    db.close();
  }
}

async function readSource() {
  const response = await chrome.runtime.sendMessage(source, 'pagelodge-local-copy');
  requireSafe(typeof response?.data === 'string', response?.error === 'tabs' ? 'tabs' : 'failed');
  return response.data;
}

async function run(event) {
  if (!event.isTrusted || copy.disabled || verify.disabled) return;
  const write = event.currentTarget === copy;
  copy.disabled = verify.disabled = true;
  show('busy');
  try {
    await checkPages();
    const before = await readSource();
    const data = JSON.parse(before);
    await validate(data);
    if (write) await save(data);
    // 两边都重新打开数据库，原版在此期间有改动也不能报成功。
    requireSafe(before === await snapshot() && before === await readSource());
    await checkPages();
    show('verified');
  } catch (error) {
    show(reason(error));
  } finally {
    copy.disabled = verify.disabled = false;
  }
}

if (window !== window.top || location.href !== pageURL(chrome.runtime.id)) {
  show('failed');
} else if (chrome.runtime.id === source) {
  chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
    if (message !== 'pagelodge-local-copy' || sender.id !== target || sender.url !== pageURL(target) ||
        sender.frameId !== 0 || !sender.documentId) return;
    snapshot().then(data => reply({ data }), error => reply({ error: reason(error) }));
    return true;
  });
  show('source');
} else if (receiver) {
  show('target');
  for (const button of [copy, verify]) {
    button.textContent = text[button.id][index];
    button.hidden = false;
    button.addEventListener('click', run);
  }
} else {
  show('failed');
}
