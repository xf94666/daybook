// 极简存储层：全部数据存在 data/plans.json 一个文件里。
// 数据量极小（一年几百到几千条，约 100KB），每次改动整体重写即可；
// 先写 .tmp 再 rename，保证进程被杀也不会写坏文件。
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'plans.json');

let db = null;

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    db = null;
  }
  if (!db || !Array.isArray(db.items)) db = { nextId: 1, items: [] };
  if (typeof db.nextId !== 'number') {
    db.nextId = db.items.reduce((m, i) => Math.max(m, Number(i.id) || 0), 0) + 1;
  }
  return db;
}

function flush() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(load()));
  fs.renameSync(tmp, FILE);
}

export function listByDay(day) {
  return load()
    .items.filter((i) => i.day === day)
    .sort((a, b) => a.id - b.id);
}

export function add(day, content) {
  const d = load();
  const item = { id: d.nextId++, day, content, done: false, createdAt: new Date().toISOString() };
  d.items.push(item);
  flush();
  return item;
}

export function update(id, patch) {
  const d = load();
  const item = d.items.find((i) => i.id === id);
  if (!item) return null;
  if (typeof patch.content === 'string') item.content = patch.content;
  if (typeof patch.done === 'boolean') {
    item.done = patch.done;
    item.doneAt = patch.done ? new Date().toISOString() : null;
  }
  flush();
  return item;
}

export function remove(id) {
  const d = load();
  const idx = d.items.findIndex((i) => i.id === id);
  if (idx < 0) return false;
  d.items.splice(idx, 1);
  flush();
  return true;
}

// 历史日期列表，附带每天总数/完成数
export function days(limit = 60) {
  const map = new Map();
  for (const i of load().items) {
    const s = map.get(i.day) || { day: i.day, total: 0, done: 0 };
    s.total += 1;
    if (i.done) s.done += 1;
    map.set(i.day, s);
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, limit);
}

export function dump() {
  return load();
}
