// 交互原型只操作当前浏览器中的独立副本。
(() => {
'use strict';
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
const today = () => new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
function seed(){
  const groups=[
    ['常用书签','spark',[['ChatGPT','chatgpt.com'],['Gmail','mail.google.com'],['Google 云端硬盘','drive.google.com'],['Notion','notion.so'],['GitHub','github.com'],['Figma','figma.com'],['YouTube','youtube.com'],['Google 翻译','translate.google.com']]],
    ['办公协作','brief',[['Google 日历','calendar.google.com'],['Google 文档','docs.google.com'],['Slack','slack.com'],['Trello','trello.com']]],
    ['设计灵感','pen',[['Dribbble','dribbble.com'],['Unsplash','unsplash.com'],['Pinterest','pinterest.com'],['Behance','behance.net']]],
    ['开发工具','code',[['CodePen','codepen.io'],['MDN 参考文档','developer.mozilla.org']]],
    ['生活娱乐','tea',[['Spotify','open.spotify.com'],['哔哩哔哩','bilibili.com']]]
  ];
  return {compact:false,landscape:true,groups:groups.map(([name,glyph,items])=>({
    id:uid(),name,glyph,items:items.map(([title,host])=>({id:uid(),title,url:'https://'+host+'/'}))
  })),tasks:['整理本周项目进度','确认首页设计稿','预约周五的会议室','回复合作邮件'].map((title,i)=>({id:uid(),title,done:i===3,flag:i===0,url:i===1?'https://figma.com/':''})),
  notes:[{id:uid(),title:'周会备忘',body:'周三 10:00，二楼小会议室。\n记得带上新版原型和反馈清单。',color:'杏黄',date:today(),pin:true},
    {id:uid(),title:'周末散步路线',body:'平江路 → 相门城墙 → 耦园\n傍晚去河边喝一杯茶。',color:'水青',date:today(),pin:false}]};
}
const KEY='pagelodge.demo.v1';
let db, volatile=false;
try{db=JSON.parse(localStorage.getItem(KEY))}catch{volatile=true}
db ||= seed();
let previewLogo='a',view=location.hash==='#guide'?'guide':'home', filter='', term='', collapsed=new Set(), taskFilter='全部',toastTimer,undo,drag;
function persist(){
  try{localStorage.setItem(KEY,JSON.stringify(db));volatile=false}
  catch{volatile=true}
  document.querySelector('footer span:last-child').textContent=volatile?'仅本次页面有效，刷新会丢失修改':'仅保存在此浏览器';
}
function toast(text,restore){
  clearTimeout(toastTimer);
  const el=$('#toast');
  undo=restore;
  el.innerHTML=esc(volatile?'浏览器未能保存数据，刷新将丢失本次修改':text)+(undo?'<button data-do="undo">撤销</button>':'');
  el.hidden=false;
  toastTimer=setTimeout(()=>{el.hidden=true;undo=null},restore?7000:3000);
}
function change(fn,msg,allowUndo=false){
  const before=allowUndo?structuredClone(db):null;
  fn();persist();render();
  if(msg)toast(msg,before?()=>{db=before;filter='';collapsed.clear();persist();render();toast('已撤销')}:null);
  else if(undo){undo=null;$('#toast').hidden=true}
}
function setView(next){
  view=next;term='';filter='';query.value='';taskFilter='全部';
  render();window.scrollTo(0,0);
}
function clock(){
  const now=new Date();
  $('#clock').textContent=now.toTimeString().slice(0,5);
  $('#date').textContent=today()+'　星期'+'日一二三四五六'[now.getDay()];
}
clock();setInterval(clock,10000);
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
  const palette=swatch[host]||[fallback[[...host].reduce((v,c)=>v+c.codePointAt(0),0)%fallback.length]];
  const tint=(tone,n)=>`color-mix(in srgb, ${tone} ${n}%, white)`;
  const paint=palette.length>1?`linear-gradient(110deg,${palette.map(c=>tint(c,8)).join(',')})`:
    `radial-gradient(ellipse at 50% 50%,${tint(palette[0],9)},${tint(palette[0],5.5)})`;
  const art=window.siteIcon(host)||`<span class="initial">${esc(Array.from(title)[0]?.toUpperCase())}</span>`;
  return {style:`--paint:${paint};--tone:${palette[0]}`,content:`<span class="site">${art}</span><span class="ellipsis">${esc(title)}</span>`};
}
window.sampleBookmark=(host,title)=>{
  const art=tileArt(host,title);
  return `<div class="tile" style="${art.style}"><div class="sample">${art.content}</div></div>`;
};
function tile(item){
  const safe=web(item.url);
  if(!safe)return '';
  const art=tileArt(domain(safe),item.title);
  return `<div class="tile" style="${art.style}" draggable="true" data-book="${item.id}">
    <a href="${esc(safe)}" draggable="false" title="${esc(item.title)} · ${esc(safe)}" target="_blank" rel="noopener noreferrer">${art.content}</a>
    ${button('bookMenu','dots','管理书签',item.id,'icon more')}</div>`;
}
const bookActions = ()=>`<div class="sub-actions">${button('book','plus','添加书签','','action primary')}</div>`;
function bookList(full){
  const showing=db.groups.filter(g=>!full||!filter||g.id===filter).map(g=>({...g,items:g.items.filter(b=>match(b.title,b.url,g.name))})).filter(g=>g.items.length||!term);
  const groupBlocks=showing.map((g,i)=>{
    const folded=!term&&collapsed.has(g.id);
    const simplify=!i&&!full;
    return `<section class="chunk" data-group="${g.id}">
      <div class="head">
        <button class="title" data-do="fold" data-id="${g.id}" aria-expanded="${!folded}" draggable="${!term&&!filter}" title="${esc(g.name)} · 拖动标题调整分类顺序">
          <h2>${esc(g.name)}</h2>${icon(g.glyph)}<span class="fold" style="${folded?'opacity:1;transform:rotate(-90deg)':''}">${icon('down')}</span>
        </button>
        <div class="sub-actions"><div class="minor">
          ${simplify?'':button('quickAdd','plus','添加到此分类',g.id)}
          ${button('catMenu','dots','管理分类',g.id)}</div>${simplify?bookActions():''}</div>
      </div>
      <div class="tiles" ${folded?'hidden':''}>${g.items.map(tile).join('')||button('quickAdd','','添加第一条书签',g.id,'empty')}</div>
    </section>`;
  }).join('');
  return `<div class="board ${full?'full':''}">${full?`<div class="head"><h1>我的书签</h1>${bookActions()}</div><div class="filters">
    ${[{name:'全部',id:''},...db.groups].map(g=>button('filter','',g.name,g.id,'filter'+(g.id===filter?' active':''))).join('')}
    ${button('category','plus','新建分类')}</div>`:''}
    ${groupBlocks || '<div class="empty">没有匹配的书签</div>'}
    ${!term&&!full?button('category','plus','新建分类','','create-cat'):''}
    </div>`;
}
function tasks(full){
  const visible=db.tasks.filter(t=>match(t.title,t.url)&&(!full||taskFilter==='全部'||(taskFilter==='已完成')===t.done));
  const list=full?visible:visible.slice(0,4);
  const heading=full?'待办清单':'今日待办';
  return `<section class="${full?'board full':'panel'}"><div class="head">
    <div class="heading">${icon('todos')}<h2>${heading}</h2><span class="chip">${db.tasks.filter(t=>t.done).length}/${db.tasks.length}</span></div>
    ${button('task','plus','添加待办','',full?'action primary':'icon')}</div>
    ${full?`<div class="filters">${['全部','未完成','已完成'].map(v=>button('taskFilter','',v,v,'filter'+(v===taskFilter?' active':''))).join('')}</div>`:''}
    <div>${list.map(t=>`<div class="todo ${t.done?'checked':''}" data-task="${t.id}" draggable="true">
      <button data-do="check" data-id="${t.id}" class="check" role="checkbox" aria-checked="${t.done}" aria-label="${t.done?'取消完成':'完成待办'}">${t.done?icon('check'):''}</button>
      <button data-do="task" data-id="${t.id}" class="task-text">${esc(t.title)}</button>
      ${t.url&&web(t.url)?`<a href="${esc(web(t.url))}" target="_blank" rel="noopener noreferrer" class="icon" title="打开关联网页" aria-label="打开关联网页">${icon('open')}</a>`:''}
      ${t.flag&&!t.done?`<span class="flag" title="重要">${icon('flag')}</span>`:''}</div>`).join('')||'<div class="empty">暂无匹配的待办</div>'}</div>
    ${full?'':button('view','','全部待办','todos','more-link').replace('</button>',icon('right')+'</button>')}</section>`;
}
function notes(full){
  const visible=db.notes.filter(n=>match(n.title,n.body)).sort((a,b)=>Number(b.pin)-Number(a.pin));
  return `<section class="${full?'board full':'panel'}"><div class="head">
    <div class="heading">${icon('notes')}<h2>随手便签</h2></div>${button('note','plus','添加便签','',full?'action primary':'icon')}</div>
    <div class="notes">${(full?visible:visible.slice(0,2)).map(n=>`<button class="note" data-do="note" data-id="${n.id}" style="--note:${colors[n.color]}">
      <strong>${esc(n.title)}</strong>${n.pin?icon('pin'):''}<span class="note-text">${esc(n.body)}</span><small>${esc(n.date)}</small></button>`).join('')||'<div class="empty">暂无匹配的便签</div>'}</div>
    ${!full&&visible.length>2?button('view','right','全部便签','notes','more-link'):''}</section>`;
}
function render(){
  const guide=view==='guide';
  document.title='页栈 · '+labels[view];
  $('#nav').innerHTML=['home','books','todos','notes'].map(k=>button('view',k,labels[k],k,k===view?'active':'')).join('');
  $('#tools').innerHTML=button('sync',db.synced?'cloud':'computer',db.synced?'模拟同步':'本地模式','','link-button')+
    '<span class="rule"></span>'+button('settings','settings','设置');
  $('.scene').hidden=guide;
  document.body.classList.toggle('compact',db.compact);
  $('.scenery').hidden=!db.landscape;
  query.placeholder=view==='home'?'搜索书签、待办和便签':view==='books'?'搜索书签、网址和分类':'搜索'+labels[view];
  if(guide)window.renderGuide(area,previewLogo,id=>{previewLogo=id;render()});
  else area.innerHTML=view==='home'?`<div class="desk">${bookList(false)}<aside class="side">${tasks(false)}${notes(false)}</aside></div>`:
    view==='books'?bookList(true):view==='todos'?tasks(true):notes(true);
}

function modal(title,body,onSubmit,submitLabel='保存',left=''){
  dialog.innerHTML=`<form>
    <div class="head"><h2 id="dialog-title">${esc(title)}</h2>${button('close','x','关闭')}</div>
    ${body}<div class="error" role="alert" hidden></div>
    ${onSubmit?`<div class="dialog-actions">${left}${button('close','','取消','','action')}<button type="submit" class="action primary">${esc(submitLabel)}</button></div>`:''}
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
function categories(label,selected,omit){
  return `<label class="field">${label}<select name="group">${db.groups.filter(g=>g.id!==omit).map(g=>
    `<option value="${g.id}" ${g.id===selected?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`;
}
function clearSearch(){query.value='';term=''}
function editBook(id,category){
  const source=owner(id), item=source&&find(source.items,id);
  const form=modal(item?'编辑书签':'添加书签',
    field('网址','url',item?.url,'例如 example.com',true)+field('名称','title',item?.title,'留空时使用网站域名')+
    categories('所属分类',source?.id||category||filter),data=>{
      const url=web(data.get('url'));
      if(!url)return invalid('请填写有效的网页地址，支持 HTTP 和 HTTPS。');
      const dest=group(data.get('group'));
      change(()=>{
        const entry=item||{id:uid()};
        Object.assign(entry,{title:data.get('title').trim()||domain(url),url});
        if(source!==dest){
          if(source)source.items=source.items.filter(b=>b!==item);
          dest.items.push(entry);
        }
        clearSearch();if(filter)filter=dest.id;
        collapsed.delete(dest.id);
      },item?'书签已更新':'书签已添加');
    });
  const {url,title}=form.elements;
  url.onblur=()=>{if(!title.value.trim()&&web(url.value))title.value=domain(web(url.value))};
}
function editCategory(id){
  const g=group(id);
  modal(g?'重命名分类':'新建分类',field('分类名称','title',g?.name,'例如 资料查阅',true),data=>{
    const name=data.get('title').trim();
    if(!name)return invalid('请填写分类名称。');
    if(db.groups.some(other=>other!==g&&other.name===name))return invalid('已有同名分类，请换一个名称。');
    change(()=>{
      if(g)g.name=name;
      else{db.groups.push({id:uid(),name,glyph:'folder',items:[]});filter=''}
      clearSearch();
    },g?'分类名称已更新':'已新建分类');
  });
}
function removeCategory(id){
  const g=group(id);
  if(db.groups.length===1)return toast('请先新建一个分类，再移除最后一个分类');
  const count=g.items.length;
  modal('删除分类',`<p>确定删除「${esc(g.name)}」吗？</p>`+
    (count?`<p class="notice">其中的 ${count} 条书签会保留并移入以下分类。</p>`+categories('移到',null,id):''),data=>{
      change(()=>{
        if(count)group(data.get('group')).items.push(...g.items);
        db.groups=db.groups.filter(other=>other!==g);
        collapsed.delete(id);filter='';
      },'分类已删除',true);
    },count?'移动并删除':'删除分类');
}
const removeButton=(act,id)=>id?button(act,'trash','删除',id,'link-button danger left'):'';
function editTask(id,source={}){
  const task=find(db.tasks,id), value=task||source;
  modal(task?'编辑待办':'添加待办',
    field('待办事项','title',value.title,'需要完成什么？',true)+field('关联网址（可选）','url',value.url,'例如 example.com')+
    checkbox('flag','标为重要',value.flag),data=>{
      const title=data.get('title').trim(),input=data.get('url').trim(),url=input?web(input):'';
      if(!title)return invalid('请填写待办事项。');
      if(input&&!url)return invalid('请检查关联网址，支持 HTTP 和 HTTPS。');
      change(()=>{
        const next={title,url,flag:data.has('flag')};
        if(task)Object.assign(task,next);
        else db.tasks.unshift({id:uid(),done:false,...next});
        taskFilter='全部';clearSearch();
      },task?'待办已更新':'已添加到待办清单');
    },'保存',removeButton('deleteTask',id));
}
function editNote(id){
  const note=find(db.notes,id);
  const color=note?.color||'杏黄';
  const swatches=Object.entries(colors).map(([name,value])=>`<label style="--note:${value}" title="${name}">
    <input type="radio" name="color" aria-label="${name}" value="${name}" ${name===color?'checked':''}></label>`).join('');
  const form=modal(note?'编辑便签':'添加便签',
    field('标题','title',note?.title,'一句话概括',true)+
    `<label class="field">内容<textarea name="body" placeholder="写下你的想法">${esc(note?.body)}</textarea></label>
    <div class="setting"><div class="swatches" style="margin-top:0">${swatches}</div>${checkbox('pin','置顶',note?.pin)}</div>`+
    (note?button('noteToTask','todos','转为待办',id,'link-button'):''),data=>{
      const body=data.get('body').trim(),title=data.get('title').trim()||body.split('\n')[0];
      if(!title)return invalid('请填写标题或内容。');
      change(()=>{
        const next={title,body,color:data.get('color'),date:today(),pin:data.has('pin')};
        if(note)Object.assign(note,next);
        else db.notes.unshift({id:uid(),...next});
        clearSearch();
      },note?'便签已更新':'便签已添加');
    },'保存',removeButton('deleteNote',id));
  const convert=form.querySelector('[data-do="noteToTask"]');
  if(convert)convert.onclick=()=>{
    const data=new FormData(form);
    const title=data.get('title').trim()||data.get('body').trim().split('\n')[0];
    if(!title)return invalid('请填写标题或内容。');
    form.requestSubmit();
    editTask(null,{title});
  };
}
function importBooks(){
  window.openBookmarkImport({modal,db,esc,icon,commit(items){
    const names=new Map(db.groups.map(g=>[g.name,g]));
    change(()=>{
      for(const {title,url,folder} of items){
        if(!names.has(folder)){
          const g={id:uid(),name:folder,glyph:'folder',items:[]};
          db.groups.push(g);names.set(folder,g);
        }
        names.get(folder).items.push({id:uid(),title,url});
      }
      clearSearch();collapsed.clear();filter='';view='books';
    },`已导入 ${items.length} 条书签`,true);
  }});
}
function settings(){
  const row=(act,glyph,label,id='')=>`<button class="setting" type="button" data-do="${act}" data-id="${id}"><span class="row">${icon(glyph)}${label}</span>${icon('right')}</button>`;
  const toggle=(name,label,checked)=>`<label class="setting">${label}<input type="checkbox" name="${name}" ${checked?'checked':''}></label>`;
  const form=modal('设置',toggle('landscape','显示江南水乡插画',db.landscape)+toggle('compact','紧凑书签',db.compact)+
    row('view','guide','设计规范','guide')+row('import','import','导入 Chrome 书签')+row('sync','computer','同步演示')+
    row('reset','undo','恢复示例数据')+'<p class="notice">这是本地原型，书签、待办和便签仅保存在此浏览器。请使用测试数据。</p>');
  form.onchange=({target})=>change(()=>db[target.name]=target.checked);
}
function sync(){
  modal('同步演示','<p>当前原型只使用本地数据。</p><p class="notice">切换可预览顶部的同步标志。此操作不会登录 Google、上传数据或读取浏览器书签。</p>',
    ()=>change(()=>db.synced=!db.synced,'已切换演示状态'),db.synced?'返回本地模式':'模拟同步');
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
function moveCategory(id,step){
  const list=db.groups,i=list.indexOf(group(id));
  if(i+step>=0&&i+step<list.length)change(()=>list.splice(i+step,0,...list.splice(i,1)));
}
function remove(list,id,msg){
  dialog.close();
  change(()=>list.splice(list.indexOf(find(list,id)),1),msg,true);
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
    case 'sync':sync();break;
    case 'reset':
      modal('恢复示例数据','<p>将清除这份原型中导入和编辑的书签、分类、待办、便签及显示设置。浏览器原有书签不受影响。</p>',()=>{
        change(()=>{db=seed();collapsed.clear();setView('home')},'已恢复示例数据',true);
      },'确认恢复');break;
    case 'undo':undo?.();break;
    case 'filter':filter=id;render();break;
    case 'taskFilter':taskFilter=id;render();break;
    case 'fold':
      if(term){toast('清空搜索后即可折叠分类');break}
      if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);
      render();area.querySelector(`[data-do="fold"][data-id="${id}"]`)?.focus({preventScroll:true});break;
    case 'category':editCategory(id);break;
    case 'catMenu':
      showMenu(target,[
        ['quickAdd','plus','添加书签'],['category','edit','重命名分类'],
        ...(group(id)!==db.groups[0]?[['moveUp','up','上移分类']]:[]),
        ...(group(id)!==db.groups.at(-1)?[['moveDown','down','下移分类']]:[]),
        ['deleteCategory','trash','删除分类']
      ]);break;
    case 'moveUp':moveCategory(id,-1);break;
    case 'moveDown':moveCategory(id,1);break;
    case 'deleteCategory':removeCategory(id);break;
    case 'import':importBooks();break;
    case 'book':editBook(id);break;
    case 'quickAdd':editBook(null,id);break;
    case 'bookMenu':
      showMenu(target,[['book','edit','编辑书签'],['bookToTask','todos','添加到待办'],['deleteBook','trash','删除书签']]);break;
    case 'bookToTask':editTask(null,find(owner(id).items,id));break;
    case 'deleteBook':remove(owner(id).items,id,'书签已删除');break;
    case 'task':editTask(id);break;
    case 'check':
      change(()=>{const item=find(db.tasks,id);item.done=!item.done});
      area.querySelector(`[data-do="check"][data-id="${id}"]`)?.focus({preventScroll:true});break;
    case 'deleteTask':remove(db.tasks,id,'待办已删除');break;
    case 'note':editNote(id);break;
    case 'deleteNote':remove(db.notes,id,'便签已删除');break;
  }
});
window.addEventListener('scroll',()=>menu.hidden=true);
window.addEventListener('resize',()=>menu.hidden=true);
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(!menu.hidden){
    if(e.key==='Escape'){menu.hidden=true;trigger.focus();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const pos=[...menu.children].indexOf(document.activeElement);
      menu.children[(pos+menu.children.length+(e.key==='ArrowDown'?1:-1))%menu.children.length].focus();return;
    }
    if(e.key==='Tab')menu.hidden=true;
  }
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&view!=='guide'&&document.activeElement!==query){
    e.preventDefault();query.focus();query.select();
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
  let source=type==='task'?db.tasks:db.groups,dest=source;
  if(type==='book'){
    source=owner(id).items;
    const g=group(el.closest('[data-group]').dataset.group);
    dest=g.items;collapsed.delete(g.id);
  }
  change(()=>{
    const [entry]=source.splice(source.indexOf(find(source,id)),1);
    const index=target?dest.indexOf(find(dest,target))+Number(after):dest.length;
    dest.splice(index,0,entry);
  },'已调整顺序',true);
});
area.addEventListener('dragend',endDrag);
$('#lens').innerHTML=icon('search');
render();
})();
