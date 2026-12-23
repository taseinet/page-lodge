// 扩展只查 Chrome 本机缓存。网页预览仅向对应来源请求根路径图标，不携带书签路径、参数和来源页。
const extension = location.protocol === 'chrome-extension:';
const images = new Map();
let placeholder;

function source(url) {
  if (!extension) return new URL('/favicon.ico', new URL(url).origin).href;
  const src = new URL(chrome.runtime.getURL('/_favicon/'));
  src.searchParams.set('pageUrl', url);
  src.searchParams.set('size', '32');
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
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 32, 32);
  return ctx.getImageData(0, 0, 32, 32).data;
}

async function lookup(src) {
  const img = await readImage(src);
  if (extension) {
    // 缓存未命中时 Chrome 也可能返回有效图片，排除默认地球和透明图。
    placeholder ??= readImage(source('about:blank')).then(pixels);
    const empty = await placeholder;
    const data = pixels(img);
    if (!data.some((v, i) => i % 4 === 3 && v) || data.every((v, i) => v === empty[i])) return null;
  }
  return img;
}

async function display(site) {
  const src = source(site.closest('a').href);
  if (!images.has(src)) images.set(src, lookup(src).catch(() => null));
  const img = await images.get(src);
  if (!img || !site.isConnected) return;
  site.replaceChildren(img.cloneNode());
  // 低分辨率色块柔化为背景。跨域图标只绘制，不读取像素。
  const tint = document.createElement('canvas');
  tint.width = 8;
  tint.height = 3;
  tint.setAttribute('aria-hidden', 'true');
  tint.getContext('2d').drawImage(img, -1, -.5, 10, 4);
  const tile = site.closest('.tile');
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
