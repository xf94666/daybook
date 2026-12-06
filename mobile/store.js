/*! 每日计划 · 存储层 v2
 *  内存是工作副本，这里只做「分片全量」：读一次、按片写、300ms 合并。
 *  以后换 IndexedDB/Dexie，只改这个文件，界面和 model 都不动。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanStore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREFIX = 'planbook.v2.';
  const LOG_PREFIX = PREFIX + 'log.';
  const SHARDS = ['meta', 'settings', 'plans', 'groups', 'progress', 'notes', 'daily'];
  const WRITE_DELAY = 300;

  let queue = new Set();
  let timer = null;
  let current = null;          // 当前 db 引用，flush 时按需取
  let errorHandler = null;

  function ls() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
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

  function shardKey(name) {
    return name.indexOf('log:') === 0 ? LOG_PREFIX + name.slice(4) : PREFIX + name;
  }

  // 日志按本地月份分片；ISO 字符串是 UTC，不能直接切前 7 位
  function monthOf(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  async function load() {
    const out = {
      v: 2,
      meta: readJSON(PREFIX + 'meta', null),
      settings: readJSON(PREFIX + 'settings', null),
      plans: readJSON(PREFIX + 'plans', []),
      groups: readJSON(PREFIX + 'groups', []),
      progress: readJSON(PREFIX + 'progress', []),
      notes: readJSON(PREFIX + 'notes', []),
      daily: readJSON(PREFIX + 'daily', []),
      timelogs: [],
    };
    const s = ls();
    if (s) {
      const months = [];
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.indexOf(LOG_PREFIX) === 0) months.push(k.slice(LOG_PREFIX.length));
      }
      months.sort();
      months.forEach((m) => {
        const arr = readJSON(LOG_PREFIX + m, []);
        if (Array.isArray(arr)) out.timelogs = out.timelogs.concat(arr);
      });
    }
    return out;
  }

  /** 排队写入；keys 省略表示整库 */
  function save(db, keys) {
    current = db;
    const list = keys && keys.length ? keys : SHARDS.slice();
    list.forEach((k) => queue.add(k));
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
        if (k.indexOf('log:') === 0) {
          const month = k.slice(4);
          const rows = (db.timelogs || []).filter((r) => monthOf(r.startAt) === month);
          writeJSON(LOG_PREFIX + month, rows);
          return;
        }
        if (k === 'meta') { writeJSON(PREFIX + 'meta', db.meta || {}); return; }
        if (k === 'settings') { writeJSON(PREFIX + 'settings', db.settings || {}); return; }
        writeJSON(PREFIX + k, db[k] || []);
      });
      return true;
    } catch (e) {
      if (errorHandler) errorHandler('保存失败', e);
      return false;
    }
  }

  /** 立即写并清空队列，供「退出/备份前」调用 */
  async function now(db) {
    if (db) current = db;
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
    return n;
  }

  function clear() {
    const s = ls();
    if (!s) return;
    const keys = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(PREFIX) === 0) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
  }

  function exportText(db) {
    return JSON.stringify(db, null, 0);
  }

  return {
    PREFIX: PREFIX,
    SHARDS: SHARDS,
    WRITE_DELAY: WRITE_DELAY,
    load: load,
    save: save,
    flush: flush,
    now: now,
    usage: usage,
    clear: clear,
    exportText: exportText,
    onError: function (fn) { errorHandler = fn; },
  };
});
