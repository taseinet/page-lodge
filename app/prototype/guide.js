(() => {
    const logos = [
        ['a', '甲', '折页成檐', '叠放的书页折出江南屋檐，给收藏的网页一个落脚处。'],
        ['b', '乙', '书签字母', '把书签的燕尾形缺口融入 PageLodge 的首字母 P。'],
        ['c', '丙', '拾页成帆', '摊开的书页化作双帆，寓意从新标签页出发。']
    ];
    // 本地直接打开时，浏览器会把下载链接当作跳转，并阻止读取本地文件。
    // 因此在此保留矢量原文，修改 brand 下的源文件时需同步更新。
    const localSvg = {
        a: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-labelledby="title">
  <title id="title">页栈 · 折页成檐</title>
  <path fill="#30796e" fill-rule="evenodd" d="M10 96Q10 80 24 72L114 20Q128 12 142 20L232 72Q246 80 246 96V141L128 73 10 141Z"/>
  <path fill="#30796e" fill-rule="evenodd" d="M10 167 116 106V187L34 234Q10 248 10 220Z"/>
  <path fill="#76afa2" fill-rule="evenodd" d="M140 106 246 167V220Q246 248 222 234L140 187Z"/>
</svg>
`,
        b: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-labelledby="title">
  <title id="title">页栈 · 书签字母</title>
  <path fill="#30796e" fill-rule="evenodd" d="M32 246V50Q32 14 68 14H144A88 88 0 0 1 144 190H118V130H144A28 28 0 0 0 144 74H96V155L32 192Z"/>
  <path fill="#76afa2" fill-rule="evenodd" d="M32 190 96 153V246L64 218 32 246Z"/>
</svg>
`,
        c: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-labelledby="title">
  <title id="title">页栈 · 拾页成帆</title>
  <path fill="#76afa2" fill-rule="evenodd" d="M12 58Q110 81 110 161V180Q70 160 12 160Z"/>
  <path fill="#30796e" fill-rule="evenodd" d="M134 144Q134 42 232 12V138Q183 145 134 175Z"/>
  <path fill="#30796e" fill-rule="evenodd" d="M6 184Q79 184 122 210Q171 167 247 162Q212 239 123 244Q49 238 6 184Z"/>
</svg>
`
    };
    const palette = [
        ['主文字', '#243b39'], ['辅助文字', '#657976'], ['页面背景', '#f7f9f8'], ['面板', '#ffffff'],
        ['主要操作', '#30796e'], ['辅助图形', '#76afa2'], ['选中背景', '#e4f1ed'], ['分隔线', '#e4eae8'],
        ['横幅底色', '#e3f1ec'], ['时间', '#224d46'], ['书签名称', '#233437'], ['图标悬停底色', '#edf4f2']
    ];
    const type = [
        [48, '时间', '09:30', 560, 'time-type'], [22, '页面标题', '设计规范', 700],
        [21, '中文品牌', '页栈', 600, 'display-type brand-type'],
        [18, '分类标题', '常用书签', 600, 'display-type'],
        [17, '侧栏标题', '随手便签', 600, 'display-type'],
        [16, '英文品牌', 'PageLodge', 600, 'english-type'],
        [15, '导航', '工作台', 500, 'nav-type'], [14, '待办正文', '整理本周项目进度', 400, 'task-type'],
        [13.5, '书签名称', 'Google 云端硬盘', 600, 'book-type'], [12, '页脚', '仅保存在此浏览器', 400, 'footer-type']
    ];

    window.renderGuide = (container, previewLogo, onPreview) => {
        const [id, plan, title] = logos.find(([key]) => key === previewLogo) || logos[0];
        const source = `brand/${id}.svg`;
        const download = location.protocol === 'file:'
            ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(localSvg[id])
            : source;
        container.innerHTML = `
        <div class="guide-page">
            <div class="guide-head">
                <div>
                    <h1>设计规范</h1>
                    <p>江南水乡风格以松绿为主色，搭配浅青底的《江南春晓，燕过石桥》横幅。</p>
                </div>
                <a href="brand/标志方案.png" target="_blank" rel="noopener">查看三案对比图 ↗</a>
            </div>
            <section class="guide-panel guide-wide">
                <div class="guide-head">
                    <h2>品牌标志</h2>
                    <span>工作台固定使用甲案。切换方案只影响本页预览。</span>
                </div>
                <div class="guide-options" role="group" aria-label="预览标志方案">
                    ${logos.map(([key, label, name, meaning]) => `
                        <button type="button" data-guide-logo="${key}" class="guide-option" aria-pressed="${key === id}">
                            <img src="brand/${key}.svg" alt="" width="52" height="52">
                            <span>
                                <strong>${label}案 · ${name}<small>${key === 'a' ? '已定稿' : '历史参考'}</small></strong>
                                <small>${meaning}</small>
                            </span>
                        </button>`).join('')}
                </div>
                <div class="guide-logo-details">
                    <div class="guide-sizes" role="group" aria-label="标志实际显示尺寸，单位为像素">
                        ${[128, 48, 32, 16].map(size => `
                            <span><img src="${source}" alt="${title}" width="${size}" height="${size}">${size} px</span>`).join('')}
                    </div>
                    <div class="guide-dark display-type">
                        <img src="${source}" alt="深色背景反白示例" width="34" height="34">页栈
                    </div>
                    <div class="guide-brand">
                        <strong>预览${plan}案 · ${title}</strong>
                        <span class="guide-inks"><span>松绿 #30796e</span><span>浅松绿 #76afa2</span></span>
                        <small>原图 256 × 256 px，透明底。顶栏标志宽 34 px，窄屏为 29 px。</small>
                        <a class="guide-download" href="${download}" download="页栈-${title}.svg">下载${plan}案${id === 'a' ? '定稿' : '参考稿'}（SVG）</a>
                    </div>
                </div>
            </section>
            <section class="guide-panel">
                <h2>界面配色</h2>
                <div class="guide-palette">
                    ${palette.map(([name, color]) => `
                        <div><span style="background:${color}"></span>${name}<small>${color}</small></div>`).join('')}
                </div>
            </section>
            <section class="guide-panel">
                <h2>文字层级</h2>
                <p>中文品牌名和分区标题使用宋体 Noto Serif CJK SC SemiBold。英文品牌、导航、书签、正文与时间沿用 Segoe UI 和微软雅黑。以下展示桌面字号与字重。</p>
                <div class="guide-type">
                    ${type.map(([size, role, example, weight, cls = '']) => `
                        <div><small>${role} · ${size} px / ${weight}</small><span class="${cls}" style="font-size:${size}px;font-weight:${weight}">${example}</span></div>`).join('')}
                </div>
            </section>
            <section class="guide-panel">
                <h2>书签底色</h2>
                <p>单色书签在白底中混入网站主色，从中心的 9% 渐淡到边缘的 5.5%。多色书签按 110° 渐变，每种颜色与白色混合时占 8%。</p>
                <div class="guide-bookmarks" inert>
                    ${window.sampleBookmark('mail.google.com', 'Gmail')}
                    ${window.sampleBookmark('github.com', 'GitHub')}
                    ${window.sampleBookmark('open.spotify.com', 'Spotify')}
                </div>
            </section>
            <section class="guide-panel">
                <h2>按钮状态</h2>
                <p>主按钮高 34 px，文字 13 px。悬停时加深至 #27695f，键盘聚焦时显示 3 px 外框，禁用时不透明度为 48%。</p>
                <div class="guide-states">
                    ${['默认', '悬停', '键盘聚焦', '禁用'].map(state => `<div><span>保存</span><small>${state}</small></div>`).join('')}
                </div>
            </section>
            <section class="guide-panel">
                <h2>桌面圆角</h2>
                <div class="guide-radii">
                    ${[[8, '按钮'], [10, '书签'], [12, '搜索框'], [16, '面板'], [20, '横幅']].map(([radius, name]) => `
                        <div><span style="border-radius:${radius}px"></span><small>${name} · ${radius} px</small></div>`).join('')}
                </div>
            </section>
            <section class="guide-panel">
                <h2>桌面默认间距</h2>
                <div class="guide-spacing">
                    ${[[8, '工具栏'], [12, '书签'], [18, '侧栏面板'], [22, '分类'], [24, '主栏与侧栏']].map(([size, name]) => `
                        <div><span style="width:${size}px"></span><small>${name} · ${size} px</small></div>`).join('')}
                </div>
            </section>
        </div>`;

        container.querySelectorAll('[data-guide-logo]').forEach(button => {
            button.addEventListener('click', () => {
                const next = button.dataset.guideLogo;
                if (next === id) return;
                onPreview(next);
                container.querySelector('.guide-option[aria-pressed="true"]')?.focus({ preventScroll: true });
            });
        });
    };
})();
