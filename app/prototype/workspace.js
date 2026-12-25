// 交互原型只操作当前浏览器中的独立副本。
(() => {
'use strict';
const i18n=window.PageLodgeI18n;
const {t}=i18n;
// 综合工作台仅供文档直达，示例数据与首版原型相互独立。
const future=location.hash==='#future';
window.addEventListener('hashchange',()=>{
  if(future!==(location.hash==='#future'))location.reload();
});
const $ = selector => document.querySelector(selector);
const area = $('#workspace'), dialog = $('#dialog'), menu = $('#menu'), query = $('#query');
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
const uid = () => crypto.randomUUID();
const paths = {
  home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  books:'M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z',
  todos:'M21 11v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h10M8 10l4 4 9-10',
  notes:'M14 21H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8zm0 0v-5q0-2 2-2h5M8 8h8M8 12h3',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0zM16 16l5 5',
  cloud:'M7 18H6a4.5 4.5 0 0 1-.5-9A7 7 0 0 1 19 10.5a4 4 0 0 1-1 7.5h-1M9 17l2 2 4-5',
  computer:'M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2zM1 19h22',
  settings:'M9.6 2h4.8l.7 2.5 2.1 1.2 2.5-.6 2.3 4-1.8 1.9v2l1.8 1.9-2.3 4-2.5-.6-2.1 1.2-.7 2.5H9.6l-.7-2.5-2.1-1.2-2.5.6-2.3-4L3.8 13v-2L2 9.1l2.3-4 2.5.6 2.1-1.2zM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0',
  guide:'M12 2a10 10 0 1 0 0 20c2 0 3-1.8 2-3.3C12.5 16.4 14 15 16 15h2c3 0 4-1 4-4 0-5-5-9-10-9zM6.5 11h.1m2.3-4h.1m4.2-.9h.1m3.6 3h.1',
  plus:'M5 12h14M12 5v14',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3M12 15h6M15 12v6',
  import:'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  x:'M6 6l12 12M6 18 18 6', check:'M4 12l5 5L20 6',
  dots:'M5 12h.1M12 12h.1M19 12h.1',
  down:'M6 9l6 6 6-6', right:'M9 6l6 6-6 6', up:'M6 15l6-6 6 6',
  spark:'M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9zM19 2v6m-3-3h6m-2 12v4m-2-2h4',
  brief:'M3 7h18v13H3zM8 7V4h8v3M3 11q9 5 18 0m-9 1v3',
  pen:'m3 21 3-10 12-5 1 1-5 12zM3 21l6.5-6.5M15 3l6 6m-9 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18',
  folder:'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  edit:'m5 15 12-12 4 4-12 12-6 2zM14 6l4 4',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  flag:'M5 21V4q4-2 7 0t7 0v10q-4 2-7 0t-7 0',
  pin:'M8 3h8v2l-1 1 1 6 3 2v2H5v-2l3-2 1-6-1-1zM12 16v6',
  undo:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  open:'M14 3h7v7m0-7-11 11m-1-9H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-4',
  tea:'M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 10h2a3 3 0 0 1 0 6h-2M6 3v2m4-2v2m4-2v2',
  list:'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
  file:'M14 2H5v20h14V7zM14 2v6h5M8 13h8M8 17h5'
};
function icon(name){
  return `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}" ${name==='dots'?'style="stroke-width:3.2"':''}/></svg>`;
}
const button = (act, glyph, label, id='', cls='icon') =>
  `<button type="button" data-do="${act}" data-id="${esc(id)}" class="${cls}" title="${esc(label)}" aria-label="${esc(label)}">${glyph?icon(glyph):''}${cls.split(' ').includes('icon')?'':`<span>${esc(label)}</span>`}</button>`;
const labels = {home:'工作台',books:'书签',todos:'待办',notes:'便签',guide:'设计规范'};
const colors = {杏黄:'#fcf4d9',水青:'#e3f2ea',雾蓝:'#e7f0f8',藕粉:'#f8eae6'};
const today = () => new Date().toLocaleDateString(i18n.locale,{month:'long',day:'numeric'});
function seed(){
  const groups=[
    ['常用书签','spark',[['ChatGPT','chatgpt.com'],['Gmail','mail.google.com'],['Google 云端硬盘','drive.google.com'],['Notion','notion.so'],['GitHub','github.com'],['Figma','figma.com'],['YouTube','youtube.com'],['Google 翻译','translate.google.com']]],
    ['办公协作','brief',[['Google 日历','calendar.google.com'],['Google 文档','docs.google.com'],['Slack','slack.com'],['Trello','trello.com']]],
    ['设计灵感','pen',[['Dribbble','dribbble.com'],['Unsplash','unsplash.com'],['Pinterest','pinterest.com'],['Behance','behance.net']]],
    ['开发工具','code',[['CodePen','codepen.io'],['MDN 参考文档','developer.mozilla.org']]],
    ['生活娱乐','tea',[['Spotify','open.spotify.com'],['哔哩哔哩','bilibili.com']]]
  ];
  const data={sampleLocale:i18n.locale,compact:false,landscape:true,groups:groups.map(([name,glyph,items],index)=>({
    id:'sample-group-'+index,name:t(name),glyph,items:items.map(([title,host])=>({id:uid(),bookId:'sample-'+host,title:t(title),url:'https://'+host+'/'}))
  }))};
  if(!future)return data;
  data.tasks=['整理本周项目进度','确认首页设计稿','预约周五的会议室','回复合作邮件'].map((title,i)=>({id:uid(),title:t(title),done:i===3,flag:i===0,url:i===1?'https://figma.com/':''}));
  data.notes=[{id:uid(),title:t('周会备忘'),body:t('周三 10:00，二楼小会议室。\n记得带上新版原型和反馈清单。'),color:'杏黄',date:today(),pin:true},
    {id:uid(),title:t('周末散步路线'),body:t('平江路 → 相门城墙 → 耦园\n傍晚去河边喝一杯茶。'),color:'水青',date:today(),pin:false}];
  return data;
}
// 书签只保存一次，分类按顺序保存各自的入口。网址仅在创建入口时用于匹配。
function makeEntry(data,byUrl,title,url,id=uid(),bookId=uid()){
  let book=byUrl.get(url);
  if(!book){
    book={id:bookId,title,url};
    data.books[book.id]=book;
    byUrl.set(url,book);
  }
  return {id,bookId:book.id};
}
function linkBookmarks(data){
  const byUrl=new Map();
  data.books={};
  for(const g of data.groups){
    const seen=new Set();
    g.items=g.items.filter(item=>{
      if(seen.has(item.url))return false;
      seen.add(item.url);
      return true;
    }).map(b=>makeEntry(data,byUrl,b.title,b.url,b.id,b.bookId));
  }
  return data;
}
const KEY=future?'pagelodge.demo.future.v1':'pagelodge.demo.v2';
let db, volatile=false;
try{
  db=JSON.parse(localStorage.getItem(KEY));
  // 旧版原型数据保留原样，首次修改后才写入新版。
  if(!db&&!future){
    const legacy=JSON.parse(localStorage.getItem('pagelodge.demo.v1'));
    if(legacy)db=linkBookmarks(legacy);
  }
}catch{volatile=true}
let pristine=!db;
db ||= linkBookmarks(seed());
// 已保存的分类是用户数据。首次合并演示与后续导入沿用原有语言，不随界面语言改变分类归属。
const sampleName=key=>i18n.translate(db.sampleLocale||'zh-CN',key);
const bookOf=entry=>db.books[entry.bookId];
const booksByUrl=()=>new Map(Object.values(db.books).map(book=>[book.url,book]));
const groupsFor=bookId=>displayGroups().filter(g=>g.items.some(entry=>entry.bookId===bookId));
const participates=g=>!db.excludedGroups?.includes(g.id);
const usesLocalOrder=g=>db.independentOrder||!participates(g);
// 两级本机顺序都只保存标识。忽略已删除的记录，新记录按原顺序追加。
function inSavedOrder(items,ids=[]){
  const remaining=new Map(items.map(item=>[item.id,item]));
  const list=[];
  for(const id of ids){
    if(remaining.has(id))list.push(remaining.get(id));
    remaining.delete(id);
  }
  return list.concat([...remaining.values()]);
}
const localEntries=g=>inSavedOrder(g.items,db.deviceOrders?.[g.id]);
const displayGroups=()=>db.independentOrder?inSavedOrder(db.groups,db.deviceGroupOrder):db.groups;
function saveGroupOrder(list){
  if(db.independentOrder)db.deviceGroupOrder=list.map(g=>g.id);
  else db.groups=list;
}
function rememberLocalOrders(){
  if(!db.deviceOrders&&!db.independentOrder&&!db.excludedGroups?.length)return;
  if(db.independentOrder||db.deviceGroupOrder){
    db.deviceGroupOrder=inSavedOrder(db.groups,db.deviceGroupOrder).map(g=>g.id);
  }
  const orders={};
  for(const g of db.groups){
    if(usesLocalOrder(g)||db.deviceOrders?.[g.id])orders[g.id]=localEntries(g).map(e=>e.id);
  }
  db.deviceOrders=orders;
  if(db.excludedGroups)db.excludedGroups=db.excludedGroups.filter(id=>group(id));
}
let previewLogo='a',view=location.hash==='#guide'?'guide':future?'home':'books', filter='', term='', collapsed=new Set(), taskFilter='全部',toastTimer,undo,drag;
function persist(){
  pristine=false;
  rememberLocalOrders();
  try{localStorage.setItem(KEY,JSON.stringify(db));volatile=false}
  catch{volatile=true}
  storageNotice();
}
function storageNotice(){
  const warning=$('#storage-warning');
  warning.hidden=!volatile;
  warning.textContent=volatile?t('仅本次页面有效，刷新会丢失修改'):'';
}
function hideToast(){
  clearTimeout(toastTimer);
  undo=null;
  const el=$('#toast');
  el.hidden=true;
  el.replaceChildren();
}
function toast(text,restore){
  clearTimeout(toastTimer);
  const el=$('#toast');
  undo=restore;
  el.innerHTML=esc(volatile?t('浏览器未能保存数据，刷新将丢失本次修改'):text)+(undo?`<button data-do="undo">${t('撤销')}</button>`:'');
  el.hidden=false;
  toastTimer=setTimeout(hideToast,restore?7000:3000);
}
function change(fn,msg,allowUndo=false){
  const before=allowUndo?structuredClone(db):null;
  fn();persist();render();
  if(msg)toast(msg,before?()=>{db=before;filter='';collapsed.clear();persist();render();toast(t('已撤销'))}:null);
  else if(undo)hideToast();
}
function setView(next){
  view=next;term='';filter=!future&&next==='books'?cards.selectFilter(''):'';query.value='';taskFilter='全部';
  render();window.scrollTo(0,0);
}
function clock(){
  const now=new Date();
  $('#clock').textContent=now.toTimeString().slice(0,5);
  $('#date').textContent=now.toLocaleDateString(i18n.locale,{month:'long',day:'numeric',weekday:'long'});
}
if(future){clock();setInterval(clock,10000)}
const match = (...values)=>values.join(' ').toLocaleLowerCase().includes(term);
const group = id=>db.groups.find(g=>g.id===id);
const owner = id=>db.groups.find(g=>g.items.some(item=>item.id===id));
const find = (list,id)=>list.find(x=>x.id===id);
const domain = url=>new URL(url).hostname.replace(/^www\./,'');
const web = input=>{
  const value=input.trim();
  try{
    const u=new URL(/^[a-zA-Z][\w+.-]*:/.test(value)?value:'https://'+value);
    return ['http:','https:'].includes(u.protocol)?u.href:'';
  }catch{return ''}
};

const cards = window.createBookmarkView({
  menu, bookmarkMenuItems: () => [
    ['book','edit',t('编辑书签')], ['copyBook','copy',t('添加副本')],
    ...(future ? [['bookToTask','todos',t('添加到待办')]] : []),
    ['deleteBook','trash',t('删除书签')]
  ],
  key: future ? '' : KEY, area, books: () => db.books, searching: () => !!term,
  groupsFor, displayGroups, selectedGroup: () => filter, web, esc, button, icon, toast, willSyncNote
});
const { tile, showMenu } = cards;
window.sampleBookmark = cards.sampleBookmark;
if (!future) filter = cards.lastFilter();
const bookActions = ()=>`<div class="sub-actions">
  ${future?'':button('category','folder',t('新建分类'),'','action')}
  ${button('book','plus',t('添加书签'),'','action primary')}</div>`;
function bookList(full){
  const groups=displayGroups();
  const match=cards.matchBookmarks(term);
  const showing=groups.filter(g=>!full||!filter||g.id===filter).map(g=>({
    ...g,items:(usesLocalOrder(g)?localEntries(g):g.items).filter(entry=>match(entry,g.name))
  })).filter(g=>g.items.length||!term);
  const groupBlocks=showing.map((g,i)=>{
    const folded=!term&&collapsed.has(g.id);
    const simplify=!i&&!full;
    return `<section class="chunk" data-group="${g.id}">
      <div class="head">
        <button class="title" data-do="fold" data-id="${g.id}" aria-expanded="${!folded}" draggable="${!term&&!filter}" title="${esc(g.name)} · ${t('拖动标题调整分类顺序')}">
          <h2>${esc(g.name)}</h2>${icon(g.glyph)}<span class="fold" style="${folded?'opacity:1;transform:rotate(-90deg)':''}">${icon('down')}</span>
        </button>
        <div class="sub-actions"><div class="minor">
          ${simplify?'':button('quickAdd','plus',t('添加到此分类'),g.id)}
          ${button('catMenu','dots',t('管理分类'),g.id)}</div>${simplify?bookActions():''}</div>
      </div>
      <div class="tiles" ${folded?'hidden':''}>${g.items.map(tile).join('')||button('quickAdd','',t('添加第一条书签'),g.id,'empty')}</div>
    </section>`;
  }).join('');
  return `<div class="board ${full?'full':''}">${full?`${future?`<div class="head"><h1>${t('我的书签')}</h1>${bookActions()}</div>`:''}
    <div class="book-tools"><div class="filters">
    ${[{name:t('全部'),id:''},...groups].map(g=>button('filter','',g.name,g.id,'filter'+(g.id===filter?' active':''))).join('')}
    ${future?button('category','plus',t('新建分类')):''}</div>${future?'':bookActions()}</div>`:''}
    ${groupBlocks || `<div class="empty">${t('没有匹配的书签')}</div>`}
    ${!term&&!full?button('category','plus',t('新建分类'),'','create-cat'):''}
    </div>`;
}
function tasks(full){
  const visible=db.tasks.filter(t=>match(t.title,t.url)&&(!full||taskFilter==='全部'||(taskFilter==='已完成')===t.done));
  const list=full?visible:visible.slice(0,4);
  const heading=full?t('待办清单'):t('今日待办');
  return `<section class="${full?'board full':'panel'}"><div class="head">
    <div class="heading">${icon('todos')}<h2>${heading}</h2><span class="chip">${db.tasks.filter(t=>t.done).length}/${db.tasks.length}</span></div>
    ${button('task','plus',t('添加待办'),'',full?'action primary':'icon')}</div>
    ${full?`<div class="filters">${['全部','未完成','已完成'].map(v=>button('taskFilter','',t(v),v,'filter'+(v===taskFilter?' active':''))).join('')}</div>`:''}
    <div>${list.map(task=>`<div class="todo ${task.done?'checked':''}" data-task="${task.id}" draggable="true">
      <button data-do="check" data-id="${task.id}" class="check" role="checkbox" aria-checked="${task.done}" aria-label="${task.done?t('取消完成'):t('完成待办')}">${task.done?icon('check'):''}</button>
      <button data-do="task" data-id="${task.id}" class="task-text">${esc(task.title)}</button>
      ${task.url&&web(task.url)?`<a href="${esc(web(task.url))}" target="_blank" rel="noopener noreferrer" class="icon" title="${t('打开关联网页')}" aria-label="${t('打开关联网页')}">${icon('open')}</a>`:''}
      ${task.flag&&!task.done?`<span class="flag" title="${t('重要')}">${icon('flag')}</span>`:''}</div>`).join('')||`<div class="empty">${t('暂无匹配的待办')}</div>`}</div>
    ${full?'':button('view','',t('全部待办'),'todos','more-link').replace('</button>',icon('right')+'</button>')}</section>`;
}
function notes(full){
  const visible=db.notes.filter(n=>match(n.title,n.body)).sort((a,b)=>Number(b.pin)-Number(a.pin));
  return `<section class="${full?'board full':'panel'}"><div class="head">
    <div class="heading">${icon('notes')}<h2>${t('随手便签')}</h2></div>${button('note','plus',t('添加便签'),'',full?'action primary':'icon')}</div>
    <div class="notes">${(full?visible:visible.slice(0,2)).map(n=>`<button class="note" data-do="note" data-id="${n.id}" style="--note:${colors[n.color]}">
      <strong>${esc(n.title)}</strong>${n.pin?icon('pin'):''}<span class="note-text">${esc(n.body)}</span><small>${esc(n.date)}</small></button>`).join('')||`<div class="empty">${t('暂无匹配的便签')}</div>`}</div>
    ${!full&&visible.length>2?button('view','right',t('全部便签'),'notes','more-link'):''}</section>`;
}
function render(){
  if(filter&&!group(filter))filter='';
  const guide=view==='guide';
  document.title=(i18n.locale==='zh-CN'?'页栈':'PageLodge')+' · '+t(labels[view]);
  document.body.classList.toggle('bookmarks-only',!future);
  $('.brand').dataset.id=future?'home':'books';
  $('.brand').setAttribute('aria-label',future?t('返回工作台'):t('返回书签'));
  $('.scene').setAttribute('aria-label',future?t('时间和搜索'):t('筛选书签'));
  $('.time-line').hidden=!future;
  $('#book-title').hidden=future;
  $('#book-title').textContent=t('我的书签');
  storageNotice();
  $('#nav').hidden=!future;
  $('#nav').setAttribute('aria-label',t('浏览工作台'));
  if(future)$('#nav').innerHTML=['home','books','todos','notes'].map(k=>button('view',k,t(labels[k]),k,k===view?'active':'')).join('');
  const syncLabel=db.demoIssue?t('模拟暂停'):db.synced?t('模拟同步'):t('本地模式');
  $('#tools').innerHTML=button('sync',db.synced?'cloud':'computer',syncLabel,'','link-button')+
    '<span class="rule"></span>'+button('settings','settings',t('设置'));
  $('.scene').hidden=guide;
  document.body.classList.toggle('compact',db.compact);
  $('.scenery').hidden=!db.landscape;
  query.placeholder=({home:t('搜索书签、待办和便签'),todos:t('搜索待办'),notes:t('搜索便签')})[view]||t('搜索书签、网址和分类');
  query.setAttribute('aria-label',query.placeholder);
  if (view === 'books') query.setAttribute('aria-description', t('可按名称、网址、分类或完整备注搜索'));
  else query.removeAttribute('aria-description');
  if(guide)window.renderGuide(area,previewLogo,id=>{previewLogo=id;render()});
  else area.innerHTML=view==='home'?`<div class="desk">${bookList(false)}<aside class="side">${tasks(false)}${notes(false)}</aside></div>`:
    view==='books'?bookList(true):view==='todos'?tasks(true):notes(true);
  cards.rendered();
}

function modal(title,body,onSubmit,submitLabel=t('保存'),left='',cancelLabel=''){
  dialog.innerHTML=`<form>
    <div class="head"><h2 id="dialog-title">${esc(title)}</h2>${cancelLabel?'':button('close','x',t('关闭'))}</div>
    ${body}<div class="error" role="alert" hidden></div>
    ${onSubmit?`<div class="dialog-actions">${left}${button('close','',cancelLabel||t('取消'),'','action')}<button type="submit" class="action primary">${esc(submitLabel)}</button></div>`:''}
  </form>`;
  const form=dialog.querySelector('form');
  form.onsubmit=e=>{
    e.preventDefault();
    if(onSubmit && onSubmit(new FormData(form))!==false)dialog.close();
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
const checkbox=(name,label,on)=>`<label class="inline-check"><input type="checkbox" name="${name}" ${on?'checked':''}>${label}</label>`;
function categories(label,selected,options=displayGroups()){
  return `<label class="field">${label}<select name="group">${options.map(g=>
    `<option value="${g.id}" ${g.id===selected?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`;
}
function clearSearch(){query.value='';term=''}
const containsUrl=(g,url,except)=>g.items.some(entry=>entry!==except&&bookOf(entry).url===url);
function willSyncNote(book, target) {
  return !!(book.note && db.synced && target && participates(target) &&
    !groupsFor(book.id).some(participates));
}

function addCopy(id){
  const item=bookOf(find(owner(id).items,id));
  const targets=displayGroups().filter(g=>!containsUrl(g,item.url));
  if(!targets.length)return toast(t('所有分类都已有这个网址'));
  const form=modal(t('添加副本'),`<p>${esc(item.title)}</p><p class="notice">${t('各分类共用名称、网址、备注和图标，排列顺序各自独立。仅列出还没有这个网址的分类。')}</p>`+
    categories(t('目标分类'),null,targets),data=>{
      const dest=find(targets,data.get('group'));
      if(!dest||containsUrl(dest,item.url))return invalid(t('请选择尚无这个网址的其他分类。'));
      change(()=>{
        dest.items.push({id:uid(),bookId:item.id});
        clearSearch();if(filter)filter=dest.id;
        collapsed.delete(dest.id);
      },t('已添加副本到「{0}」',dest.name),true);
    },t('添加副本'));
  cards.watchCopy(form, item);
}
const categoryNames=groups=>groups.map(g=>i18n.locale==='en'?'“'+g.name+'”':'「'+g.name+'」').join(t('、'));
function editBook(id,category){
  const source=owner(id), entry=source&&find(source.items,id);
  const item=entry&&bookOf(entry);
  const linked=item?groupsFor(item.id):[];
  const mixed=linked.some(participates)&&linked.some(g=>!participates(g));
  const form=modal(item?t('编辑书签'):t('添加书签'),
    (linked.length>1?`<p class="notice">${t('{0}共用名称、网址和备注。',esc(categoryNames(linked)))}${mixed?t('此书签也在已勾选的分类中。从任一入口修改名称、网址或备注都会同步。'):''}${t('更换分类只移动当前入口。')}</p>`:'')+
    field(t('网址'),'url',item?.url,t('例如 example.com'),true)+field(t('名称'),'title',item?.title,t('留空时使用网站域名'))+
    categories(t('所属分类'),source?.id||category||filter),data=>{
      const url=web(data.get('url'));
      if(!url)return invalid(t('请填写有效的网页地址，支持 HTTP 和 HTTPS。'));
      const dest=group(data.get('group'));
      const byUrl=booksByUrl(),existing=byUrl.get(url);
      if(item&&existing&&existing!==item){
        const used=groupsFor(existing.id);
        const names=categoryNames(used);
        const hint=used.length<db.groups.length?t('如需在其他分类中使用，请从「{0}」添加副本。',existing.title):t('请检查输入的网址。');
        form.elements.url.focus();
        return invalid(t('该网址已存在于{0}。',names)+hint);
      }
      if(containsUrl(dest,url,entry)||entry&&source!==dest&&containsUrl(dest,item.url))return invalid(t('这个分类已包含该书签，请选择其他分类。'));
      const title=data.get('title').trim()||domain(url);
      const note=data.get('note');
      change(()=>{
        if(item){
          Object.assign(item,{title,url});
          if(note!==(item.note??''))item.note=note;
        }
        if(source!==dest){
          if(source)source.items=source.items.filter(e=>e!==entry);
          dest.items.push(entry||makeEntry(db,byUrl,title,url));
          if(!entry&&!existing&&note)byUrl.get(url).note=note;
        }
        clearSearch();if(filter)filter=dest.id;
        collapsed.delete(dest.id);
      },item?t('书签已更新'):existing?t('已添加副本，沿用原书签名称'):t('书签已添加'),true);
    });
  cards.setupBookmarkForm(form,item,booksByUrl(),categoryNames,domain,(book,title,note)=>{
    change(()=>{
      book.title=title;
      if(note!==(book.note??''))book.note=note;
    },t('书签已更新'));
    return book;
  });
}
function editCategory(id){
  const g=group(id);
  modal(g?t('重命名分类'):t('新建分类'),field(t('分类名称'),'title',g?.name,t('例如 资料查阅'),true),data=>{
    const name=data.get('title').trim();
    if(!name)return invalid(t('请填写分类名称。'));
    if(db.groups.some(other=>other!==g&&other.name===name))return invalid(t('已有同名分类，请换一个名称。'));
    change(()=>{
      if(g)g.name=name;
      else{db.groups.push({id:uid(),name,glyph:'folder',items:[]});filter=''}
      clearSearch();
    },g?t('分类名称已更新'):t('已新建分类'));
  });
}
function removeCategory(id){
  const g=group(id);
  const targets=displayGroups().filter(other=>other!==g);
  if(!targets.length)return toast(t('请先新建一个分类，再移除最后一个分类'));
  const count=g.items.length;
  function entriesToMove(target){
    const urls=new Set(target.items.map(entry=>bookOf(entry).url));
    return g.items.filter(entry=>!urls.has(bookOf(entry).url));
  }
  const form=modal(t('删除分类'),`<p>${t('确定删除「{0}」吗？',esc(g.name))}</p>`+
    (count?categories(t('将其中的 {0} 条书签移到',count),null,targets)+'<p class="notice" role="status"></p>':''),data=>{
      const target=find(targets,data.get('group'));
      if(count&&!target)return invalid(t('请选择其他分类来接收书签。'));
      change(()=>{
        if(count){
          const moving=entriesToMove(target);
          if(db.deviceOrders?.[target.id]){
            const ids=new Set(moving.map(e=>e.id));
            db.deviceOrders[target.id].push(...localEntries(g).filter(e=>ids.has(e.id)).map(e=>e.id));
          }
          target.items.push(...moving);
        }
        db.groups=db.groups.filter(other=>other!==g);
        collapsed.delete(id);filter='';
      },t('分类已删除'),true);
    },t('确认删除分类'));
  if(!count)return;
  const select=form.elements.group;
  const sync = cards.syncHint(form, true);
  function preview(){
    const target=group(select.value);
    const moving=entriesToMove(target);
    sync.hidden=!moving.some(entry=>willSyncNote(bookOf(entry),target));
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
const removeButton=(act,id)=>id?button(act,'trash',t('删除'),id,'link-button danger left'):'';
function editTask(id,source={}){
  const task=find(db.tasks,id), value=task||source;
  modal(task?t('编辑待办'):t('添加待办'),
    field(t('待办事项'),'title',value.title,t('需要完成什么？'),true)+field(t('关联网址（可选）'),'url',value.url,t('例如 example.com'))+
    checkbox('flag',t('标为重要'),value.flag),data=>{
      const title=data.get('title').trim(),input=data.get('url').trim(),url=input?web(input):'';
      if(!title)return invalid(t('请填写待办事项。'));
      if(input&&!url)return invalid(t('请检查关联网址，支持 HTTP 和 HTTPS。'));
      change(()=>{
        const next={title,url,flag:data.has('flag')};
        if(task)Object.assign(task,next);
        else db.tasks.unshift({id:uid(),done:false,...next});
        taskFilter='全部';clearSearch();
      },task?t('待办已更新'):t('已添加到待办清单'));
    },t('保存'),removeButton('deleteTask',id));
}
function editNote(id){
  const note=find(db.notes,id);
  const color=note?.color||'杏黄';
  const swatches=Object.entries(colors).map(([name,value])=>`<label style="--note:${value}" title="${t(name)}">
    <input type="radio" name="color" aria-label="${t(name)}" value="${name}" ${name===color?'checked':''}></label>`).join('');
  const form=modal(note?t('编辑便签'):t('添加便签'),
    field(t('标题'),'title',note?.title,t('一句话概括'),true)+
    `<label class="field">${t('内容')}<textarea name="body" placeholder="${t('写下你的想法')}">${esc(note?.body)}</textarea></label>
    <div class="setting"><div class="swatches" style="margin-top:0">${swatches}</div>${checkbox('pin',t('置顶'),note?.pin)}</div>`+
    (note?button('noteToTask','todos',t('转为待办'),id,'link-button'):''),data=>{
      const body=data.get('body').trim(),title=data.get('title').trim()||body.split('\n')[0];
      if(!title)return invalid(t('请填写标题或内容。'));
      change(()=>{
        const next={title,body,color:data.get('color'),date:today(),pin:data.has('pin')};
        if(note)Object.assign(note,next);
        else db.notes.unshift({id:uid(),...next});
        clearSearch();
      },note?t('便签已更新'):t('便签已添加'));
    },t('保存'),removeButton('deleteNote',id));
  const convert=form.querySelector('[data-do="noteToTask"]');
  if(convert)convert.onclick=()=>{
    const data=new FormData(form);
    const title=data.get('title').trim()||data.get('body').trim().split('\n')[0];
    if(!title)return invalid(t('请填写标题或内容。'));
    form.requestSubmit();
    editTask(null,{title});
  };
}
function importBooks(){
  window.openBookmarkImport({modal,db,esc,icon,willSyncNote,unfiledName:sampleName('待整理'),commit(items,notes,message){
    const names=new Map(db.groups.map(g=>[g.name,g])),byUrl=booksByUrl();
    change(()=>{
      for(const {title,url,folder} of items){
        if(!names.has(folder)){
          const g={id:uid(),name:folder,glyph:'folder',items:[]};
          db.groups.push(g);names.set(folder,g);
        }
        names.get(folder).items.push(makeEntry(db,byUrl,title,url));
      }
      for(const [url,note] of notes){
        const book=byUrl.get(url);
        if(!book.note)book.note=note;
      }
      clearSearch();collapsed.clear();filter='';view='books';
    },message,true);
  }});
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
    settingRow('export','file',t('导出书签 HTML'))+
    settingRow('trash','trash',t('回收站'))+
    settingRow('view','guide',t('设计规范'),'guide')+settingRow('sync','computer',t('同步演示'))+
    settingRow('reset','undo',t('恢复示例数据'))+`<p class="notice">${future?t('这是本地原型，书签、待办和便签仅保存在此浏览器。请使用测试数据。'):t('这是本地原型，书签仅保存在此浏览器。请使用测试数据。')}</p>`);
  form.onchange=({target})=>{
    if(target.name!=='language'&&target.name!=='theme')return change(()=>db[target.name]=target.checked);
    const saved=i18n.setPreference(target.name,target.value);
    if(target.name==='language'){
      // 仅在从未修改的演示页重建示例，已保存的书签、分类和导入记录原样保留。
      if(pristine){
        const index=db.groups.findIndex(g=>g.id===filter);
        db=linkBookmarks(seed());
        filter=db.groups[index]?.id||'';
        collapsed.clear();
      }
      if(future)clock();
      render();
      settings();
      dialog.querySelector('[name=language]').focus();
    }
    if(!saved)invalid(t('仅本次页面有效，无法保存偏好'));
  };
}
function syncGroupList(){
  const groups=displayGroups().map(g=>`<label class="sync-group">
    <input type="checkbox" name="included" value="${esc(g.id)}" ${participates(g)?'checked':''}>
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
    <p class="muted">${t('取消勾选会保留已有数据，停止同步该分类、入口和排序。若书签也在已勾选的分类中，名称、网址和备注仍会同步。')}</p>
    <p class="notice">${t('这些设置只保存在本机。原型不会连接 Google。')}</p>
    <p class="note-sync" role="status" hidden>${t('新选分类中的本机书签及备注将参与同步演示。')}</p>`,data=>{
      const selected=new Set(data.getAll('included'));
      change(()=>{
        db.independentOrder=data.get('order')==='local';
        db.excludedGroups=db.groups.filter(g=>!selected.has(g.id)).map(g=>g.id);
      },t('同步设置已保存在本机'));
    },t('保存设置'));
  form.onchange=()=>{
    const selected=selectedGroups(form);
    form.querySelector('.note-sync').hidden=!db.synced||!db.groups.some(g=>selected.has(g.id)&&
      g.items.some(entry=>bookOf(entry).note&&!groupsFor(entry.bookId).some(participates)));
  };
  selectedGroups(form);
}
// 用独立的示例表格演示首次连接。只生成预览，不把示例数据写回本地书签。
function firstMergePreview(cloud,local){
  const titles=new Map(),groups=new Map(),notes=new Map(),conflicts=new Map();
  // 先收齐云端名称，避免同一网址在本机的其他分类中改名。
  for(const {name,items} of [...cloud,...local]){
    if(!groups.has(name))groups.set(name,new Set());
    const urls=groups.get(name);
    for(const {url,title,note} of items){
      if(!titles.has(url))titles.set(url,title);
      if(note){
        if(notes.has(url)&&notes.get(url)!==note)conflicts.set(url,{local:note,remote:notes.get(url)});
        else notes.set(url,note);
      }
      urls.add(url);
    }
  }
  return {titles,groups,notes,conflicts};
}
// 只比对同一条书签的内容。各分类的入口与排序单独处理。
function mergeBookmarkEdits(base,office,home){
  const merged={},conflicts=[];
  for(const key of ['title','url','note']){
    if(key==='note'&&base.note===undefined&&office.note===undefined&&home.note===undefined)continue;
    if(office[key]===home[key]||home[key]===base[key])merged[key]=office[key];
    else if(office[key]===base[key])merged[key]=home[key];
    else conflicts.push(key);
  }
  return {merged,conflicts};
}
function editSyncDemo(scenario){
  const base={title:'Gmail',url:'https://mail.google.com/'};
  const office={...base,title:t('公司邮箱')};
  if(scenario==='both')office.url='https://mail.google.com/mail/u/1/';
  const home={title:scenario==='auto'?base.title:t('工作邮箱'),url:'https://mail.google.com/mail/u/0/'};
  if(scenario==='note'){
    base.note=t('每周整理收件箱');
    office.note='';
    Object.assign(home,{title:base.title,url:base.url,note:t('每月核对发票')});
  }
  const {merged,conflicts}=mergeBookmarkEdits(base,office,home);
  const labels={title:t('名称').toLowerCase(),url:t('网址'),note:t('备注').toLowerCase()};
  function result(){
    modal(t('合并结果演示'),
      `<p>${conflicts.length?t('已按你的选择合并书签。'):t('办公电脑改了名称，家用电脑改了网址，两项已自动合并。')}</p>
       <div class="notice"><strong>${esc(merged.title)}</strong><p>${esc(merged.url)}</p>
       ${scenario==='note'?esc(merged.note||t('无备注')):''}</div>
       <p class="muted">${t('仅使用示例数据，当前书签保持原样。')}</p>`);
  }
  if(!conflicts.length)return result();
  const fields=conflicts.map(key=>`<fieldset class="edit-choice">
    <legend>${t('保留哪个{0}？',labels[key])}</legend>
    <label class="inline-check"><input type="radio" name="${key}" value="office">${t('办公电脑')} · ${esc(office[key]||t('无备注'))}</label>
    <label class="inline-check"><input type="radio" name="${key}" value="home">${t('家用电脑')} · ${esc(home[key])}</label>
  </fieldset>`).join('');
  const note=merged.url&&merged.url!==base.url?`<p class="notice">${t('家用电脑还修改了网址，将自动保留这项修改。')}<br>${esc(merged.url)}</p>`:'';
  modal(t('编辑冲突演示'),`<p>${t('两台电脑都修改了「{0}」的{1}。',esc(base.title),conflicts.map(key=>labels[key]).join(t('和')))}</p>${fields}${note}`,data=>{
    for(const key of conflicts){
      if(!data.has(key))return invalid(t('请选择要保留的{0}。',labels[key]));
      merged[key]=data.get(key)==='office'?office[key]:home[key];
    }
    result();
    return false;
  },t('确认选择'));
}
// 示例中办公电脑已删除书签，家用电脑离线后重新连接。
function deleteSyncDemo(scenario){
  const base={title:'Gmail',url:'https://mail.google.com/'};
  const home=scenario==='edited'?{...base,title:t('工作邮箱')}:{...base};
  const unchanged=home.title===base.title&&home.url===base.url;
  function result(kept){
    const summary=kept?t('两台电脑都保留「{0}」及其分类入口。',esc(kept.title)):t('两台电脑都已移除这条书签及其全部入口。');
    modal(t('同步结果演示'),
      (unchanged?`<p>${t('家用电脑只有未修改的旧副本，直接同步删除，无需选择。')}</p>`:'')+
      `<p class="notice">${summary}</p><p class="muted">${t('仅使用示例数据，当前书签保持原样。')}</p>`);
  }
  if(unchanged)return result(null);
  const form=modal(t('删除与修改冲突演示'),
    `<p>${t('办公电脑删除了「{0}」，家用电脑在离线时将它改名为「{1}」。',esc(base.title),esc(home.title))}</p>
     <p class="notice">${t('保留修改会在两台电脑上保留「{0}」。确认删除会移除这条书签及其全部入口。',esc(home.title))}</p>
     <div class="dialog-actions">
       <button type="button" class="action danger" name="discard">${t('确认删除')}</button>
       <button type="button" class="action primary" name="keep">${t('保留修改')}</button>
     </div>`);
  form.elements.keep.onclick=()=>result(home);
  form.elements.discard.onclick=()=>result(null);
}
// 演示中的序号代表已确认的云端写入先后，失败的尝试没有序号。
function previewOrder(groupId,entries,writes){
  let latest;
  for(const write of writes){
    if(write.groupId===groupId&&write.sequence>(latest?.sequence??0))latest=write;
  }
  if(!latest)return entries;
  const active=new Set(entries);
  const ordered=[...new Set(latest.order)].filter(id=>active.has(id));
  const included=new Set(ordered);
  let i=0;
  return entries.map(id=>included.has(id)?ordered[i++]:id);
}
function orderSyncDemo(){
  const office=[t('部署'),t('代码库'),t('文档'),t('测试')],home=[t('文档'),t('测试'),t('代码库'),t('部署')];
  const form=modal(t('书签排序同步演示'),
    `<p>${t('两台电脑都调整了「{0}」的顺序。',t('开发工具'))}</p>
     <div class="notice">${t('办公电脑')}　${office.join(t('、'))}<br>${t('家用电脑')}　${home.join(t('、'))}</div>
     <label class="field">${t('模拟同步情况')}<select name="sequence">
       <option value="home">${t('办公电脑先成功，家用电脑后成功')}</option>
       <option value="office">${t('家用电脑先成功，办公电脑后成功')}</option>
       <option value="failed">${t('办公电脑成功，家用电脑随后同步失败')}</option>
     </select></label>
     <div class="notice" role="status"><strong>${t('同步后的顺序')}</strong><p></p><p></p></div>
     <p class="muted">${t('各分类独立同步。此处只演示结果，实际同步时无需选择。')}</p>`);
  function preview(){
    const mode=form.elements.sequence.value;
    const writes=[
      {groupId:'tools',sequence:mode==='office'?2:1,order:office},
      {groupId:'tools',sequence:mode==='failed'?null:mode==='office'?1:2,order:home},
      {groupId:'daily',sequence:3,order:[t('日历'),t('邮箱')]}
    ];
    const tools=previewOrder('tools',office,writes);
    const daily=previewOrder('daily',[t('邮箱'),t('日历')],writes);
    const [toolsRow,dailyRow]=form.querySelectorAll('[role=status] p');
    toolsRow.textContent=t('开发工具')+'　'+tools.join(t('、'));
    dailyRow.textContent=t('日常办公')+'　'+daily.join(t('、'));
  }
  form.elements.sequence.onchange=preview;
  preview();
}
// 此处只模拟检查结果，不读取表格，也不会用当前书签生成恢复副本。
function recoveryDemo(){
  const partial=()=>!db.groups.some(g=>g.items.length)||db.groups.some(g=>!participates(g));
  if(!db.demoIssue)change(()=>db.demoIssue={partial:partial()});
  const limited=db.demoIssue.partial||partial();
  const form=modal(t('检测到云端数据异常'),
    `<p>${t('示例表格中有书签缺失，未找到对应的删除记录。')}</p>
     <p class="notice">${t('已暂停上传和接收。你可以继续整理本机书签，未同步的修改会保留。')}</p>
     <label class="field">${t('原表状态（演示）')}<select name="result">
       <option value="missing">${t('仍有记录缺失')}</option>
       <option value="empty">${t('数据区被清空')}</option>
       <option value="repaired">${t('原表已修复，校验通过')}</option>
     </select></label>
     ${limited?`<p class="muted">${t('本机只有部分分类或缺少数据。请先修复原表，再重新检查。')}</p>`:
       `<label class="field">${t('重建条件（演示）')}<select name="backup">
         <option value="unknown">${t('尚未核实副本是否完整')}</option>
         <option value="denied">${t('缺少建表或写入权限')}</option>
         <option value="verified">${t('已核实副本完整，具备权限')}</option>
       </select></label>`}
     <div class="dialog-actions">
       <button type="button" class="action" name="rebuild" disabled>${t('重建云端数据')}</button>
       <button type="button" class="action primary" name="recheck">${t('重新检查')}</button>
     </div>`);
  const {result,backup,rebuild,recheck}=form.elements;
  function resume(message){
    change(()=>delete db.demoIssue);
    modal(t('模拟同步已恢复'),`<p>${message}</p><p class="muted">${t('本次演示没有访问 Google 表格或改动本机书签。')}</p>`);
    return false;
  }
  form.onchange=()=>{
    form.querySelector('.error').hidden=true;
    rebuild.disabled=backup?.value!=='verified'||result.value==='repaired';
  };
  recheck.onclick=()=>{
    if(result.value==='repaired')return resume(t('原表已通过检查，可以继续合并本机和云端的修改。'));
    invalid(result.value==='empty'?t('数据区为空，无法确认删除原因。同步仍暂停。'):t('仍有记录缺失，同步仍暂停。'));
  };
  rebuild.onclick=()=>modal(t('确认重建云端数据？'),
    `<p>${t('保留原表，用核实完整的副本另建新表。仅写入应同步的数据，核对无误后再恢复同步。')}</p>`+
    `<p class="notice">${t('仅作模拟，不会创建真实文件。取消后同步仍暂停。')}</p>`,
    ()=>resume(t('示例新表已通过核对，原表已保留。')),t('确认重建'));
}
function sync(){
  if(db.demoIssue)return recoveryDemo();
  if(db.synced)return modal(t('同步演示'),`<p class="muted">${t('选择一组示例查看合并结果，当前书签不会改变。')}</p>`+
    settingRow('editSyncDemo','check',t('不同字段自动合并'),'auto')+
    settingRow('editSyncDemo','edit',t('同一字段出现冲突'),'conflict')+
    settingRow('editSyncDemo','edit',t('名称和网址同时冲突'),'both')+
    settingRow('editSyncDemo','edit',t('一端清空备注，另一端改写'),'note')+
    settingRow('deleteSyncDemo','trash',t('一端删除，另一端修改'),'edited')+
    settingRow('deleteSyncDemo','trash',t('一端删除，另一端只有旧副本'),'unchanged')+
    settingRow('orderSyncDemo','list',t('两台电脑同时排序'))+
    settingRow('recoveryDemo','file',t('云端数据异常与恢复')),
    ()=>change(()=>db.synced=false,t('已返回本地模式')),t('返回本地模式'));
  const cloud=[
    {name:sampleName('常用书签'),items:[{title:t('工作邮箱'),url:'https://mail.google.com/',note:t('每月核对发票')},{title:t('项目主页'),url:'https://example.org/'}]},
    {name:sampleName('开发工具'),items:[{title:t('代码仓库'),url:'https://github.com/'}]}
  ];
  const intro=`<p class="muted">${t('使用示例云端表格演示，不会登录 Google、上传数据或修改当前书签。')}</p>`;
  const form=modal(t('首次连接 · 合并演示'),
    syncGroupList()+
    `<p class="counts"></p><p class="notice" role="status"></p><div class="merge-notes"></div>
     <p class="merge-rule">${t('保留云端名称和顺序。同名分类合并，本机新增的书签按原顺序排在末尾，跨分类的入口都保留。')}</p>`+intro,
    confirm,t('确认合并'),'',t('取消连接'));
  // 勾选只影响当前预览，确认时才保存范围并进入模拟同步。
  let plan;
  function preview(){
    const ids=selectedGroups(form);
    const excluded=db.groups.filter(g=>!ids.has(g.id));
    const excludedNames=new Set(excluded.map(g=>g.name));
    const remote=cloud.filter(g=>!excludedNames.has(g.name));
    const local=db.groups.filter(g=>ids.has(g.id)).map(g=>({name:g.name,items:g.items.map(bookOf)}));
    const count=groups=>new Set(groups.flatMap(g=>g.items.map(b=>b.url))).size;
    const {titles,groups,notes,conflicts}=firstMergePreview(remote,local);
    plan={titles,groups,notes,conflicts,excluded,ids};
    form.querySelector('.merge-notes').innerHTML=Array.from(conflicts,([url,{local,remote}],i)=>
      `<fieldset class="edit-choice"><legend>${esc(titles.get(url))} · ${t('选择要保留的备注')}</legend>
        <label class="restore-note"><input type="radio" required name="choice-${i}" value="local"><span><strong>${t('本机备注')}</strong>${esc(local)}</span></label>
        <label class="restore-note"><input type="radio" required name="choice-${i}" value="remote"><span><strong>${t('云端备注')}</strong>${esc(remote)}</span></label>
      </fieldset>`).join('');
    const here=count(local),there=count(remote);
    const submit=form.querySelector('[type=submit]');
    submit.disabled=!ids.size;
    submit.textContent=here&&there?t('确认合并'):t('确认同步');
    form.querySelector('.counts').textContent=ids.size?t('参与同步的书签中，本机有 {0} 条，云端有 {1} 条。',here,there):'';
    form.querySelector('.merge-rule').hidden=!here||!there;
    form.querySelector('.notice').textContent=!ids.size?t('未选择分类，不会上传。'):here&&there?
      t('两边有 {0} 个相同网址，合并后共 {1} 条书签。',here+there-titles.size,titles.size):
      t('确认后才会同步所选分类。');
  }
  function confirm(data){
    const {titles,groups,notes,conflicts,excluded,ids}=plan;
    if(!ids.size)return false;
    let i=0;
    for(const [url,values] of conflicts)notes.set(url,values[data.get('choice-'+i++)]);
    change(()=>{
      db.synced=true;
      db.excludedGroups=excluded.map(g=>g.id);
    });
    const rows=Array.from(groups,([name,urls])=>
      `<div><strong>${esc(name)}</strong><p class="muted">${Array.from(urls,url=>esc(titles.get(url))+
        (notes.has(url)?' · '+esc(notes.get(url)):'')).join(t('、'))||t('暂无书签')}</p></div>`).join('');
    modal(t('合并结果演示'),`<p>${t('共 {0} 条书签，分布在 {1} 个分类中。',titles.size,groups.size)}</p><div class="file-list merge-list">${rows}</div>`+intro);
    return false;
  }
  form.onchange=event=>{if(event.target.name==='included')preview()};
  preview();
  form.querySelector('[data-do=close]').focus();
}

function moveCategory(id,step){
  const list=displayGroups().slice(),i=list.indexOf(group(id));
  if(i+step<0||i+step>=list.length)return;
  list.splice(i+step,0,...list.splice(i,1));
  change(()=>saveGroupOrder(list));
}
function remove(list,id,msg){
  dialog.close();
  change(()=>list.splice(list.indexOf(find(list,id)),1),msg,true);
}
function deleteBook(id){
  const current=owner(id),book=bookOf(find(current.items,id));
  const groups=groupsFor(book.id);
  function remove(onlyCurrent){
    hideToast();
    const positions=(onlyCurrent?[current]:groups).map(g=>{
      const index=g.items.findIndex(e=>e.bookId===book.id);
      const local=db.deviceOrders?.[g.id],localIndex=local?.indexOf(g.items[index].id);
      return {groupId:g.id,index,entry:g.items[index],next:g.items[index+1]?.id,localIndex,localNext:local?.[localIndex+1]};
    });
    const removal={id:uid(),book,positions,deletedAt:Date.now()};
    if(onlyCurrent)removal.removedFrom=current.name;
    change(()=>{
      for(const p of positions)group(p.groupId).items.splice(p.index,1);
      if(!onlyCurrent){
        (db.trash??=[]).push(removal);
        delete db.books[book.id];
      }
    });
    showDeletion(removal);
  }
  if(groups.length===1)return remove(false);
  const others=esc(categoryNames(groups.filter(g=>g!==current)));
  const form=modal(t('删除书签'),
    `<p>${t('除了「{0}」，以下分类也在使用「{1}」。',esc(current.name),esc(book.title))}</p>
     <p class="notice">${others}</p>
     <p class="muted">${t('“同时删除”会从全部 {0} 个分类中删除这条书签。两种操作均可在 7 秒内撤销。',groups.length)}</p>`,
    ()=>remove(false),t('同时删除'),'',t('全都不删除'));
  cards.addRemovalOption(form,current.name,()=>{remove(true);dialog.close()});
}

// 每次删除单独计时，只恢复受影响的入口，保留这段时间内的其他修改。
function showDeletion(removal){
  const {id,book,removedFrom,deletedAt}=removal;
  const notice=document.createElement('div');
  notice.className='message deletion';
  notice.dataset.id=id;
  const message=removedFrom?t('已从「{0}」移除「{1}」',removedFrom,book.title):t('已将「{0}」移至回收站',book.title);
  notice.innerHTML=`<span class="ellipsis">${esc(message)}</span><button type="button" data-do="undo">${t('撤销')}</button>`;
  $('#messages').append(notice);
  const expires=deletedAt+7000;
  const timer=setTimeout(()=>notice.remove(),7000);
  notice.querySelector('button').onclick=e=>{
    e.stopPropagation();
    clearTimeout(timer);notice.remove();
    if(Date.now()<expires)restoreBook(removal,true);
  };
}
function trashDialog(message){
  cards.showTrash(modal,db,sampleName('待整理'),message);
}
function clearTrash(){
  if(!db.trash?.length)return;
  const ids=new Set(db.trash.map(item=>item.id));
  const wasVolatile=volatile;
  // 原型没有版本号，重读后只清理当前弹窗列出的记录。
  if(!volatile){
    try{db=JSON.parse(localStorage.getItem(KEY))||db}
    catch{return invalid(t('清空失败，请重试。'))}
  }
  const before=db.trash||[];
  db.trash=before.filter(item=>!ids.has(item.id));
  persist();
  if(volatile){
    db.trash=before;
    volatile=wasVolatile;
    storageNotice();
    return invalid(t('清空失败，请重试。'));
  }
  if(undo)hideToast();
  for(const el of document.querySelectorAll('.deletion')){
    if(ids.has(el.dataset.id))el.remove();
  }
  render();
  trashDialog();
}
function restoreBook(removal,quick=false,choice){
  const {id,book,positions,removedFrom}=removal;
  // 沿用其他页面已保存的分类和书签，但不能丢掉当前页面尚未写入的修改。
  if(!volatile){
    try{db=JSON.parse(localStorage.getItem(KEY))||db}
    catch{volatile=true}
  }
  if(!removedFrom&&!db.trash?.some(item=>item.id===id)){
    render();
    if(!quick)trashDialog();
    return;
  }
  const current=removedFrom?db.books[book.id]:booksByUrl().get(book.url)||book;
  if(!current)return toast(t('书签已删除，无法恢复此分类中的副本'));
  if(!removedFrom&&current.note&&book.note&&current.note!==book.note&&
      (choice?.id!==current.id||choice.note!==current.note)){
    return cards.chooseRestoreNote(modal,current,book,source=>
      restoreBook(removal,false,{source,id:current.id,note:current.note}));
  }
  const destinations=positions.filter(p=>group(p.groupId));
  if(removedFrom&&!destinations.length)return toast(t('原分类已删除，无法恢复到原位置'));
  change(()=>{
    if(!removedFrom){
      if(book.note&&(!current.note||choice?.source==='trash'))current.note=book.note;
      db.trash=db.trash.filter(item=>item.id!==id);
      db.books[current.id]=current;
      if(!destinations.length){
        const name=sampleName('待整理');
        let g=db.groups.find(item=>item.name===name);
        if(!g){
          g={id:uid(),name,glyph:'folder',items:[]};
          db.groups.push(g);
        }
        destinations.push({groupId:g.id,index:g.items.length,entry:positions[0].entry});
      }
    }
    for(const p of destinations){
      const g=group(p.groupId);
      if(containsUrl(g,current.url))continue;
      const next=g.items.findIndex(e=>e.id===p.next);
      g.items.splice(next<0?p.index:next,0,{...p.entry,bookId:current.id});
      const local=db.deviceOrders?.[g.id];
      if(local){
        const nextLocal=local.indexOf(p.localIndex===undefined?p.next:p.localNext);
        local.splice(nextLocal<0?(p.localIndex??p.index):nextLocal,0,p.entry.id);
      }
    }
  },quick?t('已撤销删除'):'');
  if(!quick){
    $(`.deletion[data-id="${CSS.escape(id)}"]`)?.remove();
    trashDialog(volatile?t('浏览器未能保存数据，刷新将丢失本次修改'):t('已恢复「{0}」',current.title));
  }
}
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-do]');
  menu.hidden=true;
  if(!target)return;
  const {do:action,id}=target.dataset;
  switch(action){
    case 'close':dialog.close();break;
    case 'view':dialog.close();previewLogo='a';setView(id);break;
    case 'settings':settings();break;
    case 'trash':trashDialog();break;
    case 'emptyTrash':clearTrash();break;
    case 'restore':restoreBook(find(db.trash,id));break;
    case 'syncOptions':syncOptions();break;
    case 'sync':sync();break;
    case 'editSyncDemo':editSyncDemo(id);break;
    case 'deleteSyncDemo':deleteSyncDemo(id);break;
    case 'orderSyncDemo':orderSyncDemo();break;
    case 'recoveryDemo':recoveryDemo();break;
    case 'reset':
      modal(t('恢复示例数据'),`<p>${future?t('将清除这份原型中导入和编辑的书签、分类、回收站、待办、便签及显示设置。浏览器原有书签不受影响。'):t('将重置本原型的书签、分类、回收站和显示设置。浏览器原有书签不受影响。')}</p>`,()=>{
        document.querySelectorAll('.deletion').forEach(el=>el.remove());
        change(()=>{db=linkBookmarks(seed());collapsed.clear();setView(future?'home':'books')},t('已恢复示例数据'),true);
      },t('确认恢复'));break;
    case 'undo':undo?.();break;
    case 'filter':filter=future?id:cards.selectFilter(id);render();if(!future)cards.showFilterStart();break;
    case 'taskFilter':taskFilter=id;render();break;
    case 'fold':
      if(term){toast(t('清空搜索后即可折叠分类'));break}
      if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);
      render();area.querySelector(`[data-do="fold"][data-id="${id}"]`)?.focus({preventScroll:true});break;
    case 'category':editCategory(id);break;
    case 'catMenu':{
      const groups=displayGroups();
      showMenu(target,[
        ['quickAdd','plus',t('添加书签')],['category','edit',t('重命名分类')],
        ...(group(id)!==groups[0]?[['moveUp','up',t('上移分类')]]:[]),
        ...(group(id)!==groups.at(-1)?[['moveDown','down',t('下移分类')]]:[]),
        ['deleteCategory','trash',t('删除分类')]
      ]);break;
    }
    case 'moveUp':moveCategory(id,-1);break;
    case 'moveDown':moveCategory(id,1);break;
    case 'deleteCategory':removeCategory(id);break;
    case 'import':importBooks();break;
    case 'export':
      window.exportBookmarks({ groups: displayGroups(), entries: g => usesLocalOrder(g) ? localEntries(g) : g.items, bookOf, esc, invalid, modal, dialog });
      break;
    case 'book':editBook(id);break;
    case 'quickAdd':editBook(null,id);break;
    case 'copyBook':addCopy(id);break;
    case 'bookToTask':editTask(null,bookOf(find(owner(id).items,id)));break;
    case 'deleteBook':deleteBook(id);break;
    case 'task':editTask(id);break;
    case 'check':
      change(()=>{const item=find(db.tasks,id);item.done=!item.done});
      area.querySelector(`[data-do="check"][data-id="${id}"]`)?.focus({preventScroll:true});break;
    case 'deleteTask':remove(db.tasks,id,t('待办已删除'));break;
    case 'note':editNote(id);break;
    case 'deleteNote':remove(db.notes,id,t('便签已删除'));break;
  }
});
document.addEventListener('contextmenu', event => {
  if (!event.defaultPrevented) { menu.hidden = true; }
});
window.addEventListener('resize',()=>menu.hidden=true);
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(!menu.hidden){
    if(e.key==='Escape'){menu.hidden=true;cards.focusTrigger();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const pos=[...menu.children].indexOf(document.activeElement);
      menu.children[(pos+menu.children.length+(e.key==='ArrowDown'?1:-1))%menu.children.length].focus();return;
    }
    if(e.key==='Tab')menu.hidden=true;
  }
  const ctrlFind=e.ctrlKey&&!e.shiftKey&&(e.key==='f'||e.key==='F'||e.code==='KeyF');
  const plainSlash=!e.ctrlKey&&e.key==='/'&&document.activeElement!==query;
  if(view!=='guide'&&!e.isComposing&&!e.metaKey&&!e.altKey&&(ctrlFind||plainSlash)){
    e.preventDefault();
    menu.hidden=true;
    query.focus();
    query.select();
  }
  if(e.key==='Escape'){clearSearch();query.blur();render()}
});
query.addEventListener('input',()=>{term=query.value.trim().toLocaleLowerCase();render()});

// 拖动标题调整分类，拖动书签调整顺序或移入其他分类。待办按纵向排序。
function clearTarget(){
  area.querySelectorAll('.before,.after,.dropcat').forEach(el=>el.classList.remove('before','after','dropcat'));
}
function endDrag(){
  clearTarget();area.querySelector('.dragging')?.classList.remove('dragging');drag=null;
}
area.addEventListener('dragstart',e=>{
  const el=e.target.closest('[draggable=true]');
  if(!el||term){e.preventDefault();return}
  const type=el.dataset.book?'book':el.dataset.task?'task':'group';
  const id=el.dataset[type]||el.dataset.id;
  drag={type,id};
  e.dataTransfer.setData('text/plain',id);
  e.dataTransfer.effectAllowed='move';
  menu.hidden=true;
  (type==='group'?el.closest('.chunk'):el).classList.add('dragging');
});
function dropTarget(e){
  const {type,id}=drag;
  const el=e.target.closest(type==='task'?'[data-task]':type==='group'?'[data-group]':'[data-book],[data-group]');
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
  let source=type==='group'?displayGroups().slice():db.tasks,dest=source,localTarget;
  if(type==='book'){
    source=owner(id).items;
    const g=group(el.closest('[data-group]').dataset.group);
    if(source!==g.items&&containsUrl(g,bookOf(find(source,id)).url))return toast(t('目标分类已有这个网址，书签保留在原位'));
    dest=g.items;collapsed.delete(g.id);
    if(usesLocalOrder(g)){
      localTarget=g;dest=localEntries(g);
      if(source===g.items)source=dest;
    }
  }
  change(()=>{
    const [entry]=source.splice(source.indexOf(find(source,id)),1);
    const index=target?dest.indexOf(find(dest,target))+Number(after):dest.length;
    dest.splice(index,0,entry);
    if(type==='group')saveGroupOrder(dest);
    if(localTarget){
      if(source!==dest)localTarget.items.push(entry);
      db.deviceOrders[localTarget.id]=dest.map(e=>e.id);
    }
  },t('已调整顺序'),true);
});
area.addEventListener('dragend',endDrag);
$('#lens').innerHTML=icon('search');
render();
// 首屏显示后重读已保存的副本，避免清理时写回另一标签页修改前的旧数据。
function checkTrash(){
  if(volatile)return;
  try{
    const saved=JSON.parse(localStorage.getItem(KEY));
    if(!saved)return;
    if(window.pruneTrash(saved))localStorage.setItem(KEY,JSON.stringify(saved));
    db.trash=saved.trash;
    db.lastTrashCheck=saved.lastTrashCheck;
  }catch{return toast(t('回收站清理失败，下次打开时重试。'))}
  if(dialog.open&&dialog.querySelector('.trash-list'))trashDialog();
}
if(db.trash?.length&&db.lastTrashCheck!==new Date().toDateString()){
  // 获得清理锁后再让出一轮事件循环，让其他页面刚写入的数据有机会送达。
  async function afterPaint(){
    await new Promise(resolve=>setTimeout(resolve,0));
    checkTrash();
  }
  requestAnimationFrame(()=>navigator.locks?navigator.locks.request(KEY+'.trash',afterPaint):afterPaint());
}
})();
