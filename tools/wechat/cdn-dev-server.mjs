#!/usr/bin/env node
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CDN_ROOT = path.resolve(__dirname, '../../cdn-dist');
const PORT = Number(process.env.CDN_PORT || 4180);
const HOST = process.env.CDN_HOST || '127.0.0.1';

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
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

server.listen(PORT, HOST, () => {
  console.log(`[cdn-dev-server] 模拟 CDN 已启动：http://${HOST}:${PORT}/`);
  console.log(`  索引地址：http://${HOST}:${PORT}/catalog.index.json`);
  console.log(`  ZIP 分包：http://${HOST}:${PORT}/bundles/pack-021-040.v1.1.0.zip`);
  console.log(`  提示：真机局域网调试可执行 CDN_HOST=0.0.0.0 npm run cdn:serve`);
});
