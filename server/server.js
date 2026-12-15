// 每日计划 · 账号与同步服务器
// 单进程、零依赖：node server/server.js
// 同时做两件事：
//   1. 把 ../mobile 当成静态站点发出去（手机打开 http://<电脑IP>:8788/ 就能用）
//   2. 提供多用户 API：注册 / 登录 / 比对哈希 / 上传 / 下载 / 设备列表
// 快照支持端到端加密：客户端上传 { clientHash, blob }，服务器只存密文，解不开内容。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOBILE = path.resolve(HERE, '..', 'mobile');
const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY = 32 * 1024 * 1024;   // 快照上限 32MB，正常只有几十 KB
const MAX_JSON = 1024 * 1024;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Authorization, X-Device-Id, X-Device-Name',
  'access-control-max-age': '86400',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  }, CORS));
  res.end(body);
}
function ok(res, obj) { return json(res, 200, obj); }
function fail(res, code, message, error) {
  return json(res, code, { error: error || 'error', message: message });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        const err = new Error('请求体太大');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseJson(text) {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch (e) {
    const err = new Error('请求体不是合法 JSON');
    err.status = 400;
    throw err;
  }
}

function bearer(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function headerText(value, max) {
  let s = String(value || '');
  try { s = decodeURIComponent(s); } catch (e) { /* 没编码就按原样用 */ }
  return s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

function deviceOf(req, body) {
  const fromBody = body && body.device && typeof body.device === 'object' ? body.device : {};
  return {
    id: headerText(fromBody.id || req.headers['x-device-id'], 80),
    name: headerText(fromBody.name || req.headers['x-device-name'], 40),
  };
}

function publicUser(user) {
  return { username: user.username, createdAt: user.createdAt };
}

function statePayload(user, localHash) {
  const state = store.getState(user.id);
  return {
    user: publicUser(user),
    state: state,
    same: localHash && state ? localHash === state.hash : null,
    devices: store.listDevices(user.id),
    serverTime: Date.now(),
  };
}

/* ── 登录失败限速：同一 IP + 用户名 10 分钟内最多错 10 次 ── */

const attempts = new Map();
const LIMIT = 10;
const WINDOW = 10 * 60 * 1000;

function attemptKey(req, username) {
  return (req.socket.remoteAddress || '') + '|' + store.normalizeUsername(username).toLowerCase();
}
function blocked(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (a.until <= Date.now()) { attempts.delete(key); return false; }
  return a.n >= LIMIT;
}
function noteFail(key) {
  const now = Date.now();
  let a = attempts.get(key);
  if (!a || a.until <= now) a = { n: 0, until: now + WINDOW };
  a.n += 1;
  attempts.set(key, a);
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
  }
}
function noteOk(key) { attempts.delete(key); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function validUsername(name) {
  if (!name || name.length < 2) return '账号名称至少 2 个字';
  if (name.length > 16) return '账号名称最多 16 个字';
  if (/[\/\\\u0000-\u001f\u007f]/.test(name)) return '账号名称含有不支持的字符';
  return '';
}
function validPassword(pw) {
  if (pw.length < 6) return '密码至少 6 位';
  if (pw.length > 72) return '密码最多 72 位';
  return '';
}

/* ── 静态页面 ── */

function serveStatic(res, pathname) {
  const rel = pathname === '/' || pathname === '' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(MOBILE, rel);
  if (path.relative(MOBILE, file).startsWith('..') || path.isAbsolute(path.relative(MOBILE, file))) {
    return fail(res, 403, '禁止访问', 'forbidden');
  }
  fs.readFile(file, (err, buf) => {
    if (err) return fail(res, 404, '文件不存在', 'not found');
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(buf);
  });
}

/* ── 路由 ── */

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }

  if (p === '/api/health' && method === 'GET') {
    return ok(res, { ok: true, serverTime: Date.now(), app: 'daily-plan' });
  }

  if (p === '/api/register' && method === 'POST') {
    const body = parseJson(await readBody(req, MAX_JSON));
    const username = store.normalizeUsername(body.username);
    const password = String(body.password == null ? '' : body.password);
    const err = validUsername(username) || validPassword(password);
    if (err) return fail(res, 400, err, 'bad input');
    const key = attemptKey(req, username);
    if (blocked(key)) return fail(res, 429, '尝试次数太多，请 10 分钟后再试', 'too many');
    if (store.findUserByName(username)) return fail(res, 409, '账号名称已被占用', 'exists');
    const device = deviceOf(req, body);
    const user = store.createUser(username, await store.hashPassword(password));
    if (device.id) store.touchDevice(user.id, device);
    noteOk(key);
    return json(res, 201, Object.assign({ token: store.newSession(user.id) }, statePayload(user)));
  }

  if (p === '/api/login' && method === 'POST') {
    const body = parseJson(await readBody(req, MAX_JSON));
    const username = store.normalizeUsername(body.username);
    const password = String(body.password == null ? '' : body.password);
    const key = attemptKey(req, username);
    if (blocked(key)) return fail(res, 429, '尝试次数太多，请 10 分钟后再试', 'too many');
    const user = username ? store.findUserByName(username) : null;
    const passOk = user ? await store.verifyPassword(password, user.pass) : false;
    if (!user || !passOk) {
      noteFail(key);
      await sleep(350); // 拖慢暴力尝试
      return fail(res, 401, '账号名称或密码不对', 'bad credentials');
    }
    noteOk(key);
    const device = deviceOf(req, body);
    if (device.id) store.touchDevice(user.id, device);
    return ok(res, Object.assign({ token: store.newSession(user.id) }, statePayload(user)));
  }

  if (!p.startsWith('/api/')) {
    if (method === 'GET' || method === 'HEAD') return serveStatic(res, p);
    return fail(res, 405, '不支持的请求方法', 'method not allowed');
  }

  // 以下接口都需要登录
  const token = bearer(req);
  const user = store.userByToken(token);
  if (!user) return fail(res, 401, '登录已失效，请重新登录', 'unauthorized');
  if (req.headers['x-device-id']) {
    store.touchDevice(user.id, {
      id: headerText(req.headers['x-device-id'], 80),
      name: headerText(req.headers['x-device-name'], 40),
    });
  }

  if (p === '/api/logout' && method === 'POST') {
    store.revokeToken(token);
    return ok(res, { ok: true });
  }

  if (p === '/api/me' && method === 'GET') {
    return ok(res, statePayload(user, String(url.searchParams.get('hash') || '')));
  }

  if (p === '/api/snapshot' && method === 'GET') {
    const snapshot = store.getSnapshot(user.id);
    // 快照可能是密文，服务端算不出明文哈希，这里不做 same 判断
    return ok(res, Object.assign({ snapshot: snapshot }, statePayload(user, '')));
  }

  if (p === '/api/snapshot' && method === 'PUT') {
    const text = await readBody(req, MAX_BODY);
    const data = parseJson(text);
    const device = deviceOf(req, null);
    let body = text;
    let clientHash = '';
    if (data && typeof data === 'object' && typeof data.blob === 'string') {
      // 端到端加密：服务器只收到密文 + 客户端算的明文哈希，解不开内容
      body = data.blob;
      clientHash = String(data.clientHash || '');
      if (body.length > MAX_BODY) return fail(res, 413, '快照太大', 'too large');
      if (!/^[0-9a-f]{64}$/.test(clientHash)) return fail(res, 400, '缺少数据哈希', 'bad hash');
      if (!store.isSealed(body.slice(0, 4096))) return fail(res, 400, '密文格式不对', 'bad blob');
    } else if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return fail(res, 400, '快照必须是一个 JSON 对象', 'bad snapshot');
    }
    const result = store.saveSnapshot(user.id, body, device, clientHash);
    return ok(res, Object.assign({
      changed: result.changed,
    }, statePayload(user, result.state.hash)));
  }

  return fail(res, 404, '接口不存在', 'not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    const code = e && e.status ? e.status : 500;
    if (code >= 500) console.error('[500]', req.method, req.url, e && e.message);
    if (res.headersSent) return res.end();
    fail(res, code, e && e.message ? e.message : '服务器内部错误', 'server error');
  });
});
server.keepAliveTimeout = 65_000;

server.listen(PORT, HOST, () => {
  console.log('每日计划 · 账号同步服务器已启动');
  console.log('  本机打开：http://localhost:' + PORT + '/');
  const lan = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        const p = a.address.split('.').map(Number);
        const ts = /tailscale/i.test(name) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
        lan.push({ name: name, address: a.address, ts: ts });
      }
    }
  }
  lan.forEach((x) => console.log('  手机/其他设备：http://' + x.address + ':' + PORT + '/   (' + x.name + ')' +
    (x.ts ? '  ← Tailscale 加密通道' : '')));
  if (!lan.length) console.log('  没有检测到局域网 IPv4 地址，请检查网络连接');
  console.log('  不需要域名：客户端服务器地址直接填 IP:端口即可');
  console.log('  公网请用 Tailscale 加密组网或 HTTPS，不要把 ' + PORT + ' 直接暴露到公网');
  console.log('  只监听 Tailscale：HOST=100.x.x.x node server.js');
  console.log('  数据目录：' + store.dataRoot);
});
