// 原型与本地版共用书签横条。分类选择与点击次数单独保存在本机，不写入书签副本。
window.createBookmarkView = function ({ key, area, menu, bookmarkMenuItems, books, groupsFor, selectedGroup, searching, web, esc, button, icon, toast, loadIcons }) {
  const { t } = window.PageLodgeI18n;
  const filterKey = key + '.filter', countsKey = key + '.clicks';
  function lastFilter() {
    try { return localStorage.getItem(filterKey) || ''; } catch { return ''; }
  }
  function selectFilter(id) {
    try { localStorage.setItem(filterKey, id); }
    catch { toast(t('仅本次页面有效，无法保存偏好')); }
    return id;
  }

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
  function tileArt(host, title) {
    const palette = Object.hasOwn(swatch, host) ? swatch[host] :
      [fallback[[...host].reduce((v,c) => v + c.codePointAt(0), 0) % fallback.length]];
    const tint = (tone, n) => `color-mix(in srgb, ${tone} ${n}%, var(--tile-base))`;
    const paint = palette.length === 1
      ? `radial-gradient(ellipse 55% 135%, ${tint(palette[0], 10)}, ${tint(palette[0], 4.5)})`
      : `linear-gradient(110deg, ${palette.map((c, i) => tint(c, i === 0 || i === palette.length - 1 ? 6 : 10)).join(',')})`;
    const art = window.siteIcon(host) || `<span class="initial">${esc(Array.from(title)[0]?.toUpperCase())}</span>`;
    return { style: `--paint:${paint};--tone:${palette[0]}`,
      content: `<span class="site" aria-hidden="true">${art}</span><span class="ellipsis">${esc(title)}</span>` };
  }
  function sampleBookmark(host, title) {
    const art = tileArt(host, title);
    return `<div class="tile" style="${art.style}"><div class="sample">${art.content}</div></div>`;
  }
  // 两处共用书签菜单，只有分类中的入口可拖拽。
  function card(item, entryId) {
    const safe = web(item.url);
    if (!safe) return '';
    const art = tileArt(new URL(safe).hostname.replace(/^www\./, ''), item.title);
    const drag = entryId ? ` draggable="true" data-book="${esc(entryId)}"` : '';
    const controls = `aria-haspopup="menu" aria-keyshortcuts="Shift+F10" aria-description="${esc(t('右键或按 Shift + F10 管理书签'))}"`;
    return `<div class="tile" style="${art.style}"${drag}>
      <a href="${esc(safe)}" data-book-id="${esc(item.id)}" ${controls} draggable="false" title="${esc(item.title)} · ${esc(safe)}" target="_blank" rel="noopener noreferrer">${art.content}</a>
    </div>`;
  }
  const tile = entry => card(books()[entry.bookId], entry.id);

  // 分类按钮沿用原来的定位。书签右键菜单跟随指针，键盘则以当前链接为锚点。
  let trigger, menuScrollX, menuScrollY;
  function showMenu(anchor, items, point, id = anchor.dataset.id) {
    trigger = anchor;
    menuScrollX = scrollX;
    menuScrollY = scrollY;
    menu.innerHTML = items.map(([act, glyph, text]) =>
      button(act, glyph, text, id, act.startsWith('delete') ? 'danger' : '')).join('');
    for (const el of menu.children) el.setAttribute('role', 'menuitem');
    menu.hidden = false;
    menu.style.left = menu.style.top = '0px';
    const rect = anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const left = point ? point.clientX : rect.right - width;
    const below = point ? point.clientY : rect.bottom + 4;
    const above = point ? point.clientY - height : rect.top - height - 4;
    const top = below + height + 8 <= innerHeight ? below : above;
    menu.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + 'px';
    menu.firstElementChild.focus({ preventScroll: true });
  }

  function openBookMenu(event) {
    const card = event.target.closest('.tile');
    const link = card?.querySelector('a[data-book-id]');
    if (!link || !area.contains(card)) return;
    event.preventDefault();
    const items = bookmarkMenuItems();
    if (!items) return;
    let entryId = card.dataset.book;
    if (!entryId) {
      // 推荐不另建入口。优先使用当前选中的所属分类，否则按显示顺序找第一个。
      const groups = groupsFor(link.dataset.bookId);
      const source = groups.find(g => g.id === selectedGroup()) ?? groups[0];
      entryId = source?.items.find(entry => entry.bookId === link.dataset.bookId)?.id;
      if (!entryId) return;
    }
    const point = event.type === 'contextmenu' && event.button === 2 ? event : null;
    showMenu(link, items, point, entryId);
  }
  area.addEventListener('contextmenu', openBookMenu);
  // 定位到屏幕外的书签后，之前的滚动事件可能晚于右键到达。
  window.addEventListener('scroll', () => {
    if (scrollX !== menuScrollX || scrollY !== menuScrollY) menu.hidden = true;
  });
  area.addEventListener('keydown', event => {
    if (event.key === 'F10' && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      openBookMenu(event);
    }
  });

  // 同次数按最近点击顺序排列。仅保留每条书签的标识和累计次数，无需访问时间或明细。
  let counts = [];
  function readCounts() {
    try {
      const pairs = JSON.parse(localStorage.getItem(countsKey) || '[]');
      return pairs.filter(([id, n]) => typeof id === 'string' && Number.isSafeInteger(n) && n > 0);
    } catch { return counts; }
  }
  function showRecommendations() {
    const tools = area.querySelector('.book-tools');
    if (!tools || searching()) return;
    const items = books();
    const top = counts.filter(([id]) => Object.hasOwn(items, id))
      .sort((a, b) => b[1] - a[1]).slice(0, 10);
    const previous = area.querySelector('.recommendations');
    const focused = previous?.contains(document.activeElement) && document.activeElement.dataset.bookId;
    previous?.remove();
    if (!top.length) return;
    tools.insertAdjacentHTML('afterend', `<section class="chunk recommendations">
      <div class="head"><div class="title"><h2>${t('推荐')}</h2>${icon('spark')}</div></div>
      <div class="tiles">${top.map(([id]) => card(items[id])).join('')}</div>
    </section>`);
    const section = tools.nextElementSibling;
    loadIcons?.(section);
    if (focused) section.querySelector(`[data-book-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  function record(event) {
    if (event.defaultPrevented || event.button !== (event.type === 'click' ? 0 : 1)) return;
    const link = event.target.closest('a[data-book-id]');
    if (!link) return;
    const id = link.dataset.bookId;
    // 多标签页先后打开书签时，取最新计数后再累加，不干预链接本身的跳转。
    const increment = () => {
      const next = new Map(readCounts());
      const n = next.get(id) || 0;
      next.delete(id);
      counts = [[id, n + 1], ...next];
      try { localStorage.setItem(countsKey, JSON.stringify(counts)); }
      catch { toast(t('仅本次页面有效，无法保存偏好')); }
      showRecommendations();
    };
    if (navigator.locks) navigator.locks.request(countsKey, increment);
    else setTimeout(increment, 0);
  }
  if (key) {
    counts = readCounts();
    area.addEventListener('click', record);
    area.addEventListener('auxclick', record);
    window.addEventListener('storage', event => {
      if (event.key !== countsKey && event.key !== null) return;
      counts = readCounts();
      showRecommendations();
    });
  }
  function rendered() {
    loadIcons?.(area);
    if (key) showRecommendations();
  }
  return { lastFilter, selectFilter, tile, sampleBookmark, rendered, showMenu, focusTrigger: () => trigger.focus() };
};
