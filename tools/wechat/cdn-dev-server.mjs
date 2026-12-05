#!/usr/bin/env node
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CDN_ROOT = path.resolve(__dirname, '../../cdn-dist');
const PORT = Number(process.env.CDN_PORT || 4180);

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
    const safePath = path.resolve(CDN_ROOT, rel);
    if (!safePath.startsWith(CDN_ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const stat = await fs.stat(safePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const isIndex = rel.endsWith('catalog.index.json');
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': isIndex ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    const data = await fs.readFile(safePath);
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[cdn-dev-server] 模拟 CDN 已启动：http://127.0.0.1:${PORT}/`);
  console.log(`  索引地址：http://127.0.0.1:${PORT}/catalog.index.json`);
  console.log(`  请在微信开发者工具「详情 → 本地设置」勾选「不校验合法域名」即可联调第 21~500 关增量加载！`);
});
