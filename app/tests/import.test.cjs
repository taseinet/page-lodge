const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('playwright');

const prototype = pathToFileURL(path.resolve(__dirname, '../prototype/index.html')).href;
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }); });
after(async () => { await browser?.close(); });

// 每个用例独立使用空白配置。断网阻止外发，同时检查页面是否尝试联网。
async function openPage(t) {
    const context = await browser.newContext({ offline: true, locale: 'zh-CN', reducedMotion: 'reduce' });
    const requests = [], errors = [];
    context.on('request', request => {
        if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    context.on('weberror', error => errors.push(error.error().message));
    t.after(async () => {
        await context.close();
        assert.deepEqual(requests, [], '原型发起了网络请求');
        assert.deepEqual(errors, [], '页面发生未处理错误');
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(prototype);
    assert.equal(await page.locator('[data-do="import"]:visible').count(), 0);
    return page;
}

// 模拟 Chrome 导出时省略条目结束标签的写法，只用内存里的虚构数据。
const html = body => `<!DOCTYPE NETSCAPE-Bookmark-file-1>
    <META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
    <TITLE>书签</TITLE><H1>书签</H1><DL><p>${body}</DL><p>`;
const folder = (name, body) => `<DT><H3>${name}</H3><DL><p>${body}</DL><p>`;
const link = (url, title) => `<DT><A HREF="${url}">${title}</A>`;
const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem('pagelodge.demo.v2')));
const submit = page => page.locator('dialog button[type="submit"]');
const cancel = page => page.locator('dialog .dialog-actions [data-do="close"]').click();

async function choose(page, content, name = '虚构书签.html') {
    await page.locator('dialog input[type="file"]').setInputFiles({
        name, mimeType: 'text/html', buffer: Buffer.from(content)
    });
    const result = page.locator('dialog .notice:visible, dialog .error:visible');
    await result.waitFor();
    return result.textContent();
}

async function preview(page, body) {
    await page.locator('#tools [data-do="settings"]').click();
    await page.locator('dialog [data-do="import"]').click();
    assert.ok(await submit(page).isDisabled());
    return choose(page, html(body));
}

async function importFile(page, body) {
    const message = await preview(page, body);
    assert.ok(await submit(page).isEnabled(), message);
    await submit(page).click();
    return snapshot(page);
}

test('B06 原型导入同网址后可按分类移除和撤销，窄屏长分类名不挤出弹窗', async t => {
    const page = await openPage(t);
    const item = link('https://example.invalid/admin', '管理台');
    const name = '服务器' + 'ABC'.repeat(20);
    const db = await importFile(page, folder('管理工作', item) + folder(name, item));
    const [work, server] = db.groups.slice(-2);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('[data-group="' + server.id + '"] .tile a').click({ button: 'right' });
    await page.locator('#menu [data-do="deleteBook"]').click();
    const remove = page.locator('dialog [data-do="removeEntry"]');
    assert.equal(await remove.textContent(), '仅从「' + name + '」移除');
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    await remove.click();
    const after = await snapshot(page);
    assert.deepEqual(after.groups.at(-2), work);
    assert.deepEqual(after.groups.at(-1).items, []);
    assert.deepEqual(after.books, db.books);
    assert.equal(after.trash?.length ?? 0, 0);
    await page.locator('.deletion button').click();
    assert.deepEqual((await snapshot(page)).groups.slice(-2), [work, server]);
});

test('E11 原型整条删除只入站一次，恢复时保留同网址的新内容并补齐入口', async t => {
    const page = await openPage(t);
    const url = 'https://example.invalid/service';
    const item = link(url, '服务');
    const db = await importFile(page, folder('工作', item) + folder('工具', item));
    await page.locator('.tile a[href="' + url + '"]').first().click({ button: 'right' });
    await page.locator('#menu [data-do="deleteBook"]').click();
    await submit(page).click();
    assert.equal((await snapshot(page)).trash.length, 1);
    await importFile(page, folder('工作', link(url, '新版服务')));
    await page.locator('#tools [data-do="settings"]').click();
    await page.locator('dialog [data-do="trash"]').click();
    await page.locator('dialog [data-do="restore"]').click();
    const after = await snapshot(page);
    assert.equal(after.trash.length, 0);
    assert.equal(await page.locator('.deletion').count(), 0);
    const [work, tools] = after.groups.slice(-2);
    assert.equal(work.items.length, 1);
    assert.equal(after.books[work.items[0].bookId].title, '新版服务');
    assert.deepEqual(tools.items, [{ id: db.groups.at(-1).items[0].id, bookId: work.items[0].bookId }]);
});

test('E11 原型重开后清理过期记录，原分类已删除的书签恢复到待整理', async t => {
    const page = await openPage(t);
    const url = 'https://example.invalid/expired';
    await importFile(page, folder('原分类', link(url, '资料')));
    await page.locator('.tile a[href="' + url + '"]').click({ button: 'right' });
    await page.locator('#menu [data-do="deleteBook"]').click();
    const saved = await snapshot(page);
    saved.groups.pop();
    saved.trash.push({ ...saved.trash[0], id: 'old', deletedAt: Date.now() - 16 * 86400000 });
    await page.evaluate(db => localStorage.setItem('pagelodge.demo.v2', JSON.stringify(db)), saved);
    await page.reload();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('pagelodge.demo.v2')).trash.length === 1);
    assert.equal((await snapshot(page)).trash[0].id, saved.trash[0].id);
    await page.locator('#tools [data-do="settings"]').click();
    await page.locator('dialog [data-do="trash"]').click();
    await page.locator('dialog [data-do="restore"]').click();
    const after = await snapshot(page);
    assert.equal(after.groups.at(-1).name, '待整理');
    assert.equal(after.books[after.groups.at(-1).items[0].bookId].url, url);
    assert.equal(after.trash.length, 0);
});

test('I01 按完整路径归类，书签栏根目录和缺失上级的文件夹归入待整理', async t => {
    const page = await openPage(t);
    const body = `<DT><H3 PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3><DL><p>
        ${link('https://mail.google.com/', 'Gmail')}
        ${folder('工作', folder('资料', link('https://example.invalid/work', '项目')))}
        ${folder('个人', folder('资料', link('https://example.invalid/home', '自用')))}
        ${folder(' ', folder('资料', link('https://example.invalid/lost', '缺失上级')))}
        </DL><p>${link('https://example.invalid/root', '根目录')}`;
    const db = await importFile(page, body);
    assert.deepEqual(db.groups.slice(-3).map(g => [g.name, g.items.map(e => db.books[e.bookId].title)]), [
        ['待整理', ['Gmail', '缺失上级', '根目录']], ['工作 / 资料', ['项目']], ['个人 / 资料', ['自用']]
    ]);
});

test('I01 批量解析和确认导入 1000 条，重复完整路径合并且不丢失顺序', async t => {
    const page = await openPage(t);
    const urls = Array.from({ length: 1000 }, (_, i) => 'https://example.invalid/record/' + i);
    const lists = Array.from({ length: 10 }, (_, i) => {
        const links = urls.slice(i * 100, (i + 1) * 100).map(url => link(url, '测试记录')).join('');
        return folder('测试', folder('资料', links));
    });
    const body = lists.join('');
    const parsed = await page.evaluate(text => window.parseBookmarkHTML(text), html(body));
    assert.equal(parsed.invalid, 0);
    assert.deepEqual(parsed.items.map(item => item.url), urls);
    assert.ok(parsed.items.every(item => item.folder === '测试 / 资料'));
    const db = await importFile(page, body);
    const groups = db.groups.filter(g => g.name === '测试 / 资料');
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].items.map(e => db.books[e.bookId].url), urls);
    assert.equal(await page.locator('.tile a[href^="https://example.invalid/record/"]').count(), urls.length);
});

test('I01 同名分类保留原位，按文件顺序追加，完整网址去重并区分路径、查询和锚点', async t => {
    const page = await openPage(t);
    // 原型的“开发工具”已有两项，先补足验收要求的十项。
    const old = Array.from({ length: 8 }, (_, i) => link('https://example.invalid/old/' + i, '旧条目' + i)).join('');
    const initial = await importFile(page, folder('开发工具', old) + link('https://example.invalid/', '根目录'));
    const paths = ['/a', '/b', '/a?q=1', '/a?q=2', '/a?q=2#p'];
    const links = paths.map(url => link('https://example.invalid' + url, url));
    const body = folder('开发工具', links.slice(0, 2).join('') + link('https://EXAMPLE.invalid:443/a', '异名重复'))
        + folder('开发工具', link('https://CODEPEN.io', '已有书签') + links.slice(2).join(''))
        + link('https://example.invalid/next', '未分类') + link('无效地址', '错误');
    assert.equal(await preview(page, body), '待导入 6 条，分为 2 个分类。重复 2 条，无效 1 条。');
    assert.deepEqual(await page.locator('dialog .file-list > div').allTextContents(), ['开发工具5', '待整理1']);
    await submit(page).click();
    await page.reload();
    const db = await snapshot(page);
    assert.deepEqual(db.groups.map(g => g.id), initial.groups.map(g => g.id));
    const tools = db.groups.find(g => g.name === '开发工具');
    const original = initial.groups.find(g => g.name === '开发工具').items;
    assert.equal(original.length, 10);
    assert.deepEqual(tools.items.slice(0, 10), original);
    for (const { bookId } of original) assert.deepEqual(db.books[bookId], initial.books[bookId]);
    assert.deepEqual(tools.items.slice(10).map(e => db.books[e.bookId].url), paths.map(p => 'https://example.invalid' + p));
    assert.deepEqual(db.groups.find(g => g.name === '待整理').items.map(e => db.books[e.bookId].title), ['根目录', '未分类']);
});

for (const [first, second] of [['公司邮箱', 'Gmail'], ['Gmail', '公司邮箱']]) {
    test(`I01 跨分类共用首次名称“${first}”，改名后再次导入保留已有名称和入口`, async t => {
        const page = await openPage(t);
        const url = 'https://mail.example.invalid/';
        const body = folder('工作', link(url, first)) + folder('个人', link(url, second));
        const initial = await importFile(page, body);
        assert.ok(!initial.groups.some(g => g.name === '待整理'));
        const entries = initial.groups.slice(-2).map(g => g.items[0]);
        assert.notEqual(entries[0].id, entries[1].id);
        assert.equal(entries[0].bookId, entries[1].bookId);
        assert.equal(initial.books[entries[0].bookId].title, first);

        const tile = page.locator(`[data-book="${entries[1].id}"]`);
        await tile.locator('a').click({ button: 'right' });
        await page.locator('#menu [data-do="book"]').click();
        await page.locator('dialog input[name="title"]').fill('工作邮箱');
        await submit(page).click();
        const edited = await snapshot(page);
        assert.equal(await preview(page, body), '待导入 0 条，分为 0 个分类。重复 2 条，无效 0 条。');
        assert.ok(await submit(page).isDisabled());
        await cancel(page);
        assert.deepEqual(await snapshot(page), edited);

        const db = await importFile(page, folder('第三类', link(url, '另一个名称')));
        assert.deepEqual(db.groups.slice(0, -1), edited.groups);
        assert.equal(db.groups.at(-1).items[0].bookId, entries[0].bookId);
        assert.deepEqual(Object.values(db.books).filter(b => b.url === url).map(b => b.title), ['工作邮箱']);
        assert.equal(await page.locator(`.tile a[href="${url}"][title^="工作邮箱"]`).count(), 3);
    });
}

test('I02 取消、空文件、错误格式和无效网址均不写入，换错文件后不能提交旧预览', async t => {
    const page = await openPage(t);
    const existing = await importFile(page, link('https://example.invalid/old', '本机已有'));
    const body = link('https://example.invalid/new', '待导入');
    await preview(page, body);
    await cancel(page);
    assert.deepEqual(await snapshot(page), existing);
    await preview(page, body);
    for (const [name, content, expected] of [
        ['错误.txt', html(body), '请一次选择一个 .html 或 .htm 文件。'],
        ['空白.html', '', '文件为空，请重新导出书签。'],
        ['普通网页.htm', '<h1>普通网页</h1>', '未识别到书签列表，请选择从 Chrome 导出的 HTML 文件。'],
        ['无效.html', html(link('相对路径', '无效') + link('file:///unused', '本地')), '没有可导入的网页书签，无效 2 条。']
    ]) {
        assert.equal(await choose(page, content, name), expected);
        assert.ok(await submit(page).isDisabled());
        assert.ok(await page.locator('dialog .file-list').isHidden());
    }
    await cancel(page);
    assert.deepEqual(await snapshot(page), existing);
});

test('I02、V05、V06 忽略脚本和外链资源，危险协议不落库，标题与分类仅作文本显示', async t => {
    const page = await openPage(t);
    const body = `<script>window.importScriptRan = true</script>
        <img src="https://example.invalid/image"><iframe src="https://example.invalid/frame"></iframe>
        ${link('javascript:void(0)', '不可执行')}${link('data:text/plain,文字', '内联数据')}
        ${folder('&lt;标记&gt;', link('https://example.invalid/safe', '=1+2 &amp; &lt;b&gt;原文&lt;/b&gt;'))}`;
    assert.equal(await preview(page, body), '待导入 1 条，分为 1 个分类。重复 0 条，无效 2 条。');
    assert.equal(await page.locator('dialog .file-list span').textContent(), '<标记>');
    await submit(page).click();
    const db = await snapshot(page);
    assert.equal(await page.evaluate(() => window.importScriptRan), undefined);
    assert.ok(!db.groups.some(g => g.name === '待整理'));
    assert.ok(Object.values(db.books).every(b => /^https?:/.test(b.url)));
    const tile = page.locator('.tile a[href="https://example.invalid/safe"]');
    assert.ok((await tile.textContent()).includes('=1+2 & <b>原文</b>'));
    assert.equal(await tile.locator('b').count(), 0);
});

test('E12 同网址的备注按原文去重，选定后才截取，零新增入口也能补空', async t => {
    const page = await openPage(t);
    const url = 'https://example.invalid/' + 'long'.repeat(30);
    const item = link(url, '原名称');
    const initial = await importFile(page, folder('甲', item) + folder('乙', item));
    const long = '長'.repeat(99) + '😀' + '超出后仍可复制';
    const short = '<DD>原文 &lt;img&gt; &amp; &#10;第二行</DD>';
    const body = folder('甲', item + '<DD></DD>' + item + short)
        + folder('乙', item + short + link(url.replace('example.invalid', 'EXAMPLE.invalid:443'), '另一个名称') + '<DD>' + long + '</DD>');
    await page.setViewportSize({ width: 320, height: 540 });
    assert.match(await preview(page, body), /待导入 0 条.*重复 4 条/);
    const include = page.locator('dialog [name=importNotes]');
    const info = page.locator('.import-notes [role=status]');
    assert.ok(await include.isChecked());
    assert.match(await info.innerText(), /补充 1 条.*保留 0 条.*1 个网址/);
    assert.doesNotMatch(await info.innerText(), /100/);
    await page.locator('.import-notes summary').click();
    const radios = page.locator('.import-notes input');
    assert.equal(await radios.count(), 2);
    assert.ok(await radios.first().isChecked());
    assert.deepEqual(await page.locator('.import-notes label').allTextContents(), ['甲、乙', '乙']);
    assert.deepEqual(await page.locator('.import-notes details p').allTextContents(), ['原文 <img> & \n第二行', long]);
    assert.equal(await page.locator('.import-notes img').count(), 0);
    assert.ok(await page.locator('.import-notes details>div').evaluate(el => el.scrollWidth <= el.clientWidth));
    await radios.last().check();
    assert.match(await info.innerText(), /1 条备注将只保留前 100 个字符/);
    await include.uncheck();
    assert.ok(await submit(page).isDisabled());
    assert.ok(await page.locator('.import-notes').isHidden());
    await cancel(page);
    assert.deepEqual(await snapshot(page), initial);

    await preview(page, body);
    assert.ok(await include.isChecked());
    assert.ok(await radios.first().isChecked());
    await page.locator('.import-notes summary').click();
    await radios.last().check();
    await submit(page).click();
    const after = await snapshot(page);
    assert.deepEqual(after.groups, initial.groups);
    const book = Object.values(after.books).find(b => b.url === url);
    assert.equal(book.note, '長'.repeat(99) + '😀');
    assert.equal(book.title, '原名称');
    await preview(page, body);
    assert.match(await info.innerText(), /补充 0 条.*保留 1 条/);
    assert.ok(await submit(page).isDisabled());
    assert.ok(await page.locator('.import-notes details').isHidden());
    await cancel(page);
    assert.deepEqual(await snapshot(page), after);
});

test('E12 更换文件重置选项，不导入备注仍可添加书签，本机非空备注始终优先', async t => {
    const page = await openPage(t);
    const url = 'https://example.invalid/source';
    const item = link(url, '文件标题');
    // 省略 </DD> 的文件也要忽略下一条前面的缩进。
    const body = folder('资料', item + '<DD>第一份\n    ' + item + '<DD>第二份\n');
    const include = page.locator('dialog [name=importNotes]');
    await preview(page, item);
    assert.ok(await include.isHidden());
    await choose(page, html(body));
    await include.uncheck();
    await choose(page, html(body));
    assert.ok(await include.isChecked());
    await include.uncheck();
    await submit(page).click();
    const find = db => Object.values(db.books).find(b => b.url === url);
    assert.ok(!find(await snapshot(page)).note);
    assert.equal(find(await importFile(page, body)).note, '第一份');
    const next = await importFile(page, folder('新分类', item + '<DD>不应覆盖</DD>'));
    assert.equal(find(next).note, '第一份');
    assert.equal(next.groups.at(-1).items[0].bookId, find(next).id);
    await preview(page, folder('资料', item + '<DD>测试内容</DD>'));
    await choose(page, html(item));
    assert.ok(await include.isHidden());
    assert.ok(await page.locator('.import-notes').isHidden());
    await submit(page).click();
    assert.equal(find(await snapshot(page)).note, '第一份');
});

test('示例页刷新后保留分类和推荐，偏好不会创建书签副本', async t => {
    const page = await openPage(t);
    await page.locator('.filters').getByText('开发工具').click();
    await page.evaluate(() => window.addEventListener('click', e => e.preventDefault(), { once: true }));
    await page.locator('[data-group] a').first().click();
    await page.locator('.recommendations a').waitFor();
    await page.reload();
    assert.equal(await page.locator('.filter.active').textContent(), '开发工具');
    assert.equal(await page.locator('.recommendations a').innerText(), 'CodePen');
    assert.equal(await snapshot(page), null);
    await page.locator('.filters').getByText('全部').click();
    await page.reload();
    assert.equal(await page.locator('.filter.active').textContent(), '全部');
});

async function failNextWrite(page) {
    await page.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'pagelodge.demo.v2') {
                Storage.prototype.setItem = write;
                throw new DOMException('测试写入失败', 'QuotaExceededError');
            }
            return write.call(this, key, value);
        };
    });
}

test('E11 原型清空失败仍可重试，成功后移除撤销提示，重新打开仍为空', async t => {
    const page = await openPage(t);
    await page.locator('.tile a').first().click({ button: 'right' });
    await page.locator('#menu [data-do="deleteBook"]').click();
    const before = await snapshot(page);
    assert.equal(before.trash.length, 1);
    await page.locator('#tools [data-do="settings"]').click();
    await page.locator('dialog [data-do="trash"]').click();
    const empty = page.locator('dialog [data-do="emptyTrash"]');
    await failNextWrite(page);
    await empty.click();
    assert.match(await page.locator('dialog .error').textContent(), /清空失败/);
    assert.deepEqual(await snapshot(page), before);
    await empty.click();
    assert.ok(await empty.isDisabled());
    assert.equal(await page.locator('.deletion').count(), 0);
    assert.deepEqual(await snapshot(page), { ...before, trash: [] });
    await page.reload();
    assert.deepEqual((await snapshot(page)).trash, []);
});

test('原型没有常驻页脚，导入保存失败时仍提示，恢复写入后提示消失', async t => {
    const page = await openPage(t);
    const warning = page.locator('#storage-warning');
    assert.equal(await page.locator('footer').count(), 0);
    assert.ok(await warning.isHidden());
    await failNextWrite(page);
    await importFile(page, link('https://example.invalid/first', '首条'));
    await warning.waitFor();
    assert.match(await warning.innerText(), /刷新会丢失修改/);
    await importFile(page, link('https://example.invalid/next', '下一条'));
    assert.ok(await warning.isHidden());
});
