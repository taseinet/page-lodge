import { loadIcons } from './favicons.js';
import { openLibrary, StaleRevision } from './storage.js';
import * as service from './sync-service.js';
const { binding, copy, offline, planSync } = service;
import {
  addGroup, append, byUrl, deleteBook, emptyTrash, entries, group, groups, hasBook, importItems,
  moveCandidates, moveEntry, moveGroup, owner, participates, removeGroup, restoreBook, web
} from './bookmarks.js';

const i18n=window.PageLodgeI18n;
const {t}=i18n;
const $ = selector => document.querySelector(selector);
const area = $('#workspace'), dialog = $('#dialog'), menu = $('#menu'), query = $('#query');
const collecting = document.documentElement.classList.contains('collecting');
if (collecting) document.title = t('收藏到页栈');
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
const paths = {
  spark:'M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9zM19 2v6m-3-3h6m-2 12v4m-2-2h4',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0zM16 16l5 5',
  cloud:'M7 18H6a4.5 4.5 0 0 1-.5-9A7 7 0 0 1 19 10.5a4 4 0 0 1-1 7.5h-1M9 17l2 2 4-5',
  computer:'M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2zM1 19h22',
  settings:'M9.6 2h4.8l.7 2.5 2.1 1.2 2.5-.6 2.3 4-1.8 1.9v2l1.8 1.9-2.3 4-2.5-.6-2.1 1.2-.7 2.5H9.6l-.7-2.5-2.1-1.2-2.5.6-2.3-4L3.8 13v-2L2 9.1l2.3-4 2.5.6 2.1-1.2zM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0',
  plus:'M5 12h14M12 5v14',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3M12 15h6M15 12v6',
  import:'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  x:'M6 6l12 12M6 18 18 6',
  dots:'M5 12h.1M12 12h.1M19 12h.1',
  down:'M6 9l6 6 6-6', right:'M9 6l6 6-6 6', up:'M6 15l6-6 6 6',
  folder:'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  edit:'m5 15 12-12 4 4-12 12-6 2zM14 6l4 4',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  file:'M14 2H5v20h14V7zM14 2v6h5M8 13h8M8 17h5'
};
function icon(name){
  return `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}" ${name==='dots'?'style="stroke-width:3.2"':''}/></svg>`;
}
const button = (act, glyph, label, id='', cls='icon') =>
  `<button type="button" data-do="${act}" data-id="${esc(id)}" class="${cls}" title="${esc(label)}" aria-label="${esc(label)}">${glyph?icon(glyph):''}${cls.split(' ').includes('icon')?'':`<span>${esc(label)}</span>`}</button>`;

const displayGroups = () => groups(db);
const bookOf = entry => db.books[entry.bookId];
const groupsFor = id => displayGroups().filter(g => hasBook(g, id));
const entryById = id => owner(db, id)?.items.find(e => e.id === id);
const collapsed = new Set();
const channel = new BroadcastChannel('pagelodge-local');
let library, db, drag, toastTimer, expiryTimer;
let filter = '', term = '', saving = false, refreshNeeded = false;
let welcome = false, flushing = false, syncFailed = false, reviewExpired = false;

function toast(text) {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

function unavailable() {
  db = null;
  if (collecting && !dialog.open) {
    modal(t('收藏到页栈'), '<p role="alert">' + t('无法读取本机书签，请重新加载页面。') + '</p>');
    return;
  }
  clearTimeout(expiryTimer);
  document.querySelectorAll('.deletion').forEach(el => el.remove());
  menu.hidden = true;
  $('#tools').replaceChildren();
  query.disabled = true;
  area.innerHTML = `<div class="board" role="alert">${t('无法读取本机书签，请重新加载页面。')}
    ${button('reload', '', t('重新加载'), '', 'action')}</div>`;
  if (dialog.open) invalid(t('无法读取本机书签，请重新加载页面。'));
}

// 回收站没有待填写的表单，可跟随另一个标签页的删除、恢复及每日清理更新。
const inTrash = () => dialog.open && dialog.querySelector('.trash-list, .trash-empty');
const refreshBlocked = () => saving || drag || (dialog.open && !inTrash()) || !menu.hidden;

// 只广播已落盘的版本号，正在填写的表单、操作菜单和拖拽目标不被刷新覆盖。
async function refresh() {
  if (!refreshNeeded || !library || refreshBlocked()) return;
  refreshNeeded = false;
  try {
    const latest = await library.read();
    if (db && latest.revision <= db.revision) {
      if (latest.revision === db.revision && db[binding]?.pending && !latest[binding]?.pending) {
        db[binding] = latest[binding];
        syncFailed = false;
        renderTools();
      }
      reviewConflicts(true);
      return;
    }
    if (refreshBlocked()) {
      refreshNeeded = true;
      return;
    }
    const initial = !db;
    if (db && latest[binding] && (!db[binding] || !offline)) remapSelection(db, latest);
    db = latest;
    if (!db[binding]?.active) syncFailed = false;
    render();
    flushChanges(initial || syncFailed);
    if (inTrash()) cards.showTrash(modal, db, t('待整理'));
  } catch {
    unavailable();
  }
}

function requestRefresh() {
  if (collecting) return;
  refreshNeeded = true;
  refresh();
}

channel.onmessage = requestRefresh;
window.addEventListener('pageshow', event => { if (event.persisted) requestRefresh(); });
dialog.addEventListener('close', collecting ? () => window.close() : requestRefresh);
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });

class InputError extends Error {}

async function save(edit, message, { latest = false, reveal, keepOpen = false, preview, noteChoices } = {}) {
  if (saving || !db) return false;
  saving = true;
  dialog.inert = true;
  try {
    if (preview === undefined) {
      db = await library.write(latest ? null : db.revision, edit);
    } else {
      const previous = db;
      db = await library.preview.confirm(db.revision, edit, preview, noteChoices);
      if (!previous.simulation) remapSelection(previous, db);
    }
    // 保存本机偏好不能证明原表正常。恢复同步要以核对结果为准。
    if (preview !== undefined || !db[binding]?.active) syncFailed = false;
  } catch (error) {
    if (error instanceof StaleRevision) refreshNeeded = true;
    const hint = preview !== undefined && error.code ? syncError(error) : error instanceof InputError ? error.message : error instanceof StaleRevision
      ? t('其他标签页已更新书签，本次修改未保存。请核对后重试。')
      : preview !== undefined ? t('未能确认同步，请关闭后重新核对。本机书签仍可使用。')
      : t('保存失败，未写入本次修改。请重试。');
    if (dialog.open) invalid(hint);
    else toast(hint);
    return false;
  } finally {
    saving = false;
    dialog.inert = false;
    refresh();
  }
  if (collecting) {
    channel.postMessage(db.revision);
    flushChanges();
    if (!keepOpen) dialog.close();
    return true;
  }
  if (!keepOpen && dialog.open) dialog.close();
  if (reveal !== undefined) {
    clearSearch();
    if (filter) filter = reveal;
    if (reveal) collapsed.delete(reveal);
    else collapsed.clear();
  }
  render();
  channel.postMessage(db.revision);
  if (message && !(preview !== undefined && pendingReview())) toast(message);
  flushChanges(syncFailed);
  return true;
}

const domain = url=>new URL(url).hostname.replace(/^www\./,'');
const cards = window.createBookmarkView({
  menu, bookmarkMenuItems: () => !saving && [
    ['book','edit',t('编辑书签')], ['copyBook','copy',t('添加副本')],
    ['deleteBook','trash',t('删除书签')]
  ],
  key: 'pagelodge.local', area, books: () => db.books, searching: () => !!term,
  groupsFor, displayGroups, selectedGroup: () => filter, web, esc, button, icon, toast, loadIcons, willSyncNote
});
const { tile, showMenu } = cards;
filter = cards.lastFilter();
function remapSelection(before, after) {
  const name = group(before, filter)?.name;
  if (name) filter = cards.selectFilter(after.groups.find(g => g.name === name)?.id || '');
  cards.remapCounts(before.books, after.books);
}
const bookActions = ()=>`<div class="sub-actions">
  ${button('category','folder',t('新建分类'),'','action')}
  ${button('book','plus',t('添加书签'),'','action primary')}</div>`;
function bookList(){
  const groups=displayGroups();
  const match=cards.matchBookmarks(term);
  const showing=groups.filter(g=>!filter||g.id===filter).map(g=>({
    ...g,items:entries(db,g).filter(entry=>match(entry,g.name))
  })).filter(g=>g.items.length||!term);
  const groupBlocks=showing.map(g=>{
    const folded=!term&&collapsed.has(g.id);
    return `<section class="chunk" data-group="${g.id}">
      <div class="head">
        <button class="title" data-do="fold" data-id="${g.id}" aria-expanded="${!folded}" draggable="${!term&&!filter}" title="${esc(g.name)} · ${t('拖动标题调整分类顺序')}">
          <h2>${esc(g.name)}</h2>${icon('folder')}<span class="fold" style="${folded?'opacity:1;transform:rotate(-90deg)':''}">${icon('down')}</span>
        </button>
        <div class="sub-actions"><div class="minor">
          ${button('quickAdd','plus',t('添加到此分类'),g.id)}
          ${button('catMenu','dots',t('管理分类'),g.id)}</div></div>
      </div>
      <div class="tiles" ${folded?'hidden':''}>${g.items.map(tile).join('')||button('quickAdd','',t('添加第一条书签'),g.id,'empty')}</div>
    </section>`;
  }).join('');
  const empty = groups.length || term ? t('没有匹配的书签') :
    `<strong>${t('还没有书签')}</strong><br>${t('添加第一条书签，或从设置中导入 Chrome 书签。')}`;
  return `<div class="board">
    <div class="book-tools"><div class="filters">
    ${[{name:t('全部'),id:''},...groups].map(g=>button('filter','',g.name,g.id,'filter'+(g.id===filter?' active':''))).join('')}
    </div>${bookActions()}</div>
    ${groupBlocks || `<div class="empty">${empty}</div>`}
    </div>`;
}

function renderTools() {
  const link = db[binding];
  const connected = link?.active;
  const label = !connected ? '本地模式' : syncFailed || (link.issue && link.issue !== 'network') ? copy.paused :
    link.pending || link.issue ? copy.pending : !offline && !navigator.onLine ? '离线' : copy.synced;
  $('#tools').innerHTML = button('syncOptions', connected ? 'cloud' : 'computer', t(label), '', 'link-button') +
    '<span class="rule"></span>' + button('settings', 'settings', t('设置'));
}

// 重开时让书签先显示。手动切换立即响应，异步加载完成后沿用最新选择。
let landscapeMode, showMotion;
async function loadMotion() {
  if (landscapeMode === 'still' || showMotion) return;
  if (document.hidden) {
    document.addEventListener('visibilitychange', loadMotion, { once: true });
    return;
  }
  try {
    ({ showMotion } = await import('./lake-motion.js'));
    showMotion(landscapeMode);
  } catch { /* 动效资源不可用时保留静态原画。 */ }
}

function renderLandscape() {
  const mode = db.landscape ? i18n.motion : 'still';
  $('.scenery').hidden = !db.landscape;
  if (mode === landscapeMode) return;
  const first = landscapeMode === undefined;
  landscapeMode = mode;
  if (showMotion) showMotion(mode);
  else if (first && mode !== 'still') setTimeout(() => requestIdleCallback(loadMotion), 1800);
  else if (mode !== 'still') loadMotion();
}

i18n.onMotionChange(mode => {
  if (db) renderLandscape();
  const choice = dialog.querySelector(`[name=motion][value="${mode}"]`);
  if (choice) choice.checked = true;
});

function render() {
  if (!db) return;
  if (filter && !group(db, filter)) filter = '';
  document.title = (i18n.locale === 'zh-CN' ? '页栈' : 'PageLodge') + ' · ' + t('书签');
  $('.brand').setAttribute('aria-label', t('返回书签'));
  $('.scene').setAttribute('aria-label', t('筛选书签'));
  $('#book-title').textContent = t('我的书签');
  renderTools();
  document.body.classList.toggle('compact', db.compact);
  renderLandscape();
  query.placeholder = t('搜索书签、网址和分类');
  query.setAttribute('aria-label', query.placeholder);
  query.setAttribute('aria-description', t('可按名称、网址、分类或完整备注搜索'));
  area.innerHTML = (welcome && !db[binding] ? welcomePanel() : '') + bookList();
  cards.rendered();
  showDeletions();
  reviewConflicts(true);
}

function modal(title,body,onSubmit,submitLabel=t('保存'),cancelLabel=''){
  dialog.innerHTML=`<form>
    <div class="head"><h2 id="dialog-title">${esc(title)}</h2>${cancelLabel?'':button('close','x',t('关闭'))}</div>
    ${body}<div class="error" role="alert" hidden></div>
    ${onSubmit?`<div class="dialog-actions">${button('close','',cancelLabel||t('取消'),'','action')}<button type="submit" class="action primary">${esc(submitLabel)}</button></div>`:''}
  </form>`;
  const form=dialog.querySelector('form');
  form.onsubmit=e=>{
    e.preventDefault();
    if (!saving && onSubmit) onSubmit(new FormData(form));
  };
  if(!dialog.open)dialog.showModal();
  form.querySelector('[autofocus]')?.focus();
  return form;
}
function invalid(text){
  const el=dialog.querySelector('.error');
  el.textContent=text;el.hidden=false;
  return false;
}
const field=(label,name,value='',placeholder='',focus=false)=>`<label class="field">${label}
  <input name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${focus?'autofocus':''}></label>`;
function categories(label,selected,options=displayGroups()){
  return `<label class="field">${label}<select name="group">${options.map(g=>
    `<option value="${g.id}" ${g.id===selected?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`;
}
function clearSearch(){query.value='';term=''}

function willSyncNote(book, target) {
  return !!(book.note && db[binding]?.active && target && participates(db, target) &&
    !groupsFor(book.id).some(g => participates(db, g)));
}

function addCopy(id){
  const item = bookOf(entryById(id));
  const targets = displayGroups().filter(g => !hasBook(g, item.id));
  if(!targets.length)return toast(t('所有分类都已有这个网址'));
  const form=modal(t('添加副本'),`<p>${esc(item.title)}</p><p class="notice">${t('各分类共用名称、网址、备注和图标，排列顺序各自独立。仅列出还没有这个网址的分类。')}</p>`+
    categories(t('目标分类'),null,targets),data=>{
      const dest = targets.find(g => g.id === data.get('group'));
      if (!dest) return invalid(t('请选择尚无这个网址的其他分类。'));
      save(next => append(next, group(next, dest.id), item.title, item.url),
        t('已添加副本到「{0}」', dest.name), { reveal: dest.id });
    },t('添加副本'));
  cards.watchCopy(form, item);
}
const categoryNames=groups=>groups.map(g=>i18n.locale==='en'?'“'+g.name+'”':'「'+g.name+'」').join(t('、'));
function editBook(id,category,pageUrl=''){
  const source = id && owner(db, id), entry = id && entryById(id);
  const item=entry&&bookOf(entry);
  const linked=item?groupsFor(item.id):[];
  const mixed = db[binding]?.active && linked.some(g => participates(db, g)) && linked.some(g => !participates(db, g));
  const destination = db.groups.length ? categories(t('所属分类'), source?.id || category || filter)
    : field(t('分类名称'), 'firstGroup', '', t('例如 资料查阅'));
  const form=modal(collecting?t('收藏到页栈'):item?t('编辑书签'):t('添加书签'),
    (linked.length>1?`<p class="notice">${t('{0}共用名称、网址和备注。',esc(categoryNames(linked)))}${mixed?t('此书签也在已勾选的分类中。从任一入口修改名称、网址或备注都会同步。'):''}${t('更换分类只移动当前入口。')}</p>`:'')+
    field(t('网址'),'url',item?.url ?? pageUrl,t('例如 example.com'),!collecting)+
    field(t('名称'),'title',item?.title,t('留空时使用网站域名'),collecting)+
    destination, data => {
      const url=web(data.get('url'));
      if(!url)return invalid(t('请填写有效的网页地址，支持 HTTP 和 HTTPS。'));
      const destId = data.get('group');
      const first = data.get('firstGroup')?.trim();
      if (!destId && !first) return invalid(t('请先输入分类名称。'));
      const existing = byUrl(db).get(url);
      if(item&&existing&&existing!==item){
        const used=groupsFor(existing.id);
        const names=categoryNames(used);
        const hint=used.length<db.groups.length?t('如需在其他分类中使用，请从「{0}」添加副本。',existing.title):t('请检查输入的网址。');
        form.elements.url.focus();
        return invalid(t('该网址已存在于{0}。',names)+hint);
      }
      const title = data.get('title').trim() || domain(url);
      const note = data.get('note');
      const message = item ? t('书签已更新') : existing ? t('已添加副本，沿用原书签名称') : t('书签已添加');
      save(next => {
        let dest = group(next, destId);
        if (first) dest = next.groups.find(g => g.name === first) || addGroup(next, first);
        if (!dest) throw new StaleRevision();
        const previous = item || byUrl(next).get(url);
        // 保存原书签后的后台回执也会推进版本。只在查重内容、目标和共享范围未变时追加入口。
        if (!item && next.revision !== db.revision) {
          if (previous?.id !== existing?.id || previous?.title !== existing?.title || previous?.note !== existing?.note ||
              (!first && dest.name !== group(db, destId)?.name) ||
              next[binding]?.active !== db[binding]?.active ||
              next[binding]?.fileId !== db[binding]?.fileId ||
              JSON.stringify(next.includedGroups) !== JSON.stringify(db.includedGroups)) throw new StaleRevision();
          if (previous) {
            const locations = data => data.groups.filter(g => hasBook(g, previous.id)).map(g => g.id);
            if (JSON.stringify(locations(next)) !== JSON.stringify(locations(db))) throw new StaleRevision();
          }
        }
        if (previous && source?.id !== dest.id && hasBook(dest, previous.id)) {
          throw new InputError(t('这个分类已包含该书签，请选择其他分类。'));
        }
        if (item) {
          const book = next.books[item.id];
          Object.assign(book, { title, url });
          if (note !== (book.note ?? '')) book.note = note;
          if (source.id !== dest.id) moveEntry(next, id, dest.id);
        } else {
          const book = append(next, dest, title, url);
          if (!previous && note) book.note = note;
        }
      }, message, { latest: !item, reveal: destId });
    });
  cards.setupBookmarkForm(form, item, byUrl(db), categoryNames, domain, async (book, title, note) => {
    const ok = await save(next => {
      const original = next.books[book.id];
      original.title = title;
      if (note !== (original.note ?? '')) original.note = note;
    }, t('书签已更新'), { keepOpen: true });
    return ok && db.books[book.id];
  });
  if (collecting && form.elements.title.readOnly) form.elements.group.focus();
}
function editCategory(id){
  const g = group(db, id);
  modal(g?t('重命名分类'):t('新建分类'),field(t('分类名称'),'title',g?.name,t('例如 资料查阅'),true),data=>{
    const name=data.get('title').trim();
    if(!name)return invalid(t('请填写分类名称。'));
    save(next => {
      if (next.groups.some(other => other.id !== id && other.name === name)) {
        throw new InputError(t('已有同名分类，请换一个名称。'));
      }
      if (g) group(next, id).name = name;
      else addGroup(next, name);
    }, g ? t('分类名称已更新') : t('已新建分类'), { latest: !g, reveal: g ? g.id : '' });
  });
}

function removeCategory(id){
  const g=group(db, id);
  const targets=displayGroups().filter(other=>other!==g);
  if(g.items.length && !targets.length)return toast(t('请先新建一个分类，再移除最后一个分类'));
  const count=g.items.length;
  const form=modal(t('删除分类'),`<p>${t('确定删除「{0}」吗？',esc(g.name))}</p>`+
    (count?categories(t('将其中的 {0} 条书签移到',count),null,targets)+'<p class="notice" role="status"></p>':''),data=>{
      const target=targets.find(g => g.id === data.get('group'));
      if(count&&!target)return invalid(t('请选择其他分类来接收书签。'));
      save(next => removeGroup(next, id, target?.id), t('分类已删除'), { reveal: '' });
    },t('确认删除分类'));
  if(!count)return;
  const select=form.elements.group;
  const sync = cards.syncHint(form, true);
  function preview(){
    const target = group(db, select.value);
    const moving = moveCandidates(g, target);
    sync.hidden = !moving.some(entry => willSyncNote(bookOf(entry), target));
    const added=moving.length;
    const merged=count-added;
    form.querySelector('.notice').textContent=[
      merged&&t('{0} 条重复书签将自动合并，保留目标分类中的原位置。',merged),
      added&&t('{0} 条书签将按原顺序追加到末尾。',added)
    ].filter(Boolean).join('');
  }
  select.onchange=preview;
  preview();
}

function importBooks() {
  window.openBookmarkImport({ modal, db, esc, icon, willSyncNote, commit(items, notes, message) {
    save(next => importItems(next, items, notes), message, { reveal: '' });
  } });
}

const settingRow=(act,glyph,label,id='')=>`<button class="setting" type="button" data-do="${act}" data-id="${id}"><span class="row">${icon(glyph)}${label}</span>${icon('right')}</button>`;
function settings(){
  const toggle=(name,label,checked)=>`<label class="setting">${label}<input type="checkbox" name="${name}" ${checked?'checked':''}></label>`;
  const languages=Object.entries(i18n.languageNames).map(([value,label])=>
    `<option lang="${value}" value="${value}" ${i18n.locale===value?'selected':''}>${label}</option>`).join('');
  const choices=(name,modes)=>modes.map(([value,label])=>
    `<label><input type="radio" name="${name}" value="${value}" ${i18n[name]===value?'checked':''}><span>${t(label)}</span></label>`).join('');
  const appearance=choices('theme',[['light','浅色'],['dark','深色'],['system','跟随系统']]);
  const motion=choices('motion',[['still','静态原画'],['lake','飞燕与水纹'],['row','加上摇橹']]);
  const form=modal(t('设置'),
    `<label class="setting language">${t('界面语言')}<select name="language">${languages}</select></label>
     <fieldset class="appearance"><legend>${t('外观')}</legend><div>${appearance}</div></fieldset>`+
    toggle('landscape',t('显示江南水乡插画'),db.landscape)+
    `<fieldset class="appearance motion" aria-label="${t('插画动效')}" ${db.landscape?'':'hidden'}><div>${motion}</div></fieldset>`+
    toggle('compact',t('紧凑书签'),db.compact)+
    settingRow('syncOptions','cloud',t('同步'))+settingRow('import','import',t('导入 Chrome 书签'))+
    settingRow('export','file',t('导出书签 HTML'))+
    settingRow('trash','trash',t('回收站')));
  form.onchange = async ({ target }) => {
    if (target.name === 'landscape' || target.name === 'compact') {
      const { name, checked } = target;
      const ok = await save(next => { next[name] = checked; }, '', { latest: true, keepOpen: true });
      if (!ok) target.checked = !checked;
      else if (name === 'landscape') form.querySelector('.motion').hidden = !checked;
      return;
    }
    const saved=i18n.setPreference(target.name,target.value);
    if(target.name==='motion')renderLandscape();
    if(target.name==='language'){
      if(saved && !offline) updateMenuLanguage();
      render();
      settings();
      dialog.querySelector('[name=language]').focus();
    }
    if(!saved)invalid(t('仅本次页面有效，无法保存偏好'));
  };
}
function syncGroupList(){
  const groups=displayGroups().map(g=>`<label class="sync-group">
    <input type="checkbox" name="included" value="${esc(g.id)}" ${participates(db,g)?'checked':''}>
    <span class="ellipsis" title="${esc(g.name)}">${esc(g.name)}</span><span class="muted">${t('{0} 条',g.items.length)}</span>
  </label>`).join('');
  return `
    <div class="sync-heading"><strong id="sync-group-title">${t('同步分类')}</strong><span class="muted" role="status"></span></div>
    <div class="sync-groups" role="group" aria-labelledby="sync-group-title">${groups}</div>`;
}
function selectedGroups(form){
  const ids=new Set(new FormData(form).getAll('included'));
  form.querySelector('.sync-heading [role=status]').textContent=t('已选 {0} / {1}',ids.size,db.groups.length);
  return ids;
}
// 首次选择和同步设置都留在当前书签页。提示只展示一次，忽略它也能继续使用本机库。
function welcomePanel() {
  return `<section id="sync-welcome" aria-labelledby="welcome-title">
    <div><strong id="welcome-title">${t('要在其他电脑上使用这些书签吗？')}</strong>
    <p class="muted">${t('默认只保存在本机，以后也能在设置中开启同步。')}</p>
    <p class="muted">${t(copy.notice)}</p></div>
    <div class="sub-actions">${button('localOnly', '', t('仅在本机使用'), '', 'action')}
      ${button('connectGoogle', 'cloud', t('连接 Google'), '', 'action primary')}</div>
  </section>`;
}

function dismissWelcome() {
  welcome = false;
  $('#sync-welcome')?.remove();
}

function syncError(error) {
  const reason = /^A\d{2}$/.test(error.reason) ? error.reason : '';
  const authorization = {
    A03: '页栈的 Google 授权配置有误，请联系开发者。',
    A04: 'Google 授权已取消或被拒绝。书签仍可在本机使用。',
    A05: '无法连接 Google 授权页，请检查网络后重试。',
    A06: '浏览器无法打开 Google 授权窗口，请重试。',
    A08: '请重新授权，允许页栈访问同步表格。',
    A10: 'Google 授权已失效，请重新授权。本机修改已保留。',
    A14: '无法验证 Google 授权结果，请重试。',
    A15: '此浏览器不支持 Google 网页授权。书签仍可在本机使用。'
  };
  const messages = {
    upgrade: '请更新页栈后再同步。此版本无法读取新的数据格式，本机修改已保留。',
    accountChanged: '请选择原来用于同步的 Google 账号。本机修改已保留。',
    authorization: authorization[reason] ?? 'Google 授权未完成，请重试。',
    network: '连接中断，请检查网络后重试。',
    conflict: '两边的修改有冲突，已暂停同步。本机和云端的数据均已保留。',
    missingBase: '旧版未保留这个分类上次同步的内容，无法自动比较。已保留两边的书签，请先取消勾选该分类。',
    multiple: '找到多个页栈同步表，已停止写入。请核对 Google 云端硬盘中的文件。',
    folder: '无法确认 Google 云端硬盘中的「PageLodge/Bookmarks」文件夹。请检查目录是否重复、已共享或不可写。',
    pending: '上次建表的结果尚未确认。请稍后重试，页栈不会重复建表。',
    changed: '书签或表格已变动，请重新连接并核对。'
  };
  return t(messages[error.code] ?? copy.unsafe) + (reason ? ' (' + reason + ')' : '');
}

async function flushChanges(verify = false, manual = false) {
  if (!offline) {
    if (!db?.google?.active || (!verify && !db.google.pending)) return;
    try {
      await library.preview.flush(manual);
      requestRefresh();
    } catch {
      toast(t(copy.unsafe));
    }
    return;
  }
  if (!db?.[binding]?.active || (!db[binding].pending && !verify) || !navigator.onLine || flushing) return;
  flushing = true;
  const revision = db.revision;
  try {
    const updated = await library.preview.flush();
    if (updated) channel.postMessage(updated.revision);
    if (updated && db?.revision === updated.revision) {
      db[binding] = updated.simulation;
      syncFailed = false;
      renderTools();
    } else if (db?.[binding]?.pending) requestRefresh();
    else if (db && syncFailed) {
      syncFailed = false;
      renderTools();
    }
  } catch {
    if (db?.revision === revision) {
      syncFailed = true;
      renderTools();
      toast(t(copy.unsafe));
    }
  } finally {
    flushing = false;
    if (db && db.revision !== revision) flushChanges();
  }
}
window.addEventListener('online', () => {
  if (db) renderTools();
  flushChanges(true, !offline && db?.google?.issue === 'network');
});
window.addEventListener('offline', () => { if (db) renderTools(); });

function syncFields() {
  return `<fieldset class="sync-order"><legend>${t('分类和书签的显示顺序')}</legend>
    <label><input type="radio" name="order" value="shared" ${db.independentOrder?'':'checked'}>
      <span>${t('共享排序')}<small>${t('同步已勾选分类和分类内的书签顺序')}</small></span></label>
    <label><input type="radio" name="order" value="local" ${db.independentOrder?'checked':''}>
      <span>${t('本机独立排序')}<small>${t('分类和书签的顺序只保存在这台设备')}</small></span></label>
  </fieldset>
  ${db.groups.length ? syncGroupList() +
    `<p class="muted">${t('取消勾选会保留已有数据，停止同步该分类、入口和排序。若书签也在已勾选的分类中，名称、网址和备注仍会同步。')}</p>` : ''}`;
}

function applyOptions(next, data) {
  next.independentOrder = data.get('order') === 'local';
  const included = data.getAll('included');
  // 空白安装和默认全选都不把未来新分类排除在外，主动全不选另存空数组。
  if (next.includedGroups || included.length !== next.groups.length) next.includedGroups = included;
}

function pendingReview() {
  const link = db?.google;
  if (!offline && link?.active && link.issue === 'conflict' && link.review?.conflicts?.length) return link.review;
}

// 后台标签不抢焦点。重新获得焦点时先读本机最新状态，避免展示其他页已处理的内容。
function checkReview() {
  if (pendingReview() && document.visibilityState === 'visible' && document.hasFocus()) requestRefresh();
}
window.addEventListener('focus', checkReview);
document.addEventListener('visibilitychange', checkReview);
query.addEventListener('blur', checkReview);

function conflictRows(conflicts) {
  const fields = { title: t('书签名称'), url: t('网址'), note: t('书签备注'), group: t('分类名称'),
    entry: t('所属分类'), delete: t('删除与修改') };
  return conflicts.map(({ kind, label, url, local, remote, returning, target }, index) => {
    const heading = target === 'group' ? t('删除分类与修改冲突') :
      target === 'entry' ? t('移除分类入口与修改冲突') : fields[kind];
    function option(side, name, value) {
      const remove = kind === 'delete' && value === null;
      const action = kind !== 'delete' ? '' : remove ? t('确认删除') : t('保留修改');
      return `<label>
        <input type="radio" name="choice-${index}" value="${side}" required ${remove ? 'data-delete' : ''}>
        <span><strong>${name}</strong>${action ? `<span class="${remove ? 'danger' : ''}">${action}</span>` : ''}
          <bdi>${kind === 'note' && !value ? `<em class="muted">${t('无备注')}</em>` : esc(value)}</bdi></span>
      </label>`;
    }
    return `<fieldset class="conflict-item" data-kind="${esc(kind)}">
      <legend><strong>${index + 1}. ${heading}</strong> <bdi>${esc(label)}</bdi>
        ${url ? `<small dir="ltr">${esc(url)}</small>` : ''}
        ${returning ? `<small class="danger">${t('另一台电脑把这条书签加入了同步分类。选「本机」会上传暂停期间的修改。')}</small>` : ''}
      </legend>
      <div class="conflict-options">${option('local', t('本机'), local)}${option('remote', t('云端'), remote)}</div>
    </fieldset>`;
  }).join('');
}

function reviewConflicts(automatic = false) {
  const review = pendingReview();
  if (!review) {
    reviewExpired = false;
    return;
  }
  if (automatic && (!review.id || document.visibilityState !== 'visible' || !document.hasFocus() ||
      refreshBlocked() || refreshNeeded || dialog.open || term || document.activeElement === query)) return;
  // 只记一次随机标识。偏好不可用时仍可从同步设置手动打开。
  const seen = 'pagelodge.local.review';
  try {
    if (automatic && localStorage.getItem(seen) === review.id) return;
    if (review.id) localStorage.setItem(seen, review.id);
  } catch { if (automatic) return; }
  const { conflicts, revision, head } = review;
  const form = modal(t('处理同步冲突'), `
    ${reviewExpired ? `<p class="danger">${t('书签已变动，请重新核对冲突。')}</p>` : ''}
    <p>${t('同步已暂停。请选择每项要保留的内容，也可以先批量选择，再逐项调整。')}</p>
    <div class="conflict-actions">
      ${button('chooseLocal', '', t('全部选本机'), '', 'action')}
      ${button('chooseRemote', '', t('全部选云端'), '', 'action')}
      <strong id="conflict-progress" role="status"></strong>
    </div>
    <div class="conflict-list">${conflictRows(conflicts)}</div>
    <label class="conflict-removal danger" hidden>
      <input type="checkbox" id="confirm-deletions"><span></span>
    </label>`, submitChoices, t('应用选择'), t('稍后处理'));
  reviewExpired = false;
  form.classList.add('conflict-review');
  const progress = form.querySelector('#conflict-progress');
  const submit = form.querySelector('[type=submit]');
  const confirm = form.querySelector('#confirm-deletions');
  function update(reset = true) {
    const count = form.querySelectorAll('input[type=radio]:checked').length;
    const removed = form.querySelectorAll('[data-delete]:checked').length;
    progress.textContent = t('已选 {0} / {1}', count, conflicts.length);
    if (reset) confirm.checked = false;
    confirm.parentElement.hidden = !removed;
    confirm.nextElementSibling.textContent = conflicts.some(item => item.target) ?
      t('确认删除所选的 {0} 项', removed) : t('确认删除 {0} 条书签及其全部分类入口', removed);
    submit.disabled = count !== conflicts.length || (removed > 0 && !confirm.checked);
  }
  function chooseAll(side) {
    for (const input of form.querySelectorAll(`input[type=radio][value="${side}"]`)) input.checked = true;
    update();
  }
  async function submitChoices(data) {
    if (submit.disabled) return;
    const choices = Object.fromEntries(conflicts.map(({ key }, index) => [key, data.get('choice-' + index)]));
    const confirmedDeletes = confirm.checked ? form.querySelectorAll('[data-delete]:checked').length : 0;
    saving = dialog.inert = submit.disabled = true;
    form.querySelector('.error').hidden = true;
    progress.textContent = t('正在应用选择…');
    try {
      await service.send('resolve', { revision, head, choices, confirmedDeletes });
      dialog.close();
      toast(t('已应用选择'));
    } catch (error) {
      if (error.code === 'changed') {
        reviewExpired = true;
        dialog.close();
        toast(t('书签已变动，请重新核对冲突。'));
      } else if (['authorization', 'accountChanged'].includes(error.code)) {
        dialog.close();
        toast(syncError(error));
      } else {
        invalid(error.code ? syncError(error) : t('未能应用选择，请重试。'));
        update();
      }
    } finally {
      saving = dialog.inert = false;
      requestRefresh();
    }
  }
  form.onchange = event => update(event.target !== confirm);
  form.querySelector('[data-do=chooseLocal]').onclick = () => chooseAll('local');
  form.querySelector('[data-do=chooseRemote]').onclick = () => chooseAll('remote');
  update();
  dialog.scrollTop = 0;
  form.querySelector('[data-do=close]').focus({ preventScroll: true });
}

function syncOptions() {
  const link = db[binding];
  const active = link?.active;
  const review = pendingReview();
  const description = !active ? t('书签仅保存在本机。保存排序和分类设置不会开启同步。') :
    link.issue === 'authorization' ? t('请重新授权以恢复 Google 同步。本机修改已保留。') :
    link.issue ? syncError({ code: link.issue }) : syncFailed ? t(copy.unsafe) :
    link.pending ? t(offline || !navigator.onLine ? '修改已保存在本机，恢复联网后自动重试。' :
      '修改已保存在本机，正在等待同步。') : t(copy.active);
  const retry = !offline && active && (['authorization', 'accountChanged'].includes(link.issue) ?
    button('reauthorize', '', t('重新授权'), '', 'action primary') :
    button('manualSync', '', t('立即同步'), '', review ? 'action' : 'action primary'));
  const form = modal(t('同步设置'), `
    <div class="sync-connection">
      <strong>${active ? esc(t(copy.account, link.account ?? service.testAccount)) : t('本地模式')}</strong>
      <p class="muted">${esc(description)}</p>
      ${review ? button('reviewConflicts', '', t('处理同步冲突'), '', 'action primary') : ''}
      ${active ? `<div class="sub-actions">${retry || ''}
        ${button('disconnect', '', t('停止同步'), '', 'action')}</div>` :
        `<p class="muted">${t(copy.notice)}</p>
          ${button('connectGoogle', 'cloud', t('连接 Google'), '', 'action primary')}`}
    </div>${syncFields()}
    <p class="notice" id="sync-note-scope" role="status" hidden>${t(copy.noteScope)}</p>`, data => {
      save(next => applyOptions(next, data), t('同步设置已保存在本机'));
    }, t('保存设置'));
  if (db.groups.length) {
    const shared = new Set(db.groups.filter(g => participates(db, g)).flatMap(g => g.items.map(e => e.bookId)));
    form.onchange = () => {
      const selected = selectedGroups(form);
      form.querySelector('#sync-note-scope').hidden = !active || !db.groups.some(g => selected.has(g.id) &&
        g.items.some(({ bookId }) => db.books[bookId].note && !shared.has(bookId)));
    };
    selectedGroups(form);
  }
}

async function connectGoogle(source) {
  if (db[binding]?.active) return;
  const options = source.form && new FormData(source.form);
  dismissWelcome();
  const title = t('开启 Google 同步');
  const waiting = modal(title, `<p role="status">${t(copy.waiting)}</p>`);
  let table;
  try {
    table = await library.preview.table();
  } catch (error) {
    if (dialog.open && waiting.isConnected) {
      waiting.querySelector('p').remove();
      invalid(syncError(error));
    }
    return;
  }
  if (!dialog.open || !waiting.isConnected) return;
  let conflicts = [];
  const form = modal(title, `
    <div class="sync-connection"><strong>${esc(t(copy.account, table?.account ?? service.testAccount))}</strong>
      <p class="muted">${t(table?.exists === false ? '确认后，页栈会在你的 Google 云端硬盘「PageLodge/Bookmarks」文件夹中创建同步表，保存所选书签。' : copy.notice)}</p>
      ${offline ? '' : `<p class="muted">${t('重启浏览器或授权到期后，需要重新授权才能继续同步。')}</p>`}
    </div>${syncFields()}
    <p class="notice" role="status" id="sync-summary"></p>
    <div id="sync-notes"></div>`, data => {
      if (submit.disabled) return;
      if (!navigator.onLine) return invalid(t('当前离线，恢复联网后请重试。'));
      if (!offline) summary.textContent = t('正在保存同步设置…');
      const noteChoices = Object.fromEntries(conflicts.map(({ key }, i) => [key, data.get('choice-' + i)]));
      save(next => applyOptions(next, data), t(copy.active), { preview: table, noteChoices }).then(done => {
        if (!done && !offline && form.isConnected) update();
      });
    }, t('创建并同步'), t('取消连接'));
  if (options) {
    form.elements.order.value = options.get('order');
    const selected = new Set(options.getAll('included'));
    for (const box of form.querySelectorAll('[name=included]')) box.checked = selected.has(box.value);
  }
  const submit = form.querySelector('[type=submit]');
  const summary = form.querySelector('#sync-summary');
  const notes = form.querySelector('#sync-notes');
  function update() {
    submit.disabled = true;
    conflicts = [];
    notes.replaceChildren();
    if (db.groups.length && !selectedGroups(form).size) {
      summary.textContent = t('请至少选择一个要同步的分类。未选择时不会上传。');
      return;
    }
    try {
      const draft = { ...db };
      applyOptions(draft, new FormData(form));
      const { counts, noteConflicts = [], addedNotes } = planSync(draft, table);
      conflicts = noteConflicts;
      const merging = counts.local && counts.cloud;
      const action = db[binding] ? '恢复同步' : (!table || table.exists === false) ? '创建并同步' :
        merging ? '确认合并' : counts.cloud ? '使用已有书签' : '开始同步';
      submit.textContent = t(action);
      summary.textContent = merging ?
        t(copy.merging,
          counts.local, counts.cloud, counts.duplicate, counts.total) :
        counts.total || draft.includedGroups ? t(copy.total, counts.total) :
          t('当前没有书签。确认后，新添加的书签会自动参与同步。');
      if (addedNotes) {
        notes.innerHTML = `<p class="notice">${t('同步表中已有相同网址。合并后，这些书签在未勾选分类中的备注也会参与同步。')}</p>`;
      }
      if (conflicts.length) {
        notes.insertAdjacentHTML('beforeend', `<p>${t('同一网址有不同备注，请选择要保留的内容。')}</p>${conflictRows(conflicts)}`);
      }
      submit.disabled = conflicts.length > 0;
    } catch (error) {
      if (!offline && db.google && error.code === 'conflict' && error.conflicts?.length) {
        submit.textContent = t('恢复同步');
        summary.textContent = t('恢复同步后，请核对两边的修改并选择要保留的内容。冲突项不会自动覆盖。');
        submit.disabled = false;
      } else summary.textContent = syncError(error);
    }
  }
  form.onchange = event => {
    if (notes.contains(event.target)) submit.disabled = notes.querySelectorAll('input:checked').length !== conflicts.length;
    else update();
  };
  update();
  form.querySelector('[data-do=close]').focus({ preventScroll: true });
}

function moveCategory(id, step) {
  const list = displayGroups();
  const target = list[list.findIndex(g => g.id === id) + step];
  if (target) save(next => moveGroup(next, id, target.id, step > 0), t('已调整顺序'));
}

function confirmDeletion(id) {
  const current = owner(db, id), book = bookOf(entryById(id));
  const groups = groupsFor(book.id);
  const removeAll = () => save(next => deleteBook(next, book.id));
  if (groups.length === 1) return removeAll();
  const others=esc(categoryNames(groups.filter(g=>g!==current)));
  const form = modal(t('删除书签'),
    `<p>${t('除了「{0}」，以下分类也在使用「{1}」。',esc(current.name),esc(book.title))}</p>
     <p class="notice">${others}</p>
     <p class="muted">${t('“同时删除”会从全部 {0} 个分类中删除这条书签。两种操作均可在 7 秒内撤销。',groups.length)}</p>`,
    removeAll,t('同时删除'),t('全都不删除'));
  cards.addRemovalOption(form, current.name, () => save(next => deleteBook(next, book.id, id)));
}

function showDeletions() {
  clearTimeout(expiryTimer);
  document.querySelectorAll('.deletion').forEach(el => el.remove());
  const now = Date.now();
  let earliest = Infinity;
  if (db.deletions.some(d => d.expires <= now)) {
    db.deletions = db.deletions.filter(d => d.expires > now);
    library.pruneDeletions().catch(() => toast(t('保存失败，未写入本次修改。请重试。')));
  }
  for (const { id, book, expires, removedFrom } of db.deletions) {
    earliest = Math.min(earliest, expires);
    const notice = document.createElement('div');
    notice.className = 'message deletion';
    const message = removedFrom ? t('已从「{0}」移除「{1}」', removedFrom, book.title) : t('已将「{0}」移至回收站', book.title);
    notice.innerHTML = `<span class="ellipsis">${esc(message)}</span>
      <button type="button" data-do="undo" data-id="${esc(id)}">${t('撤销')}</button>`;
    $('#messages').append(notice);
  }
  if (earliest !== Infinity) expiryTimer = setTimeout(showDeletions, earliest - now);
}

async function restoreTrashItem(id, fromTrash = true, noteSource) {
  const item = (fromTrash ? db.trash : db.deletions)?.find(record => record.id === id);
  if (!item) return;
  const current = !item.removedFrom && byUrl(db).get(item.book.url);
  if (!noteSource && current?.note && item.book.note && current.note !== item.book.note) {
    return cards.chooseRestoreNote(modal, current, item.book, source => restoreTrashItem(id, true, source));
  }
  const ok = await save(next => {
    const problem = restoreBook(next, id, { fromTrash, noteSource, unfiledName: t('待整理') });
    if (problem) throw new InputError(t(problem));
  }, fromTrash ? '' : t('已撤销删除'), { latest: !noteSource, keepOpen: fromTrash });
  if (ok && fromTrash) {
    const book = byUrl(db).get(item.book.url);
    cards.showTrash(modal, db, t('待整理'), t('已恢复「{0}」', book.title));
  }
}

async function clearTrash() {
  if (!db.trash?.length) return;
  // 核对当前页版本，避免清掉其他标签页刚放入但这里尚未显示的书签。
  if (await save(emptyTrash, '', { keepOpen: true })) cards.showTrash(modal, db, t('待整理'));
}

document.addEventListener('click',e=>{
  const target=e.target.closest('[data-do]');
  menu.hidden=true;
  queueMicrotask(refresh);
  if (!target || saving) return;
  if (target.dataset.do === 'reload') return location.reload();
  if (!db && target.dataset.do !== 'close') return;
  const {do:action,id}=target.dataset;
  switch(action){
    case 'close':dialog.close();break;
    case 'view': clearSearch(); filter = cards.selectFilter(''); render(); window.scrollTo(0, 0); break;
    case 'settings':settings();break;
    case 'trash':cards.showTrash(modal, db, t('待整理'));break;
    case 'emptyTrash':clearTrash();break;
    case 'restore':restoreTrashItem(id);break;
    case 'syncOptions':syncOptions();break;
    case 'reviewConflicts':reviewConflicts();break;
    case 'localOnly':dismissWelcome();break;
    case 'connectGoogle':connectGoogle(target);break;
    case 'manualSync':
      dialog.close();
      toast(t('正在同步…'));
      flushChanges(true, true);
      break;
    case 'reauthorize':
      target.disabled = true;
      target.form.querySelector('.error').hidden = true;
      service.send('reauthorize').then(() => {
        if (target.isConnected && dialog.open) dialog.close();
        requestRefresh();
      }, error => {
        if (target.isConnected && dialog.open) {
          invalid(syncError(error));
          target.form.querySelector('.error').scrollIntoView({ block: 'nearest' });
        }
      }).finally(() => { target.disabled = false; });
      break;
    case 'disconnect':
      save(next => { next[binding].active = false; }, t('已停止同步，书签和修改仍保存在本机。')).then(done => {
        if (done && !offline) service.send('sync').catch(() => {});
      });
      break;
    case 'undo':restoreTrashItem(id, false);break;
    case 'filter':filter=cards.selectFilter(id);render();cards.showFilterStart();break;
    case 'fold':
      if(term){toast(t('清空搜索后即可折叠分类'));break}
      if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);
      render();area.querySelector(`[data-do="fold"][data-id="${id}"]`)?.focus({preventScroll:true});break;
    case 'category':editCategory(id);break;
    case 'catMenu':{
      const groups=displayGroups();
      showMenu(target,[
        ['quickAdd','plus',t('添加书签')],['category','edit',t('重命名分类')],
        ...(group(db, id)!==groups[0]?[['moveUp','up',t('上移分类')]]:[]),
        ...(group(db, id)!==groups.at(-1)?[['moveDown','down',t('下移分类')]]:[]),
        ['deleteCategory','trash',t('删除分类')]
      ]);break;
    }
    case 'moveUp':moveCategory(id,-1);break;
    case 'moveDown':moveCategory(id,1);break;
    case 'deleteCategory':removeCategory(id);break;
    case 'import':importBooks();break;
    case 'export':
      window.exportBookmarks({ groups: displayGroups(), entries: g => entries(db, g), bookOf, esc, invalid, modal, dialog });
      break;
    case 'book':editBook(id);break;
    case 'quickAdd':editBook(null,id);break;
    case 'copyBook':addCopy(id);break;
    case 'deleteBook':confirmDeletion(id);break;
  }
});
document.addEventListener('contextmenu', event => {
  if (!event.defaultPrevented) { menu.hidden = true; refresh(); }
});
window.addEventListener('scroll', refresh);
window.addEventListener('resize',()=>{menu.hidden=true;refresh()});
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(!menu.hidden){
    if(e.key==='Escape'){menu.hidden=true;cards.focusTrigger();refresh();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const pos=[...menu.children].indexOf(document.activeElement);
      menu.children[(pos+menu.children.length+(e.key==='ArrowDown'?1:-1))%menu.children.length].focus();return;
    }
    if(e.key==='Tab'){menu.hidden=true;refresh()}
  }
  const ctrlFind=e.ctrlKey&&!e.shiftKey&&(e.key==='f'||e.key==='F'||e.code==='KeyF');
  const plainSlash=!e.ctrlKey&&e.key==='/'&&document.activeElement!==query;
  if(!e.isComposing&&!e.metaKey&&!e.altKey&&(ctrlFind||plainSlash)){
    e.preventDefault();
    menu.hidden=true;
    query.focus();
    query.select();
    refresh();
  }
  if(e.key==='Escape'){clearSearch();query.blur();render()}
});
query.addEventListener('input',()=>{term=query.value.trim().toLocaleLowerCase();render()});


// 拖动分类标题调整分类，拖动书签调整顺序或移入其他分类。
function clearTarget(){
  area.querySelectorAll('.before,.after,.dropcat').forEach(el=>el.classList.remove('before','after','dropcat'));
}
function endDrag(){
  clearTarget();area.querySelector('.dragging')?.classList.remove('dragging');drag=null;queueMicrotask(refresh);
}
area.addEventListener('dragstart',e=>{
  const el=e.target.closest('[draggable=true]');
  if(!el||term||saving){e.preventDefault();return}
  const type=el.dataset.book?'book':'group';
  const id=el.dataset[type]||el.dataset.id;
  drag={type,id};
  e.dataTransfer.setData('text/plain',id);
  e.dataTransfer.effectAllowed='move';
  menu.hidden=true;
  (type==='group'?el.closest('.chunk'):el).classList.add('dragging');
});
function dropTarget(e){
  const {type,id}=drag;
  const el=e.target.closest(type==='group'?'[data-group]':'[data-book],[data-group]');
  if(!el||el.dataset[type]===id)return;
  const rect=el.getBoundingClientRect();
  const after=type==='book'?e.clientX>rect.x+rect.width/2:e.clientY>rect.y+rect.height/2;
  return {el,after,target:el.dataset[type]};
}
area.addEventListener('dragover',e=>{
  if(!drag)return;
  e.preventDefault();clearTarget();
  const hit=dropTarget(e);
  if(hit)hit.el.classList.add(!hit.target?'dropcat':hit.after?'after':'before');
});
area.addEventListener('drop',e=>{
  if(!drag)return;
  e.preventDefault();
  const hit=dropTarget(e),{type,id}=drag;
  endDrag();
  if(!hit)return;
  const {el,after,target}=hit;
  if (type === 'group') {
    save(next => moveGroup(next, id, target, after), t('已调整顺序'));
    return;
  }
  const dest = group(db, el.closest('[data-group]').dataset.group);
  if (owner(db, id) !== dest && hasBook(dest, entryById(id).bookId)) {
    return toast(t('目标分类已有这个网址，书签保留在原位'));
  }
  collapsed.delete(dest.id);
  save(next => moveEntry(next, id, dest.id, target, after), t('已调整顺序'));
});
area.addEventListener('dragend', endDrag);

// 后台无法读取页面的 localStorage。只镜像语言，更新旧版安装时沿用此前的选择。
async function updateMenuLanguage() {
  try {
    const { menuLanguage } = await chrome.storage.local.get('menuLanguage');
    const saved = i18n.savedLanguage();
    if (menuLanguage !== saved) await chrome.storage.local.set({ menuLanguage: saved });
  } catch { /* 书签页仍沿用本机保存的语言，下次打开时重试。 */ }
}

async function startWorkspace() {
  $('#lens').innerHTML = icon('search');
  try {
    const key = 'pagelodge.local.welcome';
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, 'seen');
      welcome = true;
    }
  } catch { /* 仍可从同步设置打开连接流程。 */ }
  refreshNeeded = true;
  await refresh();
  if (!offline) updateMenuLanguage();
  if (db?.trash?.length && db.lastTrashCheck !== new Date().toDateString()) {
    // 首屏绘制后再清理，不占用新标签页的首次读取。
    requestAnimationFrame(() => setTimeout(async () => {
      try {
        const revision = await library.pruneDeletions(window.pruneTrash);
        if (revision !== undefined) {
          channel.postMessage(revision);
          requestRefresh();
        }
      } catch {
        toast(t('回收站清理失败，下次打开时重试。'));
      }
    }, 0));
  }
}

async function startCollection() {
  const url = await service.send('collect').catch(() => null);
  if (!url) {
    modal(t('收藏到页栈'), '<p role="alert">' + t('未能取得网页地址，请回到原网页重新收藏。') + '</p>');
    return;
  }
  db = await library.read();
  editBook(null, filter, url);
}

try {
  library = await openLibrary({ unavailable });
  if (collecting) await startCollection();
  else await startWorkspace();
} catch {
  unavailable();
} finally {
  // 让本机书签先绘制一帧，再恢复插画与渐变。插画的显隐仍由用户设置决定。
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('opening')));
}
