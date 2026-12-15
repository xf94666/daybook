// 多用户存储：账号 / 会话 / 每个账号一份最新快照 + 哈希 + 设备记录。
// 全部是 JSON 文件，先写 .tmp 再 rename，进程被杀不会写坏。
// 目录结构：
//   data/accounts.json                  账号表（密码只存 scrypt 哈希）
//   data/sessions.json                  登录令牌（只存令牌的 sha256）
//   data/users/<id>/snapshot.json       该账号最新一份数据：明文 JSON，或端到端加密后的密文
//   data/users/<id>/state.json          { hash, enc, size, updatedAt, deviceId, deviceName }
//   data/users/<id>/devices.json        登录过 / 同步过的设备
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(HERE, 'data');
const ACCOUNTS_FILE = path.join(ROOT, 'accounts.json');
const SESSIONS_FILE = path.join(ROOT, 'sessions.json');
const SESSION_TTL = 30 * 24 * 3600 * 1000; // 30 天，使用中自动续期

const scrypt = promisify(crypto.scrypt);

function userDir(userId) { return path.join(ROOT, 'users', userId); }
function stateFile(userId) { return path.join(userDir(userId), 'state.json'); }
function snapshotFile(userId) { return path.join(userDir(userId), 'snapshot.json'); }
function devicesFile(userId) { return path.join(userDir(userId), 'devices.json'); }

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
function writeJson(file, value) { writeAtomic(file, JSON.stringify(value)); }
function sha256(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex'); }

/* ── 账号 ── */

let accounts = null;
function accountsDb() {
  if (accounts) return accounts;
  const raw = readJson(ACCOUNTS_FILE, null);
  accounts = raw && Array.isArray(raw.users) ? raw : { v: 1, users: [] };
  return accounts;
}
function flushAccounts() { writeJson(ACCOUNTS_FILE, accountsDb()); }

/** 账号名称先去空白、统一 Unicode 形式；比较时再忽略大小写 */
export function normalizeUsername(raw) {
  return String(raw == null ? '' : raw).normalize('NFKC').replace(/\s+/g, ' ').trim();
}
export function findUserByName(name) {
  const key = normalizeUsername(name).toLowerCase();
  return accountsDb().users.find((u) => u.key === key) || null;
}
export function userById(id) {
  return accountsDb().users.find((u) => u.id === id) || null;
}
export function createUser(name, passwordHash) {
  const user = {
    id: 'u_' + crypto.randomBytes(8).toString('hex'),
    username: name,
    key: name.toLowerCase(),
    pass: passwordHash,
    createdAt: Date.now(),
  };
  accountsDb().users.push(user);
  flushAccounts();
  return user;
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return 'scrypt$16384$8$1$' + salt.toString('base64url') + '$' + key.toString('base64url');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (!N || !r || !p) return false;
  const salt = Buffer.from(parts[4], 'base64url');
  const want = Buffer.from(parts[5], 'base64url');
  const got = await scrypt(String(password), salt, want.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/* ── 会话 ── */

let sessions = null;
function sessionsDb() {
  if (sessions) return sessions;
  const raw = readJson(SESSIONS_FILE, null);
  sessions = raw && Array.isArray(raw.list) ? raw : { v: 1, list: [] };
  const now = Date.now();
  sessions.list = sessions.list.filter((s) => s && s.expiresAt > now);
  return sessions;
}
function flushSessions() { writeJson(SESSIONS_FILE, sessionsDb()); }
function tokenHash(token) { return sha256(token); }

export function newSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const list = sessionsDb().list;
  sessions.list = list.filter((s) => s && s.expiresAt > now);
  sessions.list.push({
    th: tokenHash(token), userId, createdAt: now, lastAt: now, expiresAt: now + SESSION_TTL,
  });
  flushSessions();
  return token;
}

/** 令牌有效就返回账号，并把有效期往后顺延（滑动过期） */
export function userByToken(token) {
  if (!token) return null;
  const th = tokenHash(token);
  const list = sessionsDb().list;
  const s = list.find((x) => x.th === th);
  if (!s) return null;
  const now = Date.now();
  if (s.expiresAt <= now) {
    sessions.list = list.filter((x) => x.th !== th);
    flushSessions();
    return null;
  }
  // 续期只改内存，登录/退出时会一起落盘，避免每个请求都写文件
  s.lastAt = now;
  s.expiresAt = now + SESSION_TTL;
  return userById(s.userId);
}

export function revokeToken(token) {
  if (!token) return false;
  const th = tokenHash(token);
  const list = sessionsDb().list;
  const next = list.filter((x) => x.th !== th);
  if (next.length === list.length) return false;
  sessions.list = next;
  flushSessions();
  return true;
}

/* ── 设备 ── */

export function listDevices(userId) {
  const raw = readJson(devicesFile(userId), []);
  return Array.isArray(raw) ? raw : [];
}

/** 每次带设备头的请求都记一次「最近在线」；syncHash 有值表示这次上传了数据 */
export function touchDevice(userId, device) {
  if (!device || !device.id) return null;
  const list = listDevices(userId);
  const now = Date.now();
  let d = list.find((x) => x.id === device.id);
  if (!d) {
    d = { id: device.id, firstAt: now };
    list.push(d);
  }
  d.name = String(device.name || d.name || '未命名设备').slice(0, 40);
  d.lastAt = now;
  if (device.syncHash) {
    d.lastSyncAt = now;
    d.lastHash = device.syncHash;
  }
  writeJson(devicesFile(userId), list);
  return d;
}

/* ── 快照与哈希 ── */

export function getState(userId) { return readJson(stateFile(userId), null); }

export function getSnapshot(userId) {
  try { return fs.readFileSync(snapshotFile(userId), 'utf8'); } catch (e) { return null; }
}

/**
 * 保存一份快照。
 * - 明文快照：哈希由服务端对原文计算
 * - 密文快照（v1.<iv>.<tag+ct>）：哈希由客户端提供，服务端只存密文，看不到内容
 * 哈希和加密状态都一样就不重复写；不一样才落盘，并记下更新时间与是哪台设备传的。
 */
export function saveSnapshot(userId, text, device, clientHash) {
  const enc = isSealed(text);
  const hash = /^[0-9a-f]{64}$/.test(String(clientHash || '')) ? String(clientHash) : sha256(text);
  const prev = getState(userId);
  if (prev && prev.hash === hash && !!prev.enc === enc) {
    touchDevice(userId, { id: device.id, name: device.name, syncHash: hash });
    return { changed: false, state: prev };
  }
  const state = {
    hash,
    enc,
    size: Buffer.byteLength(text, 'utf8'),
    updatedAt: Date.now(),
    deviceId: device.id || '',
    deviceName: String(device.name || '').slice(0, 40),
  };
  writeAtomic(snapshotFile(userId), text);
  writeJson(stateFile(userId), state);
  touchDevice(userId, { id: device.id, name: device.name, syncHash: hash });
  return { changed: true, state };
}

const SEALED_RE = /^v1\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/=]*$/;

/** 判断这份快照是不是端到端加密的密文 */
export function isSealed(text) {
  return SEALED_RE.test(String(text || '').slice(0, 4096));
}

export function hashOf(text) { return sha256(text); }
export const dataRoot = ROOT;
