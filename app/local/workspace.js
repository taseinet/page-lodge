import { openLibrary, StaleRevision } from './storage.js';
import {
  addGroup, append, byUrl, deleteBook, entries, group, groups, hasBook, importItems,
  moveCandidates, moveEntry, moveGroup, owner, participates, removeGroup, restoreBook, web
} from './bookmarks.js';

const i18n=window.PageLodgeI18n;
const {t}=i18n;
const $ = selector => document.querySelector(selector);
const area = $('#workspace'), dialog = $('#dialog'), menu = $('#menu'), query = $('#query');
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
const paths = {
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

function toast(text) {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

function unavailable() {
  db = null;
  clearTimeout(expiryTimer);
  document.querySelectorAll('.deletion').forEach(el => el.remove());
  menu.hidden = true;
  $('#tools').replaceChildren();
  query.disabled = true;
  area.innerHTML = `<div class="board" role="alert">${t('无法读取本机书签，请重新加载页面。')}
    ${button('reload', '', t('重新加载'), '', 'action')}</div>`;
  if (dialog.open) invalid(t('无法读取本机书签，请重新加载页面。'));
}

// 只广播已落盘的版本号，正在填写的表单、操作菜单和拖拽目标不被刷新覆盖。
async function refresh() {
  if (!refreshNeeded || !library || saving || drag || dialog.open || !menu.hidden) return;
  refreshNeeded = false;
  try {
    const latest = await library.read();
    if (db && latest.revision <= db.revision) return;
    if (saving || drag || dialog.open || !menu.hidden) {
      refreshNeeded = true;
      return;
    }
    db = latest;
    render();
  } catch {
    unavailable();
  }
}

function requestRefresh() {
  refreshNeeded = true;
  refresh();
}

channel.onmessage = requestRefresh;
window.addEventListener('pageshow', event => { if (event.persisted) requestRefresh(); });
dialog.addEventListener('close', requestRefresh);
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });

class InputError extends Error {}

async function save(edit, message, { latest = false, reveal, keepOpen = false } = {}) {
  if (saving || !db) return false;
  saving = true;
  dialog.inert = true;
  try {
    db = await library.write(latest ? null : db.revision, edit);
  } catch (error) {
    if (error instanceof StaleRevision) refreshNeeded = true;
    const hint = error instanceof InputError ? error.message : error instanceof StaleRevision
      ? t('其他标签页已更新书签，本次修改未保存。请核对后重试。')
      : t('保存失败，未写入本次修改。请重试。');
    if (dialog.open) invalid(hint);
    else toast(hint);
    return false;
  } finally {
    saving = false;
    dialog.inert = false;
    refresh();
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
  if (message) toast(message);
  return true;
}

const match = (...values)=>values.join(' ').toLocaleLowerCase().includes(term);
const domain = url=>new URL(url).hostname.replace(/^www\./,'');
// 从本地图标中选取主色。极浅混色保留站点个性，不把原色铺满横条。
const swatch={
  'mail.google.com':['#e44747','#eaa442','#5aaa74','#5086d2'],
  'drive.google.com':['#3884de','#1f9b67','#e7b646'],
  'figma.com':['#f16c45','#9650d5','#39abc2','#1ab180'],
  'calendar.google.com':['#477de5','#477de5','#48a967','#e5a941'],
  'translate.google.com':['#4485ec','#768492'],
  'slack.com':['#dc4a7c','#dfa040','#20a180','#499bdb'],
  'chatgpt.com':['#384944'],'notion.so':['#303638'],'github.com':['#363b45'],'youtube.com':['#f33d36'],
  'docs.google.com':['#347bec'],'trello.com':['#1983ce'],'dribbble.com':['#eb5793'],'unsplash.com':['#3a4249'],
  'pinterest.com':['#ed3b48'],'behance.net':['#1965e9'],'codepen.io':['#22272b'],'developer.mozilla.org':['#313b43','#3f84cc'],
  'open.spotify.com':['#21a85f'],'bilibili.com':['#f57195']
};
const fallback=['#51897d','#7d8fb1','#a98c67','#5486a0','#8e7c9c'];
function tileArt(host,title){
  const palette=Object.hasOwn(swatch,host)?swatch[host]:[fallback[[...host].reduce((v,c)=>v+c.codePointAt(0),0)%fallback.length]];
  const tint=(tone,n)=>`color-mix(in srgb, ${tone} ${n}%, var(--tile-base))`;
  const paint=palette.length>1?`linear-gradient(110deg,${palette.map(c=>tint(c,8)).join(',')})`:
    `radial-gradient(ellipse at 50% 50%,${tint(palette[0],9)},${tint(palette[0],5.5)})`;
  const art=window.siteIcon(host)||`<span class="initial">${esc(Array.from(title)[0]?.toUpperCase())}</span>`;
  return {style:`--paint:${paint};--tone:${palette[0]}`,content:`<span class="site">${art}</span><span class="ellipsis">${esc(title)}</span>`};
}
function tile(entry){
  const item=bookOf(entry);
  const safe=web(item.url);
  if(!safe)return '';
  const art=tileArt(domain(safe),item.title);
  return `<div class="tile" style="${art.style}" draggable="true" data-book="${entry.id}">
    <a href="${esc(safe)}" draggable="false" title="${esc(item.title)} · ${esc(safe)}" target="_blank" rel="noopener noreferrer">${art.content}</a>
    ${button('bookMenu','dots',t('管理书签'),entry.id,'icon more')}</div>`;
}
const bookActions = ()=>`<div class="sub-actions">
  ${button('category','folder',t('新建分类'),'','action')}
  ${button('book','plus',t('添加书签'),'','action primary')}</div>`;
function bookList(){
  const groups=displayGroups();
  const showing=groups.filter(g=>!filter||g.id===filter).map(g=>({...g,items:entries(db,g).filter(entry=>{
    const b=bookOf(entry);
    return match(b.title,b.url,g.name);
  })})).filter(g=>g.items.length||!term);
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

function render() {
  if (!db) return;
  if (filter && !group(db, filter)) filter = '';
  document.title = (i18n.locale === 'zh-CN' ? '页栈' : 'PageLodge') + ' · ' + t('书签');
  $('.brand').setAttribute('aria-label', t('返回书签'));
  $('.scene').setAttribute('aria-label', t('筛选书签'));
  $('#book-title').textContent = t('我的书签');
  $('footer span').textContent = t('页栈 · 本地开发版');
  $('footer span:last-child').textContent = t('仅保存在此浏览器');
  $('#tools').innerHTML = button('syncOptions', 'computer', t('本地模式'), '', 'link-button') +
    '<span class="rule"></span>' + button('settings', 'settings', t('设置'));
  document.body.classList.toggle('compact', db.compact);
  $('.scenery').hidden = !db.landscape;
  query.placeholder = t('搜索书签、网址和分类');
  query.setAttribute('aria-label', query.placeholder);
  area.innerHTML = bookList();
  showDeletions();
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

function addCopy(id){
  const item = bookOf(entryById(id));
  const targets = displayGroups().filter(g => !hasBook(g, item.id));
  if(!targets.length)return toast(t('所有分类都已有这个网址'));
  modal(t('添加副本'),`<p>${esc(item.title)}</p><p class="notice">${t('各分类共用名称、网址和图标，排列顺序各自独立。仅列出还没有这个网址的分类。')}</p>`+
    categories(t('目标分类'),null,targets),data=>{
      const dest = targets.find(g => g.id === data.get('group'));
      if (!dest) return invalid(t('请选择尚无这个网址的其他分类。'));
      save(next => append(next, group(next, dest.id), item.title, item.url),
        t('已添加副本到「{0}」', dest.name), { reveal: dest.id });
    },t('添加副本'));
}
const categoryNames=groups=>groups.map(g=>i18n.locale==='en'?'“'+g.name+'”':'「'+g.name+'」').join(t('、'));
function editBook(id,category){
  const source = id && owner(db, id), entry = id && entryById(id);
  const item=entry&&bookOf(entry);
  const linked=item?groupsFor(item.id):[];
  const destination = db.groups.length ? categories(t('所属分类'), source?.id || category || filter)
    : field(t('分类名称'), 'firstGroup', '', t('例如 资料查阅'));
  const form=modal(item?t('编辑书签'):t('添加书签'),
    (linked.length>1?`<p class="notice">${t('{0}共用名称和网址。',esc(categoryNames(linked)))}${t('更换分类只移动当前入口。')}</p>`:'')+
    field(t('网址'),'url',item?.url,t('例如 example.com'),true)+field(t('名称'),'title',item?.title,t('留空时使用网站域名'))+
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
      const message = item ? t('书签已更新') : existing ? t('已添加副本，沿用原书签名称') : t('书签已添加');
      save(next => {
        let dest = group(next, destId);
        if (first) dest = next.groups.find(g => g.name === first) || addGroup(next, first);
        if (!dest) throw new StaleRevision();
        const previous = item || byUrl(next).get(url);
        if (previous && source?.id !== dest.id && hasBook(dest, previous.id)) {
          throw new InputError(t('这个分类已包含该书签，请选择其他分类。'));
        }
        if (item) {
          Object.assign(next.books[item.id], { title, url });
          if (source.id !== dest.id) moveEntry(next, id, dest.id);
        } else {
          append(next, dest, title, url);
        }
      }, message, { latest: !item, reveal: destId });
    });
  const {url,title}=form.elements;
  url.oninput=()=>{title.placeholder=web(url.value)?domain(web(url.value)):t('留空时使用网站域名')};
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
    }, g ? t('分类名称已更新') : t('已新建分类'), { latest: !g, reveal: '' });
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
  function preview(){
    const added=moveCandidates(g, group(db, select.value)).length;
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
  window.openBookmarkImport({ modal, db, esc, icon, commit(items) {
    save(next => importItems(next, items), t('已导入 {0} 条书签', items.length), { reveal: '' });
  } });
}

const settingRow=(act,glyph,label,id='')=>`<button class="setting" type="button" data-do="${act}" data-id="${id}"><span class="row">${icon(glyph)}${label}</span>${icon('right')}</button>`;
function settings(){
  const toggle=(name,label,checked)=>`<label class="setting">${label}<input type="checkbox" name="${name}" ${checked?'checked':''}></label>`;
  const languages=Object.entries(i18n.languageNames).map(([value,label])=>
    `<option lang="${value}" value="${value}" ${i18n.locale===value?'selected':''}>${label}</option>`).join('');
  const modes=[['light',t('浅色')],['dark',t('深色')],['system',t('跟随系统')]];
  const appearance=modes.map(([value,label])=>
    `<label><input type="radio" name="theme" value="${value}" ${i18n.theme===value?'checked':''}><span>${label}</span></label>`).join('');
  const form=modal(t('设置'),
    `<label class="setting language">${t('界面语言')}<select name="language">${languages}</select></label>
     <fieldset class="appearance"><legend>${t('外观')}</legend><div>${appearance}</div></fieldset>`+
    toggle('landscape',t('显示江南水乡插画'),db.landscape)+toggle('compact',t('紧凑书签'),db.compact)+
    settingRow('syncOptions','cloud',t('同步'))+settingRow('import','import',t('导入 Chrome 书签'))+
    `<p class="notice">${t('书签只保存在此浏览器，不会连接 Google。')}</p>`);
  form.onchange = async ({ target }) => {
    if (target.name === 'landscape' || target.name === 'compact') {
      const { name, checked } = target;
      const ok = await save(next => { next[name] = checked; }, '', { latest: true, keepOpen: true });
      if (!ok) target.checked = !checked;
      return;
    }
    const saved=i18n.setPreference(target.name,target.value);
    if(target.name==='language'){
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
function syncOptions(){
  const form=modal(t('同步设置'),`
    <fieldset class="sync-order"><legend>${t('分类和书签的显示顺序')}</legend>
      <label><input type="radio" name="order" value="shared" ${db.independentOrder?'':'checked'}>
        <span>${t('共享排序')}<small>${t('同步已勾选分类和分类内的书签顺序')}</small></span></label>
      <label><input type="radio" name="order" value="local" ${db.independentOrder?'checked':''}>
        <span>${t('本机独立排序')}<small>${t('分类和书签的顺序只保存在这台设备')}</small></span></label>
    </fieldset>
    ${syncGroupList()}
    <p class="muted">${t('取消勾选会保留已有数据，停止同步该分类、入口和排序。若书签也在已勾选的分类中，名称和网址仍会同步。')}</p>
    <p class="notice">${t('书签只保存在此浏览器，不会连接 Google。')}</p>`,data=>{
      save(next => {
        next.independentOrder = data.get('order') === 'local';
        next.includedGroups = data.getAll('included');
      }, t('同步设置已保存在本机'));
    },t('保存设置'));
  form.onchange=()=>selectedGroups(form);
  selectedGroups(form);
}

let trigger;
function showMenu(anchor,items){
  trigger=anchor;
  menu.innerHTML=items.map(([act,glyph,text])=>button(act,glyph,text,anchor.dataset.id,act.startsWith('delete')?'danger':'')).join('');
  menu.hidden=false;
  const rect=anchor.getBoundingClientRect();
  menu.style.left=Math.max(8,rect.right-menu.offsetWidth)+'px';
  menu.style.top=Math.max(8,(rect.bottom+menu.offsetHeight+12>innerHeight?rect.top-menu.offsetHeight-4:rect.bottom+4))+'px';
  for(const el of menu.children)el.setAttribute('role','menuitem');
  menu.firstElementChild.focus({preventScroll:true});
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
  modal(t('同时删除这条书签？'),
    `<p>${t('除了「{0}」，以下分类也在使用「{1}」。',esc(current.name),esc(book.title))}</p>
     <p class="notice">${others}</p>
     <p class="muted">${t('确认后，这条书签会从 {0} 个分类中一起删除。7 秒内可撤销。',groups.length)}</p>`,
    removeAll,t('同时删除'),t('全都不删除'));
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
  for (const { id, book, expires } of db.deletions) {
    earliest = Math.min(earliest, expires);
    const notice = document.createElement('div');
    notice.className = 'message deletion';
    notice.innerHTML = `<span class="ellipsis">${t('已删除「{0}」', esc(book.title))}</span>
      <button type="button" data-do="undo" data-id="${esc(id)}">${t('撤销')}</button>`;
    $('#messages').append(notice);
  }
  if (earliest !== Infinity) expiryTimer = setTimeout(showDeletions, earliest - now);
}

function undo(id) {
  save(next => {
    const problem = restoreBook(next, id);
    if (problem) throw new InputError(t(problem));
  }, t('已撤销删除'), { latest: true });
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
    case 'view': clearSearch(); filter = ''; render(); window.scrollTo(0, 0); break;
    case 'settings':settings();break;
    case 'syncOptions':syncOptions();break;
    case 'undo':undo(id);break;
    case 'filter':filter=id;render();break;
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
    case 'book':editBook(id);break;
    case 'quickAdd':editBook(null,id);break;
    case 'bookMenu':
      showMenu(target, [['book','edit',t('编辑书签')],['copyBook','copy',t('添加副本')],
        ['deleteBook','trash',t('删除书签')]]);break;
    case 'copyBook':addCopy(id);break;
    case 'deleteBook':confirmDeletion(id);break;
  }
});
window.addEventListener('scroll',()=>{menu.hidden=true;refresh()});
window.addEventListener('resize',()=>{menu.hidden=true;refresh()});
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(!menu.hidden){
    if(e.key==='Escape'){menu.hidden=true;trigger.focus();refresh();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const pos=[...menu.children].indexOf(document.activeElement);
      menu.children[(pos+menu.children.length+(e.key==='ArrowDown'?1:-1))%menu.children.length].focus();return;
    }
    if(e.key==='Tab'){menu.hidden=true;refresh()}
  }
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&document.activeElement!==query){
    e.preventDefault();query.focus();query.select();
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

$('#lens').innerHTML = icon('search');
try {
  library = await openLibrary({ unavailable });
  requestRefresh();
} catch {
  unavailable();
}
