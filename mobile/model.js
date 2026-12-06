/*! 每日计划 · 领域模型 v2 —— 五形态计划 / 分组 / 进度 / 计时 / 笔记
 *  浏览器挂到 window.PlanModel，Node 下走 module.exports，便于单独跑测试。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanModel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KINDS = ['inbox', 'day', 'long', 'due', 'project'];
  const KIND_LABEL = { inbox: '待办', day: '今天', long: '长期', due: '截止', project: '待办集' };
  const KIND_HINT = {
    inbox: '还没排期',
    day: '就做今天',
    long: '跨一段时间',
    due: '有截止日',
    project: '装一组任务',
  };

  // ── 时间 ──
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayStr = (base) => ymd(base ? new Date(base) : new Date());
  function dayOf(v) {
    if (!v) return null;
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // 本地字符串（无时区）直接取日期；带 Z / 偏移的按本地时区换算
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : ymd(d);
  }
  const stamp = () => new Date().toISOString();
  function hhmm(v) {
    if (!v) return '';
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) return s.slice(11, 16);
    const d = new Date(s);
    if (isNaN(d.getTime())) return '';
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function diffDays(a, b) {
    const A = new Date(a + 'T00:00:00').getTime();
    const B = new Date(b + 'T00:00:00').getTime();
    return Math.round((A - B) / 86400000);
  }
  function addDays(day, n) {
    const d = new Date(day + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function firstOfWeek(day, weekStart) {
    const d = new Date(day + 'T00:00:00');
    const start = weekStart == null ? 1 : weekStart;
    const w = (d.getDay() - start + 7) % 7;
    return addDays(day, -w);
  }
  function addMonths(day, n) {
    const d = new Date(day + 'T00:00:00');
    d.setMonth(d.getMonth() + n);
    return ymd(d);
  }
  const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

  function fmtMinutes(ms) {
    const m = Math.round((ms || 0) / 60000);
    if (m < 1) return '0 分';
    if (m < 60) return m + ' 分';
    const h = Math.floor(m / 60), r = m % 60;
    return r ? h + ' 时 ' + r + ' 分' : h + ' 时';
  }
  function fmtClock(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
  }

  // ── 标识：设备码-序号，全局唯一字符串 ──
  function deviceCode() {
    let s = '';
    const hex = '0123456789abcdef';
    for (let i = 0; i < 4; i++) s += hex[Math.floor(Math.random() * 16)];
    return s;
  }
  function nextId(db) {
    if (!db.meta) db.meta = {};
    if (!db.meta.deviceCode) db.meta.deviceCode = deviceCode();
    db.meta.seq = (Number(db.meta.seq) || 0) + 1;
    return db.meta.deviceCode + '-' + String(db.meta.seq).padStart(6, '0');
  }

  // ── 设置 ──
  function defSettings() {
    return {
      skin: 'flat',
      name: '',
      capacity: 0,          // 每日容量（分钟），0 = 不算未记录
      weekStart: 1,
      remind: true,
      remindAhead: 30,
      activeTimerPlanId: null,
      lastBackupAt: null,
      tools: { migrate: true, csv: false },
    };
  }
  function normSettings(raw) {
    const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const d = defSettings();
    const out = {};
    out.skin = s.skin === 'card' ? 'card' : 'flat';
    out.name = String(s.name == null ? '' : s.name).replace(/["`\\]/g, '').trim().slice(0, 16);
    const cap = Math.round(Number(s.capacity));
    out.capacity = (isFinite(cap) && cap >= 0 && cap <= 1440) ? cap : d.capacity;
    out.weekStart = [0, 1, 6].indexOf(Number(s.weekStart)) >= 0 ? Number(s.weekStart) : 1;
    out.remind = s.remind !== false;
    const ra = Math.round(Number(s.remindAhead));
    out.remindAhead = (isFinite(ra) && ra >= 0 && ra <= 1440) ? ra : d.remindAhead;
    out.activeTimerPlanId = typeof s.activeTimerPlanId === 'string' ? s.activeTimerPlanId : null;
    out.lastBackupAt = typeof s.lastBackupAt === 'string' ? s.lastBackupAt : null;
    const t = (s.tools && typeof s.tools === 'object') ? s.tools : {};
    out.tools = { migrate: t.migrate !== false, csv: t.csv === true };
    return out;
  }

  function newDb() {
    return {
      v: 2,
      plans: [], groups: [], progress: [], timelogs: [], notes: [], daily: [],
      settings: defSettings(),
      meta: { deviceCode: deviceCode(), seq: 0, pairCode: String(100000 + Math.floor(Math.random() * 900000)), peers: [] },
    };
  }

  // ── 归一化：任何来源的数据都必须能收敛成合法结构 ──
  function normalizePlan(p, db) {
    if (!p || typeof p !== 'object') return null;
    const id = String(p.id == null ? '' : p.id).trim();
    if (!id) return null;
    const kind = KINDS.indexOf(p.kind) >= 0 ? p.kind : 'inbox';
    const out = {
      id,
      kind,
      title: String(p.title == null ? '' : p.title).slice(0, 120),
      note: String(p.note == null ? '' : p.note).slice(0, 2000),
      parentId: p.parentId ? String(p.parentId) : null,
      groupId: p.groupId ? String(p.groupId) : null,
      due: p.due ? String(p.due).slice(0, 16) : null,
      startAt: p.startAt ? String(p.startAt).slice(0, 16) : null,
      endAt: p.endAt ? String(p.endAt).slice(0, 16) : null,
      startDay: p.startDay ? String(p.startDay).slice(0, 10) : null,
      endDay: p.endDay ? String(p.endDay).slice(0, 10) : null,
      todayAt: p.todayAt ? String(p.todayAt).slice(0, 10) : null,
      ord: Number(p.ord) || 0,
      done: p.done === true,
      doneAt: p.doneAt ? String(p.doneAt) : null,
      remind: p.remind !== false,
      timer: null,
      createdAt: p.createdAt ? String(p.createdAt) : stamp(),
      updatedAt: p.updatedAt ? String(p.updatedAt) : stamp(),
      deletedAt: p.deletedAt ? String(p.deletedAt) : null,
    };
    if (p.timer && p.timer.startedAt) out.timer = { startedAt: String(p.timer.startedAt) };
    // 时间字段按形态互斥，越界的直接清掉
    if (kind === 'inbox') { out.due = null; out.startDay = null; out.endDay = null; out.startAt = null; out.endAt = null; }
    if (kind === 'day') { out.endDay = out.startDay; out.startAt = null; out.endAt = null; out.due = null; }
    if (kind === 'long') {
      out.startAt = null; out.endAt = null; out.due = null;
      if (!out.startDay) out.startDay = todayStr();
      // 结束日可以留空（长期的事不设终点）；填了但早于开始日就收回到开始日
      if (out.endDay && out.endDay < out.startDay) out.endDay = out.startDay;
    }
    if (kind === 'due') { out.startDay = null; out.endDay = null; out.startAt = null; out.endAt = null; out.todayAt = null; }
    if (kind === 'project') { out.todayAt = null; out.startDay = null; out.endDay = null; out.startAt = null; out.endAt = null; }
    return out;
  }

  function normalizeDb(raw) {
    const db = newDb();
    if (!raw || typeof raw !== 'object') return db;
    db.plans = (Array.isArray(raw.plans) ? raw.plans : []).map((p) => normalizePlan(p, db)).filter(Boolean);
    db.groups = (Array.isArray(raw.groups) ? raw.groups : []).map((g) => {
      if (!g || !g.id) return null;
      return {
        id: String(g.id), name: String(g.name == null ? '' : g.name).slice(0, 40),
        projectId: g.projectId ? String(g.projectId) : null, ord: Number(g.ord) || 0,
        createdAt: g.createdAt || stamp(), updatedAt: g.updatedAt || stamp(), deletedAt: g.deletedAt || null,
      };
    }).filter(Boolean);
    db.progress = (Array.isArray(raw.progress) ? raw.progress : []).map((r) => {
      if (!r || !r.id || !r.planId) return null;
      return {
        id: String(r.id), planId: String(r.planId), content: String(r.content == null ? '' : r.content).slice(0, 500),
        createdAt: r.createdAt || stamp(), deletedAt: r.deletedAt || null,
      };
    }).filter(Boolean);
    db.timelogs = (Array.isArray(raw.timelogs) ? raw.timelogs : []).map((r) => {
      if (!r || !r.id || !r.planId) return null;
      const d = Math.max(0, Number(r.durationMs) || 0);
      return {
        id: String(r.id), planId: String(r.planId), startAt: String(r.startAt || stamp()),
        endAt: String(r.endAt || stamp()), durationMs: d,
        feeling: typeof r.feeling === 'string' ? r.feeling.slice(0, 8) : '',
        createdAt: r.createdAt || stamp(), deletedAt: r.deletedAt || null,
      };
    }).filter(Boolean);
    db.notes = (Array.isArray(raw.notes) ? raw.notes : []).map((n) => {
      if (!n || !n.id) return null;
      return {
        id: String(n.id), at: String(n.at || stamp()), text: String(n.text == null ? '' : n.text).slice(0, 1000),
        detail: String(n.detail == null ? '' : n.detail).slice(0, 2000),
        createdAt: n.createdAt || stamp(), updatedAt: n.updatedAt || stamp(), deletedAt: n.deletedAt || null,
      };
    }).filter(Boolean);
    db.daily = (Array.isArray(raw.daily) ? raw.daily : []).map((n) => {
      if (!n || !/^\d{4}-\d{2}-\d{2}$/.test(String(n.day || ''))) return null;
      return { day: String(n.day), text: String(n.text == null ? '' : n.text).slice(0, 4000), updatedAt: n.updatedAt || stamp() };
    }).filter(Boolean);
    db.settings = normSettings(raw.settings);
    const meta = (raw.meta && typeof raw.meta === 'object') ? raw.meta : {};
    db.meta = {
      deviceCode: /^[0-9a-f]{4}$/.test(String(meta.deviceCode || '')) ? String(meta.deviceCode) : deviceCode(),
      seq: Math.max(0, Math.round(Number(meta.seq) || 0)),
      pairCode: /^\d{6}$/.test(String(meta.pairCode || '')) ? String(meta.pairCode) : String(100000 + Math.floor(Math.random() * 900000)),
      peers: Array.isArray(meta.peers) ? meta.peers.filter((x) => x && typeof x === 'object').slice(0, 20) : [],
    };
    // 层级与引用兜底：父不存在就抬到顶层，project 不能有父
    const ids = new Set(db.plans.map((p) => p.id));
    db.plans.forEach((p) => {
      if (p.parentId && !ids.has(p.parentId)) p.parentId = null;
      if (p.kind === 'project') p.parentId = null;
    });
    // 父被软删而子还活着：子跟着标删，避免孤儿
    const byId = new Map(db.plans.map((p) => [p.id, p]));
    db.plans.forEach((p) => {
      if (!p.parentId) return;
      const parent = byId.get(p.parentId);
      if (parent && parent.deletedAt && !p.deletedAt) p.deletedAt = parent.deletedAt;
    });
    db.plans.forEach((p) => {
      let depth = 0, cur = p, guard = 0;
      while (cur && cur.parentId && guard++ < 10) { cur = db.plans.find((x) => x.id === cur.parentId); depth++; }
      if (depth > 2) p.parentId = null;
    });
    // 计时只能有一个
    const running = db.plans.filter((p) => p.timer && !p.deletedAt);
    if (running.length > 1) running.slice(1).forEach((p) => { p.timer = null; });
    const active = db.settings.activeTimerPlanId;
    if (active && !db.plans.some((p) => p.id === active && p.timer && !p.deletedAt)) db.settings.activeTimerPlanId = null;
    if (!db.settings.activeTimerPlanId && running.length) db.settings.activeTimerPlanId = running[0].id;
    return db;
  }

  // ── 旧版（planbook.v1）→ 新版 ──
  function migrateV1(old) {
    const db = newDb();
    const code = db.meta.deviceCode;
    const mapId = (n) => code + '-' + String(Number(n) || 0).padStart(6, '0');
    let seq = 0;
    const take = () => { seq += 1; return code + '-' + String(seq).padStart(6, '0'); };

    (Array.isArray(old.items) ? old.items : []).forEach((it) => {
      if (!it) return;
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(it.day || '')) ? String(it.day) : null;
      const kind = it.skip ? 'inbox' : 'day';
      const p = normalizePlan({
        id: take(), kind,
        title: String(it.content == null ? '' : it.content),
        note: it.note || '',
        startDay: day, endDay: day,
        ord: Number(it.ord) || 0,
        done: it.done === true,
        doneAt: it.doneAt || null,
        remind: it.remind !== false,
        createdAt: it.createdAt || stamp(),
        updatedAt: it.createdAt || stamp(),
        deletedAt: it.deletedAt || null,
      }, db);
      if (p && p.title.trim()) db.plans.push(p);
    });

    (Array.isArray(old.countdowns) ? old.countdowns : []).forEach((c) => {
      if (!c || !c.title) return;
      const p = normalizePlan({
        id: take(), kind: 'due',
        title: String(c.title),
        due: c.due || null,
        done: c.done === true,
        remind: c.remind !== false,
        createdAt: c.createdAt || stamp(),
        deletedAt: c.deletedAt || null,
      }, db);
      if (p) db.plans.push(p);
    });

    (Array.isArray(old.recs) ? old.recs : []).forEach((r) => {
      if (!r || !r.text) return;
      db.notes.push({
        id: take(), at: String(r.at || (r.day ? r.day + 'T00:00:00' : stamp())),
        text: String(r.text).slice(0, 1000), detail: '',
        createdAt: r.at || stamp(), updatedAt: r.upd || r.at || stamp(), deletedAt: r.deletedAt || null,
      });
    });

    if (old.notes && typeof old.notes === 'object') {
      Object.keys(old.notes).forEach((day) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        const text = String(old.notes[day] == null ? '' : old.notes[day]);
        if (!text.trim()) return;
        db.daily.push({ day, text, updatedAt: stamp() });
      });
    }

    if (Array.isArray(old.trash)) {
      old.trash.forEach((t) => {
        if (!t || !t.content) return;
        db.plans.push(normalizePlan({
          id: take(), kind: 'day', title: String(t.content), note: t.note || '',
          startDay: t.day || null, endDay: t.day || null, done: t.done === true,
          createdAt: t.createdAt || stamp(), deletedAt: t.deletedAt || stamp(),
        }, db));
      });
    }

    const s = old.settings || {};
    db.settings = normSettings({
      skin: s.skin, name: s.name, weekStart: 1,
      remind: s.remind !== false,
    });
    db.meta.seq = seq;
    db.meta.pairCode = /^\d{6}$/.test(String(old.pairCode || '')) ? String(old.pairCode) : db.meta.pairCode;
    return db;
  }

  // ── 选择器 ──
  const alive = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && !x.deletedAt);
  const byOrd = (a, b) => (Number(a.ord) || 0) - (Number(b.ord) || 0) || String(a.id).localeCompare(String(b.id));
  const plansOf = (db) => alive(db.plans).sort(byOrd);
  const getPlan = (db, id) => (db.plans || []).find((p) => p.id === id && !p.deletedAt) || null;
  const childrenOf = (db, id) => plansOf(db).filter((p) => p.parentId === id);
  const hasChildren = (db, id) => childrenOf(db, id).length > 0;

  function depthOf(db, plan) {
    let d = 0, cur = plan, guard = 0;
    while (cur && cur.parentId && guard++ < 10) {
      cur = getPlan(db, cur.parentId);
      if (!cur) break;
      d++;
    }
    return d;
  }
  function rootOf(db, plan) {
    let cur = plan, guard = 0;
    while (cur && cur.parentId && guard++ < 10) {
      const up = getPlan(db, cur.parentId);
      if (!up) break;
      cur = up;
    }
    return cur;
  }
  function leavesOf(db, id) {
    const p = getPlan(db, id);
    if (!p) return [];
    const kids = childrenOf(db, id);
    if (!kids.length) return [p];
    return kids.flatMap((k) => leavesOf(db, k.id));
  }
  function canAddChild(db, plan) {
    return !!plan && depthOf(db, plan) < 2;
  }
  function effectiveGroup(db, plan) {
    if (!plan) return null;
    if (plan.groupId) return (db.groups || []).find((g) => g.id === plan.groupId && !g.deletedAt) || null;
    if (plan.parentId) return effectiveGroup(db, getPlan(db, plan.parentId));
    return null;
  }

  function progressOf(db, plan) {
    if (!plan) return { done: 0, total: 0, rate: 0 };
    const kids = childrenOf(db, plan.id);
    if (!kids.length) return { done: plan.done ? 1 : 0, total: 1, rate: plan.done ? 1 : 0 };
    const ls = leavesOf(db, plan.id);
    const done = ls.filter((p) => p.done).length;
    return { done, total: ls.length, rate: ls.length ? done / ls.length : 0 };
  }

  function dayPlans(db, day) {
    return plansOf(db).filter((p) => {
      if (p.kind === 'day') return (p.startDay || p.endDay) === day;
      return p.todayAt === day;
    }).sort((a, b) => {
      const ad = a.kind === 'day' ? 0 : 1;
      const bd = b.kind === 'day' ? 0 : 1;
      return ad - bd || byOrd(a, b);
    });
  }
  function longPlans(db) {
    return plansOf(db).filter((p) => p.kind === 'long' && !p.parentId);
  }
  function duePlans(db) {
    return plansOf(db).filter((p) => p.kind === 'due' && !p.parentId)
      .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
  }
  function nearestDue(db, n, base) {
    const day = base || todayStr();
    return duePlans(db).filter((p) => !p.done)
      .map((p) => ({ plan: p, days: dayOf(p.due) ? diffDays(dayOf(p.due), day) : null }))
      // 已经过期的不要塞进「最近截止」，它们归 overduePlans 处理
      .filter((x) => x.days == null || x.days >= 0)
      .sort((a, b) => {
        const ad = dayOf(a.plan.due) || '9999-99-99';
        const bd = dayOf(b.plan.due) || '9999-99-99';
        if (ad !== bd) return ad < bd ? -1 : 1;
        return byOrd(a.plan, b.plan);
      })
      .slice(0, n || 3);
  }
  /** 逾期：到了日子没做的 day 计划 + 过了截止日的 due 计划。days 是已经过了多少天 */
  function overduePlans(db, base) {
    const day = base || todayStr();
    const out = [];
    plansOf(db).forEach((p) => {
      if (p.done || p.parentId) return;
      const d = p.kind === 'due' ? dayOf(p.due) : (p.kind === 'day' ? (p.startDay || p.endDay) : null);
      if (!d || d >= day) return;
      out.push({ plan: p, day: d, days: diffDays(day, d) });
    });
    return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : byOrd(a.plan, b.plan)));
  }
  /** 一条计划对外展示用的「主日期」，没有就返回空串 */
  function planDay(plan) {
    if (!plan) return '';
    if (plan.kind === 'due') return dayOf(plan.due) || '';
    if (plan.kind === 'day') return plan.startDay || plan.endDay || '';
    if (plan.kind === 'long') return plan.startDay || '';
    return '';
  }
  function dueTone(days) {
    if (days == null) return 3;
    if (days < 0) return 0;
    if (days === 0) return 1;
    if (days <= 3) return 2;
    return 3;
  }
  function collections(db) {
    return plansOf(db).filter((p) => p.kind === 'project' && !p.parentId);
  }
  function groupsOf(db, projectId) {
    return (db.groups || []).filter((g) => !g.deletedAt && (g.projectId || null) === (projectId || null)).sort(byOrd);
  }

  // ── 计时与统计 ──
  function activeTimer(db) {
    const id = db.settings && db.settings.activeTimerPlanId;
    if (!id) return null;
    const p = getPlan(db, id);
    return p && p.timer && p.timer.startedAt ? p : null;
  }
  const elapsedMs = (plan, now) => (plan && plan.timer && plan.timer.startedAt)
    ? Math.max(0, (now || Date.now()) - new Date(plan.timer.startedAt).getTime()) : 0;

  function minutesOn(db, day) {
    let ms = 0;
    alive(db.timelogs).forEach((r) => {
      if (dayOf(r.startAt) === day) ms += Number(r.durationMs) || 0;
    });
    const t = activeTimer(db);
    if (t && dayOf(t.timer.startedAt) === day) ms += elapsedMs(t);
    return ms;
  }
  function totalMinutes(db) {
    let ms = 0;
    alive(db.timelogs).forEach((r) => { ms += Number(r.durationMs) || 0; });
    const t = activeTimer(db);
    if (t) ms += elapsedMs(t);
    return ms;
  }
  function daysBetween(start, end) {
    const out = [];
    let cur = start, guard = 0;
    while (cur <= end && guard++ < 800) { out.push(cur); cur = addDays(cur, 1); }
    return out;
  }
  function rangeDays(span, anchor, weekStart) {
    const day = anchor || todayStr();
    if (span === 'day') return [day];
    if (span === 'week') {
      const s = firstOfWeek(day, weekStart);
      return daysBetween(s, addDays(s, 6));
    }
    if (span === 'month') {
      const d = new Date(day + 'T00:00:00');
      const first = ymd(new Date(d.getFullYear(), d.getMonth(), 1));
      const last = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      return daysBetween(first, last);
    }
    const y = Number(day.slice(0, 4));
    const out = [];
    for (let m = 0; m < 12; m++) out.push(y + '-' + pad(m + 1));
    return out;
  }
  function minutesByBucket(db, keys, mode) {
    const map = {};
    keys.forEach((k) => { map[k] = 0; });
    const add = (key, ms) => { if (key in map) map[key] += ms; };
    alive(db.timelogs).forEach((r) => {
      const d = dayOf(r.startAt);
      if (!d) return;
      add(mode === 'month' ? d.slice(0, 7) : d, Number(r.durationMs) || 0);
    });
    const t = activeTimer(db);
    if (t) {
      const d = dayOf(t.timer.startedAt);
      if (d) add(mode === 'month' ? d.slice(0, 7) : d, elapsedMs(t));
    }
    return keys.map((k) => ({ key: k, ms: map[k] || 0 }));
  }
  function categoryTotals(db, days) {
    const set = new Set(days);
    const map = new Map();
    alive(db.timelogs).forEach((r) => {
      const d = dayOf(r.startAt);
      if (d && !set.has(d)) return;
      const p = getPlan(db, r.planId);
      const g = p ? effectiveGroup(db, p) : null;
      const name = g ? g.name : '未分类';
      const cur = map.get(name) || { name, ms: 0, count: 0 };
      cur.ms += Number(r.durationMs) || 0;
      cur.count += 1;
      map.set(name, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.ms - a.ms);
  }
  function dailyStats(db, day) {
    const ps = dayPlans(db, day);
    const leaves = ps.flatMap((p) => leavesOf(db, p.id));
    const done = leaves.filter((p) => p.done).length;
    return { total: leaves.length, done, rate: leaves.length ? done / leaves.length : 0, ms: minutesOn(db, day) };
  }
  function completion(db, days) {
    let total = 0, done = 0;
    days.forEach((d) => { const s = dailyStats(db, d); total += s.total; done += s.done; });
    return { total, done, rate: total ? done / total : 0 };
  }
  function activeDays(db, days) {
    const set = new Set();
    days.forEach((d) => { if (minutesOn(db, d) > 0 || dailyStats(db, d).total > 0) set.add(d); });
    return set.size;
  }
  function streak(db, today) {
    const day = today || todayStr();
    let cur = 0, best = 0, n = 0;
    for (let i = 0; i < 400; i++) {
      const d = addDays(day, -i);
      const s = dailyStats(db, d);
      if (s.total > 0 && s.done > 0) { cur++; if (i < 400) { } } else if (i === 0) { cur = 0; } else break;
      if (i === 0 && cur === 0) { cur = 0; }
    }
    // 连续天数：从今天往回数，完成过任何一条就算
    cur = 0;
    for (let i = 0; i < 400; i++) {
      const d = addDays(day, -i);
      const s = dailyStats(db, d);
      if (s.done > 0) cur++;
      else if (i === 0) continue;
      else break;
    }
    let run = 0;
    for (let i = 399; i >= 0; i--) {
      const d = addDays(day, -i);
      const s = dailyStats(db, d);
      if (s.done > 0) { run++; best = Math.max(best, run); } else run = 0;
    }
    return { cur, best };
  }
  function heat(db, endDay, weeks) {
    const end = endDay || todayStr();
    const last = firstOfWeek(end, 1);
    const start = addDays(last, -7 * ((weeks || 12) - 1));
    const out = [];
    for (let i = 0; i < (weeks || 12) * 7; i++) {
      const d = addDays(start, i);
      const s = dailyStats(db, d);
      out.push({ day: d, done: s.done, total: s.total, ms: s.ms });
    }
    return out;
  }

  // ── 变更 ──
  function createPlan(db, patch) {
    const p = normalizePlan(Object.assign({
      id: nextId(db), kind: 'inbox', title: '', ord: (plansOf(db).length + 1) * 10,
      createdAt: stamp(), updatedAt: stamp(),
    }, patch), db);
    if (!p || !p.title.trim()) return null;
    db.plans.push(p);
    return p;
  }
  function updatePlan(db, id, patch) {
    const p = getPlan(db, id);
    if (!p) return null;
    const merged = normalizePlan(Object.assign({}, p, patch, { id: p.id }), db);
    // 层级约束：不能挂到自己或自己的后代下，有子项的任务不能变成别人的子项
    if (merged.parentId && (merged.parentId === p.id || isDescendant(db, p.id, merged.parentId))) merged.parentId = null;
    const target = merged.parentId ? getPlan(db, merged.parentId) : null;
    if (merged.parentId && (!target || !canAddChild(db, target))) merged.parentId = null;
    if (hasChildren(db, p.id) && merged.parentId) merged.parentId = null;
    if (merged.kind === 'project' && merged.parentId) merged.parentId = null;
    Object.assign(p, merged, { updatedAt: stamp() });
    return p;
  }
  function isDescendant(db, ancestorId, maybeChildId) {
    let cur = getPlan(db, maybeChildId), guard = 0;
    while (cur && cur.parentId && guard++ < 10) {
      if (cur.parentId === ancestorId) return true;
      cur = getPlan(db, cur.parentId);
    }
    return false;
  }
  function softDelete(db, id) {
    const p = getPlan(db, id);
    if (!p) return 0;
    const t = stamp();
    let n = 0;
    const kill = (plan) => {
      plan.deletedAt = t;
      n++;
      childrenOf(db, plan.id).forEach(kill);
    };
    kill(p);
    db.progress.forEach((r) => { if (r.planId === id) r.deletedAt = t; });
    if (db.settings.activeTimerPlanId === id) db.settings.activeTimerPlanId = null;
    return n;
  }
  function setDone(db, id, done) {
    const p = getPlan(db, id);
    if (!p) return;
    const t = stamp();
    const ls = leavesOf(db, id);
    ls.forEach((x) => { x.done = !!done; x.doneAt = done ? t : null; x.updatedAt = t; });
    p.updatedAt = t;
  }
  function startTimer(db, id) {
    const p = getPlan(db, id);
    if (!p) return false;
    if (hasChildren(db, id)) return false;
    if (db.settings.activeTimerPlanId && db.settings.activeTimerPlanId !== id) stopTimer(db, db.settings.activeTimerPlanId);
    p.timer = { startedAt: stamp() };
    db.settings.activeTimerPlanId = id;
    return true;
  }
  function stopTimer(db, id) {
    const p = getPlan(db, id);
    if (!p || !p.timer) return null;
    const startAt = p.timer.startedAt;
    const ms = Math.max(0, Date.now() - new Date(startAt).getTime());
    p.timer = null;
    if (db.settings.activeTimerPlanId === id) db.settings.activeTimerPlanId = null;
    if (ms < 1000) return null;
    const rec = {
      id: nextId(db), planId: id, startAt, endAt: stamp(), durationMs: ms,
      feeling: '', createdAt: stamp(), deletedAt: null,
    };
    db.timelogs.push(rec);
    return rec;
  }
  function addProgress(db, planId, content) {
    const p = getPlan(db, planId);
    if (!p || hasChildren(db, planId)) return null;
    const text = String(content || '').trim();
    if (!text) return null;
    const rec = { id: nextId(db), planId, content: text.slice(0, 500), createdAt: stamp(), deletedAt: null };
    db.progress.push(rec);
    p.updatedAt = stamp();
    return rec;
  }
  function addNote(db, text, at) {
    const body = String(text || '').trim();
    if (!body) return null;
    const n = {
      id: nextId(db), at: at || stamp(), text: body.slice(0, 1000), detail: '',
      createdAt: stamp(), updatedAt: stamp(), deletedAt: null,
    };
    db.notes.push(n);
    return n;
  }
  function setDaily(db, day, text) {
    const body = String(text == null ? '' : text).slice(0, 4000);
    const cur = (db.daily || []).find((n) => n.day === day);
    if (cur) { cur.text = body; cur.updatedAt = stamp(); return cur; }
    const n = { day, text: body, updatedAt: stamp() };
    db.daily.push(n);
    return n;
  }
  function getDaily(db, day) {
    const n = (db.daily || []).find((x) => x.day === day);
    return n ? n.text : '';
  }

  // ── 约束校验：返回问题清单，空数组即合法 ──
  function validate(db, plan) {
    const errs = [];
    if (!plan || !plan.id) { errs.push('缺少 id'); return errs; }
    if (!plan.title || !plan.title.trim()) errs.push('标题为空');
    if (KINDS.indexOf(plan.kind) < 0) errs.push('未知形态');
    if (plan.kind === 'project' && plan.parentId) errs.push('待办集不能挂在别人下面');
    const depth = depthOf(db, plan);
    if (depth > 2) errs.push('层级超过三层');
    if (depth === 2 && childrenOf(db, plan.id).length) errs.push('子任务不能再拆');
    if (plan.kind === 'due' && plan.todayAt) errs.push('倒计时不能临时放到今天');
    if (plan.kind === 'due' && !plan.due) errs.push('截止需要日期');
    if (plan.kind === 'long' && plan.startDay && plan.endDay && plan.endDay < plan.startDay) errs.push('结束早于开始');
    if (plan.kind === 'inbox' && (plan.due || plan.startDay || plan.endDay)) errs.push('待办不应带时间');
    if (plan.kind === 'project' && (plan.startDay || plan.endDay)) errs.push('待办集不应带日程');
    if (plan.timer && hasChildren(db, plan.id)) errs.push('有子项的父任务不能计时');
    const running = alive(db.plans).filter((p) => p.timer);
    if (running.length > 1) errs.push('同时只能有一个计时');
    if (db.settings.activeTimerPlanId) {
      const t = getPlan(db, db.settings.activeTimerPlanId);
      if (!t || !t.timer) errs.push('计时指针失效');
    }
    return errs;
  }

  return {
    KINDS, KIND_LABEL, KIND_HINT, WEEK_CN,
    pad, ymd, todayStr, dayOf, stamp, hhmm, diffDays, addDays, addMonths, firstOfWeek,
    fmtMinutes, fmtClock, deviceCode, nextId,
    defSettings, normSettings, newDb, normalizeDb, normalizePlan, migrateV1,
    alive, byOrd, plansOf, getPlan, childrenOf, hasChildren, depthOf, rootOf, leavesOf,
    canAddChild, effectiveGroup, progressOf,
    dayPlans, longPlans, duePlans, nearestDue, overduePlans, planDay, dueTone, collections, groupsOf,
    activeTimer, elapsedMs, minutesOn, totalMinutes, rangeDays, minutesByBucket,
    categoryTotals, dailyStats, completion, activeDays, streak, heat,
    createPlan, updatePlan, softDelete, setDone, startTimer, stopTimer,
    addProgress, addNote, setDaily, getDaily, validate,
  };
});
