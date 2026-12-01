// 每日计划 —— 单进程、零依赖。运行：node server.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const COOKIE_NAME = 'planbook';

const PASSWORD = loadPassword();
// 令牌只跟口令绑定，改口令即让所有已登录设备失效
const TOKEN = crypto.createHash('sha256').update(`planbook::${PASSWORD}`).digest('hex');
const TOKEN_BUF = Buffer.from(TOKEN, 'hex');

function loadPassword() {
  if (process.env.PLAN_PASSWORD) return process.env.PLAN_PASSWORD;
  const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(HERE, 'data');
  const file = path.join(dataDir, 'password.txt');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {}
  const generated = crypto.randomBytes(5).toString('base64url');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, generated + '\n');
  return generated;
}

function tokenOk(cookieHeader) {
  if (!cookieHeader) return false;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k !== COOKIE_NAME) continue;
    const v = rest.join('=');
    const buf = Buffer.from(v, 'hex');
    return buf.length === TOKEN_BUF.length && crypto.timingSafeEqual(buf, TOKEN_BUF);
  }
  return false;
}

function passwordOk(input) {
  const a = Buffer.from(String(input || ''));
  const b = Buffer.from(PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

const MIME = { '.html': 'text/html; charset=utf-8' };

// 只对外暴露 index.html 这一个文件，不提供目录浏览，避免把 data/ 或源码路径露出去
const STATIC_MAP = { '/': 'index.html', '/index.html': 'index.html' };

function serveStatic(res, pathname) {
  const rel = STATIC_MAP[pathname];
  if (!rel) return json(res, 404, { error: 'not found' });
  fs.readFile(path.join(HERE, rel), (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, {
      'content-type': MIME['.html'],
      'cache-control': 'no-cache',
    });
    res.end(buf);
  });
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const clean = (s) => String(s ?? '').trim();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  // ---------- 无需登录 ----------
  if (p === '/api/login' && method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { error: 'bad request' });
    }
    if (!passwordOk(body.password)) {
      await new Promise((r) => setTimeout(r, 400)); // 拖慢暴力尝试
      return json(res, 401, { error: '口令不对' });
    }
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'set-cookie': `${COOKIE_NAME}=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`,
    });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (!p.startsWith('/api/')) {
    if (method === 'GET' || method === 'HEAD') return serveStatic(res, p);
    return json(res, 405, { error: 'method not allowed' });
  }

  // ---------- 以下需要登录 ----------
  if (!tokenOk(req.headers.cookie)) return json(res, 401, { error: '未登录' });

  if (p === '/api/logout' && method === 'POST') {
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'set-cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    });
    return res.end('{"ok":true}');
  }

  if (p === '/api/plans' && method === 'GET') {
    const day = url.searchParams.get('day');
    if (!isDay(day)) return json(res, 400, { error: '日期格式应为 YYYY-MM-DD' });
    return json(res, 200, { day, items: store.listByDay(day) });
  }

  if (p === '/api/plans' && method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { error: 'bad request' });
    }
    if (!isDay(body.day)) return json(res, 400, { error: '日期格式应为 YYYY-MM-DD' });
    const content = clean(body.content);
    if (!content) return json(res, 400, { error: '内容不能为空' });
    if (content.length > 2000) return json(res, 400, { error: '单条最长 2000 字' });
    return json(res, 201, store.add(body.day, content));
  }

  const m = p.match(/^\/api\/plans\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    if (method === 'PATCH') {
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'bad request' });
      }
      const patch = {};
      if (body.content !== undefined) {
        const c = clean(body.content);
        if (!c) return json(res, 400, { error: '内容不能为空' });
        patch.content = c.slice(0, 2000);
      }
      if (body.done !== undefined) patch.done = Boolean(body.done);
      const item = store.update(id, patch);
      return item ? json(res, 200, item) : json(res, 404, { error: 'not found' });
    }
    if (method === 'DELETE') {
      return store.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
    }
  }

  if (p === '/api/days' && method === 'GET') return json(res, 200, store.days(90));
  if (p === '/api/export' && method === 'GET') return json(res, 200, store.dump());

  return json(res, 404, { error: 'not found' });
});

server.keepAliveTimeout = 65_000;
server.listen(PORT, HOST, () => {
  console.log(`每日计划已启动  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`登录口令：${PASSWORD}   （存在 data/password.txt，可用环境变量 PLAN_PASSWORD 覆盖）`);
});
