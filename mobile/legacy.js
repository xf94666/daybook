/*! 时间日志复刻版 · 2.0.x 旧数据迁移
 *  读取旧版 planbook.v2.* 分片，转换成当前 tj.v1.* 的领域结构。
 *  只读旧键，不删除；是否写入新库由 store.js / core.js 决定。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanLegacy = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREFIX = 'planbook.v2.';
  const LOG_PREFIX = PREFIX + 'log.';
  const SHARDS = ['meta', 'settings', 'plans', 'groups', 'progress', 'notes', 'daily'];

  function storageOf(s) {
    if (s) return s;
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  function readJSON(s, key, fallback) {
    if (!s) return fallback;
    try {
      const raw = s.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function asArray(v) { return Array.isArray(v) ? v : []; }
  function text(v, max) { return String(v == null ? '' : v).slice(0, max || 4000); }
  function toMs(v, fallback) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (v == null || v === '') return fallback || 0;
    const t = Date.parse(String(v));
    return isNaN(t) ? (fallback || 0) : t;
  }
  function dayKey(ms) {
    const d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dayOf(v, fallbackMs) {
    const s = String(v == null ? '' : v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const ms = toMs(s, fallbackMs);
    return ms ? dayKey(ms) : null;
  }
  function splitDue(v) {
    const s = String(v == null ? '' : v).trim();
    let m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (m) return { due: m[1], dueTime: m[2] ? m[2] + ':' + m[3] : null };
    m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (m) return { due: m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0'), dueTime: null };
    return { due: null, dueTime: null };
  }
  function oldId(v, i) {
    const s = String(v == null ? '' : v).trim();
    return s || ('x' + i);
  }

  function hasData(storage) {
    const s = storageOf(storage);
    if (!s) return false;
    if (readJSON(s, PREFIX + 'meta', null) != null) return true;
    for (let i = 0; i < SHARDS.length; i++) {
      if (s.getItem(PREFIX + SHARDS[i]) != null) return true;
    }
    try {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.indexOf(LOG_PREFIX) === 0) return true;
      }
    } catch (e) { }
    return false;
  }

  function read(storage) {
    const s = storageOf(storage);
    const out = {
      v: 2,
      meta: readJSON(s, PREFIX + 'meta', {}),
      settings: readJSON(s, PREFIX + 'settings', {}),
      plans: readJSON(s, PREFIX + 'plans', []),
      groups: readJSON(s, PREFIX + 'groups', []),
      progress: readJSON(s, PREFIX + 'progress', []),
      notes: readJSON(s, PREFIX + 'notes', []),
      daily: readJSON(s, PREFIX + 'daily', []),
      timelogs: [],
    };
    if (!s) return out;
    const months = [];
    try {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.indexOf(LOG_PREFIX) === 0) months.push(k.slice(LOG_PREFIX.length));
      }
    } catch (e) { }
    months.sort();
    months.forEach((m) => {
      const arr = readJSON(s, LOG_PREFIX + m, []);
      if (Array.isArray(arr)) out.timelogs = out.timelogs.concat(arr);
    });
    return out;
  }

  /**
   * 旧版五形态 → 当前待办/待办分组/事件/日志。
   * - project 变成待办分组
   * - project 的直属子项归入该分组
   * - day / due / long / inbox 分别落到 planDay / due / 长期备注 / 无日期
   * - timelogs 变成已完成事件，旧分类为空
   * - daily / notes / progress 变成可检索的日志
   */
  function migrate(raw, nowMs) {
    const now = nowMs || Date.now();
    const rawObj = raw || {};
    const db = {
      v: 1,
      meta: {
        v: 1,
        createdAt: toMs(rawObj.meta && rawObj.meta.createdAt, now) || now,
        firstRunDone: true,
        seeded: false,
        lastBackupAt: 0,
        legacySource: PREFIX,
        legacyMigratedAt: now,
        legacyCounts: {},
      },
      settings: {},
      categories: [], tags: [], journals: [], todos: [], todoGroups: [],
      plans: [], chains: [], analyses: [], noteHistory: [], events: [],
    };

    const plans = asArray(rawObj.plans);
    const planById = new Map();
    plans.forEach((p, i) => {
      if (p && typeof p === 'object') planById.set(String(p.id == null ? 'x' + i : p.id), p);
    });

    const projectGroup = new Map();
    plans.forEach((p, i) => {
      if (!p || p.kind !== 'project' || p.deletedAt) return;
      const oid = oldId(p.id, i);
      const gid = 'mig_p_' + oid;
      projectGroup.set(oid, gid);
      db.todoGroups.push({
        id: gid,
        name: text(p.title, 40).trim() || '旧版待办集',
        ord: Number(p.ord) || i,
        collapsed: false,
      });
    });

    const groupMap = new Map();
    asArray(rawObj.groups).forEach((g, i) => {
      if (!g || g.deletedAt) return;
      const oid = oldId(g.id, i);
      const gid = 'mig_g_' + oid;
      groupMap.set(oid, gid);
      db.todoGroups.push({
        id: gid,
        name: text(g.name, 40).trim() || '旧版分组',
        ord: Number(g.ord) || i,
        collapsed: false,
      });
    });

    function groupOf(p) {
      if (p.groupId && groupMap.has(String(p.groupId))) return groupMap.get(String(p.groupId));
      let cur = p, guard = 0;
      while (cur && cur.parentId && guard++ < 12) {
        const par = planById.get(String(cur.parentId));
        if (!par) break;
        if (par.kind === 'project') return projectGroup.get(String(par.id)) || null;
        if (par.groupId && groupMap.has(String(par.groupId))) return groupMap.get(String(par.groupId));
        cur = par;
      }
      return null;
    }

    const todoIdOf = new Map();
    plans.forEach((p, i) => {
      if (!p || p.kind === 'project') return;
      const oid = oldId(p.id, i);
      let tid = 'mig_t_' + oid;
      if (todoIdOf.has(oid)) tid = 'mig_t_' + i + '_' + oid;
      todoIdOf.set(oid, tid);

      const created = toMs(p.createdAt, now) || now;
      const kind = ['inbox', 'day', 'long', 'due'].indexOf(p.kind) >= 0 ? p.kind : 'inbox';
      const done = p.done === true;
      const due = kind === 'due' ? splitDue(p.due) : { due: null, dueTime: null };
      let desc = text(p.note, 2000);
      const startDay = dayOf(p.startDay, created);
      const endDay = dayOf(p.endDay, created);
      if (kind === 'long' && (startDay || endDay)) {
        const line = '长期：' + (startDay || '?') + ' ~ ' + (endDay || startDay || '?');
        desc = desc ? desc + '\n' + line : line;
      }
      const planDay = kind === 'day'
        ? dayOf(p.startDay || p.endDay || p.todayAt, created)
        : null;

      db.todos.push({
        id: tid,
        title: text(p.title, 120).trim() || '（旧版无标题）',
        desc: desc,
        due: due.due,
        dueTime: due.dueTime,
        planDay: planDay,
        priority: 0,
        groupId: groupOf(p),
        parentId: null,
        status: done ? 'done' : 'open',
        createdAt: created,
        updatedAt: toMs(p.updatedAt, created) || created,
        doneAt: done ? (toMs(p.doneAt, created) || created) : 0,
        ord: Number.isFinite(Number(p.ord)) ? Number(p.ord) : i,
        archived: !!p.deletedAt,
        legacyId: oid,
        legacyKind: kind,
        legacyStartDay: startDay,
        legacyEndDay: endDay,
      });
    });

    // 只保留一层父子：旧版 project 的直属子项进分组，较深的层级抬平
    db.todos.forEach((t) => {
      const p = planById.get(t.legacyId);
      if (!p || !p.parentId) return;
      const par = planById.get(String(p.parentId));
      if (!par || par.kind === 'project' || par.deletedAt) return;
      const pid = todoIdOf.get(String(par.id));
      if (!pid) return;
      const parent = db.todos.find((x) => x.id === pid);
      if (parent && !parent.parentId) t.parentId = pid;
    });

    // 父级状态按子项汇总，避免旧版“父已完成、子未完成”的脏状态带进来
    const kids = {};
    db.todos.forEach((t) => {
      if (!t.parentId) return;
      (kids[t.parentId] = kids[t.parentId] || []).push(t);
    });
    db.todos.forEach((p) => {
      const list = (kids[p.id] || []).filter((k) => !k.archived);
      if (!list.length) return;
      const done = list.every((k) => k.status === 'done');
      p.status = done ? 'done' : 'open';
      p.doneAt = done ? (p.doneAt || now) : 0;
    });

    asArray(rawObj.timelogs).forEach((r, i) => {
      if (!r || r.deletedAt) return;
      const start = toMs(r.startAt, 0);
      let end = toMs(r.endAt, 0);
      const dur = Math.max(0, Number(r.durationMs) || 0);
      if (!end && start && dur) end = start + dur;
      if (!start || !end || end <= start) return;
      const plan = planById.get(String(r.planId));
      const title = plan ? text(plan.title, 120).trim() : '';
      const feeling = text(r.feeling, 8).trim();
      db.events.push({
        id: 'mig_e_' + oldId(r.id, i),
        start: start, end: end,
        catId: null, tagIds: [],
        note: [title, feeling].filter(Boolean).join(' · ') || '旧版计时',
        status: 'done', planned: false,
        createdAt: toMs(r.createdAt, end) || end,
        updatedAt: end,
        legacyId: oldId(r.id, i),
      });
    });

    let jseq = 0;
    function addJournal(day, title, body, kind, src) {
      if (!day) return;
      const b = String(body == null ? '' : body).trim();
      if (!b) return;
      db.journals.push({
        id: 'mig_j_' + (++jseq),
        day: day,
        kind: kind || 'night',
        title: text(title, 80),
        body: text(b, 4000),
        updatedAt: now,
        legacySource: src,
      });
    }

    asArray(rawObj.daily).forEach((d, i) => {
      if (!d) return;
      addJournal(dayOf(d.day, toMs(d.updatedAt, now)), '旧版每日小结', d.text, 'night', 'daily');
    });
    asArray(rawObj.notes).forEach((n, i) => {
      if (!n) return;
      const at = toMs(n.at, toMs(n.createdAt, now)) || now;
      addJournal(dayKey(at), '旧版随笔', [n.text, n.detail].filter(Boolean).join('\n'), 'night', 'notes');
    });
    asArray(rawObj.progress).forEach((r, i) => {
      if (!r || r.deletedAt) return;
      const at = toMs(r.createdAt, now) || now;
      const plan = planById.get(String(r.planId));
      addJournal(dayKey(at), '旧版进度 · ' + (plan ? text(plan.title, 40) : '任务'), r.content, 'night', 'progress');
    });

    db.meta.legacyCounts = {
      plans: plans.length,
      groups: asArray(rawObj.groups).length,
      todos: db.todos.length,
      events: db.events.length,
      journals: db.journals.length,
    };
    return db;
  }

  return {
    PREFIX: PREFIX,
    LOG_PREFIX: LOG_PREFIX,
    SHARDS: SHARDS,
    hasData: hasData,
    read: read,
    migrate: migrate,
    splitDue: splitDue,
  };
});
