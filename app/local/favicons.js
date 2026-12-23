// 扩展只查 Chrome 本机缓存。网页预览仅向对应来源请求根路径图标，不携带书签路径、参数和来源页。
const extension = location.protocol === 'chrome-extension:';
const images = new Map();
const misses = new Set();
let revision = Date.now();
let placeholder;

function candidates(href) {
  if (!extension) return [new URL('/favicon.ico', new URL(href).origin).href];
  const url = new URL(href);
  const urls = new Set([url.href]);
  url.hash = '';
  urls.add(url.href);
  url.search = '';
  urls.add(url.href);
  urls.add(url.origin + '/');
  return urls;
}

function source(url) {
  if (!extension) return url;
  const src = new URL(chrome.runtime.getURL('/_favicon/'));
  src.searchParams.set('pageUrl', url);
  src.searchParams.set('size', '32');
  // Chrome 自行按主机回退时可能串用其他端口的图标，改为逐个精确查询。
  src.searchParams.set('fallbackToHost', '0');
  src.searchParams.set('v', revision);
  return src.href;
}

async function readImage(src) {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.referrerPolicy = 'no-referrer';
  img.src = src;
  await img.decode();
  return img;
}

function pixels(img) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  // 取色需要立即回读像素，避免首开时等待显卡完成整批绘制。
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 32, 32);
  return ctx.getImageData(0, 0, 32, 32).data;
}

// 跳过透明留白和白底，按色相合并深浅接近的像素，避免细线和阴影冲淡标志色。
function palette(data) {
  const colors = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const low = Math.min(r, g, b), high = Math.max(r, g, b);
    if (data[i + 3] < 128 || low > 220 || high - low < 28) continue;
    const hue = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b);
    const key = (Math.round(hue * 6 / Math.PI) + 12) % 12;
    if (!colors.has(key)) colors.set(key, { count: 0, rgb: [0, 0, 0] });
    const group = colors.get(key);
    group.count++;
    group.rgb[0] += r;
    group.rgb[1] += g;
    group.rgb[2] += b;
  }
  const ranked = [...colors.values()].sort((a, b) => b.count - a.count);
  if (!ranked.length) return ['#656f70'];
  for (const group of ranked) group.rgb = group.rgb.map(v => Math.round(v / group.count));
  const main = ranked[0];
  const accent = ranked.find(group => group.count >= main.count * .3 &&
    group.rgb.some((v, i) => Math.abs(v - main.rgb[i]) >= 100));
  return (accent ? [main, accent] : [main]).map(group => `rgb(${group.rgb.join(' ')})`);
}

async function lookup(url) {
  const img = await readImage(source(url));
  if (!extension) return { img };
  // 缓存未命中时 Chrome 也可能返回有效图片，排除默认地球和透明图。
  placeholder ??= readImage(source('about:blank')).then(pixels);
  const empty = await placeholder;
  const data = pixels(img);
  if (!data.some((v, i) => i % 4 === 3 && v) || data.every((v, i) => v === empty[i])) return null;
  return { img, paint: window.bookmarkPaint(...palette(data)) };
}

async function display(site) {
  const href = site.closest('a').href;
  for (const url of candidates(href)) {
    if (!images.has(url)) images.set(url, lookup(url).catch(() => null));
    const result = await images.get(url);
    if (!result) {
      misses.add(url);
      continue;
    }
    if (!site.isConnected) return;
    site.replaceChildren(result.img.cloneNode());
    const tile = site.closest('.tile');
    if (extension) {
      site.toggleAttribute('data-fallback', url !== href);
      tile.style.setProperty('--paint', result.paint);
    } else {
      previewTint(tile, result.img);
    }
    return;
  }
}

// 网页预览的原站图片可能跨域，只绘制，不读取像素。
function previewTint(tile, img) {
  const tint = document.createElement('canvas');
  tint.width = 8;
  tint.height = 3;
  tint.setAttribute('aria-hidden', 'true');
  tint.getContext('2d').drawImage(img, -1, -.5, 10, 4);
  tile.style.setProperty('--paint', 'var(--tile-base)');
  tile.prepend(tint);
}

const visible = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    visible.unobserve(target);
    display(target);
  }
}, { rootMargin: '120px' });

export function loadIcons(root) {
  if (root.id === 'workspace') visible.disconnect();
  for (const initial of root.querySelectorAll('.site .initial')) visible.observe(initial.parentElement);
}

// 从网站返回后，Chrome 可能刚刚保存了真实图标。只让缺图和借用同源图标的卡片重查。
if (extension) document.addEventListener('visibilitychange', () => {
  if (document.hidden || !misses.size) return;
  revision = Date.now();
  for (const url of misses) images.delete(url);
  misses.clear();
  for (const site of document.querySelectorAll('.site:has(.initial), .site[data-fallback]')) visible.observe(site);
});
