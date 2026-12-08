/*! 时间日志复刻版 · 存储层
 *  内存 db 是工作副本，这里只做「分片全量」：读一次、按片写、300ms 合并。
 *  事件按本地月份分片（tj.v1.ev.YYYY-MM），其余实体各占一个键。
 *  node 测试时用 use() 注入内存版 storage。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.PlanStore = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const PREFIX = 'tj.v1.';
  const LEGACY_PREFIX = 'planbook.v2.';
  const EV_PREFIX = PREFIX + 'ev.';
  const SHARDS = ['meta', 'settings', 'categories', 'tags', 'journals', 'todos',
    'todoGroups', 'plans', 'chains', 'analyses', 'noteHistory', 'trash', 'logs'];
  const WRITE_DELAY = 300;

  let storage = null;
  let queue = new Set();
  let timer = null;
  let current = null;
  let errorHandler = null;

  function ls() {
    if (storage) return storage;
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  function legacyApi() {
    if (root.PlanLegacy) return root.PlanLegacy;
    if (typeof require === 'function') {
      try { return require('./legacy.js'); } catch (e) { return null; }
    }
    return null;
  }
  function readJSON(key, fallback) {
    const s = ls();
    if (!s) return fallback;
    try {
      const raw = s.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      if (errorHandler) errorHandler('读取失败：' + key, e);
      return fallback;
    }
  }
  function writeJSON(key, value) {
    const s = ls();
    if (!s) return;
    try { s.setItem(key, JSON.stringify(value)); }
    catch (e) { if (errorHandler) errorHandler('写入失败：' + key, e); }
  }
  function monthOf(ms) {
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function evKeys() {
    const s = ls();
    const out = [];
    if (!s) return out;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(EV_PREFIX) === 0) out.push(k.slice(EV_PREFIX.length));
    }
    return out.sort();
  }

  async function load() {
    const out = { v: 1, events: [] };
    const s = ls();
    let legacyError = '';
    // 新库还没有 meta 时，尝试自动接上 2.0.x 的旧库。
    // 旧键只读不删，方便回退；写入由 core 迁移完成后统一做。
    if (s && readJSON(PREFIX + 'meta', null) == null) {
      const L = legacyApi();
      if (L && L.hasData(s)) {
        try {
          return L.migrate(L.read(s));
        } catch (e) {
          legacyError = String(e && e.message || e);
          if (errorHandler) errorHandler('旧版数据迁移失败', e);
        }
      }
    }
    SHARDS.forEach((k) => {
      const def = (k === 'meta' || k === 'settings') ? {} : [];
      out[k] = readJSON(PREFIX + k, def);
    });
    if (legacyError) out.meta = Object.assign({}, out.meta || {}, { legacyMigrationError: legacyError });
    evKeys().forEach((m) => {
      const arr = readJSON(EV_PREFIX + m, []);
      if (Array.isArray(arr)) out.events = out.events.concat(arr);
    });
    return out;
  }

  /** 排队写入；keys 省略表示整库。事件片用 'ev:YYYY-MM' 表达。 */
  function save(db, keys) {
    current = db;
    const list = keys && keys.length ? keys : SHARDS.slice();
    list.forEach((k) => queue.add(k));
    if (typeof PlanLanPush === 'function') {
      try { PlanLanPush(db); } catch (e) { }
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { flush(); }, WRITE_DELAY);
  }

  async function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    const db = current;
    if (!db || !queue.size) return true;
    const keys = Array.from(queue);
    queue.clear();
    try {
      keys.forEach((k) => {
        if (k.indexOf('ev:') === 0) {
          const month = k.slice(3);
          writeJSON(EV_PREFIX + month, (db.events || []).filter((r) => monthOf(r.start) === month));
          return;
        }
        if (k === 'meta' || k === 'settings') { writeJSON(PREFIX + k, db[k] || {}); return; }
        writeJSON(PREFIX + k, db[k] || []);
      });
      return true;
    } catch (e) {
      if (errorHandler) errorHandler('保存失败', e);
      return false;
    }
  }

  async function now(db) {
    if (db) current = db;
    return flush();
  }

  /** 整库写入，包含事件月份分片；迁移和导入后使用。 */
  async function saveAll(db) {
    if (!db) return false;
    current = db;
    queue.clear();
    SHARDS.forEach((k) => queue.add(k));
    const months = {};
    (db.events || []).forEach((e) => {
      const m = monthOf(e.start);
      if (m) months[m] = 1;
    });
    Object.keys(months).forEach((m) => queue.add('ev:' + m));
    return flush();
  }

  function usage() {
    const s = ls();
    if (!s) return 0;
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(PREFIX) === 0) n += (s.getItem(k) || '').length;
    }
    return n * 2; // UTF-16 近似字节数
  }

  function count() {
    const s = ls();
    if (!s) return 0;
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(PREFIX) === 0) n++;
    }
    return n;
  }

  function clear() {
    const s = ls();
    if (!s) return;
    const keys = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && (k.indexOf(PREFIX) === 0 || k.indexOf(LEGACY_PREFIX) === 0)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
    queue.clear();
  }

  function exportText(db) {
    return JSON.stringify(db, null, 0);
  }

  /** 导入：整体替换。返回新 db（调用方负责落盘） */
  function importText(text) {
    const raw = JSON.parse(text);
    // 2.0.x 导出的 JSON 备份也能直接导入
    if (raw && raw.v === 2 && Array.isArray(raw.plans) && !Array.isArray(raw.todos)) {
      const L = legacyApi();
      if (L) return L.migrate(raw);
    }
    const out = { v: 1, events: [] };
    SHARDS.forEach((k) => {
      const def = (k === 'meta' || k === 'settings') ? {} : [];
      out[k] = raw && raw[k] != null ? raw[k] : def;
    });
    if (raw && Array.isArray(raw.events)) out.events = raw.events;
    return out;
  }

  return {
    PREFIX: PREFIX,
    LEGACY_PREFIX: LEGACY_PREFIX,
    SHARDS: SHARDS,
    WRITE_DELAY: WRITE_DELAY,
    use: function (s) { storage = s; },
    load: load,
    save: save,
    saveAll: saveAll,
    flush: flush,
    now: now,
    usage: usage,
    count: count,
    clear: clear,
    exportText: exportText,
    importText: importText,
    monthOf: monthOf,
    onError: function (fn) { errorHandler = fn; },
  };
});
