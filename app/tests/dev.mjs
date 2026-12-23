// 本机预览只提供书签页所需资源，不开放项目目录，也不改动扩展包的内容安全策略。
import { createServer } from 'node:http';
import { watchFile, unwatchFile } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { assets } from './build.mjs';

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };
const reload = `
const updates = new EventSource('/changes');
updates.onmessage = ({ data }) => {
  if (data !== 'style.css') return location.reload();
  const sheet = document.querySelector('link[rel=stylesheet]');
  sheet.href = '/style.css?v=' + Date.now();
};
`;

export function preview(files = assets) {
  const clients = new Set();
  const server = createServer(async (request, response) => {
    const host = '127.0.0.1:' + server.address().port;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    if (request.headers.host !== host || request.method !== 'GET') {
      return response.writeHead(403).end();
    }
    const name = request.url.split('?')[0].slice(1) || 'index.html';
    if (name === 'changes') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write('retry: 750\n\n');
      clients.add(response);
      response.on('close', () => clients.delete(response));
      return;
    }
    if (name !== 'reload.js' && !files.has(name)) return response.writeHead(404).end();
    try {
      let body = name === 'reload.js' ? reload : await readFile(files.get(name));
      if (name === 'index.html') {
        body = body.toString().replace("connect-src 'none'", "connect-src 'self'")
          .replace("img-src 'self'", "img-src 'self' http: https:")
          .replace('</head>', '<script type="module" src="/reload.js"></script></head>');
      }
      response.writeHead(200, { 'Content-Type': types[extname(name)] + '; charset=utf-8' }).end(body);
    } catch {
      response.writeHead(503).end();
    }
  });

  // 按文件轮询可兼容编辑器的原子替换和映射盘。连续保存只更新一次。
  const changes = new Set();
  const watchers = new Map();
  let timer;
  for (const [name, file] of files) {
    const changed = stat => {
      if (!stat.size) return;
      changes.add(name);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const message = changes.size === 1 && changes.has('style.css') ? 'style.css' : 'reload';
        for (const client of clients) client.write('data: ' + message + '\n\n');
        changes.clear();
      }, 80);
    };
    watchFile(file, { interval: 200, persistent: false }, changed);
    watchers.set(file, changed);
  }
  server.once('close', () => {
    clearTimeout(timer);
    for (const [file, listener] of watchers) unwatchFile(file, listener);
  });
  return server;
}

if (import.meta.main) {
  preview().listen(5173, '127.0.0.1', () => console.log('页栈实时预览 http://127.0.0.1:5173/'));
}
