(() => {
const { t, register } = window.PageLodgeI18n;
register({
    '导出书签 HTML': ['ブックマークを HTML に書き出す', 'Export bookmarks as HTML'],
    '导出': ['書き出す', 'Export'],
    '包含书签备注': ['ブックマークのメモを含める', 'Include bookmark notes'],
    '文件会包含所有分类的书签。分享前请确认是否要包含个人备注。': [
        'すべてのカテゴリのブックマークを書き出します。共有する前に、個人的なメモを含めるかどうか確認してください。',
        'The file includes bookmarks from all categories. Before sharing, check whether you want to include personal notes.'
    ],
    '导入书签备注': ['ブックマークのメモを取り込む', 'Import bookmark notes'],
    '将补充 {0} 条备注，保留 {1} 条本机备注。': [
        'メモを {0} 件追加し、この端末のメモ {1} 件はそのまま残します。',
        'Notes to add · {0}　Existing notes to keep · {1}'
    ],
    '{0} 个网址有不同备注，默认采用第一条非空备注。': [
        '{0} 件の URL に異なるメモがあります。最初の空でないメモを選択しています。',
        'URLs with different notes · {0}. The first nonempty note is selected by default.'
    ],
    '{0} 条备注将只保留前 100 个字符。': [
        '長いメモ {0} 件は先頭の 100 文字だけを取り込みます。',
        'Notes limited to the first 100 characters · {0}'
    ],
    '查看详情': ['詳細を見る', 'View details'],
    '已补充 {0} 条备注': ['メモを {0} 件追加しました', 'Notes added · {0}'],
    '导入后，部分本机书签及备注将同步到 Google 表格。': [
        '取り込むと、この端末の一部のブックマークとメモが Google スプレッドシートに同期されます。',
        'Importing will sync some local bookmarks and their notes to Google Sheets.'
    ],
    '还没有可导出的书签。': ['書き出せるブックマークがありません。', 'There are no bookmarks to export.'],
    '未能生成书签文件，请重试。': ['ブックマークのファイルを作成できませんでした。もう一度お試しください。', 'Could not create the bookmarks file. Try again.'],
    '导入书签': ['ブックマークをインポート', 'Import bookmarks'],
    '选择 Chrome 或页栈导出的书签 HTML 文件。按原文件夹路径归类，无法归类的书签放入“{0}”。文件只在本机读取，不会上传或改动浏览器书签。': [
        'Chrome または PageLodge から書き出した HTML ファイルを選択してください。元のフォルダのパスで分類し、分類できないものは「{0}」に入れます。ファイルはこの端末だけで読み込み、アップロードしません。ブラウザのブックマークは変更されません。',
        'Choose a bookmark HTML file exported from Chrome or PageLodge. Folder paths become categories. Bookmarks without a clear path go to “{0}”. The file stays on this device and your browser bookmarks stay unchanged.'
    ],
    '选择文件或拖到这里': ['ファイルを選択またはここにドロップ', 'Choose a file or drop it here'],
    '同一分类内跳过重复网址。不同分类共用一条书签。优先保留页栈中的名称，新网址采用文件中首次出现的名称。': [
        '同じカテゴリ内で重複する URL はスキップします。複数のカテゴリで同じブックマークを共有します。PageLodge にある名前を優先し、新しい URL にはファイル内の最初の名前を使います。',
        'Duplicate URLs are skipped within each category. A bookmark can appear in several categories. PageLodge keeps existing names and uses the first name in the file for each new URL.'
    ],
    '确认导入': ['インポートする', 'Import'],
    '待导入 {0} 条，分为 {1} 个分类。重复 {2} 条，无效 {3} 条。': [
        'インポート対象は {0} 件、カテゴリは {1} 件です。重複 {2} 件、無効な URL {3} 件を除外しました。',
        'Ready to import · {0}　Categories · {1}　Duplicates · {2}　Invalid · {3}'
    ],
    '正在读取书签…': ['ブックマークを読み込み中…', 'Reading bookmarks…'],
    '请一次选择一个 .html 或 .htm 文件。': ['.html または .htm ファイルを 1 つ選択してください。', 'Choose one .html or .htm file at a time.'],
    '文件为空，请重新导出书签。': ['ファイルが空です。ブックマークをもう一度エクスポートしてください。', 'The file is empty. Export your bookmarks again.'],
    '未识别到书签列表，请选择从 Chrome 导出的 HTML 文件。': ['ブックマーク一覧が見つかりません。Chrome からエクスポートした HTML ファイルを選択してください。', 'No bookmark list found. Choose an HTML file exported from Chrome.'],
    '没有可导入的网页书签，无效 {0} 条。': ['インポートできるブックマークがありません。無効な URL は {0} 件です。', 'No web bookmarks to import. Invalid URLs · {0}'],
    '重新选择文件': ['ファイルを選び直す', 'Choose another file'],
    '读取失败，请重新选择书签文件。': ['読み込みに失敗しました。ブックマークのファイルを選び直してください。', 'Could not read the file. Choose your bookmark file again.']
});

// 按本机显示顺序逐个写入分类入口。分类名中的斜杠是原文，不拆成子目录。
window.exportBookmarks = function (options) {
    const { groups, bookOf, invalid, modal, dialog } = options;
    function download(includeNotes) {
        if (!groups.some(g => g.items.length)) invalid(t('还没有可导出的书签。'));
        else if (downloadBookmarks(options, includeNotes)) dialog.close();
        if (dialog.open) dialog.querySelector('.error').scrollIntoView({ block: 'nearest' });
        return false;
    }
    if (!groups.some(g => g.items.some(entry => bookOf(entry).note))) return download(false);
    modal(t('导出书签 HTML'), `
        <p class="muted">${t('文件会包含所有分类的书签。分享前请确认是否要包含个人备注。')}</p>
        <label class="setting">${t('包含书签备注')}<input type="checkbox" name="includeNotes"></label>`,
        data => download(data.has('includeNotes')), t('导出'));
};

function downloadBookmarks({ groups, entries, bookOf, esc, invalid }, includeNotes) {
    try {
        const lines = [
            '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
            '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
            '<TITLE>PageLodge</TITLE>',
            '<H1>PageLodge</H1>',
            '<DL><p>'
        ];
        for (const g of groups) {
            lines.push(`    <DT><H3>${esc(g.name)}</H3>`, '    <DL><p>');
            for (const entry of entries(g)) {
                const { url, title, note } = bookOf(entry);
                if (!/^https?:\/\//i.test(url)) return invalid(t('未能生成书签文件，请重试。'));
                lines.push(`        <DT><A HREF="${esc(url)}">${esc(title)}</A>`);
                // 描述单独成行，换行写成字符引用，避免破坏逐行读取的书签导入器。
                if (includeNotes && note) lines.push(`        <DD>${esc(note).replaceAll('\r', '&#13;').replaceAll('\n', '&#10;')}</DD>`);
            }
            lines.push('    </DL><p>');
        }
        lines.push('</DL><p>', '');
        const link = document.createElement('a');
        link.download = 'PageLodge-Bookmarks.html';
        link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/html;charset=utf-8' }));
        // 让浏览器先接管下载，再释放临时网址。
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        link.click();
        return true;
    } catch {
        return invalid(t('未能生成书签文件，请重试。'));
    }
}

// 在未挂载的模板里读取导出内容，避免执行脚本或请求图片。只返回纯文本和网址。
window.parseBookmarkHTML = function (text, unfiledName = t('待整理')) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const root = template.content;
    root.querySelectorAll('script, style, iframe, object, svg, math, noscript').forEach(node => node.remove());

    const lists = [...root.querySelectorAll('dl')].filter(list => !list.parentElement?.closest('dl'));
    const hasHeader = /<!doctype\s+netscape-bookmark-file-1\s*>/i.test(text);
    if (!lists.length || (!hasHeader && !root.querySelector('dl dt > a, dl dt > h3'))) {
        throw new Error(t('未识别到书签列表，请选择从 Chrome 导出的 HTML 文件。'));
    }

    const items = [];
    const hasDescriptionEnd = /<\/dd\s*>/i.test(text);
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
        const item = { title: link.textContent.trim() || url.hostname, url: url.href, folder: folder || unfiledName };
        // 只取紧跟当前书签条目的描述，不能把分类说明当作书签备注。
        const entry = link.parentElement.localName === 'dt' ? link.parentElement : link;
        const description = entry.nextElementSibling;
        if (description?.localName === 'dd' && (entry === link || !link.nextElementSibling)) {
            // 省略 </DD> 的文件会把下一条之前的排版换行和缩进一并读入。
            const note = hasDescriptionEnd ? description.textContent : description.textContent.replace(/\n[ \t]*$/, '');
            if (note) item.note = note;
        }
        items.push(item);
    }

    // 导出文件常省略 </DT>。下级列表可能在当前条目内，也可能紧跟在条目之后。
    function readList(list, folder, topLevel) {
        // 空字符串表示文件或书签栏根目录，null 表示路径缺失，子目录不能补全缺失的上级。
        let subfolder = null;
        for (const entry of list.children) {
            if (entry.localName === 'dt') subfolder = null;
            const nodes = entry.localName === 'dt' ? entry.children : [entry];
            for (const node of nodes) {
                if (node.localName === 'h3') {
                    const toolbar = topLevel && node.hasAttribute('personal_toolbar_folder')
                        && node.getAttribute('personal_toolbar_folder').toLowerCase() !== 'false';
                    const name = node.textContent.trim();
                    if (toolbar) subfolder = '';
                    else if (!name || folder === null) subfolder = null;
                    else subfolder = folder ? [folder, name].join(' / ') : name;
                } else if (node.localName === 'dl') {
                    readList(node, subfolder, false);
                    subfolder = null;
                } else if (node.localName === 'a') {
                    readLink(node, folder);
                }
            }
        }
    }
    for (const list of lists) readList(list, '', true);
    return { items, invalid };
};

// 先按完整网址归集文件里的原文。入口去重不能丢掉同一分类里稍后出现的备注。
function noteOptions(items, books) {
    const options = new Map(), kept = new Set();
    for (const { url, folder, note } of items) {
        if (!note) continue;
        if (books.get(url)?.note) {
            kept.add(url);
            continue;
        }
        if (!options.has(url)) options.set(url, new Map());
        const sources = options.get(url);
        if (!sources.has(note)) sources.set(note, new Set());
        sources.get(note).add(folder);
    }
    const rows = [];
    for (const [url, sources] of options) {
        const choices = Array.from(sources, ([note, folders]) => ({
            note, folders, value: Array.from(note).slice(0, 100).join('')
        }));
        rows.push({ url, choices, selected: 0 });
    }
    return { kept: kept.size, rows };
}

// 以合并后的分类为单位去重。相同网址在其他分类中仍可有入口。
window.openBookmarkImport = function ({ modal, db, commit, esc, icon, willSyncNote, unfiledName = t('待整理') }) {
    let pending = [], readId = 0;
    const notes = new Map();
    const form = modal(t('导入书签'), `
        <p class="muted">${t('选择 Chrome 或页栈导出的书签 HTML 文件。按原文件夹路径归类，无法归类的书签放入“{0}”。文件只在本机读取，不会上传或改动浏览器书签。', esc(unfiledName))}</p>
        <input type="file" accept=".html,.htm" hidden>
        <button type="button" class="drop-file">${icon('file')}<span>${t('选择文件或拖到这里')}</span></button>
        <section hidden>
            <p class="notice" role="status"></p>
            <div class="file-list"></div>
            <p class="muted">${t('同一分类内跳过重复网址。不同分类共用一条书签。优先保留页栈中的名称，新网址采用文件中首次出现的名称。')}</p>
            <label class="setting" hidden>${t('导入书签备注')}<input type="checkbox" name="importNotes"></label>
            <div class="import-notes" hidden>
                <p class="muted" role="status"></p>
                <details><summary>${t('查看详情')}</summary><div></div></details>
            </div>
            <p class="notice sync-warning" hidden role="status">${t('导入后，部分本机书签及备注将同步到 Google 表格。')}</p>
        </section>`, () => {
        if (!pending.length && !notes.size) return false;
        commit(pending, notes, pending.length ? t('已导入 {0} 条书签', pending.length) : t('已补充 {0} 条备注', notes.size));
    }, t('确认导入'));
    const input = form.querySelector('input[type=file]');
    const drop = form.querySelector('.drop-file');
    const label = drop.querySelector('span');
    const preview = form.querySelector('section');
    const list = preview.querySelector('.file-list');
    const error = form.querySelector('.error');
    const submit = form.querySelector('button[type=submit]');
    submit.disabled = true;

    function previewNotes(items) {
        const groups = new Map(db.groups.map(g => [g.name, g]));
        const books = new Map(Object.values(db.books).map(book => [book.url, book]));
        const { rows, kept } = noteOptions(items, books);
        const include = form.elements.importNotes;
        const section = preview.querySelector('.import-notes');
        const details = section.querySelector('details');
        const conflicts = rows.filter(row => row.choices.length > 1).length;
        include.checked = !!(rows.length || kept);
        include.closest('label').hidden = !include.checked;
        details.open = false;
        const fields = rows.map(({ url, choices }, index) => {
            const multiple = choices.length > 1;
            if (!multiple && choices[0].value === choices[0].note) return '';
            return `<fieldset><legend>${esc(url)}</legend>${choices.map(({ note, folders }, i) => `
                <label>${multiple ? `<input type="radio" name="source-${index}" value="${i}" data-index="${index}"
                    aria-describedby="source-${index}-${i}" ${i ? '' : 'checked'}>` : ''}${esc([...folders].join(t('、')))}</label>
                <p id="source-${index}-${i}">${esc(note)}</p>`).join('')}</fieldset>`;
        }).join('');
        details.hidden = !fields;
        details.querySelector('div').innerHTML = fields;

        function update() {
            notes.clear();
            section.hidden = !include.checked;
            if (include.checked) {
                let shortened = 0;
                for (const { url, choices, selected } of rows) {
                    const { note, value } = choices[selected];
                    notes.set(url, value);
                    if (value !== note) shortened++;
                }
                section.querySelector('[role=status]').textContent = [
                    t('将补充 {0} 条备注，保留 {1} 条本机备注。', notes.size, kept),
                    conflicts && t('{0} 个网址有不同备注，默认采用第一条非空备注。', conflicts),
                    shortened && t('{0} 条备注将只保留前 100 个字符。', shortened)
                ].filter(Boolean).join(' ');
            }
            // 即使不读取文件中的备注，新增入口也可能让已有的本机备注开始同步。
            preview.querySelector('.sync-warning').hidden = !pending.some(({ url, folder }) => {
                const book = books.get(url);
                return book && willSyncNote({ ...book, note: book.note || notes.get(url) }, groups.get(folder) ?? { name: folder });
            });
            submit.disabled = !pending.length && !notes.size;
        }
        include.onchange = update;
        details.onchange = ({ target }) => {
            rows[target.dataset.index].selected = Number(target.value);
            update();
        };
        update();
    }

    function showPreview({ items, invalid }) {
        const seen = new Map(db.groups.map(g => [g.name, new Set(g.items.map(entry => db.books[entry.bookId].url))]));
        const counts = new Map();
        pending = [];
        for (const { folder, url, title } of items) {
            if (!seen.has(folder)) seen.set(folder, new Set());
            const urls = seen.get(folder);
            if (urls.has(url)) continue;
            urls.add(url);
            counts.set(folder, (counts.get(folder) || 0) + 1);
            pending.push({ folder, url, title });
        }
        preview.querySelector('.notice').textContent =
            t('待导入 {0} 条，分为 {1} 个分类。重复 {2} 条，无效 {3} 条。', pending.length, counts.size, items.length - pending.length, invalid);
        list.hidden = !pending.length;
        list.innerHTML = [...counts].map(([name, count]) =>
            `<div><span class="ellipsis" title="${esc(name)}">${esc(name)}</span><strong>${count}</strong></div>`
        ).join('');
        previewNotes(items);
        preview.hidden = false;
    }

    async function read(files) {
        const id = ++readId;
        const file = files[0];
        pending = [];
        notes.clear();
        submit.disabled = preview.hidden = error.hidden = true;
        label.textContent = t('正在读取书签…');
        try {
            if (files.length !== 1 || !/\.html?$/i.test(file.name)) {
                throw new Error(t('请一次选择一个 .html 或 .htm 文件。'));
            }
            if (!file.size) throw new Error(t('文件为空，请重新导出书签。'));
            const text = await file.text();
            if (id !== readId || !form.isConnected) return;
            const parsed = window.parseBookmarkHTML(text, unfiledName);
            if (!parsed.items.length) throw new Error(t('没有可导入的网页书签，无效 {0} 条。', parsed.invalid));
            label.textContent = t('重新选择文件');
            showPreview(parsed);
        } catch (reason) {
            if (id !== readId) return;
            label.textContent = t('选择文件或拖到这里');
            error.textContent = reason.constructor === Error ? reason.message : t('读取失败，请重新选择书签文件。');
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
})();
