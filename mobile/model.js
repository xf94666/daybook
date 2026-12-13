/*! 每日计划 · 模型层
 *  实体结构、默认值、领域规则、统计计算、格式化。不触碰 DOM。
 *  浏览器里挂到 window.PlanModel；node 里 module.exports。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.PlanModel = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const DAY = 86400000;
  const PALETTE = ['#F59A23', '#2F7BF6', '#22C55E', '#EF4444', '#7C5CFC', '#06B6D4',
    '#EC4899', '#8B5CF6', '#14B8A6', '#F97316', '#64748B', '#0EA5E9',
    '#A3E635', '#E11D48', '#FACC15', '#3B82F6', '#10B981', '#6366F1'];

  const DEFAULT_SETTINGS = {
    theme: 'light',
    dateFormat: 'md',
    view: 'axis',
    visibleViews: ['axis', 'block', 'day', 'schedule', 'week'],
    tabSingleTap: true,
    reverse: false,
    showUnrecorded: true,
    compact: false,
    showDailySummary: true,
    showSunIcon: false,
    gapless: false,
    interact: 'edit',
    durationFormat: 'dhms',
    fontColor: 'white',
    hideParentCategory: false,
    timerWallpaper: 'dusk',
    popupOnStart: true,
    popupAfterFinish: false,
    filterMinSeconds: 0,
    quickRecord: false,
    quickNotify: true,
    quickFloat: false,
    estimateSound: 'none',
    vibrate: true,
    speech: false,
    speechRate: 1,
    todoView: 'list',
    todoSort: 'manual',
    longPressMs: 420,
    discover: false,
    showCompleted: true,
    showAbandoned: true,
    todoCollapsed: {},
    autoBackup: true,
    backupIntervalHours: 24,
    blockLocked: false,
    blockCollapsed: false,
    blockShowLegend: true,
    clockHalf: 0,
    clockCollapsed: false,
    statsRange: 'day',
    tabbar: ['today', 'timeline', 'todo', 'stats', 'profile'],
    todayCollapsed: {},
    todayDoneOpen: false,
    lastTab: 'today',
  };

  function pad(n) { return String(n).padStart(2, '0'); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  // ── 时间工具 ──
  function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayKey(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDay(s) { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 0, 0, 0, 0).getTime(); }
  function addDays(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); }
  function weekStart(ms) { const d = new Date(startOfDay(ms)); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.getTime(); }
  function monthKey(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function monthStart(ms) { const d = new Date(ms); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function monthEnd(ms) { const d = new Date(ms); d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function yearStart(ms) { const d = new Date(ms); d.setMonth(0, 1); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function yearEnd(ms) { const d = new Date(ms); d.setFullYear(d.getFullYear() + 1, 0, 1); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function isSameDay(a, b) { return dayKey(a) === dayKey(b); }
  function fmtClock(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtClockSec(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function fmtWeekday(ms) { return WEEK_CN[new Date(ms).getDay()]; }
  function fmtDateTitle(day, fmt) {
    const ms = typeof day === 'string' ? parseDay(day) : day;
    const d = new Date(ms);
    const m = d.getMonth() + 1, dd = d.getDate();
    if (fmt === 'ymd') return d.getFullYear() + '-' + pad(m) + '-' + pad(dd);
    if (fmt === 'weekday') return fmtWeekday(ms) + ' ' + m + '月' + dd + '日';
    return m + '月' + pad(dd) + '日';
  }
  function fmtFullDate(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '年' + pad(d.getMonth() + 1) + '月' + pad(d.getDate()) + '日 ' + fmtWeekday(ms);
  }
  function fmtDuration(ms, fmt) {
    const s = Math.max(0, Math.round((ms || 0) / 1000));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
    const mi = Math.floor((s % 3600) / 60), se = s % 60;
    if (fmt === 'ms') return mi + '分' + se + '秒';
    if (fmt === 'hms') return h + '时' + mi + '分' + se + '秒';
    return (d ? d + '天' : '') + h + '时' + mi + '分' + se + '秒';
  }
  function fmtShort(ms) {
    const s = Math.max(0, Math.round((ms || 0) / 1000));
    const h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
    if (h) return h + '时' + mi + '分';
    if (mi) return mi + '分' + se + '秒';
    return se + '秒';
  }

  // ── 默认数据 ──
  function defaultCategories() {
    const list = [
      ['吃饭', '#F59A23', null], ['学习', '#2F7BF6', null], ['学编程', '#3B82F6', '学习'],
      ['学英语', '#06B6D4', '学习'], ['学剪辑', '#0EA5E9', '学习'], ['工作', '#7C5CFC', null],
      ['副业', '#8B5CF6', '工作'], ['休息', '#22C55E', null], ['睡觉', '#6366F1', null],
      ['小憩', '#A78BFA', null], ['家务', '#14B8A6', null], ['洗漱', '#0EA5E9', null],
      ['运动', '#EF4444', null], ['路上', '#F97316', null], ['娱乐', '#EC4899', null],
      ['其他', '#64748B', null],
    ];
    const out = [];
    const byName = {};
    list.forEach((r, i) => {
      const c = { id: 'c_' + (i + 1), name: r[0], color: r[1], parentId: null, ord: i, archived: false };
      out.push(c); byName[r[0]] = c.id;
    });
    out.forEach((c, i) => { if (list[i][2]) c.parentId = byName[list[i][2]]; });
    return out;
  }

  function createDb() {
    return {
      v: 1,
      meta: { v: 1, createdAt: Date.now(), firstRunDone: false, seeded: false, lastBackupAt: 0 },
      settings: Object.assign({}, DEFAULT_SETTINGS),
      categories: [], tags: [], journals: [], todos: [], todoGroups: [],
      plans: [], chains: [], analyses: [], noteHistory: [], events: [],
      trash: [], logs: [],
      _dirty: [],
    };
  }

  function normalize(db) {
    const base = createDb();
    Object.keys(base).forEach((k) => { if (db[k] == null) db[k] = base[k]; });
    db.settings = Object.assign({}, DEFAULT_SETTINGS, db.settings || {});
    const tabIds = ['today', 'timeline', 'todo', 'stats', 'profile'];
    let tabs = Array.isArray(db.settings.tabbar)
      ? db.settings.tabbar.filter((t, i, a) => tabIds.indexOf(t) >= 0 && a.indexOf(t) === i) : [];
    if (!tabs.length) tabs = tabIds.slice();
    if (tabs.indexOf('today') < 0) tabs.unshift('today');
    tabIds.forEach((t) => { if (tabs.indexOf(t) < 0) tabs.push(t); });
    db.settings.tabbar = tabs;
    if (!db.meta.tabbarV5) {
      db.meta.tabbarV5 = 1;
      db.settings.lastTab = 'today';
    }
    if (!Array.isArray(db.settings.visibleViews) || !db.settings.visibleViews.length) {
      db.settings.visibleViews = DEFAULT_SETTINGS.visibleViews.slice();
    }
    db.events = (db.events || []).filter((e) => e && typeof e.start === 'number');
    db.events.forEach((e) => {
      if (!e.id) e.id = uid();
      if (!e.status) e.status = e.end ? 'done' : 'todo';
      if (!Array.isArray(e.tagIds)) e.tagIds = [];
      if (typeof e.note !== 'string') e.note = '';
      if (typeof e.planned !== 'boolean') e.planned = false;
    });
    if (!db.meta.seeded || !Array.isArray(db.categories) || !db.categories.length) {
      if (!Array.isArray(db.categories) || !db.categories.length) db.categories = defaultCategories();
      db.meta.seeded = true;
      db.meta.createdAt = db.meta.createdAt || Date.now();
    }
    db._dirty = db._dirty || [];
    db.todos = (db.todos || []).filter((t) => t && typeof t === 'object');
    db.todos.forEach((t, i) => {
      if (!t.id) t.id = uid();
      if (typeof t.title !== 'string') t.title = '';
      if (typeof t.desc !== 'string') t.desc = '';
      if (typeof t.planDay !== 'string' || !t.planDay) t.planDay = null;
      if (typeof t.due !== 'string' || !t.due) t.due = null;
      if (typeof t.dueTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t.dueTime)) t.dueTime = null;
      if (typeof t.parentId !== 'string' || !t.parentId) t.parentId = null;
      if (typeof t.groupId !== 'string' || !t.groupId) t.groupId = null;
      if (!t.status) t.status = 'open';
      if (typeof t.archived !== 'boolean') t.archived = false;
      if (typeof t.createdAt !== 'number') t.createdAt = Date.now();
      if (typeof t.updatedAt !== 'number') t.updatedAt = t.createdAt;
      if (typeof t.ord !== 'number') t.ord = i;
      t.photos = photosOf(t.photos);
    });
    // 只允许一层：父级自己不能再是别人的子级
    const byId = {};
    db.todos.forEach((t) => { byId[t.id] = t; });
    db.todos.forEach((t) => {
      if (t.parentId) {
        const p = byId[t.parentId];
        if (!p || p.id === t.id || p.parentId) t.parentId = null;
      }
    });
    // 运行日志只留新格式（lv + src），旧的操作流水没有 lv，直接丢掉；同时按两周裁一次
    db.logs = (Array.isArray(db.logs) ? db.logs : []).filter(
      (x) => x && (x.lv === 'info' || x.lv === 'warn' || x.lv === 'error'));
    pruneLogs(db);
    return db;
  }

  // ── 存储桥 ──
  function store() {
    if (root.PlanStore) return root.PlanStore;
    if (typeof require === 'function') { try { return require('./store.js'); } catch (e) { return null; } }
    return null;
  }
  function touchEv(db, ms) {
    const m = store() ? store().monthOf(ms) : monthKey(ms);
    if (db._dirty.indexOf(m) < 0) db._dirty.push(m);
  }
  function commit(db, shards) {
    const keys = (shards || []).slice();
    (db._dirty || []).forEach((m) => keys.push('ev:' + m));
    db._dirty = [];
    const s = store();
    if (s) s.save(db, keys);
  }

  // ── 设置 ──
  function getSetting(db, k) { return db.settings[k]; }
  function setSetting(db, k, v) { db.settings[k] = v; commit(db, ['settings']); }

  // ── 分类 ──
  function catById(db, id) { return (db.categories || []).find((c) => c.id === id) || null; }
  function catChildren(db, id) {
    return (db.categories || []).filter((c) => c.parentId === id && !c.archived)
      .sort((a, b) => (a.ord || 0) - (b.ord || 0));
  }
  function catRoots(db) {
    return (db.categories || []).filter((c) => !c.parentId && !c.archived)
      .sort((a, b) => (a.ord || 0) - (b.ord || 0));
  }
  function catName(db, id) { const c = catById(db, id); return c ? c.name : '无分类'; }
  function catColor(db, id) { const c = catById(db, id); return c ? c.color : '#B8BDC7'; }
  function catFamily(db, id) {
    if (!id) return [];
    return [id].concat(catChildren(db, id).map((c) => c.id));
  }
  function catFlat(db) {
    const out = [];
    catRoots(db).forEach((r) => {
      out.push(r);
      catChildren(db, r.id).forEach((c) => out.push(c));
    });
    return out;
  }
  function addCat(db, p) {
    const c = { id: uid(), name: p.name || '新分类', color: p.color || PALETTE[db.categories.length % PALETTE.length],
      parentId: p.parentId || null, ord: db.categories.length, archived: false };
    db.categories.push(c); commit(db, ['categories']); return c;
  }
  function updateCat(db, id, p) {
    const c = catById(db, id); if (!c) return null;
    Object.assign(c, p); commit(db, ['categories']); return c;
  }
  function removeCat(db, id) {
    const kids = catChildren(db, id);
    kids.forEach((k) => { k.parentId = null; });
    db.categories = db.categories.filter((c) => c.id !== id);
    db.events.forEach((e) => { if (e.catId === id) e.catId = null; });
    commit(db, ['categories']); return kids.length;
  }
  function moveCat(db, id, dir) {
    const c = catById(db, id); if (!c) return;
    const sibs = (db.categories || []).filter((x) => (x.parentId || null) === (c.parentId || null) && !x.archived)
      .sort((a, b) => (a.ord || 0) - (b.ord || 0));
    const i = sibs.indexOf(c), j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    const t = sibs[i]; sibs[i] = sibs[j]; sibs[j] = t;
    sibs.forEach((x, k) => { x.ord = k; });
    commit(db, ['categories']);
  }

  // ── 标签 ──
  function tagById(db, id) { return (db.tags || []).find((t) => t.id === id) || null; }
  function tagName(db, id) { const t = tagById(db, id); return t ? t.name : ''; }
  function addTag(db, p) {
    const t = { id: uid(), name: p.name || '新标签', color: p.color || PALETTE[(db.tags.length + 3) % PALETTE.length],
      ord: db.tags.length, archived: false };
    db.tags.push(t); commit(db, ['tags']); return t;
  }
  function updateTag(db, id, p) { const t = tagById(db, id); if (!t) return null; Object.assign(t, p); commit(db, ['tags']); return t; }
  function removeTag(db, id) {
    db.tags = db.tags.filter((t) => t.id !== id);
    db.events.forEach((e) => { e.tagIds = (e.tagIds || []).filter((x) => x !== id); });
    commit(db, ['tags']);
  }

  // ── 事件 ──
  function evById(db, id) { return (db.events || []).find((e) => e.id === id) || null; }
  function evEnd(e, nowMs) { return e.end || (e.status === 'running' ? (nowMs || Date.now()) : e.start); }
  function evDuration(e, nowMs) { return Math.max(0, evEnd(e, nowMs) - e.start); }

  /** 长按操作面板的摘要区：累计次数/累计时长/本周完成/最近 7 天强度/连续记录天数 */
  function dashStats(db, now) {
    const t0 = now || Date.now();
    const today0 = startOfDay(t0);
    const buckets = {};
    let totalCount = 0, totalMs = 0;
    (db.events || []).forEach((e) => {
      if (!e || typeof e.start !== 'number') return;
      const d = evDuration(e, t0);
      if (d <= 0) return;
      totalCount++;
      totalMs += d;
      const k = dayKey(e.start);
      buckets[k] = (buckets[k] || 0) + d;
    });
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const k = dayKey(today0 - i * DAY);
      days.push({ day: k, ms: buckets[k] || 0 });
    }
    const w0 = weekStart(t0);
    const doneThisWeek = (db.todos || []).filter(
      (x) => x && x.status === 'done' && (x.doneAt || 0) >= w0 && (x.doneAt || 0) < t0 + DAY).length;
    let streak = 0;
    for (let i = 0; i < 365; i++) {
      const k = dayKey(today0 - i * DAY);
      if (buckets[k] > 0) streak++;
      else if (i > 0) break;   // 今天还没记录不算断，昨天断才算
    }
    const weekMs = days.reduce((s, x) => s + x.ms, 0);
    const maxMs = days.reduce((s, x) => Math.max(s, x.ms), 0);
    return {
      totalCount: totalCount, totalMs: totalMs, weekMs: weekMs, maxMs: maxMs,
      doneThisWeek: doneThisWeek, streak: streak, days: days,
    };
  }
  /** 当天可见的事件：跨零点的记录会按自然日切成片段，返回的是副本（start/end 已裁剪） */
  function eventsOfDay(db, day, nowMs) {
    const from = typeof day === 'string' ? parseDay(day) : startOfDay(day);
    const to = from + DAY;
    const out = [];
    (db.events || []).forEach((e) => {
      if (!e || typeof e.start !== 'number') return;
      const en = evEnd(e, nowMs);
      if (en <= from || e.start >= to) {
        return;
      }
      const s = Math.max(e.start, from), t = Math.min(en, to);
      if (t > s) {
        out.push(Object.assign({}, e, {
          start: s, end: t,
          _clipHead: e.start < from, _clipTail: en > to,
          _realStart: e.start, _realEnd: en,
        }));
      } else if (en === e.start && e.start >= from && e.start < to) {
        // 还没开始、也没有时长的事件：原样留在它开始的那天
        out.push(Object.assign({}, e));
      }
    });
    return out.sort((a, b) => a.start - b.start);
  }
  function eventsInRange(db, from, to, nowMs) {
    return (db.events || []).filter((e) => {
      const s = e.start, en = evEnd(e, nowMs);
      return en > from && s < to;
    }).sort((a, b) => a.start - b.start);
  }
  function clip(e, from, to, nowMs) {
    const s = Math.max(e.start, from), en = Math.min(evEnd(e, nowMs), to);
    return en > s ? { ev: e, start: s, end: en, ms: en - s } : null;
  }
  function gapsOfRange(db, from, to, nowMs) {
    const now = nowMs || Date.now();
    const limit = Math.min(to, now);
    const out = [];
    if (limit <= from) return out;
    const evs = eventsInRange(db, from, limit, now).map((e) => clip(e, from, limit, now)).filter(Boolean);
    let cur = from;
    evs.forEach((c) => {
      if (c.start > cur) out.push({ start: cur, end: c.start, ms: c.start - cur });
      cur = Math.max(cur, c.end);
    });
    if (cur < limit) out.push({ start: cur, end: limit, ms: limit - cur });
    return out;
  }
  function runningEvent(db) { return (db.events || []).find((e) => e.status === 'running') || null; }
  function lastEndBefore(db, ms) {
    let best = 0;
    (db.events || []).forEach((e) => { if (e.start < ms) best = Math.max(best, evEnd(e, ms)); });
    return best || 0;
  }
  function addEvent(db, p) {
    const ev = {
      id: uid(), start: p.start, end: p.end || null, catId: p.catId || null,
      tagIds: (p.tagIds || []).slice(), note: p.note || '', status: p.end ? 'done' : 'todo',
      planned: !!p.planned, createdAt: Date.now(), updatedAt: Date.now(),
    };
    db.events.push(ev); touchEv(db, ev.start); commit(db, []); return ev;
  }
  function startEvent(db, id) {
    const e = evById(db, id); if (!e) return null;
    const old = e.start;
    e.start = Date.now(); e.end = null; e.status = 'running'; e.updatedAt = Date.now();
    touchEv(db, old); touchEv(db, e.start); commit(db, []); return e;
  }
  function finishEvent(db, id, nowMs) {
    const e = evById(db, id); if (!e) return null;
    const now = nowMs || Date.now();
    const min = (db.settings.filterMinSeconds || 0) * 1000;
    if (now - e.start <= min) {
      db.events = db.events.filter((x) => x.id !== id);
      touchEv(db, e.start); commit(db, []); return null;
    }
    e.end = now; e.status = 'done'; e.updatedAt = now;
    touchEv(db, e.start); commit(db, []);
    const next = addEvent(db, { start: now, catId: e.catId, tagIds: e.tagIds, note: '' });
    if (db.settings.gapless) startEvent(db, next.id);
    return e;
  }
  function updateEvent(db, id, p) {
    const e = evById(db, id); if (!e) return null;
    const old = e.start;
    Object.assign(e, p);
    if (e.end) e.status = 'done'; else if (e.status === 'done') e.status = 'todo';
    e.updatedAt = Date.now();
    touchEv(db, old); touchEv(db, e.start); commit(db, []); return e;
  }
  function removeEvent(db, id) {
    const e = evById(db, id); if (!e) return;
    pushTrash(db, 'event', [e]);
    db.events = db.events.filter((x) => x.id !== id);
    touchEv(db, e.start); commit(db, []);
  }
  function removeEventsOfDay(db, day) {
    const from = typeof day === 'string' ? parseDay(day) : startOfDay(day);
    const gone = db.events.filter((e) => e.start >= from && e.start < from + DAY);
    pushTrash(db, 'event', gone);
    db.events = db.events.filter((e) => !(e.start >= from && e.start < from + DAY));
    gone.forEach((e) => touchEv(db, e.start)); commit(db, []); return gone.length;
  }

  // ── 回收站与操作日志 ──
  const TRASH_KEEP = 30 * DAY;
  function stripPhotos(it) {
    if (!it || typeof it !== 'object') return it;
    const o = Object.assign({}, it);
    delete o.photos;
    return o;
  }
  function pruneTrash(db, now) {
    const t = now || Date.now();
    const before = (db.trash || []).length;
    db.trash = (db.trash || []).filter((x) => x && typeof x.at === 'number' && t - x.at < TRASH_KEEP);
    return before - db.trash.length;
  }
  function pushTrash(db, kind, items, at) {
    const t = at || Date.now();
    if (!Array.isArray(db.trash)) db.trash = [];
    (items || []).forEach((it) => {
      if (!it || !it.id) return;
      db.trash.push({ id: uid(), kind: kind, at: t, ref: it.id, data: stripPhotos(it) });
    });
    pruneTrash(db, t);
    commit(db, ['trash']);
  }
  function trashList(db) {
    pruneTrash(db, Date.now());
    return (db.trash || []).slice().sort((a, b) => b.at - a.at);
  }
  function trashFind(db, id) { return (db.trash || []).find((x) => x.id === id) || null; }
  function restoreTrash(db, id) {
    const it = trashFind(db, id);
    if (!it) return null;
    db.trash = (db.trash || []).filter((x) => x.id !== id);
    if (it.kind === 'todo') {
      const t = Object.assign({}, it.data);
      if (db.todos.some((x) => x.id === t.id)) t.id = uid();
      if (t.parentId && !todoById(db, t.parentId)) t.parentId = null;
      db.todos.push(t);
      if (t.parentId) syncTodoParent(db, t.parentId);
      commit(db, ['trash', 'todos']); return t;
    }
    if (it.kind === 'event') {
      const e = Object.assign({}, it.data);
      if (db.events.some((x) => x.id === e.id)) e.id = uid();
      db.events.push(e);
      touchEv(db, e.start);
      commit(db, ['trash']); return e;
    }
    commit(db, ['trash']);
    return it.data || null;
  }
  function dropTrash(db, id) {
    db.trash = (db.trash || []).filter((x) => x.id !== id);
    commit(db, ['trash']);
  }
  function clearTrash(db) { db.trash = []; commit(db, ['trash']); }
  // ── 运行日志（诊断用：启动过程、耗时、异常、存储读写失败）──
  // 和回收站分工：回收站管「删了什么」，这里管「App 是怎么跑起来的、哪里出错」。
  const LOG_KEEP_DAYS = 14;       // 只留最近两周
  const LOG_KEEP_MS = LOG_KEEP_DAYS * DAY;
  const LOG_LIMIT = 800;          // 两周内的硬上限，防止异常刷爆
  const LOG_MAX_ERROR = 12;   // 同一个会话里最多留 12 条异常，防止写盘失败时自我循环
  let logSession = '';
  let logErrCount = 0;

  function resetDiag() { logSession = ''; logErrCount = 0; }

  function pruneLogs(db, now) {
    const t = now || Date.now();
    const before = (db.logs || []).length;
    db.logs = (db.logs || []).filter((x) => x && typeof x.at === 'number' && t - x.at < LOG_KEEP_MS);
    if (db.logs.length > LOG_LIMIT) db.logs = db.logs.slice(db.logs.length - LOG_LIMIT);
    return before - db.logs.length;
  }

  function sessionId() {
    if (!logSession) logSession = uid().replace(/[^a-z0-9]/gi, '').slice(-6);
    return logSession;
  }

  function trimExtra(extra) {
    const out = {};
    let n = 0;
    Object.keys(extra).forEach((k) => {
      if (n >= 6) return;
      const v = extra[k];
      if (v == null) return;
      out[String(k).slice(0, 16)] = typeof v === 'number' ? v : String(v).slice(0, 60);
      n++;
    });
    return out;
  }

  function diagMany(db, items) {
    if (!db || !items || !items.length) return 0;
    if (!Array.isArray(db.logs)) db.logs = [];
    const now = Date.now();
    let added = 0;
    items.forEach((it) => {
      if (!it) return;
      const lv = (it.lv === 'warn' || it.lv === 'error') ? it.lv : 'info';
      const text = String(it.text == null ? '' : it.text).slice(0, 240);
      if (!text) return;
      if (lv === 'error') {
        if (logErrCount >= LOG_MAX_ERROR) return;
        logErrCount++;
      }
      const rec = {
        id: uid(), at: Math.round(it.at || now), lv: lv,
        src: String(it.src || 'app').slice(0, 12), text: text, tag: sessionId(),
      };
      if (it.extra && typeof it.extra === 'object') rec.extra = trimExtra(it.extra);
      db.logs.push(rec);
      added++;
    });
    if (!added) return 0;
    pruneLogs(db, now);
    // 日志本身写不进去不应该阻断调用方（尤其是启动流程）
    try { commit(db, ['logs']); } catch (e) { }
    return added;
  }

  function diag(db, lv, src, text, extra) {
    return diagMany(db, [{ lv: lv, src: src, text: text, extra: extra }]);
  }

  /** 诊断日志按时间正序返回（旧 → 新），页面自己决定怎么分组倒序 */
  function diagList(db) { return (db.logs || []).slice().sort((a, b) => a.at - b.at); }
  function diagClear(db) { db.logs = []; commit(db, ['logs']); }

  // ── 日志 ──
  function getJournal(db, day, kind) {
    return (db.journals || []).find((j) => j.day === day && j.kind === kind) || null;
  }
  function saveJournal(db, day, kind, p) {
    let j = getJournal(db, day, kind);
    if (!j) { j = { id: uid(), day: day, kind: kind, title: '', body: '', updatedAt: Date.now() }; db.journals.push(j); }
    j.title = p.title || ''; j.body = p.body || ''; j.updatedAt = Date.now();
    commit(db, ['journals']); return j;
  }
  function journalList(db) {
    return (db.journals || []).filter((j) => (j.title || '').trim() || (j.body || '').trim())
      .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }

  // ── 待办 ──
  function todoGroupsAll(db) {
    const custom = (db.todoGroups || []).slice().sort((a, b) => (a.ord || 0) - (b.ord || 0));
    return [{ id: 'none', name: '未分组', builtin: true }].concat(custom,
      [{ id: 'done', name: '已完成', builtin: true }, { id: 'abandon', name: '已放弃', builtin: true }]);
  }
  function addTodoGroup(db, name) {
    const g = { id: uid(), name: name || '新分组', ord: (db.todoGroups || []).length, collapsed: false };
    db.todoGroups.push(g); commit(db, ['todoGroups']); return g;
  }
  function updateTodoGroup(db, id, p) { const g = (db.todoGroups || []).find((x) => x.id === id); if (!g) return; Object.assign(g, p); commit(db, ['todoGroups']); }
  function removeTodoGroup(db, id) {
    db.todoGroups = (db.todoGroups || []).filter((g) => g.id !== id);
    db.todos.forEach((t) => { if (t.groupId === id) t.groupId = null; });
    commit(db, ['todoGroups', 'todos']);
  }
  function todoById(db, id) { return (db.todos || []).find((t) => t.id === id) || null; }
  function todoChildren(db, id) {
    return (db.todos || []).filter((t) => t.parentId === id && !t.archived)
      .sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.createdAt - b.createdAt);
  }
  function todoProgress(db, t) {
    const kids = todoChildren(db, t.id);
    const done = kids.filter((x) => x.status === 'done').length;
    return { done: done, total: kids.length, pct: kids.length ? done / kids.length : 0 };
  }
  function isTodoParent(db, t) { return todoChildren(db, t.id).length > 0; }
  function syncTodoParent(db, parentId) {
    const p = todoById(db, parentId);
    if (!p) return;
    const kids = todoChildren(db, parentId);
    if (!kids.length) {
      if (p.status === 'done') { p.status = 'open'; p.doneAt = 0; }
      return;
    }
    const done = kids.filter((x) => x.status === 'done').length;
    p.status = done === kids.length ? 'done' : 'open';
    p.doneAt = p.status === 'done' ? (p.doneAt || Date.now()) : 0;
    p.updatedAt = Date.now();
  }
  function todosOfGroup(db, gid) {
    const list = (db.todos || []).filter((t) => !t.parentId);
    if (gid === 'done') return list.filter((t) => t.status === 'done' && !t.archived);
    if (gid === 'abandon') return list.filter((t) => t.status === 'abandoned' && !t.archived);
    return list.filter((t) => t.status === 'open' && !t.archived && (gid === 'none' ? !t.groupId : t.groupId === gid));
  }
  /** 待办图片：只留 data 图，最多 4 张 */
  function photosOf(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((p) => p && typeof p.data === 'string' && p.data.length > 8)
      .slice(0, 4)
      .map((p) => ({ data: p.data, w: p.w || 0, h: p.h || 0 }));
  }

  function addTodo(db, p) {
    let parentId = p.parentId || null;
    let groupId = p.groupId || null;
    if (parentId) {
      const parent = todoById(db, parentId);
      if (!parent || parent.parentId) return null;
      if (groupId == null) groupId = parent.groupId || null;
    }
    const t = { id: uid(), title: p.title || '', desc: p.desc || '', due: p.due || null, dueTime: p.dueTime || null,
      planDay: p.planDay || null, priority: p.priority || 0, groupId: groupId, parentId: parentId, status: 'open',
      photos: photosOf(p.photos), createdAt: Date.now(), updatedAt: Date.now(), doneAt: 0,
      ord: (db.todos || []).length, archived: false };
    db.todos.push(t);
    if (parentId) syncTodoParent(db, parentId);
    commit(db, ['todos']); return t;
  }
  function updateTodo(db, id, p) {
    const t = (db.todos || []).find((x) => x.id === id); if (!t) return null;
    if (p.parentId !== undefined && p.parentId) {
      const parent = todoById(db, p.parentId);
      if (!parent || parent.parentId || p.parentId === t.id) return null;
    }
    if (p && p.photos !== undefined) p = Object.assign({}, p, { photos: photosOf(p.photos) });
    Object.assign(t, p); t.updatedAt = Date.now(); commit(db, ['todos']); return t;
  }
  function toggleTodo(db, id) {
    const t = (db.todos || []).find((x) => x.id === id); if (!t) return null;
    if (todoChildren(db, id).length) return t; // 父级只汇总，不能直接完成
    t.status = t.status === 'done' ? 'open' : 'done';
    t.doneAt = t.status === 'done' ? Date.now() : 0;
    t.updatedAt = Date.now();
    if (t.parentId) syncTodoParent(db, t.parentId);
    commit(db, ['todos']); return t;
  }
  function abandonTodo(db, id) {
    const t = (db.todos || []).find((x) => x.id === id); if (!t) return null;
    if (todoChildren(db, id).length) return t;
    t.status = t.status === 'abandoned' ? 'open' : 'abandoned';
    t.updatedAt = Date.now();
    if (t.parentId) syncTodoParent(db, t.parentId);
    commit(db, ['todos']); return t;
  }
  function removeTodo(db, id) {
    const t = (db.todos || []).find((x) => x.id === id); if (!t) return 0;
    const kids = (db.todos || []).filter((x) => x.parentId === id);
    pushTrash(db, 'todo', [t].concat(kids));
    db.todos = (db.todos || []).filter((x) => x.id !== id && x.parentId !== id);
    if (t.parentId) syncTodoParent(db, t.parentId);
    commit(db, ['todos']); return 1 + kids.length;
  }
  function moveTodo(db, id, dir, scope) {
    const t = todoById(db, id); if (!t) return false;
    let sibs;
    if (scope === 'today') sibs = (db.todos || []).filter((x) => !x.parentId && x.planDay === t.planDay && !x.archived && x.status !== 'done' && x.status !== 'abandoned');
    else sibs = (db.todos || []).filter((x) => (x.parentId || null) === (t.parentId || null)
      && (t.parentId ? true : x.groupId === t.groupId) && !x.archived);
    sibs.sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.createdAt - b.createdAt);
    const i = sibs.indexOf(t), j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return false;
    const swap = sibs[i]; sibs[i] = sibs[j]; sibs[j] = swap;
    sibs.forEach((x, k) => { x.ord = k; x.updatedAt = Date.now(); });
    commit(db, ['todos']); return true;
  }
  function sortTodos(list, by) {
    const arr = list.slice();
    if (by === 'due') arr.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt - b.createdAt);
    else if (by === 'priority') arr.sort((a, b) => b.priority - a.priority || (a.due || '9999').localeCompare(b.due || '9999'));
    else if (by === 'manual') arr.sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.createdAt - b.createdAt);
    else arr.sort((a, b) => a.createdAt - b.createdAt);
    return arr;
  }
  function quadrantOf(t) {
    const important = (t.priority || 0) >= 2;
    const today = dayKey(Date.now());
    const urgent = !!t.due && t.due <= today;
    if (important && urgent) return 1;
    if (important) return 2;
    if (urgent) return 3;
    return 4;
  }

  // ── 计划 ──
  function addPlan(db, p) {
    const pl = { id: uid(), title: p.title || '', type: p.type || 'count', target: p.target || 1,
      color: p.color || '#2F7BF6', catId: p.catId || null, createdAt: Date.now(), records: [] };
    db.plans.push(pl); commit(db, ['plans']); return pl;
  }
  function updatePlan(db, id, p) { const pl = (db.plans || []).find((x) => x.id === id); if (!pl) return null; Object.assign(pl, p); commit(db, ['plans']); return pl; }
  function removePlan(db, id) { db.plans = (db.plans || []).filter((p) => p.id !== id); commit(db, ['plans']); }
  function checkInPlan(db, id, value, day) {
    const pl = (db.plans || []).find((x) => x.id === id); if (!pl) return null;
    const d = day || dayKey(Date.now());
    let r = pl.records.find((x) => x.day === d);
    if (!r) { r = { day: d, value: 0 }; pl.records.push(r); }
    r.value += (value == null ? 1 : value);
    commit(db, ['plans']); return r;
  }
  function planToday(db, day) {
    const d = day || dayKey(Date.now());
    return (db.plans || []).map((pl) => {
      const r = pl.records.find((x) => x.day === d);
      return { plan: pl, value: r ? r.value : 0 };
    });
  }

  // ── 行为链 ──
  function addChain(db, p) {
    const c = { id: uid(), name: p.name || '新行为链', steps: p.steps || [], ord: (db.chains || []).length };
    db.chains.push(c); commit(db, ['chains']); return c;
  }
  function updateChain(db, id, p) { const c = (db.chains || []).find((x) => x.id === id); if (!c) return null; Object.assign(c, p); commit(db, ['chains']); return c; }
  function removeChain(db, id) { db.chains = (db.chains || []).filter((c) => c.id !== id); commit(db, ['chains']); }
  function startChain(db, id, stepIndex) {
    const c = (db.chains || []).find((x) => x.id === id); if (!c || !c.steps.length) return null;
    const i = stepIndex || 0;
    const st = c.steps[i]; if (!st) return null;
    const ev = addEvent(db, { start: Date.now(), catId: st.catId || null, note: st.note || c.name });
    return { chain: c, index: i, event: ev };
  }

  // ── 分析卡片 ──
  function addAnalysis(db, p) {
    const a = { id: uid(), name: p.name || '新分析', catId: p.catId || null, dayStart: p.dayStart || '00:00',
      metric: p.metric || 'duration', color: p.color || '#2F7BF6' };
    db.analyses.push(a); commit(db, ['analyses']); return a;
  }
  function updateAnalysis(db, id, p) { const a = (db.analyses || []).find((x) => x.id === id); if (!a) return null; Object.assign(a, p); commit(db, ['analyses']); return a; }
  function removeAnalysis(db, id) { db.analyses = (db.analyses || []).filter((a) => a.id !== id); commit(db, ['analyses']); }
  function dayStartOffset(dayStart) {
    const p = String(dayStart || '00:00').split(':');
    return (parseInt(p[0], 10) || 0) * 3600000 + (parseInt(p[1], 10) || 0) * 60000;
  }
  function logicalDay(ms, dayStart) { return dayKey(ms - dayStartOffset(dayStart)); }
  function analysisSeries(db, card, anchorDay) {
    const off = dayStartOffset(card.dayStart);
    const anchor = typeof anchorDay === 'string' ? parseDay(anchorDay) : startOfDay(anchorDay);
    const fam = card.catId ? catFamily(db, card.catId) : null;
    const evs = (db.events || []).filter((e) => (!fam || fam.indexOf(e.catId) >= 0));
    const bucket = {};
    evs.forEach((e) => {
      const k = logicalDay(e.start, card.dayStart);
      const b = bucket[k] || (bucket[k] = { ms: 0, count: 0 });
      b.ms += evDuration(e); b.count += 1;
    });
    if (card.metric === 'count') {
      const m0 = monthStart(anchor), m1 = monthEnd(anchor);
      const days = [];
      for (let d = m0; d < m1; d = addDays(d, 1)) {
        const k = dayKey(d - off);
        days.push({ day: dayKey(d), value: bucket[k] ? bucket[k].count : 0 });
      }
      const total = days.reduce((s, x) => s + x.value, 0);
      const span = Math.max(1, Math.round((Math.min(m1, Date.now()) - m0) / DAY));
      return { kind: 'month', days: days, total: total, avg: total / span, label: new Date(m0).getFullYear() + '年' + (new Date(m0).getMonth() + 1) + '月' };
    }
    const w0 = weekStart(anchor) - off;
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = w0 + i * DAY;
      const k = dayKey(d);
      days.push({ day: k, label: WEEK_CN[new Date(d).getDay()].replace('周', ''), value: bucket[k] ? bucket[k].ms : 0 });
    }
    const total = days.reduce((s, x) => s + x.value, 0);
    const d0 = new Date(w0);
    const weekNo = Math.ceil((((d0 - new Date(d0.getFullYear(), 0, 1)) / DAY) + 1) / 7);
    return { kind: 'week', days: days, total: total, avg: total / 7, label: d0.getFullYear() + '年第' + weekNo + '周' };
  }

  // ── 统计 ──
  function statsRange(db, from, to, nowMs) {
    const now = nowMs || Date.now();
    const evs = eventsInRange(db, from, to, now).map((e) => clip(e, from, to, now)).filter(Boolean);
    const byCat = {};
    let recorded = 0;
    evs.forEach((c) => {
      recorded += c.ms;
      const key = c.ev.catId || '__none__';
      const b = byCat[key] || (byCat[key] = { catId: c.ev.catId || null, ms: 0, count: 0 });
      b.ms += c.ms; b.count += 1;
    });
    const roots = catRoots(db);
    const items = [];
    const seen = {};
    roots.forEach((r) => {
      const fam = catFamily(db, r.id);
      let ms = 0, count = 0;
      const subs = [];
      fam.forEach((id) => {
        const b = byCat[id]; if (!b) return;
        ms += b.ms; count += b.count; seen[id] = true;
        if (id !== r.id) subs.push({ catId: id, name: catName(db, id), color: catColor(db, id), ms: b.ms, count: b.count });
      });
      if (ms > 0) items.push({ catId: r.id, name: r.name, color: r.color, ms: ms, count: count, subs: subs });
    });
    Object.keys(byCat).forEach((k) => {
      if (seen[k]) return;
      const b = byCat[k];
      items.push({ catId: b.catId, name: b.catId ? catName(db, b.catId) : '无分类', color: b.catId ? catColor(db, b.catId) : '#B8BDC7', ms: b.ms, count: b.count, subs: [] });
    });
    items.sort((a, b) => b.ms - a.ms);
    items.forEach((it) => { it.pct = recorded ? it.ms / recorded : 0; });
    const gaps = gapsOfRange(db, from, to, now);
    const unrecorded = gaps.reduce((s, g) => s + g.ms, 0);
    const remaining = Math.max(0, to - Math.max(from, now));
    const byTag = {};
    evs.forEach((c) => {
      (c.ev.tagIds || []).forEach((tid) => {
        const b = byTag[tid] || (byTag[tid] = { tagId: tid, name: tagName(db, tid), color: (tagById(db, tid) || {}).color || '#2F7BF6', ms: 0, count: 0 });
        b.ms += c.ms; b.count += 1;
      });
    });
    const tags = Object.keys(byTag).map((k) => byTag[k]).sort((a, b) => b.ms - a.ms);
    tags.forEach((t) => { t.pct = recorded ? t.ms / recorded : 0; });
    return { from: from, to: to, total: to - from, recorded: recorded, unrecorded: unrecorded,
      remaining: remaining, items: items, tags: tags, gaps: gaps, events: evs };
  }
  function clockStats(db, from, to, half, nowMs) {
    const now = nowMs || Date.now();
    const h0 = half ? 12 : 0;
    const buckets = [];
    for (let i = 0; i < 12; i++) buckets.push({ hour: h0 + i, segs: {}, ms: 0, unrecorded: 0 });
    eventsInRange(db, from, to, now).forEach((e) => {
      const c = clip(e, from, to, now); if (!c) return;
      const color = catColor(db, e.catId);
      let t = c.start;
      while (t < c.end) {
        const d = new Date(t);
        const hourStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()).getTime();
        const segEnd = Math.min(c.end, hourStart + 3600000);
        const h = d.getHours();
        if (h >= h0 && h < h0 + 12) {
          const b = buckets[h - h0];
          b.segs[color] = (b.segs[color] || 0) + (segEnd - t);
          b.ms += segEnd - t;
        }
        t = segEnd;
      }
    });
    gapsOfRange(db, from, to, now).forEach((g) => {
      let t = g.start;
      while (t < g.end) {
        const d = new Date(t);
        const hourStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()).getTime();
        const segEnd = Math.min(g.end, hourStart + 3600000);
        const h = d.getHours();
        if (h >= h0 && h < h0 + 12) buckets[h - h0].unrecorded += segEnd - t;
        t = segEnd;
      }
    });
    buckets.forEach((b) => { b.list = Object.keys(b.segs).map((color) => ({ color: color, ms: b.segs[color] })); });
    return buckets;
  }
  function yesterdayUnrecorded(db, day, nowMs) {
    const now = nowMs || Date.now();
    const from = (typeof day === 'string' ? parseDay(day) : startOfDay(day)) - DAY;
    const tod = now - startOfDay(now);
    const to = from + Math.min(tod, DAY);
    return gapsOfRange(db, from, to, now).reduce((s, g) => s + g.ms, 0);
  }
  function rangeOf(db, kind, anchorDay) {
    const ms = typeof anchorDay === 'string' ? parseDay(anchorDay) : startOfDay(anchorDay);
    if (kind === 'week') return [weekStart(ms), weekStart(ms) + 7 * DAY];
    if (kind === 'month') return [monthStart(ms), monthEnd(ms)];
    if (kind === 'year') return [yearStart(ms), yearEnd(ms)];
    return [ms, ms + DAY];
  }

  // ── 文本导出与粘贴 ──
  function dayToText(db, day) {
    const evs = eventsOfDay(db, day);
    return evs.map((e) => {
      const cat = e.catId ? catName(db, e.catId) : '无分类';
      const tags = (e.tagIds || []).map((t) => '#' + tagName(db, t)).join(' ');
      return fmtClock(e.start) + '-' + (e.end ? fmtClock(e.end) : '') + ' ' + cat + (tags ? ' ' + tags : '') + (e.note ? ' ' + e.note : '');
    }).join('\n');
  }
  function parseDayText(db, text, day) {
    const base = typeof day === 'string' ? parseDay(day) : startOfDay(day);
    const out = [];
    String(text || '').split(/\r?\n/).forEach((line) => {
      const m = line.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})?\s*(.*)$/);
      if (!m) return;
      const s = base + (+m[1]) * 3600000 + (+m[2]) * 60000;
      let e = m[3] ? base + (+m[3]) * 3600000 + (+m[4]) * 60000 : null;
      if (e != null && e <= s) e += DAY;
      const rest = (m[5] || '').trim();
      const parts = rest.split(/\s+/);
      const catName0 = parts.shift() || '';
      const cat = (db.categories || []).find((c) => c.name === catName0);
      const note = parts.join(' ');
      out.push({ start: s, end: e, catId: cat ? cat.id : null, note: note, tagIds: [] });
    });
    return out;
  }

  // ── 备注历史 ──
  function pushNote(db, note) {
    const n = (note || '').trim(); if (!n) return;
    db.noteHistory = [n].concat((db.noteHistory || []).filter((x) => x !== n)).slice(0, 30);
    commit(db, ['noteHistory']);
  }

  // ── 导入导出 ──
  function exportJSON(db) { const s = store(); return s ? s.exportText(db) : JSON.stringify(db); }
  function importJSON(text) {
    const s = store();
    const db = s ? s.importText(text) : JSON.parse(text);
    return normalize(db);
  }

  return {
    DAY: DAY, PALETTE: PALETTE, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    pad: pad, uid: uid,
    startOfDay: startOfDay, dayKey: dayKey, parseDay: parseDay, addDays: addDays,
    weekStart: weekStart, monthKey: monthKey, monthStart: monthStart, monthEnd: monthEnd,
    yearStart: yearStart, yearEnd: yearEnd, isSameDay: isSameDay,
    fmtClock: fmtClock, fmtClockSec: fmtClockSec, fmtWeekday: fmtWeekday,
    fmtDateTitle: fmtDateTitle, fmtFullDate: fmtFullDate,
    fmtDuration: fmtDuration, fmtShort: fmtShort,
    createDb: createDb, normalize: normalize, defaultCategories: defaultCategories,
    commit: commit, getSetting: getSetting, setSetting: setSetting,
    catById: catById, catChildren: catChildren, catRoots: catRoots, catName: catName,
    catColor: catColor, catFamily: catFamily, catFlat: catFlat,
    addCat: addCat, updateCat: updateCat, removeCat: removeCat, moveCat: moveCat,
    tagById: tagById, tagName: tagName, addTag: addTag, updateTag: updateTag, removeTag: removeTag,
    evById: evById, evEnd: evEnd, evDuration: evDuration, dashStats: dashStats,
    eventsOfDay: eventsOfDay, eventsInRange: eventsInRange, clip: clip,
    gapsOfRange: gapsOfRange, runningEvent: runningEvent, lastEndBefore: lastEndBefore,
    addEvent: addEvent, startEvent: startEvent, finishEvent: finishEvent,
    updateEvent: updateEvent, removeEvent: removeEvent, removeEventsOfDay: removeEventsOfDay,
    getJournal: getJournal, saveJournal: saveJournal, journalList: journalList,
    todoGroupsAll: todoGroupsAll, addTodoGroup: addTodoGroup, updateTodoGroup: updateTodoGroup,
    removeTodoGroup: removeTodoGroup, todosOfGroup: todosOfGroup,
    todoById: todoById, todoChildren: todoChildren, todoProgress: todoProgress,
    isTodoParent: isTodoParent, syncTodoParent: syncTodoParent,
    addTodo: addTodo, updateTodo: updateTodo, toggleTodo: toggleTodo, abandonTodo: abandonTodo,
    removeTodo: removeTodo, moveTodo: moveTodo, sortTodos: sortTodos, quadrantOf: quadrantOf,
    addPlan: addPlan, updatePlan: updatePlan, removePlan: removePlan,
    checkInPlan: checkInPlan, planToday: planToday,
    addChain: addChain, updateChain: updateChain, removeChain: removeChain, startChain: startChain,
    addAnalysis: addAnalysis, updateAnalysis: updateAnalysis, removeAnalysis: removeAnalysis,
    analysisSeries: analysisSeries, logicalDay: logicalDay, dayStartOffset: dayStartOffset,
    statsRange: statsRange, clockStats: clockStats, yesterdayUnrecorded: yesterdayUnrecorded,
    rangeOf: rangeOf, dayToText: dayToText, parseDayText: parseDayText,
    pushNote: pushNote, exportJSON: exportJSON, importJSON: importJSON,
    TRASH_KEEP: TRASH_KEEP, pruneTrash: pruneTrash, pushTrash: pushTrash,
    trashList: trashList, trashFind: trashFind, restoreTrash: restoreTrash,
    dropTrash: dropTrash, clearTrash: clearTrash,
    LOG_LIMIT: LOG_LIMIT, LOG_KEEP_DAYS: LOG_KEEP_DAYS, pruneLogs: pruneLogs,
    diag: diag, diagMany: diagMany, diagList: diagList, diagClear: diagClear,
    resetDiag: resetDiag,
  };
});
