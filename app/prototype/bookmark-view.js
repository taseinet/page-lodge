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
window.createBookmarkView = function ({ key, area, menu, bookmarkMenuItems, books, groupsFor, displayGroups, selectedGroup, searching, web, esc, button, icon, toast, loadIcons, willSyncNote }) {
  const { t } = window.PageLodgeI18n;
  window.PageLodgeI18n.register({
    '已收藏「{0}」，所在分类为{1}。': ['「{0}」はすでに{1}に保存されています。','“{0}” is already saved in {1}. '],
    '选择其他分类可添加副本，沿用原名称和备注。': ['別のカテゴリにも同じ名前とメモで追加できます。','Choose another category to add a copy with the same name and note.'],
    '备注（选填）': ['メモ（任意）','Note (optional)'],
    '备注最多 100 个字符，请缩短后再保存。': ['メモは100文字以内にしてください。','Shorten the note to 100 characters or fewer to save.'],
    '编辑原书签': ['登録済みのブックマークを編集','Edit existing bookmark'],
    '追加刚才填写的备注': ['入力したメモを追記','Append the note I just entered'],
    '保存修改': ['変更を保存','Save changes'],
    '放弃未保存的修改？': ['未保存の変更を破棄しますか？','Discard unsaved changes?'],
    '继续编辑': ['編集を続ける','Keep editing'],
    '放弃修改': ['変更を破棄','Discard changes'],
    '添加后，此书签及备注将同步到 Google 表格。': ['追加すると、このブックマークとメモが Google スプレッドシートに同期されます。','Adding this bookmark will sync it and its note to Google Sheets.'],
    '保存后，移入的书签及备注将同步到 Google 表格。': ['保存すると、移動したブックマークとメモが Google スプレッドシートに同期されます。','Saving will sync the moved bookmarks and their notes to Google Sheets.'],
    '移入后，此书签及备注将同步到 Google 表格。': ['移動すると、このブックマークとメモが Google スプレッドシートに同期されます。','Moving this bookmark will sync it and its note to Google Sheets.'],
    '恢复后，此书签及备注将同步到 Google 表格。': ['復元すると、このブックマークとメモが Google スプレッドシートに同期されます。','Restoring this bookmark will sync it and its note to Google Sheets.'],
    '选择要保留的备注': ['残すメモを選択','Choose which note to keep'],
    '现有书签': ['現在のブックマーク','Current bookmark'],
    '回收站中的书签': ['ゴミ箱のブックマーク','Bookmark in trash'],
    '请选择要保留的备注。': ['残すメモを選択してください。','Choose which note to keep.'],
    '此书签也在已勾选的分类中。从任一入口修改名称、网址或备注都会同步。': ['同期対象のカテゴリにもあるため、どこで変更しても名前、URL、メモが同期されます。','This bookmark is also in a synced category. Changes to its name, URL or note will sync from any copy. '],
    '该域名下有 {0} 条相关书签': ['関連ブックマーク（{0} 件）','Related bookmarks ({0})'],
    '查看全部': ['すべて表示','Show all'],
    '收起': ['折りたたむ','Show less'],
    '在新标签页打开': ['新しいタブで開く','Open in a new tab'],
    '显示备注': ['メモを表示', 'Show note'],
    '显示书签名称': ['ブックマーク名を表示', 'Show bookmark name'],
    '收起备注': ['メモを閉じる', 'Hide note'],
    '查找分类': ['カテゴリを検索', 'Find a category'],
    '没有匹配的分类': ['一致するカテゴリがありません', 'No matching categories']
  });

  // 只在添加表单首次需要时建立索引。多个分类中的同一书签只列一次。
  function bookmarksByHost() {
    const byHost = new Map(), byId = new Map();
    const library = books();
    for (const group of displayGroups()) {
      for (const { bookId } of group.items) {
        let row = byId.get(bookId);
        if (!row) {
          const book = library[bookId];
          const url = web(book.url);
          if (!url) continue;
          const { hostname, pathname } = new URL(url);
          row = { url, pathname, title: book.title, note: book.note, categories: [] };
          byId.set(bookId, row);
          if (!byHost.has(hostname)) byHost.set(hostname, []);
          byHost.get(hostname).push(row);
        }
        row.categories.push(group.name);
      }
    }
    return byHost;
  }

  function relatedNotice(hint) {
    const panel = document.createElement('div');
    panel.className = 'notice related';
    panel.hidden = true;
    panel.innerHTML = `<div><strong role="status" id="related-summary"></strong>
      <button type="button" aria-controls="related-books"></button></div>
      <ul id="related-books" aria-labelledby="related-summary"></ul>`;
    hint.before(panel);
    const summary = panel.querySelector('strong'), toggle = panel.querySelector('button');
    const list = panel.querySelector('ul');
    let index, matches = [], previous;
    function render(expanded) {
      toggle.hidden = matches.length <= 3;
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? t('收起') : t('查看全部');
      list.innerHTML = (expanded ? matches : matches.slice(0, 3)).map(row => {
        const names = esc(row.categories.join(t('、')));
        return `<li><a class="ellipsis" target="_blank" rel="noopener noreferrer" href="${esc(row.url)}"
          title="${esc(row.title)} · ${esc(row.url)}" aria-description="${t('在新标签页打开')}">${esc(row.showNote ? singleLine(row.note) : row.title)}</a>
          ${noteToggle(row, row.showNote)}
          <span class="ellipsis" title="${names}">${names}</span></li>`;
      }).join('');
      list.scrollTop = 0;
    }
    toggle.onclick = () => render(toggle.getAttribute('aria-expanded') !== 'true');
    list.onclick = event => {
      const target = event.target.closest('.note-toggle');
      if (!target) return;
      const row = matches[Array.from(list.children).indexOf(target.parentElement)];
      row.showNote = !row.showNote;
      target.previousElementSibling.textContent = row.showNote ? singleLine(row.note) : row.title;
      updateToggle(target, row.showNote);
    };
    return address => {
      // 匹配时保留 www 等完整主机名。仅参数、锚点不同的同路径页面不列入提醒。
      const parsed = address && new URL(address);
      const key = parsed && parsed.hostname + parsed.pathname;
      if (key === previous) return;
      previous = key;
      if (parsed) index ??= bookmarksByHost();
      const rows = parsed && index.get(parsed.hostname);
      matches = rows ? rows.filter(row => row.pathname !== parsed.pathname) : [];
      panel.hidden = !matches.length;
      summary.textContent = matches.length ? t('该域名下有 {0} 条相关书签', matches.length) : '';
      if (matches.length) render(false);
      else list.replaceChildren();
    };
  }

  // 保留表单本身和原焦点。原生窗口关闭只能使用浏览器的离开提示。
  function protectChanges(form, changed, leave) {
    const dialog = form.closest('dialog');
    const events = new AbortController();
    const { signal } = events;
    let resume;
    function cancel(event) {
      if (event.defaultPrevented || !form.isConnected) return;
      event.preventDefault();
      event.stopPropagation();
      if (resume) return resume();
      if (!changed()) return leave();
      const focused = document.activeElement;
      const prompt = document.createElement('div');
      prompt.innerHTML = `<h2 id="discard-title">${t('放弃未保存的修改？')}</h2>
        <div class="dialog-actions">
          <button type="button" class="action primary" data-keep>${t('继续编辑')}</button>
          <button type="button" class="action danger" data-discard>${t('放弃修改')}</button>
        </div>`;
      form.hidden = true;
      form.after(prompt);
      dialog.setAttribute('aria-labelledby', 'discard-title');
      resume = () => {
        prompt.remove();
        form.hidden = false;
        dialog.setAttribute('aria-labelledby', 'dialog-title');
        resume = null;
        focused.focus();
      };
      const keep = prompt.querySelector('[data-keep]');
      keep.onclick = resume;
      prompt.querySelector('[data-discard]').onclick = () => { resume(); leave(); };
      keep.focus();
    }
    dialog.addEventListener('cancel', cancel, { signal });
    form.addEventListener('click', event => {
      if (event.target.closest('[data-do=close]')) cancel(event);
    });
    window.addEventListener('beforeunload', event => {
      if (dialog.open && form.isConnected && changed()) event.preventDefault();
    }, { signal });
    dialog.addEventListener('close', () => events.abort(), { once: true });
  }

  function syncHint(form, moving = false) {
    const hint = document.createElement('p');
    hint.className = 'notice note-sync';
    hint.setAttribute('role', 'status');
    hint.textContent = moving ? t('保存后，移入的书签及备注将同步到 Google 表格。') : t('添加后，此书签及备注将同步到 Google 表格。');
    form.querySelector('.dialog-actions').before(hint);
    hint.hidden = true;
    return hint;
  }

  function watchCopy(form, book) {
    const select = form.elements.group, initial = select.value;
    const hint = syncHint(form);
    const refresh = () => { hint.hidden = !willSyncNote(book, displayGroups().find(g => g.id === select.value)); };
    select.addEventListener('change', refresh);
    refresh();
    protectChanges(form, () => initial !== select.value, () => form.closest('dialog').close());
  }

  // 查重时保留当前窗口的输入。编辑原书签只提交名称和备注，不提交目标分类。
  function setupBookmarkForm(form, item, index, categoryNames, domain, saveOriginal) {
    enableGroupSearch(form);
    const { url, title, group, firstGroup } = form.elements;
    const groupField = (group || firstGroup).closest('.field');
    const groupCount = group?.options.length ?? 0;
    const heading = form.querySelector('h2'), caption = heading.textContent;
    const hint = document.createElement('p');
    hint.className = 'notice duplicate';
    hint.id = 'duplicate-hint';
    hint.setAttribute('role', 'status');
    url.parentElement.after(hint);
    let related = item ? null : relatedNotice(hint);
    url.setAttribute('aria-describedby', item ? hint.id : 'duplicate-hint related-summary');
    const submit = form.querySelector('[type=submit]');
    const sync = syncHint(form, !!item);
    title.closest('.field').insertAdjacentHTML('afterend', `
      <label class="field note-field"><span>${t('备注（选填）')}<span class="note-count" aria-hidden="true"></span></span>
        <textarea name="note" rows="1" autocomplete="off" aria-errormessage="note-limit"></textarea>
        <span class="note-error" role="alert" id="note-limit" hidden>${t('备注最多 100 个字符，请缩短后再保存。')}</span>
      </label>
      <div class="note-actions" hidden>
        <button type="button" data-edit-original>${t('编辑原书签')}</button>
        <button type="button" data-append-note>${t('追加刚才填写的备注')}</button>
      </div>`);
    const note = form.elements.note, count = form.querySelector('.note-count');
    const limit = form.querySelector('#note-limit'), actions = form.querySelector('.note-actions');
    const edit = actions.querySelector('[data-edit-original]'), append = actions.querySelector('[data-append-note]');
    note.value = item?.note ?? '';
    const initialUrl = url.value, initialGroup = (group || firstGroup).value;
    const values = () => ({ title: title.value, note: note.value });
    const initial = values();
    let draft, duplicate, editing = false, existingGroups = [];
    function update() {
      const size = Array.from(note.value).length;
      count.textContent = size > 80 ? size + ' / 100' : '';
      limit.hidden = size <= 100;
      note.setAttribute('aria-invalid', String(!limit.hidden));
      submit.disabled = !limit.hidden || (!editing && existingGroups.some(g => g.id === group.value));
      const book = item || duplicate;
      sync.hidden = editing || !book || !willSyncNote({ ...book, note: note.value }, displayGroups().find(g => g.id === group?.value));
    }
    function check() {
      const address = web(url.value);
      const book = index.get(address);
      const matched = book && book !== item;
      title.placeholder = address ? domain(address) : t('留空时使用网站域名');
      hint.hidden = !matched;
      hint.textContent = '';
      related?.(matched ? '' : address);
      existingGroups = [];
      duplicate = !item && matched ? book : null;
      if (matched) {
        const used = groupsFor(book.id);
        hint.textContent = t('已收藏「{0}」，所在分类为{1}。', book.title, categoryNames(used));
        if (duplicate) {
          existingGroups = used;
          hint.textContent += used.length < groupCount
            ? t('选择其他分类可添加副本，沿用原名称和备注。') : t('所有分类都已有这个网址');
          draft ??= values();
          title.value = book.title;
          note.value = book.note ?? '';
        }
      } else if (draft) {
        title.value = draft.title;
        note.value = draft.note;
        draft = null;
      }
      actions.hidden = !duplicate;
      edit.hidden = false;
      append.hidden = true;
      title.readOnly = note.readOnly = !!duplicate;
      submit.textContent = duplicate ? t('添加副本') : t('保存');
      update();
    }
    function returnToAdd() {
      editing = false;
      url.readOnly = groupField.hidden = false;
      for (const input of groupField.querySelectorAll('input')) input.disabled = false;
      heading.textContent = caption;
      form.querySelector('.error').hidden = true;
      check();
      edit.focus();
    }
    edit.onclick = () => {
      editing = true;
      url.readOnly = hint.hidden = groupField.hidden = true;
      for (const input of groupField.querySelectorAll('input')) input.disabled = true;
      title.readOnly = note.readOnly = false;
      edit.hidden = true;
      actions.hidden = append.hidden = !draft.note;
      heading.textContent = t('编辑原书签');
      submit.textContent = t('保存修改');
      update();
      note.focus();
    };
    append.onclick = () => {
      note.value += (note.value ? '\n' : '') + draft.note;
      actions.hidden = true;
      update();
      note.focus();
      note.setSelectionRange(note.value.length, note.value.length);
    };
    form.addEventListener('submit', async event => {
      if (!editing && limit.hidden) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!limit.hidden) return note.focus();
      const saved = await saveOriginal(duplicate, title.value.trim() || domain(duplicate.url), note.value);
      if (!saved) return;
      index.set(saved.url, saved);
      form.querySelector('.related').remove();
      related = relatedNotice(hint);
      returnToAdd();
    }, true);
    protectChanges(form, () => {
      if (editing) return title.value !== duplicate.title || note.value !== (duplicate.note ?? '');
      const current = draft || values();
      return url.value !== initialUrl || current.title !== initial.title || current.note !== initial.note ||
        (group || firstGroup).value !== initialGroup;
    }, () => editing ? returnToAdd() : form.closest('dialog').close());
    url.addEventListener('input', check);
    group?.addEventListener('change', update);
    form.addEventListener('input', update);
    check();
  }

  function chooseRestoreNote(modal, current, removed, restore) {
    const choice = (key, label, text) => `<label class="restore-note">
      <input type="radio" name="source" value="${key}" required>
      <span><strong>${label}</strong>${esc(text)}</span></label>`;
    const form = modal(t('选择要保留的备注'), `<p class="muted">${esc(current.title)}</p>` +
      choice('current', t('现有书签'), current.note) + choice('trash', t('回收站中的书签'), removed.note),
      data => { restore(data.get('source')); return false; }, t('恢复'));
    form.querySelector('input').focus();
  }
  // 每轮筛选只分词一次。分类查找和书签搜索均要求所有词命中。
  function matcher(query) {
    const words = query.trim().toLocaleLowerCase().split(/\s+/);
    return (...values) => {
      const text = values.join(' ').toLocaleLowerCase();
      return words.every(word => text.includes(word));
    };
  }

  // 卡片的选择仅存于当前页面。搜索中的手动切换与搜索前分开，改词后重新判断。
  const noteLayers = new Set(), searchLayers = new Map(), needsNote = new Set();
  let activeQuery = '', words = [];
  function matchBookmarks(query) {
    if (activeQuery !== query) {
      activeQuery = query;
      words = [...new Set(query.split(/\s+/))];
      searchLayers.clear();
    }
    needsNote.clear();
    const library = books();
    return (entry, category) => {
      if (!query) return true;
      const book = library[entry.bookId];
      const text = [book.title, book.url, category].join(' ').toLocaleLowerCase();
      if (words.every(word => text.includes(word))) return true;
      if (!book.note) return false;
      const note = book.note.toLocaleLowerCase();
      if (!words.every(word => text.includes(word) || note.includes(word))) return false;
      needsNote.add(entry.id);
      return true;
    };
  }

  const singleLine = note => note.replace(/\r\n?|\n/g, ' ');
  // 每个不同的词先取第一处命中，再给命中点分配上下文。按原文字符截取，不拆开表情。
  function noteSummary(note) {
    const text = singleLine(note);
    if (!activeQuery) return esc(text);
    const lower = text.toLocaleLowerCase(), chars = Array.from(text), offsets = [];
    chars.forEach((ch, i) => {
      for (let j = 0; j < ch.toLocaleLowerCase().length; j++) offsets.push(i);
    });
    const hits = [];
    for (const word of words) {
      const pos = lower.indexOf(word);
      if (pos >= 0) hits.push([offsets[pos], offsets[pos + word.length - 1] + 1]);
    }
    if (!hits.length) return esc(text);
    const length = hits.reduce((sum, [start, end]) => sum + end - start, 0);
    const context = Math.max(0, Math.floor((18 - length - hits.length) / (2 * hits.length)));
    const visible = Array(chars.length).fill(chars.length <= 18);
    const marked = Array(chars.length).fill(false);
    for (const [start, end] of hits) {
      visible.fill(true, Math.max(0, start - context), end + context);
      marked.fill(true, start, end);
    }
    return chars.map((ch, i) => {
      if (!visible[i]) return !i || visible[i - 1] ? '…' : '';
      if (!marked[i]) return esc(ch);
      return (marked[i - 1] ? '' : '<mark>') + esc(ch) + (marked[i + 1] ? '' : '</mark>');
    }).join('');
  }

  function toggleLabel(open, trash) {
    return !open ? t('显示备注') : trash ? t('收起备注') : t('显示书签名称');
  }
  function noteToggle(book, open = false, controls = '') {
    if (!book.note) return '';
    const label = toggleLabel(open, controls);
    const state = controls ? `aria-expanded="false" aria-controls="${controls}"` : `aria-pressed="${open}"`;
    return `<button type="button" class="note-toggle" ${state} aria-label="${label}" title="${label}"
      aria-description="${esc(book.title)}">${icon('file')}</button>`;
  }
  function updateToggle(target, open) {
    const trash = target.hasAttribute('aria-controls');
    target.setAttribute(trash ? 'aria-expanded' : 'aria-pressed', String(open));
    target.title = target.ariaLabel = toggleLabel(open, trash);
  }

  function enableGroupSearch(form) {
    const select = form.elements.group;
    if (!select || select.options.length < 2) return;
    const options = Array.from(select.options);
    let chosen = select.value;
    const input = document.createElement('input');
    input.type = 'search';
    input.autocomplete = 'off';
    input.placeholder = t('查找分类');
    input.setAttribute('aria-label', input.placeholder);
    const label = select.parentElement;
    label.htmlFor = select.id = 'bookmark-group';
    input.setAttribute('aria-controls', select.id);
    const field = document.createElement('div');
    field.className = 'field';
    label.before(field);
    field.append(label, input, select);

    // 保留原生下拉框和明确选过的分类。清空筛选后不把临时的首个结果当作用户选择。
    select.addEventListener('change', () => { chosen = select.value; });
    input.oninput = () => {
      const match = matcher(input.value);
      const found = options.filter(option => match(option.textContent));
      const error = found.length ? '' : t('没有匹配的分类');
      input.setCustomValidity(error);
      select.disabled = !found.length;
      select.replaceChildren(...(found.length ? found : [new Option(error, '')]));
      select.value = found.find(option => option.value === chosen)?.value ?? found[0]?.value ?? '';
    };
    input.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && input.value) {
        event.preventDefault();
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (event.key === 'ArrowDown' || event.key === 'Enter') {
        event.preventDefault();
        if (!select.disabled) select.focus();
      }
    };
  }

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
  function tileArt(host, title, label = esc(title)) {
    const palette = Object.hasOwn(swatch, host) ? swatch[host] :
      [fallback[[...host].reduce((v,c) => v + c.codePointAt(0), 0) % fallback.length]];
    const paint = window.bookmarkPaint(...palette);
    const art = window.siteIcon(host) || `<span class="initial">${esc(Array.from(title)[0]?.toUpperCase())}</span>`;
    return { style: `--paint:${paint};--tone:${palette[0]}`,
      content: `<span class="site" aria-hidden="true">${art}</span><span class="ellipsis">${label}</span>` };
  }
  function sampleBookmark(host, title) {
    const art = tileArt(host, title);
    return `<div class="tile" style="${art.style}"><div class="sample">${art.content}</div></div>`;
  }
  const layerKey = (entryId, bookId) => entryId || 'recommended:' + bookId;
  // 两处共用书签菜单，只有分类中的入口可拖拽。切换按钮独立于链接，保留原生打开方式。
  function card(item, entryId) {
    const safe = web(item.url);
    if (!safe) return '';
    const id = layerKey(entryId, item.id);
    const open = item.note && (activeQuery ? searchLayers.get(id) ?? needsNote.has(id) : noteLayers.has(id));
    const art = tileArt(new URL(safe).hostname.replace(/^www\./, ''), item.title, open ? noteSummary(item.note) : undefined);
    const drag = entryId ? ` draggable="true" data-book="${esc(entryId)}"` : '';
    const controls = `aria-haspopup="menu" aria-keyshortcuts="Shift+F10" aria-description="${esc(t('右键或按 Shift + F10 管理书签'))}"`;
    return `<div class="tile" style="${art.style}"${drag}>
      <a href="${esc(safe)}" data-book-id="${esc(item.id)}" ${controls} draggable="false" title="${esc(item.title)} · ${esc(safe)}" target="_blank" rel="noopener noreferrer">${art.content}</a>
      ${noteToggle(item, open)}
    </div>`;
  }
  const tile = entry => card(books()[entry.bookId], entry.id);
  // 拖放没有保存按钮。仅在移入已选分类将使本机备注参与同步时，松手前给出提示。
  area.addEventListener('dragstart', event => {
    const link = event.target.closest('[data-book]')?.querySelector('a[data-book-id]');
    if (!link) return;
    const book = books()[link.dataset.bookId];
    if (!book.note) return;
    const notice = document.createElement('div');
    notice.className = 'message';
    notice.style.pointerEvents = 'none';
    notice.textContent = t('移入后，此书签及备注将同步到 Google 表格。');
    let last;
    const show = e => {
      const id = e.target.closest('[data-group]')?.dataset.group;
      if (last === id) return;
      last = id;
      if (id && willSyncNote(book, displayGroups().find(g => g.id === id))) document.querySelector('#messages').append(notice);
      else notice.remove();
    };
    const stop = () => {
      notice.remove();
      document.removeEventListener('dragover', show);
      document.removeEventListener('drop', stop);
      document.removeEventListener('dragend', stop);
    };
    document.addEventListener('dragover', show);
    document.addEventListener('drop', stop);
    document.addEventListener('dragend', stop);
    queueMicrotask(() => { if (event.defaultPrevented) stop(); });
  });
  area.addEventListener('click', event => {
    const target = event.target.closest('.tile .note-toggle');
    if (!target) return;
    const link = target.previousElementSibling, item = books()[link.dataset.bookId];
    const id = layerKey(target.parentElement.dataset.book, item.id);
    const open = target.getAttribute('aria-pressed') !== 'true';
    if (activeQuery) searchLayers.set(id, open);
    else if (open) noteLayers.add(id);
    else noteLayers.delete(id);
    link.querySelector('.ellipsis').innerHTML = open ? noteSummary(item.note) : esc(item.title);
    updateToggle(target, open);
  });

  function addRemovalOption(form, groupName, remove) {
    const actions = form.querySelector('.dialog-actions');
    actions.classList.add('removal-options');
    actions.querySelector('[type="submit"]').classList.replace('primary', 'danger');
    actions.insertAdjacentHTML('beforeend', button('removeEntry', '', t('仅从「{0}」移除', groupName), '', 'action primary'));
    actions.querySelector('[data-do="removeEntry"]').onclick = remove;
  }

  function showTrash(modal, data, unfiledName, message = '') {
    const names = new Map(data.groups.map(g => [g.id, g.name]));
    const current = new Map(Object.values(data.books).map(book => [book.url, book]));
    const date = new Intl.DateTimeFormat(window.PageLodgeI18n.locale, { dateStyle: 'medium' });
    const rows = (data.trash || []).slice().reverse().map(({ id, book, positions, deletedAt }, index) => {
      const categories = positions.map(p => names.get(p.groupId)).filter(Boolean).join(t('、')) || unfiledName;
      const when = Number.isFinite(new Date(deletedAt).getTime()) ? t('删除于 {0}', date.format(deletedAt)) : '';
      const existing = current.get(book.url);
      const warn = existing && positions.some(p => willSyncNote({ ...existing, note: existing.note || book.note },
        data.groups.find(g => g.id === p.groupId)));
      return `<li class="trash-item">
        <div><strong class="ellipsis" title="${esc(book.title)}">${esc(book.title)}</strong>
          <span class="ellipsis muted" title="${esc(book.url)}">${esc(book.url)}</span>
          <small class="ellipsis" title="${esc(categories)}">${esc(t('恢复到 {0}', categories))}</small>
          <small class="muted">${esc(when)}</small>
          ${warn ? `<small>${t('恢复后，此书签及备注将同步到 Google 表格。')}</small>` : ''}</div>
        ${noteToggle(book, false, 'trash-note-' + index)}
        <button type="button" class="action" data-do="restore" data-id="${esc(id)}"
          aria-label="${esc(t('恢复「{0}」', book.title))}">${t('恢复')}</button>
        ${book.note ? `<p class="trash-note" id="trash-note-${index}" hidden>${esc(book.note)}</p>` : ''}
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
    form.querySelector('.trash-list')?.addEventListener('click', event => {
      const target = event.target.closest('.note-toggle');
      if (!target) return;
      const note = target.parentElement.querySelector('.trash-note');
      note.hidden = !note.hidden;
      updateToggle(target, !note.hidden);
    });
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
  return { matcher, matchBookmarks, setupBookmarkForm, watchCopy, syncHint, chooseRestoreNote,
    lastFilter, selectFilter, showFilterStart, remapCounts, tile, sampleBookmark, rendered, showMenu,
    addRemovalOption, showTrash, focusTrigger: () => trigger.focus() };
};
