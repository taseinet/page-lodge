const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

// 每个用例独占临时配置，重启 Chrome 后仍使用相同的扩展标识和本地数据库。
async function openExtension(t, extensionPath, entry, screenInfo) {
    assert.ok(path.isAbsolute(extensionPath), '扩展目录必须使用绝对路径');
    const root = path.resolve(os.tmpdir());
    const profile = await mkdtemp(path.join(root, 'pagelodge-chrome-'));
    const errors = [];
    let context;

    t.after(async () => {
        try {
            await context?.close();
            assert.deepEqual(errors, [], '扩展尝试访问外部网址或发生未处理错误');
        } finally {
            assert.equal(path.dirname(profile), root);
            await rm(profile, { recursive: true, force: true, maxRetries: 5 });
        }
    });

    async function restart() {
        await context?.close();
        context = await chromium.launchPersistentContext(profile, {
            channel: 'chrome', headless: true, offline: true,
            // 测量原生窗口时关闭固定视口，避免 Playwright 强制改变小窗尺寸。
            viewport: screenInfo ? null : undefined,
            ignoreDefaultArgs: ['--disable-extensions'],
            args: ['--enable-unsafe-extension-debugging', ...(screenInfo ? ['--screen-info=' + screenInfo] : [])],
        });
        context.on('weberror', event => errors.push(event.error().message));
        context.on('request', request => {
            if (/^https?:/.test(request.url())) errors.push('外部请求：' + request.resourceType());
        });

        // 通过 Playwright 的调试管道加载未打包扩展，不开放调试端口。
        const cdp = await context.browser().newBrowserCDPSession();
        const { id } = await cdp.send('Extensions.loadUnpacked', { path: extensionPath });
        const page = await context.newPage();
        const url = 'chrome-extension://' + id + '/' + (entry ?? 'index.html');
        await page.goto(entry ? url : 'chrome://newtab/', { waitUntil: 'domcontentloaded' });
        assert.equal(page.url(), url);
        return { page, context, restart };
    }

    return restart();
}

module.exports = { openExtension };
