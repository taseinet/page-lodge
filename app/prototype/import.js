// 在未挂载的模板里读取导出内容，避免执行脚本或请求图片。只返回纯文本和网址。
window.parseBookmarkHTML = function (text) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const root = template.content;
    root.querySelectorAll('script, style, iframe, object, svg, math, noscript').forEach(node => node.remove());

    const lists = [...root.querySelectorAll('dl')].filter(list => !list.parentElement?.closest('dl'));
    const hasHeader = /<!doctype\s+netscape-bookmark-file-1\s*>/i.test(text);
    if (!lists.length || (!hasHeader && !root.querySelector('dl dt > a, dl dt > h3'))) {
        throw new Error('未识别到书签列表，请选择从 Chrome 导出的 HTML 文件。');
    }

    const items = [];
    let invalid = 0;
    function readLink(link, folder) {
        const href = link.getAttribute('href')?.trim();
        let url;
        try {
            url = new URL(href);
        } catch {
            invalid++;
            return;
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            invalid++;
            return;
        }
        items.push({ title: link.textContent.trim() || url.hostname, url: url.href, folder });
    }

    // 导出文件常省略 </DT>。下级列表可能在当前条目内，也可能紧跟在条目之后。
    function readList(list, folder, topLevel) {
        let subfolder = folder;
        for (const entry of list.children) {
            if (entry.localName === 'dt') subfolder = folder;
            const nodes = entry.localName === 'dt' ? entry.children : [entry];
            for (const node of nodes) {
                if (node.localName === 'h3') {
                    const toolbar = topLevel && node.hasAttribute('personal_toolbar_folder')
                        && node.getAttribute('personal_toolbar_folder').toLowerCase() !== 'false';
                    const name = node.textContent.trim();
                    subfolder = toolbar || !name ? folder : [folder, name].filter(Boolean).join(' / ');
                } else if (node.localName === 'dl') {
                    readList(node, subfolder, false);
                    subfolder = folder;
                } else if (node.localName === 'a') {
                    readLink(node, folder);
                }
            }
        }
    }
    for (const list of lists) readList(list, '', true);
    return { items, invalid };
};

// 原型先预览再写入。分类按完整路径合并，重复网址可由用户选择保留。
window.openBookmarkImport = function ({ modal, db, commit, esc, icon }) {
    let pending = [], readId = 0;
    const form = modal('导入书签', `
        <p class="muted">请使用 Chrome 导出的书签 HTML 文件。文件只在本机读取，不会上传或改动浏览器书签。</p>
        <input type="file" accept=".html,.htm" hidden>
        <button type="button" class="drop-file">${icon('file')}<span>选择文件或拖到这里</span></button>
        <section hidden>
            <p class="notice" role="status"></p>
            <div class="file-list"></div>
            <label class="inline-check"><input type="checkbox" checked>跳过重复网址（含已收藏和文件内重复）</label>
        </section>`, () => {
        if (!pending.length) return false;
        commit(pending);
    }, '确认导入');
    const input = form.querySelector('input[type=file]');
    const drop = form.querySelector('.drop-file');
    const label = drop.querySelector('span');
    const preview = form.querySelector('section');
    const skip = preview.querySelector('input');
    const list = preview.querySelector('.file-list');
    const error = form.querySelector('.error');
    const submit = form.querySelector('button[type=submit]');
    submit.disabled = true;

    function showPreview({ items, invalid }) {
        const seen = new Set(db.groups.flatMap(group => group.items.map(item => item.url)));
        const unique = [];
        for (const item of items) {
            item.folder ||= '导入的书签';
            if (!seen.has(item.url)) unique.push(item);
            seen.add(item.url);
        }
        const duplicates = items.length - unique.length;
        skip.disabled = !duplicates;
        skip.onchange = () => {
            pending = skip.checked ? unique : items;
            const counts = new Map();
            for (const { folder } of pending) counts.set(folder, (counts.get(folder) || 0) + 1);
            preview.querySelector('.notice').textContent =
                `待导入 ${pending.length} 条，分为 ${counts.size} 个分类。重复 ${duplicates} 条，无效 ${invalid} 条。`;
            list.hidden = !pending.length;
            list.innerHTML = [...counts].map(([name, count]) =>
                `<div><span class="ellipsis" title="${esc(name)}">${esc(name)}</span><strong>${count}</strong></div>`
            ).join('');
            submit.disabled = !pending.length;
        };
        skip.onchange();
        preview.hidden = false;
    }

    async function read(files) {
        const id = ++readId;
        const file = files[0];
        pending = [];
        submit.disabled = preview.hidden = error.hidden = true;
        label.textContent = '正在读取书签…';
        try {
            if (files.length !== 1 || !/\.html?$/i.test(file.name)) {
                throw new Error('请一次选择一个 .html 或 .htm 文件。');
            }
            if (!file.size) throw new Error('文件为空，请重新导出书签。');
            const text = await file.text();
            if (id !== readId || !form.isConnected) return;
            const parsed = window.parseBookmarkHTML(text);
            if (!parsed.items.length) throw new Error(`没有可导入的网页书签，无效 ${parsed.invalid} 条。`);
            label.textContent = '重新选择文件';
            showPreview(parsed);
        } catch (reason) {
            if (id !== readId) return;
            label.textContent = '选择文件或拖到这里';
            error.textContent = reason.constructor === Error ? reason.message : '读取失败，请重新选择书签文件。';
            error.hidden = false;
        }
    }

    drop.onclick = () => input.click();
    input.onchange = () => { read(input.files); input.value = ''; };
    drop.ondragover = event => { event.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = event => {
        event.preventDefault();
        drop.classList.remove('over');
        read(event.dataTransfer.files);
    };
};
