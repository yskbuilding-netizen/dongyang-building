'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handleApi, userFromToken, HttpError } = require('./api');
const { initialAdminPw, DB_PATH } = require('./db');

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const APP_DIR = path.join(__dirname, '..', 'app');
const ROOT_DIR = path.join(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 40 * 1024 * 1024) { reject(new HttpError(413, '요청이 너무 큽니다 (40MB 초과)')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'JSON 형식이 아닙니다')); }
    });
    req.on('error', reject);
  });

const parseCookies = (header) => {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
};

function sendJson(res, status, data, headers = {}) {
  const buf = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(buf);
}

function serveStatic(req, res, urlPath) {
  let filePath;
  if (urlPath === '/' || urlPath === '/app' || urlPath === '/app/') filePath = path.join(APP_DIR, 'index.html');
  else if (urlPath === '/proposal' || urlPath === '/proposal.html') filePath = path.join(ROOT_DIR, 'index.html');
  else filePath = path.join(APP_DIR, urlPath.replace(/^\/+/, ''));

  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(APP_DIR)) && resolved !== path.resolve(ROOT_DIR, 'index.html')) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(resolved, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
      'Content-Length': buf.length,
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);

  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.dy_session;
    const user = userFromToken(token);
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    const query = Object.fromEntries(url.searchParams.entries());
    const segments = pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const result = await handleApi({ method: req.method, segments, query, body, user, token });
    sendJson(res, result.status || 200, result.data, result.headers || {});
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[error]', e);
    sendJson(res, status, { error: e.message || '서버 오류' });
  }
});

server.listen(PORT, HOST, () => {
  console.log('─'.repeat(58));
  console.log('  동양빌딩 매물·고객 매칭 시스템');
  console.log(`  주소   : http://localhost:${PORT}`);
  console.log(`  DB     : ${DB_PATH}`);
  if (initialAdminPw) {
    console.log(`  최초 관리자 계정: admin / ${initialAdminPw}  ← 로그인 후 반드시 변경하세요`);
  }
  console.log('─'.repeat(58));
});
