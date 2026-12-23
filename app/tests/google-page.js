// 仅展示验证用的账号、文件、统计和已核对的测试书签。页面不打开本机书签库，也不接触授权凭据。
const labels = {
  language: ['界面语言', '表示言語', 'Language'],
  title: ['Google 表格', 'Google スプレッドシート', 'Google Sheets'],
  edition: ['验证版 · 仅使用测试书签', '検証版 · テスト用ブックマークのみ', 'Test build · Sample bookmarks only'],
  offline: ['离线模拟', 'オフラインシミュレーション', 'Offline simulation'],
  online: ['连接测试账号', 'テスト用アカウントに接続', 'Connect a test account'],
  demo: [
    '模拟连接和表格读写。不会访问 Google，也不会读取本机版书签。',
    '接続とシートの読み書きを再現します。Google へのアクセスやローカル版のブックマークの読み込みは行いません。',
    'Try connecting and syncing without contacting Google or reading your local bookmarks.'
  ],
  live: [
    '仅访问页栈创建或你授权的文件。确认后才写入测试书签。本机版书签不参与。',
    'アクセスはアプリで作成したファイルと許可したファイルに限ります。確認後にテスト用ブックマークだけを書き込みます。',
    'Only files created by PageLodge or shared with it are accessible. Only sample bookmarks are written, after you confirm.'
  ],
  connect: ['连接 Google', 'Google に接続', 'Connect to Google'],
  cancel: ['取消连接', '接続をキャンセル', 'Cancel connection'],
  retry: ['重新连接', '再接続', 'Reconnect'],
  account: ['账号', 'アカウント', 'Account'],
  sheet: ['目标表格', '対象のシート', 'Spreadsheet'],
  choose: ['请选择一份表格', 'シートを選択してください', 'Choose a spreadsheet'],
  newFile: ['确认后由页栈自动创建，以后也不用手动维护。', '確認後に PageLodge が自動で作成し、その後の管理も行います。', 'PageLodge will create and maintain the spreadsheet for you.'],
  groups: ['同步哪些测试分类', '同期するテスト用カテゴリ', 'Sample categories to sync'],
  work: ['工作', '仕事', 'Work'],
  read: ['阅读', '読書', 'Reading'],
  local: ['本机测试书签', '端末のテスト用ブックマーク', 'Local sample bookmarks'],
  cloud: ['云端书签', 'クラウドのブックマーク', 'Cloud bookmarks'],
  duplicate: ['重复网址', '重複する URL', 'Duplicate URLs'],
  keep: [
    '重复网址沿用云端书签名称，已有顺序不变。',
    'URL が重複する場合はクラウドの名前を使い、既存の並び順を保ちます。',
    'Duplicate URLs keep their cloud names. The existing order stays the same.'
  ],
  total: ['同步后共计', '同期後の合計', 'Total after sync'],
  create: ['创建并同步', '作成して同期', 'Create and sync'],
  sync: ['开始同步', '同期を開始', 'Start sync'],
  merge: ['确认合并', '統合を確定', 'Confirm merge'],
  use: ['使用已有书签', '既存のブックマークを使う', 'Use existing bookmarks'],
  unselected: ['请至少选择一个分类。', 'カテゴリを 1 つ以上選択してください。', 'Choose at least one category.'],
  empty: ['两边都没有书签，请先在本机准备书签。', 'どちらにもブックマークがありません。先にこの端末で追加してください。', 'Both sides are empty. Add bookmarks on this device first.'],
  busy: ['正在处理…', '処理中…', 'Working…'],
  done: ['已核对 {n} 条书签。', 'ブックマークを {n} 件確認しました。', 'Bookmarks verified · {n}'],
  complete: ['同步完成', '同期完了', 'Sync complete'],
  checking: ['正在核对上次同步的书签…', '前回同期したブックマークを確認しています…', 'Checking your synced bookmarks…'],
  checkAgain: ['重新检查', '再確認', 'Check again'],
  unavailable: ['暂时无法核对原表，请检查网络后重试。', '元のシートを確認できません。接続を確認して再試行してください。', 'Could not check the original spreadsheet. Check your connection and try again.'],
  renew: ['需要重新授权。请用上次同步的账号连接。', '前回同期したアカウントで再接続し、アクセスを許可してください。', 'Reconnect with the account used for the last sync to renew access.'],
  view: ['查看测试书签', 'テスト用ブックマークを表示', 'View test bookmarks'],
  library: ['我的书签', 'マイブックマーク', 'My bookmarks'],
  settings: ['设置', '設定', 'Settings'],
  close: ['关闭', '閉じる', 'Close'],
  sample: ['测试书签 · 只读', 'テスト用 · 読み取り専用', 'Test bookmarks · Read only'],
  search: ['搜索书签、网址和分类', '名前・URL・カテゴリを検索', 'Search by name, URL or category'],
  filter: ['筛选书签', 'ブックマークを絞り込む', 'Filter bookmarks'],
  all: ['全部', 'すべて', 'All'],
  noResults: ['没有匹配的书签', '一致するブックマークがありません', 'No matching bookmarks'],
  readOnly: ['只读预览 · 示例网址仅供核对', '読み取り専用 · URL は確認用です', 'Read-only preview · Sample URLs only'],
  back: ['返回同步', '同期画面に戻る', 'Back to sync'],
  finish: ['返回连接页', '接続画面に戻る', 'Back to connection'],
  accountChanged: ['当前账号与上次同步的账号不同。请核对账号。', '前回同期したアカウントと異なります。アカウントを確認してください。', 'This account differs from the last one used for sync. Check your account.'],
  cancelled: ['已取消连接。', '接続をキャンセルしました。', 'Connection cancelled.'],
  safe: ['本机书签不受影响。请重新连接后核对。', '端末のブックマークには影響しません。再接続して確認してください。', 'Your local bookmarks are safe. Reconnect to check again.'],
  authorization: ['未能获得授权。', '認証できませんでした。', 'Authorization failed.'],
  localSafe: ['本机书签不受影响。', '端末のブックマークには影響しません。', 'Your local bookmarks are safe.'],
  A00: ['Chrome 未完成授权。请核对当前测试账号后重试。', 'Chrome で認証できませんでした。テスト用アカウントを確認して再試行してください。', 'Chrome could not complete authorization. Check your test account and try again.'],
  A01: ['请点 Chrome 右上角的头像，用测试账号登录后再连接。', 'Chrome 右上のプロフィールからテスト用アカウントでログインし、再接続してください。', 'Click the Chrome profile icon, sign in with your test account and reconnect.'],
  A02: ['当前 Chrome 已关闭浏览器登录。请在允许登录的 Chrome 中重试。', 'ブラウザへのログインが無効です。ログインできる Chrome で再試行してください。', 'Browser sign-in is disabled. Try a Chrome profile that allows sign-in.'],
  A03: ['Google 未识别此扩展的客户端。请让开发者核对扩展 ID 和客户端配置。', 'Google がクライアントを認識できません。開発者に拡張機能 ID とクライアント設定の確認を依頼してください。', 'Google did not recognize this client. Ask the developer to check the extension ID and client settings.'],
  A04: ['未获访问许可。请核对当前账号是否已加入测试用户。', 'アクセスが許可されていません。テストユーザーに登録したアカウントか確認してください。', 'Access was not granted. Check that this account is on the test user list.'],
  A05: ['无法连接 Google 授权服务。请检查网络后重试。', 'Google の認証サービスに接続できません。ネットワークを確認して再試行してください。', 'Could not reach Google authorization. Check your connection and try again.'],
  A06: ['Chrome 未能打开授权窗口。请在普通窗口中重新连接。', '認証画面を開けません。Chrome の通常のウィンドウで再接続してください。', 'Chrome could not open the authorization window. Reconnect in a regular window.'],
  A07: ['Chrome 未返回有效的授权凭据。请重新连接。', 'Chrome から有効な認証情報を取得できません。再接続してください。', 'Chrome returned no usable credentials. Reconnect to try again.'],
  A08: ['文件权限与页栈的要求不符。请让开发者核对权限设置。', 'ファイルの権限が一致しません。開発者に権限設定の確認を依頼してください。', 'File permissions do not match. Ask the developer to check the requested permissions.'],
  A09: ['未能核对 Google 云端硬盘账号。请重新连接。', 'Google ドライブのアカウントを確認できません。再接続してください。', 'Could not verify the Google Drive account. Please reconnect.'],
  A10: ['Google 未接受本次授权。请重新连接后核对。', 'Google が認証情報を受け付けませんでした。再接続して確認してください。', 'Google rejected the credentials. Reconnect to check again.'],
  A11: ['Chrome 未返回已授权的权限列表。为保护数据，已暂停连接。', 'Chrome から許可済みの権限を取得できないため、接続を一時停止しました。', 'Connection paused because Chrome did not report the granted permissions.'],
  A12: ['请离开无痕模式，用 Chrome 普通窗口重新连接。', 'シークレット モードを終了し、通常のウィンドウで再接続してください。', 'Leave Incognito mode and reconnect in a regular Chrome window.'],
  A13: ['Google 授权请求失败。请确认当前账号已加入测试用户，稍后再试。', 'Google の認証リクエストに失敗しました。テストユーザーの登録を確認し、後でもう一度お試しください。', 'The Google authorization request failed. Check the test user list and try again later.'],
  changed: ['预览后数据有变化。', 'プレビュー後にデータが変更されました。', 'The data changed after the preview.'],
  unsafe: ['无法安全核对表格，同步已暂停。', 'シートの内容を確認できないため、同期を一時停止しました。', 'Sync paused because the spreadsheet could not be verified.'],
  network: ['连接中断。', '接続が切れました。', 'Connection interrupted.'],
  pending: ['上次写入的结果尚未确认。', '前回の書き込み結果をまだ確認できません。', 'The previous write is still unconfirmed.']
};

const byId = id => document.getElementById(id);
const offline = !chrome.runtime.getManifest().oauth2;
const empty = offline && location.search === '?empty';
const language = byId('language');
const query = byId('query');
const text = key => labels[key][language.selectedIndex];
const groups = [...document.querySelectorAll('#groups input')];
const theme = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  document.documentElement.dataset.theme = theme.matches ? 'dark' : 'light';
}
theme.onchange = applyTheme;
applyTheme();

let session, fileId, preview, completed;
let waiting = '', error = '', notice = '', sequence = 0;

function render() {
  const viewing = !byId('library').hidden;
  document.body.classList.toggle('bookmarks-only', viewing);
  document.documentElement.lang = language.value;
  byId('book-title').textContent = text(viewing ? 'library' : 'title');
  byId('edition').hidden = viewing;
  byId('edition').textContent = text('edition');
  byId('tools').hidden = byId('search').hidden = !viewing;
  byId('settings').title = text('settings');
  byId('settings').setAttribute('aria-label', text('settings'));
  query.placeholder = text('search');
  query.setAttribute('aria-label', text('filter'));
  document.title = 'PageLodge · ' + byId('book-title').textContent + ' · ' + text('edition');
  language.setAttribute('aria-label', text('language'));
  for (const element of document.querySelectorAll('[data-ui]')) element.textContent = text(element.dataset.ui);
  byId('connection').hidden = viewing;
  if (viewing) byId('verified').textContent = text('done').replace('{n}', completed?.total ?? preview.counts.cloud);
  byId('mode').textContent = text(completed ? 'complete' : offline ? 'offline' : 'online');
  byId('explanation').hidden = !!completed;
  byId('explanation').textContent = text(offline ? 'demo' : 'live');
  byId('account').textContent = completed?.account ?? session?.account ?? '';
  byId('account').parentElement.hidden = !!error || !byId('account').textContent;
  byId('sheet').textContent = text(session?.files.length > 1 ? 'choose' : 'sheet');
  if (session?.files.length === 0) byId('files').textContent = text('newFile');
  byId('review').hidden = !session || !!error;
  byId('groups').hidden = empty || fileId === undefined;
  byId('counts').hidden = !preview;
  byId('keep').hidden = !preview?.counts.duplicate;
  if (preview) {
    for (const key of ['local', 'cloud', 'duplicate', 'total']) byId(key).textContent = preview.counts[key];
    // 只有两边都有内容才需要解释合并数量。
    for (const key of ['local', 'cloud', 'duplicate']) {
      byId(key).parentElement.hidden = !preview.counts.local || !preview.counts.cloud;
    }
  }
  const locked = !!waiting && waiting !== 'preview';
  for (const area of document.querySelectorAll('fieldset')) area.disabled = locked;
  byId('cancel').hidden = !session;
  byId('cancel').disabled = locked;
  byId('finish').hidden = !completed;
  byId('view').hidden = !!error || !(completed ?? preview)?.syncedGroups?.length;
  byId('view').disabled = !!waiting;
  byId('view').classList.toggle('primary', !!completed);
  byId('connect').hidden = (!!session && !error) || !!completed || waiting === 'restore';
  byId('connect').disabled = locked;
  byId('connect').textContent = text(error === 'unavailable' ? 'checkAgain' : error ? 'retry' : 'connect');
  const confirm = byId('confirm');
  confirm.hidden = !session || !!error || fileId === undefined;
  confirm.disabled = !preview || !!waiting || !!notice;
  confirm.textContent = text(empty ? 'use' : fileId === null ? 'create' : preview?.counts.cloud ? 'merge' : 'sync');
  const status = byId('status');
  status.className = error ? 'error' : '';
  if (error.startsWith('A') || error === 'unavailable' || error === 'renew') {
    status.textContent = (error.startsWith('A') ? error + ' · ' : '') + text(error) + ' ' + text('localSafe');
    return;
  }
  status.textContent = error ? text(error) + ' ' + text('safe') : waiting ? text(waiting === 'restore' ? 'checking' : 'busy') :
    completed ? text('done').replace('{n}', completed.total) : notice ? text(notice) : '';
}

// 在已核对的书签中筛选，不发请求，不保存搜索内容、点击记录或分类选择。
function filterBookmarks() {
  const term = query.value.trim().toLocaleLowerCase();
  const selected = byId('filters').querySelector('.active').value;
  const sections = byId('bookmarks').children;
  let visible = 0;
  (completed ?? preview).syncedGroups.forEach((group, index) => {
    const section = sections[index];
    const tiles = section.querySelector('.tiles');
    group.items.forEach((item, i) => {
      tiles.children[i].hidden = ![item.title, item.url, group.name].join(' ').toLocaleLowerCase().includes(term);
    });
    section.hidden = (selected !== '' && selected !== String(index)) || (!!term && !tiles.querySelector('.tile:not([hidden])'));
    if (!section.hidden) visible++;
    const heading = section.querySelector('.title');
    tiles.hidden = !term && heading.dataset.folded === 'true';
    heading.setAttribute('aria-expanded', String(!tiles.hidden));
  });
  byId('no-results').hidden = !!visible;
}

// 显示测试网址的详情，不创建外链或加载站点图标。
function viewBookmarks() {
  const source = (completed ?? preview).syncedGroups;
  const list = byId('bookmarks');
  const filters = byId('filters');
  for (const group of [null, ...source]) {
    const button = document.createElement('button');
    button.className = group ? 'filter' : 'filter active';
    button.value = group ? String(list.childElementCount) : '';
    button.setAttribute('aria-pressed', String(!group));
    if (group) button.textContent = button.title = group.name;
    else button.dataset.ui = 'all';
    button.onclick = () => {
      for (const tab of filters.children) {
        tab.classList.toggle('active', tab === button);
        tab.setAttribute('aria-pressed', String(tab === button));
      }
      filterBookmarks();
    };
    filters.append(button);
    if (!group) continue;
    const section = byId('category').content.firstElementChild.cloneNode(true);
    const heading = section.querySelector('.title');
    heading.title = group.name;
    heading.querySelector('h2').textContent = group.name;
    const tiles = section.querySelector('.tiles');
    heading.onclick = () => {
      tiles.hidden = !tiles.hidden;
      heading.dataset.folded = String(tiles.hidden);
      heading.setAttribute('aria-expanded', String(!tiles.hidden));
    };
    for (const item of group.items) {
      const tile = byId('bookmark').content.firstElementChild.cloneNode(true);
      tile.title = item.title + ' · ' + item.url;
      tile.querySelector('.initial').textContent = Array.from(item.title)[0].toUpperCase();
      tile.querySelector('strong').textContent = item.title;
      tile.onclick = () => {
        byId('detail-title').textContent = item.title;
        byId('detail-url').textContent = item.url;
        byId('detail').showModal();
      };
      tiles.append(tile);
    }
    list.append(section);
  }
  byId('language-setting').append(byId('language-picker'));
  byId('library').hidden = false;
  render();
  window.scrollTo(0, 0);
}

// 多份同名表格用标识尾部区分。文件名与账号按原文显示，切换语言不重发请求。
function showFiles(files) {
  const list = byId('files');
  list.replaceChildren();
  if (files.length === 1) list.textContent = files[0].name;
  if (files.length < 2) return;
  for (const file of files) {
    const label = document.createElement('label');
    label.className = 'sync-group';
    const title = document.createElement('bdi');
    title.textContent = file.name;
    const suffix = document.createElement('small');
    suffix.textContent = ' · ' + file.id.slice(-8);
    title.append(suffix);
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'file';
    radio.onchange = () => {
      fileId = file.id;
      updatePreview();
    };
    label.append(title, radio);
    list.append(label);
  }
}

async function request(message) {
  const current = ++sequence;
  waiting = message.action;
  error = notice = '';
  render();
  let reply;
  try {
    reply = await chrome.runtime.sendMessage(message);
  } catch {
    // 后台可能在校验期间重启。只显示通用提示，不回显异常详情。
  }
  if (current !== sequence) return;
  waiting = '';
  if (!reply || reply.error) {
    error = ['authorization', 'accountChanged', 'changed', 'unsafe', 'pending'].includes(reply?.error) ? reply.error : 'network';
    if (error === 'authorization' && typeof reply.reason === 'string' &&
        /^A\d{2}$/.test(reply.reason) && Object.hasOwn(labels, reply.reason)) error = reply.reason;
    if (message.action === 'restore') {
      if (error === 'network' || error === 'A05') error = 'unavailable';
      if (['A04', 'A07', 'A10'].includes(error)) error = 'renew';
    }
    preview = undefined;
    render();
    byId('connect').focus();
    return;
  }
  return reply;
}

async function updatePreview() {
  // 改选或全不选时立即作废旧预览，迟到的统计不能恢复确认按钮。
  preview = undefined;
  const included = empty ? [] : groups.filter(item => item.checked).map(item => item.value);
  if (!empty && !included.length) {
    sequence++;
    waiting = '';
    notice = 'unselected';
    render();
    return;
  }
  const result = await request({ action: 'preview', fileId, included });
  if (!result) return;
  if (!result.ticket || !result.counts) error = 'unsafe';
  else {
    preview = result;
    if (empty && !result.counts.cloud) notice = 'empty';
  }
  render();
}

byId('connect').onclick = async () => {
  if (error === 'unavailable') return start();
  session = fileId = preview = undefined;
  showFiles([]);
  const result = await request({ action: 'connect', ...(empty ? { empty: true } : {}) });
  if (!result) return;
  session = result;
  fileId = result.files.length > 1 ? undefined : result.files[0]?.id ?? null;
  showFiles(result.files);
  render();
  byId('cancel').focus();
  if (fileId !== undefined) updatePreview();
};
function reset(message) {
  session = preview = fileId = completed = undefined;
  showFiles([]);
  for (const group of groups) group.checked = true;
  notice = message;
  render();
  byId('connect').focus();
}
byId('finish').onclick = () => reset('');
byId('cancel').onclick = async () => {
  if (await request({ action: 'cancel' })) reset('cancelled');
};
byId('confirm').onclick = async () => {
  const result = await request({ action: 'confirm', ticket: preview.ticket });
  if (!result) return;
  completed = result;
  session = preview = fileId = undefined;
  showFiles([]);
  render();
  byId('view').focus();
};
byId('view').onclick = viewBookmarks;
byId('back').onclick = () => {
  byId('library').hidden = true;
  byId('bookmarks').replaceChildren();
  byId('filters').replaceChildren();
  byId('no-results').hidden = true;
  query.value = '';
  byId('tools').before(byId('language-picker'));
  render();
  byId('view').focus();
};
byId('settings').onclick = () => byId('preferences').showModal();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('button').onclick = () => dialog.close();
}
byId('detail').onclose = () => {
  byId('detail-title').textContent = byId('detail-url').textContent = '';
};
query.oninput = filterBookmarks;
document.addEventListener('keydown', event => {
  if (byId('library').hidden || document.querySelector('dialog[open]') ||
      event.isComposing || event.altKey || event.metaKey) return;
  const find = event.ctrlKey && !event.shiftKey && (event.key.toLowerCase() === 'f' || event.code === 'KeyF');
  if (find || (!event.ctrlKey && event.key === '/' && document.activeElement !== query)) {
    event.preventDefault();
    query.focus();
    query.select();
  } else if (event.key === 'Escape' && document.activeElement === query) {
    query.value = '';
    query.blur();
    filterBookmarks();
  }
});
byId('groups').onchange = updatePreview;
language.onchange = render;

async function start() {
  // 离线模拟的新电脑没有旧绑定。其余页面只尝试恢复已经完成过同步的原账号和表格。
  const result = empty ? {} : await request({ action: 'restore' });
  if (result?.syncedGroups?.length) {
    completed = result;
    viewBookmarks();
  } else render();
}
start();
