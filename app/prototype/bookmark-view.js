// 每天按本机日期检查一次。仅清除时间明确且已超过 15 整天的记录。
window.pruneTrash = function (data, now = Date.now()) {
  const day = new Date(now).toDateString();
  if (!data.trash?.length || data.lastTrashCheck === day) return false;
  const cutoff = now - 15 * 86400000;
  data.trash = data.trash.filter(({ deletedAt }) =>
    !Number.isSafeInteger(deletedAt) || deletedAt <= 0 || deletedAt >= cutoff);
  data.lastTrashCheck = day;
  return true;
};

// 内置图标和 Chrome 缓存图标共用底色。让主色铺在标题下，辅色从右侧淡入。
window.bookmarkPaint = function (main, accent) {
  const tint = (color, percent, base = 'var(--tile-base)') =>
    `color-mix(in srgb, ${color} ${percent}%, ${base})`;
  if (!accent) {
    return `radial-gradient(ellipse 52% 145%, ${tint(main, 12)} 12%, ${tint(main, 10)} 46%, ${tint(main, 4)} 100%)`;
  }
  return `radial-gradient(ellipse 66% 160% at 30% 50%, ${tint(main, 12, 'transparent')} 10%, ${tint(main, 9, 'transparent')} 40%, transparent),
    radial-gradient(ellipse 57% 150% at 86% 50%, ${tint(accent, 7)}, var(--tile-base))`;
};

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

  // 吸顶后切换分类，从列表开头看起。保留未滚到分类栏时的页面位置。
  function showFilterStart() {
    const tools = area.querySelector('.book-tools');
    tools.querySelector('.active').focus({ preventScroll: true });
    const bar = tools.getBoundingClientRect();
    if (bar.top > 0) return;
    const first = tools.nextElementSibling.getBoundingClientRect();
    window.scrollBy(0, first.top - bar.bottom - parseFloat(getComputedStyle(tools).marginBottom));
  }

  // 换行或重新绘制后，保持选中的分类可见，只滚动筛选区。
  const filtersSize = new ResizeObserver(([{ target: filters }]) => {
    if (filters.scrollHeight > filters.clientHeight) {
      filters.querySelector('.active')?.scrollIntoView({ block: 'nearest', container: 'nearest' });
    }
  });
  // 浏览器会把吸顶栏背后的控件视为可见，反向按 Tab 时补足遮挡的距离。
  area.addEventListener('focusin', ({ target }) => {
    if (!key || !target.matches(':focus-visible') || !target.closest('.chunk')) return;
    const bar = area.querySelector('.book-tools').getBoundingClientRect();
    const gap = target.getBoundingClientRect().top - bar.bottom - 8;
    if (gap < 0) window.scrollBy(0, gap);
  });

  const swatch={
    'mail.google.com':['#df4444','#479961'],
    'drive.google.com':['#3884de','#1f9b67'],
    'figma.com':['#f16c45','#9650d5'],
    'calendar.google.com':['#477de5','#48a967'],
    'translate.google.com':['#4485ec','#768492'],
    'slack.com':['#dc4a7c','#20a180'],
    'chatgpt.com':['#656f70'],'notion.so':['#606668'],'github.com':['#606876'],'youtube.com':['#f33d36'],
    'docs.google.com':['#347bec'],'trello.com':['#1983ce'],'dribbble.com':['#eb5793'],'unsplash.com':['#626a69'],
    'pinterest.com':['#ed3b48'],'behance.net':['#1965e9'],'codepen.io':['#60666b'],'developer.mozilla.org':['#59636b','#3f84cc'],
    'open.spotify.com':['#21a85f'],'bilibili.com':['#f57195']
  };
  const fallback=['#287462','#4468a3','#975f26','#286a92','#805795'];
  function tileArt(host, title) {
    const palette = Object.hasOwn(swatch, host) ? swatch[host] :
      [fallback[[...host].reduce((v,c) => v + c.codePointAt(0), 0) % fallback.length]];
    const paint = window.bookmarkPaint(...palette);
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

  function addRemovalOption(form, groupName, remove) {
    const actions = form.querySelector('.dialog-actions');
    actions.classList.add('removal-options');
    actions.querySelector('[type="submit"]').classList.replace('primary', 'danger');
    actions.insertAdjacentHTML('beforeend', button('removeEntry', '', t('仅从「{0}」移除', groupName), '', 'action primary'));
    actions.querySelector('[data-do="removeEntry"]').onclick = remove;
  }

  function showTrash(modal, data, unfiledName, message = '') {
    const names = new Map(data.groups.map(g => [g.id, g.name]));
    const date = new Intl.DateTimeFormat(window.PageLodgeI18n.locale, { dateStyle: 'medium' });
    const rows = (data.trash || []).slice().reverse().map(({ id, book, positions, deletedAt }) => {
      const categories = positions.map(p => names.get(p.groupId)).filter(Boolean).join(t('、')) || unfiledName;
      const when = Number.isFinite(new Date(deletedAt).getTime()) ? t('删除于 {0}', date.format(deletedAt)) : '';
      return `<li class="trash-item">
        <div><strong class="ellipsis" title="${esc(book.title)}">${esc(book.title)}</strong>
          <span class="ellipsis muted" title="${esc(book.url)}">${esc(book.url)}</span>
          <small class="ellipsis" title="${esc(categories)}">${esc(t('恢复到 {0}', categories))}</small>
          <small class="muted">${esc(when)}</small></div>
        <button type="button" class="action" data-do="restore" data-id="${esc(id)}"
          aria-label="${esc(t('恢复「{0}」', book.title))}">${t('恢复')}</button>
      </li>`;
    }).join('');
    const form = modal(t('回收站'), `
      <p class="muted">${t('每天首次打开页栈时，自动清除已删除超过 15 天的内容。')}${rows ? '<br>' + t('手动清空后无法恢复。') : ''}</p>
      ${message ? `<p class="notice" role="status">${esc(message)}</p>` : ''}
      ${rows ? `<ul class="trash-list">${rows}</ul>` : `<p class="trash-empty muted" role="status">${t('回收站是空的')}</p>`}
      <div class="dialog-actions">
        <button type="button" class="action empty-trash" data-do="emptyTrash" ${rows ? '' : 'disabled'}>
          ${icon('trash')}${t('立刻马上清理')}</button>
        ${button('settings', '', t('返回设置'), '', 'action')}
      </div>`);
    form.querySelector('[data-do="close"]').focus({ preventScroll: true });
  }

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
  // 首次合并去重时沿用原来的本机推荐次数，不把使用记录放进同步库。
  function remapCounts(before, after) {
    const ids = new Map(Object.values(after).map(book => [book.url, book.id]));
    const current = readCounts();
    counts = current.map(([id, n]) => [ids.get(before[id]?.url) ?? id, n]);
    if (counts.some(([id], i) => id !== current[i][0])) {
      try { localStorage.setItem(countsKey, JSON.stringify(counts)); }
      catch { toast(t('仅本次页面有效，无法保存偏好')); }
    }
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
    if (!key) return;
    showRecommendations();
    filtersSize.disconnect();
    const filters = area.querySelector('.book-tools .filters');
    if (filters) filtersSize.observe(filters);
  }
  return { lastFilter, selectFilter, showFilterStart, remapCounts, tile, sampleBookmark, rendered, showMenu, addRemovalOption, showTrash, focusTrigger: () => trigger.focus() };
};
