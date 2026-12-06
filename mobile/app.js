/*! 每日计划 · 界面 v2.0.3
 *  五页：今天 / 任务 / 记录 / 统计 / 设置
 *  依赖：model.js（领域）· store.js（分片存储）· platform.js（原生桥）
 */
(function () {
  'use strict';

  const M = window.PlanModel;
  const S = window.PlanStore;
  const P = window.PlanPlatform;

  // 壳子拿不到版本时（浏览器预览）用这个兜底，两处必须一致
  const APP_VERSION = '2.0.3';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');

  const state = {
    db: null,
    view: 'today',
    day: M.todayStr(),
    tasksSeg: 'inbox',
    recordSeg: 'timeline',
    reviewDay: null,
    statsSpan: 'day',
    statsAnchor: M.todayStr(),
    detail: null,
    tick: null,
  };

  // ── 小工具 ──
  function weekCN(day) {
    const d = new Date(day + 'T00:00:00');
    return '周' + M.WEEK_CN[d.getDay()];
  }
  function monthDay(day) {
    const a = String(day).split('-');
    if (a.length < 3) return String(day || '');
    return Number(a[1]) + '月' + Number(a[2]) + '日';
  }
  /** 今天页大标题：12 月 6 日（数字与「月/日」之间留空，手机上更好读） */
  function heroDay(day) {
    const a = String(day).split('-');
    if (a.length < 3) return String(day || '');
    return Number(a[1]) + ' 月 ' + Number(a[2]) + ' 日';
  }
  /** 全站统一的日期写法：12月6日 周日（带年份时 2026年12月6日 周日） */
  function fmtDay(day, withYear) {
    if (!day) return '';
    return (withYear ? String(day).slice(0, 4) + '年' : '') + monthDay(day) + ' ' + weekCN(day);
  }
  function fmtMonth(day) {
    return String(day).slice(0, 4) + '年' + Number(String(day).slice(5, 7)) + '月';
  }
  function fullDay(day) {
    return fmtDay(day, true);
  }
  function relDay(day) {
    const n = M.diffDays(day, M.todayStr());
    if (n === 0) return '今天';
    if (n === 1) return '明天';
    if (n === -1) return '昨天';
    if (n > 1 && n < 7) return n + ' 天后';
    if (n < -1 && n > -7) return (-n) + ' 天前';
    return monthDay(day);
  }
  function totalMs(planId) {
    let ms = 0;
    M.alive(state.db.timelogs).forEach((r) => { if (r.planId === planId) ms += Number(r.durationMs) || 0; });
    const p = M.getPlan(state.db, planId);
    if (p && p.timer) ms += M.elapsedMs(p);
    return ms;
  }
  function localMonth(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  /** 截止：12月8日 周二 18:00；过期写「逾期 3 天」 */
  function dueText(p) {
    if (!p.due) return '没有截止日';
    const d = M.dayOf(p.due);
    if (!d) return monthDay(p.due);
    const n = M.diffDays(d, M.todayStr());
    const time = p.due.length >= 16 ? p.due.slice(11, 16) : '';
    if (n < 0) return '逾期 ' + (-n) + ' 天';
    return fmtDay(d) + (time && time !== '00:00' ? ' ' + time : '');
  }
  /** 行副标题里的「什么时候」，不同形态给不同的说法 */
  function whenText(p, base) {
    const today = base || M.todayStr();
    if (p.kind === 'inbox') return '还没定时间';
    if (p.kind === 'project') return '';
    if (p.kind === 'due') return dueText(p);
    if (p.kind === 'day') {
      const d = p.startDay || p.endDay;
      if (!d) return '没定日子';
      const n = M.diffDays(d, today);
      if (n === 0) return '今天';
      if (n === 1) return '明天';
      if (n < 0) return '原定 ' + monthDay(d) + ' · 已过 ' + (-n) + ' 天';
      return fmtDay(d);
    }
    if (p.kind === 'long') {
      const s = p.startDay, e = p.endDay;
      if (!s) return '没定开始';
      if (!e) return monthDay(s) + ' 起 · 不设结束';
      if (s === e) return fmtDay(s);
      return monthDay(s) + ' – ' + monthDay(e);
    }
    return '';
  }

  function toast(msg, action) {
    const box = $('#toast');
    box.innerHTML = `<span>${esc(msg)}</span>${action ? '<b>点此</b>' : ''}`;
    box.hidden = false;
    box.classList.add('on');
    box.onclick = action ? () => { action(); hideToast(); } : null;
    clearTimeout(toast._t);
    toast._t = setTimeout(hideToast, action ? 6000 : 2400);
  }
  function hideToast() { const box = $('#toast'); if (box) { box.classList.remove('on'); box.hidden = true; } }
  function log(kind, msg) {
    try {
      const key = 'planbook.v2.log';
      let arr = [];
      try { arr = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { arr = []; }
      if (!Array.isArray(arr)) arr = [];
      arr.unshift({ t: new Date().toISOString(), k: kind, m: String(msg == null ? '' : msg).slice(0, 300) });
      localStorage.setItem(key, JSON.stringify(arr.slice(0, 200)));
    } catch (e) { }
    P.logAppend(new Date().toISOString() + ' [' + kind + '] ' + msg);
  }

  const ICONS = {
    today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6.5h16M4 12h16M4 17.5h10"/><path d="M17.5 16.5l1.6 1.6 3-3.2"/></svg>',
    record: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.2"/><path d="M12 7.6V12l3 1.8"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 19V11M10 19V6M15 19v-5M20 19V9"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  };
  const TABS = [
    ['today', '今天', ICONS.today],
    ['tasks', '任务', ICONS.tasks],
    ['record', '记录', ICONS.record],
    ['stats', '统计', ICONS.stats],
    ['settings', '设置', ICONS.settings],
  ];

  // ── 启动 ──
  async function boot() {
    try {
      const raw = await S.load();
      let db = null;
      if (raw && raw.meta) {
        db = M.normalizeDb(raw);
      } else {
        db = readLegacy() || M.newDb();
      }
      state.db = db;
      document.documentElement.dataset.skin = db.settings.skin || 'flat';
      bind();
      const warn = $('#bootWarn');
      if (warn) warn.hidden = true;
      render();
      cleanupDrafts();
      S.save(db);
      syncReminders();
      lanSnapshot();
      P.ready();
      applyHash();
      log('boot', 'v' + APP_VERSION + ' 启动完成，计划 ' + M.plansOf(db).length + ' 条');
    } catch (e) {
      log('error', '启动失败：' + e);
      const w = $('#bootWarn');
      if (w) {
        w.hidden = false;
        const d = w.querySelector('.bwd');
        if (d) d.textContent = '启动失败：' + (e && e.message ? e.message : e);
      }
    }
  }

  function readLegacy() {
    try {
      const txt = localStorage.getItem('planbook.v1');
      if (!txt) return null;
      const old = JSON.parse(txt);
      if (!old || typeof old !== 'object') return null;
      const bakKey = 'planbook.v1.bak';
      if (!localStorage.getItem(bakKey)) localStorage.setItem(bakKey, txt);
      const db = M.migrateV1(old);
      setTimeout(() => toast('已从旧版迁移 ' + db.plans.length + ' 条计划'), 300);
      log('migrate', 'v1 → v2 完成，计划 ' + db.plans.length + ' 条');
      return db;
    } catch (e) {
      log('error', '迁移失败：' + e);
      return null;
    }
  }

  // ── 外壳 ──
  function render() {
    const db = state.db;
    document.documentElement.dataset.skin = db.settings.skin || 'flat';
    renderTabbar();
    const main = $('#main');
    const page = PAGES[state.view] ? PAGES[state.view]() : PAGES.today();
    main.innerHTML = page;
    main.scrollTop = 0;
    renderTimer();
  }

  function renderTabbar() {
    const nav = $('#tabbar');
    nav.innerHTML = `<div class="rail-head"><span class="rail-name">每日计划</span><span class="rail-ver">v${esc(appVersion())}</span></div>` +
      TABS.map((t) => (
      `<button class="tab${state.view === t[0] ? ' on' : ''}" data-act="go" data-view="${t[0]}">
        <span class="tab-ico">${t[2]}</span><span class="tab-t">${t[1]}</span>
      </button>`
    )).join('');
  }

  function appVersion() {
    return P.version() || APP_VERSION;
  }

  function go(view) {
    if (!PAGES[view]) return;
    state.view = view;
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
    render();
  }

  /** 深链：#tasks / #settings / #plan/<id>；通知点开某条计划也走这里 */
  function applyHash() {
    const h = String(location.hash || '').replace(/^#/, '');
    if (!h) return;
    if (h.indexOf('plan/') === 0) {
      const id = h.slice(5);
      if (M.getPlan(state.db, id)) openDetail(id);
      return;
    }
    if (PAGES[h] && h !== state.view) { state.view = h; render(); }
  }

  function pageHead(title, sub, right) {
    return `<header class="page-head">
      <div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
      ${right || ''}
    </header>`;
  }
  function section(title, body, extra) {
    return `<section class="sec">
      <div class="sec-head"><h2>${esc(title)}</h2>${extra || ''}</div>
      <div class="sec-body">${body}</div>
    </section>`;
  }
  function emptyHTML(title, sub) {
    return `<div class="empty"><div class="empty-t">${esc(title)}</div>${sub ? `<div class="empty-s">${esc(sub)}</div>` : ''}</div>`;
  }
  function bar(rate) {
    return `<div class="pbar"><i style="width:${Math.round(Math.max(0, Math.min(1, rate)) * 100)}%"></i></div>`;
  }

  // ── 行 ──
  function rowHTML(p, opts) {
    opts = opts || {};
    const db = state.db;
    const kids = M.childrenOf(db, p.id);
    const hasKids = kids.length > 0;
    const pr = M.progressOf(db, p);
    const running = !!(p.timer && p.timer.startedAt);
    const meta = [];
    const when = whenText(p, opts.base);
    if (when) meta.push(when);
    const g = M.effectiveGroup(db, p);
    if (g) meta.push(g.name);
    const parent = p.parentId ? M.getPlan(db, p.parentId) : null;
    if (parent && !opts.compact) meta.push(parent.title);
    if (hasKids) meta.push(pr.done + '/' + pr.total + ' 子任务');
    const ms = totalMs(p.id);
    if (ms > 0) meta.push(M.fmtMinutes(ms));
    if (running) meta.push('<span class="live">计时中</span>');
    return `<div class="row${p.done ? ' is-done' : ''}${opts.indent ? ' indent' : ''}" data-act="open" data-id="${p.id}">
      <button class="check${p.done ? ' on' : ''}" data-act="toggle" data-id="${p.id}" aria-label="${p.done ? '标记未完成' : '完成'}"></button>
      <div class="row-body">
        <div class="row-title">${esc(p.title)}</div>
        ${meta.length ? `<div class="row-meta">${meta.map((m) => (m.indexOf('<') === 0 ? m : esc(m))).join('<span class="dot">·</span>')}</div>` : ''}
        ${hasKids ? bar(pr.rate) : ''}
      </div>
      <span class="chev" aria-hidden="true">›</span>
    </div>`;
  }

  // ── 今天 ──
  function pageToday() {
    const db = state.db;
    const day = state.day;
    const today = M.todayStr();
    const isToday = day === today;
    const plans = M.dayPlans(db, day);
    const st = M.dailyStats(db, day);
    const overdue = M.overduePlans(db, today);
    const longs = M.longPlans(db).filter((p) => !p.done).slice(0, 4);
    const dues = M.nearestDue(db, 3, day);

    let body = '';
    body += section('今日计划',
      plans.length ? plans.map((p) => {
        const parentInList = p.parentId && plans.some((x) => x.id === p.parentId);
        return rowHTML(p, { indent: !!parentInList, base: day });
      }).join('') : emptyHTML('今天还没有计划', '点右下角 ＋ 新建一条'),
      isToday ? '' : '<button class="link" data-act="day-today">回到今天</button>'
    );
    if (longs.length) {
      body += section('长期', longs.map((p) => rowHTML(p)).join(''));
    }
    if (dues.length) {
      body += section('最近截止', dues.map((x) => rowHTML(x.plan)).join(''),
        '<button class="link" data-act="go-due">全部截止</button>');
    }
    // 逾期不塞进今天页，只留一条和列表同形的入口，避免每天一打开就被旧账追着
    if (overdue.length) {
      body += `<section class="sec"><div class="sec-body">
        <div class="row tail-row" data-act="go-due">
          <div class="row-body">
            <div class="row-title">有 ${overdue.length} 条逾期没处理</div>
            <div class="row-meta">处理完这条入口就会消失</div>
          </div>
          <span class="chev" aria-hidden="true">›</span>
        </div></div></section>`;
    }

    return `<div class="page">
      <header class="hero">
        <div class="hero-top">
          <span class="hero-week">${weekCN(day)}</span>
          <span class="hero-nav">
            <button class="icon-btn" data-act="day-move" data-d="-1" aria-label="前一天">‹</button>
            ${isToday ? '<span class="hero-pill">今天</span>' : '<button class="hero-pill" data-act="day-today">回到今天</button>'}
            <button class="icon-btn" data-act="day-move" data-d="1" aria-label="后一天">›</button>
          </span>
        </div>
        <h1 class="hero-date">${heroDay(day)}</h1>
        <div class="hero-sub">${st.total ? '完成 ' + st.done + '/' + st.total + ' · ' : ''}专注 ${M.fmtMinutes(st.ms)}</div>
      </header>
      ${body}
      <button class="fab" data-act="new" aria-label="新建">＋</button>
    </div>`;
  }

  // ── 任务 ──
  function pageTasks() {
    const db = state.db;
    const seg = state.tasksSeg === 'due' ? 'due' : 'inbox';
    const segHTML = `<div class="seg">${[['inbox', '待办集'], ['due', '截止']].map((x) => (
      `<button class="${seg === x[0] ? 'on' : ''}" data-act="tasks-seg" data-seg="${x[0]}">${x[1]}</button>`
    )).join('')}</div>`;

    const top = M.plansOf(db).filter((p) => !p.parentId);
    const countDay = top.filter((p) => p.kind === 'day' && !p.done).length;
    const countLong = top.filter((p) => p.kind === 'long' && !p.done).length;
    const countInbox = top.filter((p) => p.kind === 'inbox' && !p.done).length;
    const overdue = M.overduePlans(db);
    const countDue = top.filter((p) => p.kind === 'due' && !p.done).length + overdue.filter((x) => x.plan.kind === 'day').length;
    const sub = `今天 ${countDay} · 长期 ${countLong} · 待办集 ${countInbox} · 截止 ${countDue}`;

    let body = '';
    if (seg === 'inbox') {
      const inbox = M.plansOf(db).filter((p) => p.kind === 'inbox' && !p.parentId);
      const open = inbox.filter((p) => !p.done);
      const done = inbox.filter((p) => p.done);
      const cols = M.collections(db);
      body = `<div class="quick-add">
        <input class="input" data-role="quick-add" placeholder="随手记一条，回车就加进来" autocomplete="off">
        <button class="btn small" data-act="quick-add">添加</button>
      </div>`;
      body += section('还没定时间 ' + open.length,
        open.map((p) => rowHTML(p)).join('') || emptyHTML('这里空着', '想到什么先记下来，想好了再给日子'));
      body += section('已拆成组 ' + cols.length,
        cols.map(projectCard).join('') || emptyHTML('还没有拆成组的事', '把一件大事拆成一组任务，逐条推进'),
        '<button class="link" data-act="new" data-kind="project">新建</button>');
      if (done.length) body += section('已完成 ' + done.length, done.map((p) => rowHTML(p)).join(''));
    } else {
      const dues = M.duePlans(db);
      const overdueIds = new Set(overdue.map((x) => x.plan.id));
      const open = dues.filter((p) => !p.done && !overdueIds.has(p.id));
      const done = dues.filter((p) => p.done);
      if (overdue.length) {
        body += section('逾期 ' + overdue.length,
          overdue.map((x) => rowHTML(x.plan, { base: M.todayStr() })).join(''),
          '<span class="sec-sub">按原定日子排</span>');
      }
      body += section('未结束 ' + open.length,
        open.map((p) => rowHTML(p)).join('') || emptyHTML('没有截止中的事', '给一件事设个截止日，它会出现在这里'));
      if (done.length) body += section('已结束 ' + done.length, done.map((p) => rowHTML(p)).join(''));
    }

    return `<div class="page">
      ${pageHead('任务', sub)}
      ${segHTML}
      ${body}
      <button class="fab" data-act="new" data-kind="${seg === 'due' ? 'due' : 'inbox'}" aria-label="新建">＋</button>
    </div>`;
  }

  function projectCard(p) {
    const db = state.db;
    const pr = M.progressOf(db, p);
    const kids = M.childrenOf(db, p.id);
    const open = kids.filter((k) => !k.done).length;
    return `<button class="pcard" data-act="open" data-id="${p.id}">
      <div class="pcard-top"><span class="pcard-name">${esc(p.title)}</span><span class="pcard-rate">${pr.done}/${pr.total}</span></div>
      ${bar(pr.rate)}
      <div class="pcard-meta">${kids.length ? '还剩 ' + open + ' 个子任务' : '还没有子任务'}${p.done ? ' · 已完成' : ''}</div>
    </button>`;
  }

  // ── 记录 ──
  function pageRecord() {
    const seg = state.recordSeg;
    const segHTML = `<div class="seg">${[['timeline', '时间线'], ['review', '回顾']].map((x) => (
      `<button class="${seg === x[0] ? 'on' : ''}" data-act="record-seg" data-seg="${x[0]}">${x[1]}</button>`
    )).join('')}</div>`;
    return `<div class="page">
      ${pageHead('记录', seg === 'timeline' ? '只显示今天' : '翻看其他日子')}
      ${segHTML}
      ${seg === 'timeline' ? timelineHTML() : reviewHTML()}
      ${seg === 'timeline' ? '<button class="fab" data-act="note-new" aria-label="记一条">＋</button>' : ''}
    </div>`;
  }

  /** 某一天的全部记录，按时间倒序 */
  function rowsOfDay(day) {
    const db = state.db;
    const rows = [];
    M.alive(db.timelogs).forEach((r) => {
      if (M.dayOf(r.startAt) !== day) return;
      const p = M.getPlan(db, r.planId);
      rows.push({ at: r.startAt, end: r.endAt, type: 'log', id: r.id, plan: p, ms: r.durationMs });
    });
    M.alive(db.notes).forEach((n) => {
      if (M.dayOf(n.at) !== day) return;
      rows.push({ at: n.at, type: 'note', id: n.id, text: n.text });
    });
    rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    // 同一天里内容完全一样的随手记并排出现，看起来像 bug：合并成一条并标次数
    const out = [];
    const seen = new Map();
    rows.forEach((r) => {
      if (r.type !== 'note') { out.push(r); return; }
      const key = r.text;
      if (seen.has(key)) { seen.get(key).times += 1; return; }
      const item = Object.assign({}, r, { times: 1 });
      seen.set(key, item);
      out.push(item);
    });
    return out;
  }

  /** 有记录的日子（不含今天），倒序 */
  function recordDays() {
    const db = state.db;
    const today = M.todayStr();
    const set = new Set();
    M.alive(db.timelogs).forEach((r) => { const d = M.dayOf(r.startAt); if (d && d !== today) set.add(d); });
    M.alive(db.notes).forEach((n) => { const d = M.dayOf(n.at); if (d && d !== today) set.add(d); });
    (db.daily || []).forEach((n) => { if (n.day && n.text && n.text.trim() && n.day !== today) set.add(n.day); });
    return Array.from(set).sort().reverse();
  }

  function timelineHTML() {
    const day = M.todayStr();
    const rows = rowsOfDay(day);
    if (!rows.length) {
      const others = recordDays();
      return `<section class="sec"><div class="sec-body">${emptyHTML('今天还没有记录', '计时结束后会自动留一条，也可以点 ＋ 随手记')}</div></section>` +
        (others.length ? `<div class="tail-link"><button class="link" data-act="record-seg" data-seg="review">有 ${others.length} 天有记录，去回顾看看 ›</button></div>` : '');
    }
    return `<section class="sec">
      <div class="sec-head"><h2>${fmtDay(day)}</h2><span class="sec-sub">${rows.length} 条</span></div>
      <div class="tl">${rows.map(tlItem).join('')}</div>
    </section>`;
  }

  function tlItem(r) {
    if (r.type === 'log') {
      const title = r.plan ? r.plan.title : '已删除的计划';
      const a = M.hhmm(r.at);
      const b = M.hhmm(r.end || '');
      return `<div class="tl-item">
        <span class="tl-time">${a}</span><span class="tl-dot log"></span>
        <div class="tl-body" data-act="${r.plan ? 'open' : 'noop'}" data-id="${r.plan ? r.plan.id : ''}">
          <div class="tl-title">${esc(title)}</div>
          <div class="tl-meta">${a}${b ? '–' + b : ''} · ${M.fmtMinutes(r.ms)}</div>
        </div>
      </div>`;
    }
    const t = M.hhmm(r.at);
    return `<div class="tl-item">
      <span class="tl-time">${t}</span><span class="tl-dot note"></span>
      <div class="tl-body" data-act="note-edit" data-id="${r.id}">
        <div class="tl-title">${esc(r.text)}</div>
        <div class="tl-meta">随手记${r.times > 1 ? ' · 同样内容 ' + r.times + ' 次' : ''}</div>
      </div>
    </div>`;
  }

  function reviewHTML() {
    const db = state.db;
    const days = recordDays();
    const today = M.todayStr();
    let day = state.reviewDay;
    if (!day || day === today) day = days.length ? days[0] : M.addDays(today, -1);
    state.reviewDay = day;
    const text = M.getDaily(db, day);
    const ps = M.dayPlans(db, day);
    const done = ps.filter((p) => p.done);
    const rows = rowsOfDay(day);
    return `<section class="sec">
      <div class="sec-head">
        <button class="icon-btn" data-act="review-move" data-d="-1" aria-label="前一天">‹</button>
        <h2>${fmtDay(day, true)}</h2>
        <button class="icon-btn" data-act="review-move" data-d="1" aria-label="后一天">›</button>
      </div>
      ${days.length ? `<div class="daychips">${days.slice(0, 12).map((d) => (
        `<button class="chip${d === day ? ' on' : ''}" data-act="review-pick" data-day="${d}">${monthDay(d)}</button>`
      )).join('')}</div>` : ''}
      <textarea class="input area" data-role="daily" placeholder="这天怎么样？">${esc(text)}</textarea>
      <div class="hint">输入后自动保存</div>
    </section>
    ${section('当天记录 ' + rows.length, rows.length ? `<div class="tl">${rows.map(tlItem).join('')}</div>` : emptyHTML('这天没有记录'))}
    ${section('当天完成 ' + done.length, done.map((p) => rowHTML(p, { base: day })).join('') || emptyHTML('这天还没有完成的计划'))}`;
  }

  // ── 统计 ──
  function period(span, anchor) {
    const db = state.db;
    if (span === 'year') {
      const y = anchor.slice(0, 4);
      const days = [];
      for (let m = 0; m < 12; m++) {
        const n = new Date(Number(y), m + 1, 0).getDate();
        for (let i = 1; i <= n; i++) days.push(y + '-' + pad2(m + 1) + '-' + pad2(i));
      }
      const keys = [];
      for (let m = 0; m < 12; m++) keys.push(y + '-' + pad2(m + 1));
      return { days, keys, mode: 'month' };
    }
    const days = M.rangeDays(span, anchor, db.settings.weekStart);
    return { days, keys: days, mode: 'day' };
  }

  function hourly(day) {
    const out = new Array(24).fill(0);
    M.alive(state.db.timelogs).forEach((r) => {
      if (M.dayOf(r.startAt) !== day) return;
      const h = new Date(r.startAt).getHours();
      if (h >= 0 && h < 24) out[h] += Number(r.durationMs) || 0;
    });
    const t = M.activeTimer(state.db);
    if (t && M.dayOf(t.timer.startedAt) === day) {
      const h = new Date(t.timer.startedAt).getHours();
      out[h] += M.elapsedMs(t);
    }
    return out;
  }

  function pageStats() {
    const span = state.statsSpan;
    const anchor = state.statsAnchor;
    const segHTML = `<div class="seg">${[['day', '日'], ['week', '周'], ['month', '月'], ['year', '年']].map((x) => (
      `<button class="${span === x[0] ? 'on' : ''}" data-act="stats-span" data-span="${x[0]}">${x[1]}</button>`
    )).join('')}</div>`;

    const per = period(span, anchor);
    const buckets = span === 'day'
      ? hourly(anchor).map((ms, i) => ({ key: String(i), ms }))
      : M.minutesByBucket(state.db, per.keys, per.mode);
    const total = buckets.reduce((a, b) => a + b.ms, 0);
    const done = M.completion(state.db, per.days);
    const active = M.activeDays(state.db, per.days);
    const st = M.streak(state.db);
    const cats = M.categoryTotals(state.db, per.days);
    const catMax = cats.length ? cats[0].ms : 0;
    const max = Math.max.apply(null, buckets.map((b) => b.ms).concat([1]));

    const label = (k) => {
      if (span === 'year') return Number(k.slice(5)) + '月';
      if (span === 'day') return k + '时';
      const d = k.slice(8);
      return String(Number(d)) + '日';
    };
    const showEvery = span === 'month' ? 5 : span === 'year' ? 2 : span === 'week' ? 1 : 4;

    const bars = buckets.map((b, i) => `<div class="bar" title="${label(b.key)} ${M.fmtMinutes(b.ms)}">
      <i class="track"></i>
      <i class="val" style="height:${b.ms ? Math.max(2, Math.round((b.ms / max) * 100)) : 0}%"></i>
      <span>${i % showEvery === 0 ? label(b.key) : ''}</span>
    </div>`).join('');
    const emptyBars = total === 0;

    const periodText = span === 'day' ? fmtDay(anchor, true)
      : span === 'year' ? anchor.slice(0, 4) + '年'
        : span === 'month' ? fmtMonth(anchor)
          : fmtDay(M.rangeDays(span, anchor, state.db.settings.weekStart)[0]) + ' 起';

    return `<div class="page">
      ${pageHead('统计', '时长、完成率与连续天数')}
      ${segHTML}
      <div class="stat-nav">
        <button class="icon-btn" data-act="stats-move" data-d="-1">‹</button>
        <span>${periodText}</span>
        <button class="icon-btn" data-act="stats-move" data-d="1">›</button>
      </div>
      <div class="stat-grid">
        <div class="stat"><b>${M.fmtMinutes(total)}</b><span>总时长</span></div>
        <div class="stat"><b>${done.total ? Math.round(done.rate * 100) : 0}%</b><span>完成率</span></div>
        <div class="stat"><b>${active}</b><span>活跃天数</span></div>
        <div class="stat"><b>${st.cur}</b><span>连续天数</span></div>
      </div>
      ${section('分布', `<div class="bars${emptyBars ? ' is-empty' : ''}">${bars}</div>
        ${emptyBars ? '<div class="bars-note">这段时间还没有计时，灰条是每个时间格的位置</div>' : ''}`)}
      ${section('分类', cats.length ? `<div class="cats">${cats.map((c) => `<div class="cat">
        <div class="cat-top"><span>${esc(c.name)}</span><b>${M.fmtMinutes(c.ms)}</b></div>
        <div class="cat-bar"><i style="width:${catMax ? Math.round(c.ms / catMax * 100) : 0}%"></i></div>
      </div>`).join('')}</div>` : emptyHTML('还没有计时记录', '完成一次计时后，这里会按分类统计'))}
    </div>`;
  }

  // ── 设置 ──
  function srow(label, value, act, extra) {
    return `<button class="srow" data-act="${act}">
      <span class="srow-l">${esc(label)}</span>
      <span class="srow-v">${esc(value)}</span>
      ${extra || '<span class="chev">›</span>'}
    </button>`;
  }
  function switchRow(label, on, act) {
    return `<div class="srow"><span class="srow-l">${esc(label)}</span>
      <button class="switch${on ? ' on' : ''}" data-act="${act}" aria-pressed="${on}"><i></i></button></div>`;
  }
  function sgroup(title, body) {
    return `<section class="sgroup"><div class="sgroup-t">${esc(title)}</div>${body}</section>`;
  }

  function pageSettings() {
    const s = state.db.settings;
    const skinName = s.skin === 'card' ? '卡片' : '扁平';
    const weekName = ['周日', '周一', '周六'][[0, 1, 6].indexOf(s.weekStart)];
    const ver = appVersion();
    return `<div class="page">
      ${pageHead('设置', P.isApp() ? 'Android 客户端' : '浏览器预览')}
      ${sgroup('外观',
        srow('皮肤', skinName, 'skin') +
        srow('昵称', s.name || '未设置', 'name')
      )}
      ${sgroup('计划',
        srow('每日容量', s.capacity ? M.fmtMinutes(s.capacity * 60000) : '未设置', 'capacity') +
        srow('一周开始', weekName, 'weekstart') +
        switchRow('提醒', s.remind, 'remind') +
        srow('提前提醒', s.remindAhead + ' 分钟', 'ahead')
      )}
      ${sgroup('数据',
        srow('导出备份', '', 'backup') +
        srow('导入备份', '', 'import') +
        srow('迁移向导', '从 1.x 迁移', 'migrate')
      )}
      ${sgroup('危险操作',
        `<button class="srow danger" data-act="wipe"><span class="srow-l">清空全部数据</span><span class="chev">›</span></button>`
      )}
      ${sgroup('应用',
        srow('版本', ver, 'version') +
        srow('检查更新', P.isApp() ? '' : '仅 App 内可用', 'update') +
        srow('环境检测', '', 'env') +
        srow('运行日志', '', 'logs') +
        srow('局域网同步', P.isApp() ? '' : '仅 App 内可用', 'lan')
      )}
      <div class="foot">每日计划 ${esc(ver)} · 数据只存在本机</div>
    </div>`;
  }

  // ── 浮层 ──
  function showVeil() {
    const v = $('#veil');
    v.hidden = false;
    requestAnimationFrame(() => v.classList.add('on'));
  }
  function hideVeil() {
    const v = $('#veil');
    v.classList.remove('on');
    setTimeout(() => { v.hidden = true; }, 160);
    state.detail = null;
    if (String(location.hash || '').indexOf('#plan/') === 0) history.replaceState(null, '', '#' + state.view);
  }

  function openSheet(html) {
    state.detail = null;
    const sheet = $('#sheet');
    sheet.innerHTML = html;
    sheet.scrollTop = 0;
    showVeil();
  }
  function closeSheet() { hideVeil(); }

  // ── 详情 ──
  /** 新建时只问「什么时候」，容器（拆成组）不在类型里出现 */
  const TIME_KINDS = [['day', '今天'], ['due', '截止'], ['long', '长期'], ['inbox', '暂不安排']];

  function openDetail(id, preset) {
    const db = state.db;
    if (!id) {
      const kind = (preset && preset.kind) || 'day';
      const base = M.normalizePlan({
        id: 'tmp-' + Date.now(), kind,
        title: '', note: '',
        startDay: kind === 'day' ? state.day : (kind === 'long' ? M.todayStr() : null),
        endDay: kind === 'day' ? state.day : null,
        todayAt: kind === 'day' ? state.day : null,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      }, db);
      state.detail = { isNew: true, data: base, original: null, dirty: false, restored: false, cal: null, more: false, err: '' };
    } else {
      const p = M.getPlan(db, id);
      if (!p) return;
      const copy = JSON.parse(JSON.stringify(p));
      state.detail = { isNew: false, data: copy, original: JSON.parse(JSON.stringify(p)), dirty: false, restored: false, cal: null, more: false, err: '' };
      const d = readDraft(id);
      if (d) {
        state.detail.data = Object.assign(state.detail.data, d.data);
        state.detail.restored = true;
      }
    }
    renderDetail();
    showVeil();
  }

  function timeChips(p) {
    return `<div class="chips">${TIME_KINDS.map((k) => (
      `<button class="chip${p.kind === k[0] ? ' on' : ''}" data-act="kind" data-kind="${k[0]}">${k[1]}</button>`
    )).join('')}</div>`;
  }

  /** 常用的几天，点一下就填好，省得开日历翻 */
  function quickDays(which) {
    const today = M.todayStr();
    const wd = new Date(today + 'T00:00:00').getDay();
    const toMon = ((8 - wd) % 7) || 7;
    const list = [
      ['今天', today],
      ['明天', M.addDays(today, 1)],
      ['后天', M.addDays(today, 2)],
      ['下周一', M.addDays(today, toMon)],
    ];
    return `<div class="qdays">${list.map((x) => (
      `<button class="qday" data-act="cal-quick" data-which="${which}" data-day="${x[1]}">${x[0]}</button>`
    )).join('')}</div>`;
  }

  function dateRow(label, value, which, opts) {
    opts = opts || {};
    return `<div class="frow frow-date"><span class="flabel">${label}</span>
      <div class="fmain">
        <div class="fline">
          <button class="fvalue${value ? '' : (opts.required ? ' is-empty' : ' is-blank')}" data-act="cal-open" data-which="${which}">${value || opts.empty || '选择日期'}</button>
          ${opts.extra || ''}
        </div>
        ${opts.quick ? quickDays(which) : ''}
      </div></div>`;
  }

  function calendarHTML(detail) {
    const cal = detail.cal;
    const [y, m] = cal.month.split('-').map(Number);
    const first = cal.month + '-01';
    const offset = (new Date(first + 'T00:00:00').getDay() - state.db.settings.weekStart + 7) % 7;
    const nDays = new Date(y, m, 0).getDate();
    const today = M.todayStr();
    const cur = detail.data[cal.which] ? detail.data[cal.which].slice(0, 10) : '';
    let cells = '';
    for (let i = 0; i < offset; i++) cells += '<span class="cal-blank"></span>';
    for (let d = 1; d <= nDays; d++) {
      const day = cal.month + '-' + pad2(d);
      cells += `<button class="cal-d${day === cur ? ' on' : ''}${day === today ? ' today' : ''}" data-act="cal-pick" data-day="${day}">${d}</button>`;
    }
    const weeks = [];
    for (let i = 0; i < 7; i++) weeks.push(M.WEEK_CN[(i + state.db.settings.weekStart) % 7]);
    return `<div class="cal">
      <div class="cal-head">
        <button class="icon-btn" data-act="cal-move" data-d="-1">‹</button>
        <span>${y} 年 ${m} 月</span>
        <button class="icon-btn" data-act="cal-move" data-d="1">›</button>
      </div>
      <div class="cal-week">${weeks.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-foot"><button class="link" data-act="cal-today">今天</button><button class="link" data-act="cal-close">收起</button></div>
    </div>`;
  }

  function renderDetail() {
    const d = state.detail;
    if (!d) return;
    const db = state.db;
    const p = d.data;
    const kids = d.isNew ? [] : M.childrenOf(db, p.id);
    const isLeaf = kids.length === 0;
    const parent = p.parentId ? M.getPlan(db, p.parentId) : null;
    const groupList = M.groupsOf(db, parent && parent.kind === 'project' ? parent.id : null);
    const projects = M.collections(db).filter((x) => x.id !== p.id);
    const progress = d.isNew ? [] : M.alive(db.progress).filter((r) => r.planId === p.id);
    const ms = d.isNew ? 0 : totalMs(p.id);
    const running = !!(p.timer && p.timer.startedAt);
    const isProject = p.kind === 'project';

    let dates = '';
    if (p.kind === 'day') {
      dates = dateRow('日期', p.startDay ? fmtDay(p.startDay) : '', 'startDay', { quick: true });
    } else if (p.kind === 'long') {
      dates = dateRow('开始', p.startDay ? fmtDay(p.startDay) : '', 'startDay', { quick: true }) +
        dateRow('结束', p.endDay ? fmtDay(p.endDay) : '', 'endDay', {
          empty: '不设结束',
          extra: p.endDay ? '<button class="link" data-act="end-clear">不设结束</button>' : '',
        });
    } else if (p.kind === 'due') {
      const dd = p.due ? p.due.slice(0, 10) : '';
      const tt = p.due && p.due.length >= 16 ? p.due.slice(11, 16) : '';
      dates = dateRow('截止日', dd ? fmtDay(dd) : '', 'dueDay', { required: true, empty: '必填，选一个日期', quick: true }) +
        `<div class="frow"><span class="flabel">时间</span>
          <input class="finput" data-field="dueTime" value="${esc(tt === '00:00' ? '' : tt)}" placeholder="可选，HH:mm" inputmode="numeric"></div>`;
    }

    const titleOk = !!String(p.title || '').trim();
    const html = `<div class="sheet-head">
      <button class="btn-text" data-act="detail-cancel">取消</button>
      <span class="sheet-title">${d.isNew ? '新建' : '详情'}</span>
      <button class="btn-text${titleOk ? '' : ' is-off'}" data-act="detail-save"${titleOk ? '' : ' aria-disabled="true"'}>保存</button>
    </div>
    <div class="sheet-body">
      ${d.restored ? `<div class="banner">已恢复未保存的草稿<button class="link" data-act="draft-drop">放弃草稿</button></div>` : ''}
      <input class="input title-input" data-field="title" value="${esc(p.title)}" placeholder="要做什么？" autocomplete="off">
      ${isProject ? '<div class="hint">这是「拆成组」的事：它自己不计时、不算完成，用来装一组子任务。</div>' : timeChips(p)}
      <div class="cond">${dates || '<div class="hint">不设时间，先记下来；想好了再回来给日子。</div>'}</div>
      ${d.err ? `<div class="ferr">${esc(d.err)}</div>` : ''}
      ${d.cal ? calendarHTML(d) : ''}
      ${!d.isNew && isLeaf ? `<div class="subsec exec">
        <div class="subhead"><span>执行</span><b>${ms ? M.fmtMinutes(ms) : '还没计时'}</b></div>
        <button class="btn${running ? ' danger' : ''}" data-act="detail-timer" data-id="${p.id}">${running ? '停止计时 ' + M.fmtClock(M.elapsedMs(p)) : '开始计时'}</button>
        <div class="subhead" style="margin-top:14px"><span>进度</span><b>${progress.length} 条</b></div>
        ${progress.map((r) => `<div class="prow"><span>${esc(r.content)}</span><button class="del" data-act="progress-del" data-id="${r.id}">×</button></div>`).join('')}
        <div class="inline-add"><input class="input" data-role="progress-input" placeholder="记一条进度"><button class="btn small" data-act="progress-add">添加</button></div>
      </div>` : ''}
      <button class="more-toggle" data-act="detail-more">${d.more ? '收起更多选项' : '更多选项（分类 / 所属 / 提醒 / 备注）'}</button>
      ${d.more ? `<div class="more-box">
        ${!isProject ? `<div class="frow"><span class="flabel">分类</span>
          <select class="finput" data-field="groupId">
            <option value="">不分类</option>
            ${groupList.map((g) => `<option value="${g.id}"${p.groupId === g.id ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
          <button class="mini" data-act="group-add" aria-label="新建分类">＋</button></div>` : ''}
        ${!isProject ? `<div class="frow"><span class="flabel">所属</span>
          <select class="finput" data-field="parentId">
            <option value="">独立</option>
            ${projects.map((x) => `<option value="${x.id}"${p.parentId === x.id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}
          </select></div>` : ''}
        <div class="frow"><span class="flabel">提醒</span>
          <button class="switch${p.remind ? ' on' : ''}" data-act="detail-remind"><i></i></button></div>
        <textarea class="input area" data-field="note" placeholder="备注">${esc(p.note)}</textarea>
      </div>` : ''}
      ${!d.isNew && kids.length ? `<div class="subsec">
        <div class="subhead"><span>子任务</span><b>${kids.length}</b></div>
        ${kids.map((k) => rowHTML(k, { compact: true })).join('')}
      </div>` : ''}
      ${!d.isNew && M.canAddChild(db, p) ? `<button class="btn ghost" data-act="child-add" data-id="${p.id}">添加子任务</button>` : ''}
      ${!d.isNew ? `<button class="btn text-danger" data-act="detail-delete" data-id="${p.id}">删除</button>` : ''}
    </div>`;
    const sheet = $('#sheet');
    const keepScroll = sheet.scrollTop;
    sheet.innerHTML = html;
    sheet.scrollTop = keepScroll;
  }

  function syncDetail() {
    const d = state.detail;
    if (!d) return;
    $$('[data-field]', $('#sheet')).forEach((el) => {
      const f = el.dataset.field;
      if (f === 'dueTime') return;
      d.data[f] = el.value;
    });
    const t = $('[data-field="dueTime"]', $('#sheet'));
    if (t && d.data.kind === 'due') {
      const day = (d.data.due || '').slice(0, 10) || d.data.dueDay || '';
      const time = t.value.trim();
      d.data.due = day ? day + (time ? 'T' + time : 'T00:00') : null;
    }
  }

  function closeDetail(commit) {
    const d = state.detail;
    if (!d) { hideVeil(); return; }
    if (commit !== false) commitDetail();
    else hideVeil();
  }

  /** 取消＝放弃这次改动：新建的直接关掉，已有的丢掉草稿回到原样 */
  function cancelDetail() {
    const d = state.detail;
    if (!d) { hideVeil(); return; }
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    if (!d.isNew) dropDraft(d.data.id);
    hideVeil();
  }

  function commitDetail() {
    const d = state.detail;
    if (!d) { hideVeil(); return; }
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    syncDetail();
    const p = d.data;
    let title = String(p.title || '').trim();
    if (!title) {
      // 标题空：新建直接挡回去并提示，不再静默关掉；已有计划保留原标题
      if (d.isNew) { d.err = '先写一句要做什么'; renderDetail(); return; }
      title = d.original.title;
      p.title = title;
    }
    if (p.kind === 'due' && !p.due) {
      d.err = '截止类型要先选一个截止日';
      renderDetail();
      return;
    }
    if (p.kind === 'long' && p.startDay && p.endDay && p.endDay < p.startDay) {
      d.err = '结束日不能早于开始日';
      renderDetail();
      return;
    }
    d.err = '';
    const db = state.db;
    const patch = {
      kind: p.kind, title, note: p.note, groupId: p.groupId || null, parentId: p.parentId || null,
      due: p.kind === 'due' ? p.due : null,
      startDay: p.startDay, endDay: p.endDay,
      todayAt: p.kind === 'day' ? (p.startDay || null) : null,
      remind: p.remind !== false,
    };
    let saved;
    if (d.isNew) {
      saved = M.createPlan(db, patch);
      if (!saved) { toast('保存失败'); return; }
    } else {
      saved = M.updatePlan(db, p.id, patch);
      if (!saved) { toast('保存失败'); return; }
    }
    save(['plans', 'meta']);
    if (!d.isNew) dropDraft(p.id);
    hideVeil();
    render();
    if (d.isNew) toast('已添加');
  }

  function deleteDetail() {
    const d = state.detail;
    if (!d || d.isNew) return;
    const p = d.data;
    ask('删除这条计划？', p.title, '删除').then((ok) => {
      if (!ok) return;
      const n = M.softDelete(state.db, p.id);
      save(['plans']);
      dropDraft(p.id);
      hideVeil();
      render();
      toast(n > 1 ? '已删除 ' + n + ' 条（含子任务）' : '已删除');
    });
  }

  function addChild(parentId) {
    const parent = M.getPlan(state.db, parentId);
    if (!parent) return;
    askText('添加子任务', '子任务标题', '').then((name) => {
      if (!name || !name.trim()) return;
      const child = M.createPlan(state.db, {
        kind: 'inbox', title: name.trim(), parentId,
        groupId: parent.groupId || null,
      });
      if (!child) { toast('添加失败'); return; }
      save(['plans']);
      renderDetail();
      toast('已添加子任务');
    });
  }

  /** 待办集顶部的随手记：写完回车直接进「还没定时间」，不用开浮层 */
  function quickAdd() {
    const input = $('[data-role="quick-add"]');
    if (!input) return;
    const title = String(input.value || '').trim();
    if (!title) { input.focus(); return; }
    const p = M.createPlan(state.db, { kind: 'inbox', title });
    if (!p) { toast('添加失败'); return; }
    save(['plans']);
    render();
    const again = $('[data-role="quick-add"]');
    if (again) again.focus();
    toast('已加到待办集');
  }

  // ── 草稿 ──
  const DRAFT_PREFIX = 'planbook.v2.draft.';
  const DRAFT_TTL = 7 * 86400000;
  const DRAFT_MAX = 20;
  let draftTimer = null;

  function draftKey(id) { return DRAFT_PREFIX + id; }
  function saveDraftSoon() {
    const d = state.detail;
    if (!d || d.isNew) return;
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      try {
        const data = { title: d.data.title, note: d.data.note, kind: d.data.kind, startDay: d.data.startDay, endDay: d.data.endDay, due: d.data.due, groupId: d.data.groupId, parentId: d.data.parentId, remind: d.data.remind !== false };
        localStorage.setItem(draftKey(d.data.id), JSON.stringify({ at: Date.now(), data }));
      } catch (e) { }
    }, 400);
  }
  function readDraft(id) {
    try {
      const raw = localStorage.getItem(draftKey(id));
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || !d.at || Date.now() - d.at > DRAFT_TTL) { localStorage.removeItem(draftKey(id)); return null; }
      return d;
    } catch (e) { return null; }
  }
  function dropDraft(id) {
    try { localStorage.removeItem(draftKey(id)); } catch (e) { }
  }
  function cleanupDrafts() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(DRAFT_PREFIX) === 0) keys.push(k);
      }
      const items = keys.map((k) => {
        let at = 0;
        try { at = JSON.parse(localStorage.getItem(k)).at || 0; } catch (e) { }
        return { k, at };
      }).sort((a, b) => b.at - a.at);
      items.forEach((x, i) => {
        if (i >= DRAFT_MAX || Date.now() - x.at > DRAFT_TTL) localStorage.removeItem(x.k);
      });
    } catch (e) { }
  }

  // ── 保存与提醒 ──
  function save(keys) {
    S.save(state.db, keys);
    syncReminders();
    lanSnapshot();
  }
  function syncReminders() {
    if (!P.isApp()) return;
    const list = M.duePlans(state.db)
      .filter((p) => !p.done && p.remind !== false && p.due)
      .slice(0, 64)
      .map((p) => ({ id: p.id, due: p.due, title: p.title }));
    P.setReminders(list);
  }

  /** 把当前库推给壳子，别的设备来拉时拿到的就是它 */
  function lanSnapshot() {
    if (!P.isApp() || !P.has('lanSetSnapshot')) return;
    try { P.lanSetSnapshot(JSON.stringify(state.db)); } catch (e) { }
  }

  /** 对方推来的数据按 id 合并；同一条以 updatedAt 较新的为准 */
  function onLanMerge(payload) {
    let raw = payload;
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch (e) { return; }
    }
    if (!raw) return;
    const incoming = raw.data && raw.data.plans ? raw.data : raw;
    const remote = M.normalizeDb(incoming);
    const db = state.db;
    const mergeBy = (key) => {
      const map = new Map((db[key] || []).map((x) => [x.id, x]));
      (remote[key] || []).forEach((r) => {
        const cur = map.get(r.id);
        if (!cur) { db[key].push(r); return; }
        const a = Date.parse(cur.updatedAt || cur.createdAt || 0) || 0;
        const b = Date.parse(r.updatedAt || r.createdAt || 0) || 0;
        if (b > a) Object.assign(cur, r);
      });
    };
    ['plans', 'groups', 'progress', 'notes', 'timelogs'].forEach(mergeBy);
    const dmap = new Map((db.daily || []).map((x) => [x.day, x]));
    (remote.daily || []).forEach((r) => {
      const cur = dmap.get(r.day);
      if (!cur) { db.daily.push(r); return; }
      if ((Date.parse(r.updatedAt || 0) || 0) > (Date.parse(cur.updatedAt || 0) || 0)) Object.assign(cur, r);
    });
    S.save(db, ['plans', 'groups', 'progress', 'notes', 'daily']);
    const months = new Set(M.alive(db.timelogs).map((r) => localMonth(r.startAt)).filter(Boolean));
    months.forEach((m) => S.save(db, ['log:' + m]));
    render();
    toast('已合并对方数据');
  }

  // ── 计时条 ──
  function renderTimer() {
    const bar = $('#timerbar');
    const t = M.activeTimer(state.db);
    if (!t) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `<button class="tb-main" data-act="open" data-id="${t.id}">
        <span class="tb-dot"></span><span class="tb-title">${esc(t.title)}</span>
        <span class="tb-time" id="tbTime">${M.fmtClock(M.elapsedMs(t))}</span>
      </button>
      <button class="tb-stop" data-act="timer-stop" data-id="${t.id}">停止</button>`;
  }

  function startTick() {
    if (state.tick) clearInterval(state.tick);
    state.tick = setInterval(() => {
      const t = M.activeTimer(state.db);
      const el = $('#tbTime');
      if (t && el) el.textContent = M.fmtClock(M.elapsedMs(t));
    }, 1000);
  }

  // ── 通用弹层 ──
  function ask(title, text, okText) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal';
      box.innerHTML = `<div class="modal-card">
        <div class="modal-t">${esc(title)}</div>
        ${text ? `<div class="modal-x">${esc(text)}</div>` : ''}
        <div class="modal-b"><button class="btn ghost" data-r="0">取消</button><button class="btn danger" data-r="1">${esc(okText || '确定')}</button></div>
      </div>`;
      document.body.appendChild(box);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        box.remove();
        resolve(b.dataset.r === '1');
      });
    });
  }

  /** 应用内输入：替代 window.prompt，避免出现「https://app.local 的网页显示」 */
  function askText(title, hint, value, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal';
      box.innerHTML = `<div class="modal-card">
        <div class="modal-t">${esc(title)}</div>
        ${opts.note ? `<div class="modal-x">${esc(opts.note)}</div>` : ''}
        <input class="input" data-role="ask-input" value="${esc(value || '')}" placeholder="${esc(hint || '')}"
          ${opts.numeric ? 'inputmode="numeric"' : ''} autocomplete="off">
        <div class="modal-b"><button class="btn ghost" data-r="0">取消</button><button class="btn" data-r="1">保存</button></div>
      </div>`;
      document.body.appendChild(box);
      const input = box.querySelector('[data-role="ask-input"]');
      const done = (ok) => {
        const v = ok ? String(input.value || '') : null;
        box.remove();
        resolve(v);
      };
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (b) done(b.dataset.r === '1');
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); done(true); }
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
      });
      setTimeout(() => { try { input.focus(); input.select(); } catch (e) { } }, 60);
    });
  }

  /** 应用内单选：替代「点一下就循环切换」 */
  function askOption(title, options, current, note) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal';
      box.innerHTML = `<div class="modal-card">
        <div class="modal-t">${esc(title)}</div>
        ${note ? `<div class="modal-x">${esc(note)}</div>` : ''}
        <div class="opt-list">${options.map((o) => `
          <button class="opt${String(o[0]) === String(current) ? ' on' : ''}" data-r="${esc(String(o[0]))}">
            <span class="opt-l">${esc(o[1])}</span>${o[2] ? `<span class="opt-x">${esc(o[2])}</span>` : ''}
          </button>`).join('')}</div>
        <div class="modal-b"><button class="btn ghost" data-r="">取消</button></div>
      </div>`;
      document.body.appendChild(box);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        const v = b.dataset.r;
        box.remove();
        resolve(v === '' ? null : v);
      });
    });
  }

  // ── 动作 ──
  function toggleDone(id) {
    const p = M.getPlan(state.db, id);
    if (!p) return;
    M.setDone(state.db, id, !p.done);
    save(['plans']);
    render();
  }

  function toggleTimer(id) {
    const db = state.db;
    const p = M.getPlan(db, id);
    if (!p) return;
    if (p.timer) {
      const rec = M.stopTimer(db, id);
      if (rec) {
        save(['plans', 'settings', 'log:' + localMonth(rec.startAt)]);
        toast('已记录 ' + M.fmtMinutes(rec.durationMs));
      } else {
        save(['plans', 'settings']);
      }
    } else {
      if (M.hasChildren(db, id)) { toast('有子任务的任务不计时'); return; }
      if (!M.startTimer(db, id)) { toast('开始计时失败'); return; }
      save(['plans', 'settings']);
    }
    render();
    if (state.detail) renderDetail();
  }

  const PAGES = { today: pageToday, tasks: pageTasks, record: pageRecord, stats: pageStats, settings: pageSettings };

  // ── 事件 ──
  function bind() {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const el = e.target && e.target.closest ? e.target.closest('[data-role="quick-add"]') : null;
      if (!el) return;
      e.preventDefault();
      quickAdd();
    });
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) {
        // 点浮层外面：详情有改动时不能直接关，避免误触丢内容
        if (e.target.id === 'veil') {
          if (state.detail && (state.detail.dirty || state.detail.isNew)) {
            toast('还有没保存的内容，点「取消」放弃');
          } else {
            hideVeil();
          }
        }
        return;
      }
      const act = el.dataset.act;
      const id = el.dataset.id;
      switch (act) {
        case 'go': go(el.dataset.view); break;
        case 'go-due': state.tasksSeg = 'due'; go('tasks'); break;
        case 'new': openDetail(null, { kind: el.dataset.kind || (state.view === 'tasks' ? 'inbox' : 'day') }); break;
        case 'open': openDetail(id); break;
        case 'toggle': e.stopPropagation(); toggleDone(id); break;
        case 'timer-stop': toggleTimer(id); break;
        case 'day-move': state.day = M.addDays(state.day, Number(el.dataset.d)); render(); break;
        case 'day-today': state.day = M.todayStr(); render(); break;
        case 'tasks-seg': state.tasksSeg = el.dataset.seg; render(); break;
        case 'record-seg': state.recordSeg = el.dataset.seg; render(); break;
        case 'review-move': state.reviewDay = M.addDays(state.reviewDay || M.todayStr(), Number(el.dataset.d)); render(); break;
        case 'review-pick': state.reviewDay = el.dataset.day; render(); break;
        case 'stats-span': state.statsSpan = el.dataset.span; state.statsAnchor = M.todayStr(); render(); break;
        case 'stats-move': moveStats(Number(el.dataset.d)); break;
        case 'sheet-close': closeSheet(); break;
        case 'detail-cancel': cancelDetail(); break;
        case 'detail-save': commitDetail(); break;
        case 'detail-delete': deleteDetail(); break;
        case 'detail-remind': {
          syncDetail();
          state.detail.data.remind = !state.detail.data.remind;
          renderDetail();
          break;
        }
        case 'detail-timer': toggleTimer(id); break;
        case 'detail-more': {
          syncDetail();
          state.detail.more = !state.detail.more;
          renderDetail();
          break;
        }
        case 'end-clear': {
          syncDetail();
          state.detail.data.endDay = null;
          state.detail.dirty = true;
          saveDraftSoon();
          renderDetail();
          break;
        }
        case 'kind': {
          syncDetail();
          const p = state.detail.data;
          p.kind = el.dataset.kind;
          state.detail.err = '';
          if (p.kind === 'day') { p.startDay = state.day; p.endDay = state.day; p.due = null; }
          else if (p.kind === 'long') { p.startDay = p.startDay || M.todayStr(); p.endDay = null; p.due = null; }
          else if (p.kind === 'due') { p.startDay = null; p.endDay = null; p.due = p.due || null; }
          else if (p.kind === 'inbox') { p.startDay = null; p.endDay = null; p.due = null; p.todayAt = null; }
          state.detail.cal = null;
          renderDetail();
          break;
        }
        case 'cal-open': {
          syncDetail();
          const which = el.dataset.which;
          const cur = (state.detail.data[which] || (which === 'dueDay' ? state.detail.data.due : '') || M.todayStr()).slice(0, 10);
          state.detail.cal = { which, month: cur.slice(0, 7) };
          renderDetail();
          break;
        }
        case 'cal-move': {
          const c = state.detail.cal;
          const d = new Date(c.month + '-01T00:00:00');
          d.setMonth(d.getMonth() + Number(el.dataset.d));
          c.month = M.ymd(d).slice(0, 7);
          renderDetail();
          break;
        }
        case 'cal-pick': {
          const c = state.detail.cal;
          const day = el.dataset.day;
          if (c.which === 'dueDay') {
            const time = (state.detail.data.due || '').slice(11, 16);
            state.detail.data.due = day + 'T' + (time || '00:00');
          } else {
            state.detail.data[c.which] = day;
            if (state.detail.data.kind === 'day') state.detail.data.endDay = day;
          }
          state.detail.cal = null;
          renderDetail();
          break;
        }
        case 'cal-today': {
          const c = state.detail.cal;
          const day = M.todayStr();
          if (c.which === 'dueDay') state.detail.data.due = day + 'T' + ((state.detail.data.due || '').slice(11, 16) || '00:00');
          else { state.detail.data[c.which] = day; if (state.detail.data.kind === 'day') state.detail.data.endDay = day; }
          state.detail.cal = null;
          renderDetail();
          break;
        }
        case 'cal-close': state.detail.cal = null; renderDetail(); break;
        case 'cal-quick': {
          syncDetail();
          const which = el.dataset.which;
          const day = el.dataset.day;
          if (which === 'dueDay') {
            state.detail.data.due = day + 'T' + ((state.detail.data.due || '').slice(11, 16) || '00:00');
          } else {
            state.detail.data[which] = day;
            if (state.detail.data.kind === 'day') state.detail.data.endDay = day;
          }
          state.detail.cal = null;
          state.detail.err = '';
          state.detail.dirty = true;
          saveDraftSoon();
          renderDetail();
          break;
        }
        case 'quick-add': quickAdd(); break;
        case 'group-add': {
          syncDetail();
          const d = state.detail;
          const parent = d.data.parentId ? M.getPlan(state.db, d.data.parentId) : null;
          const projectId = parent && parent.kind === 'project' ? parent.id : null;
          askText(projectId ? '新建分类' : '新建分类', '分类名', '', { note: '分类只是给计划贴个标签，方便统计' }).then((name) => {
            if (!name || !name.trim()) return;
            const now = new Date().toISOString();
            const g = {
              id: M.nextId(state.db), name: name.trim().slice(0, 40), projectId,
              ord: (state.db.groups.length + 1) * 10, createdAt: now, updatedAt: now, deletedAt: null,
            };
            state.db.groups.push(g);
            d.data.groupId = g.id;
            save(['groups', 'meta']);
            renderDetail();
          });
          break;
        }
        case 'draft-drop': {
          const d = state.detail;
          dropDraft(d.data.id);
          if (d.original) d.data = JSON.parse(JSON.stringify(d.original));
          d.restored = false;
          renderDetail();
          toast('已放弃草稿');
          break;
        }
        case 'progress-add': addProgressFromSheet(); break;
        case 'progress-del': {
          const r = state.db.progress.find((x) => x.id === id);
          if (r) { r.deletedAt = new Date().toISOString(); save(['progress']); renderDetail(); }
          break;
        }
        case 'child-add': addChild(id); break;
        case 'note-new': openNote(null); break;
        case 'note-edit': openNote(id); break;
        case 'note-delete': {
          const n = state.db.notes.find((x) => x.id === id);
          if (n) { n.deletedAt = new Date().toISOString(); save(['notes']); closeSheet(); render(); toast('已删除'); }
          break;
        }
        case 'skin': setSkin(); break;
        case 'name': editName(); break;
        case 'capacity': editCapacity(); break;
        case 'weekstart': pickWeekStart(); break;
        case 'remind': toggleRemind(); break;
        case 'ahead': editAhead(); break;
        case 'backup': exportBackup(); break;
        case 'import': importBackup(); break;
        case 'migrate': openMigrate(); break;
        case 'wipe': wipeData(); break;
        case 'version': aboutApp(); break;
        case 'update': checkUpdate(); break;
        case 'env': openEnv(); break;
        case 'logs': openLogs(); break;
        case 'lan': openLan(); break;
        case 'noop': break;
        default: break;
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target.matches('[data-role="daily"]')) {
        M.setDaily(state.db, state.reviewDay, e.target.value);
        clearTimeout(bind._daily);
        bind._daily = setTimeout(() => save(['daily']), 400);
        return;
      }
      if (e.target.closest('#sheet') && e.target.matches('[data-field]')) {
        const f = e.target.dataset.field;
        if (f === 'dueTime') return;
        // 先把值写进工作副本，草稿才不会写成旧内容
        state.detail.data[f] = e.target.value;
        state.detail.dirty = true;
        if (f === 'title') {
          // 标题一有内容，保存按钮就亮起来
          const btn = $('[data-act="detail-save"]', $('#sheet'));
          const ok = !!String(e.target.value || '').trim();
          if (btn) { btn.classList.toggle('is-off', !ok); if (ok) btn.removeAttribute('aria-disabled'); else btn.setAttribute('aria-disabled', 'true'); }
          if (ok && state.detail.err) { state.detail.err = ''; const er = $('.ferr', $('#sheet')); if (er) er.remove(); }
        }
        saveDraftSoon();
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.closest('#sheet') && e.target.matches('[data-field]')) {
        syncDetail();
        state.detail.dirty = true;
        saveDraftSoon();
        if (e.target.tagName === 'SELECT') renderDetail();
      }
    });

    P.on('back', () => {
      if (state.detail) { closeDetail(); return true; }
      if (!$('#veil').hidden) { hideVeil(); return true; }
      if (state.view !== 'today') { go('today'); return true; }
      return false;
    });
    P.on('update', onUpdateResult);
    P.on('updateProgress', (pct) => toast('下载中 ' + pct + '%'));
    P.on('updateFailed', () => toast('安装包下载失败'));
    P.on('updateSaved', (name, path) => toast('已保存到 ' + path));
    P.on('log', (k, m) => log(k, m));
    P.on('lanMerge', onLanMerge);

    window.addEventListener('error', (e) => log('error', e.message + ' @' + (e.filename || '') + ':' + (e.lineno || '')));
    window.addEventListener('hashchange', () => {
      const h = String(location.hash || '').replace(/^#/, '');
      if (h === state.view) return;
      applyHash();
    });
    startTick();
  }

  function moveStats(dir) {
    const span = state.statsSpan;
    const a = state.statsAnchor;
    if (span === 'day') state.statsAnchor = M.addDays(a, dir);
    else if (span === 'week') state.statsAnchor = M.addDays(a, dir * 7);
    else if (span === 'month') state.statsAnchor = M.addMonths(a, dir);
    else state.statsAnchor = (Number(a.slice(0, 4)) + dir) + '-01-01';
    render();
  }

  function addProgressFromSheet() {
    const input = $('[data-role="progress-input"]', $('#sheet'));
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    const d = state.detail;
    RProgress(d.data.id, text);
    input.value = '';
    renderDetail();
  }
  function RProgress(planId, text) {
    const r = M.addProgress(state.db, planId, text);
    if (r) { save(['progress']); toast('已记录'); }
    else toast('无法添加进度');
  }

  function openNote(id) {
    const db = state.db;
    const n = id ? db.notes.find((x) => x.id === id) : null;
    openSheet(`<div class="sheet-head">
      <button class="icon-btn" data-act="sheet-close">关闭</button>
      <span class="sheet-title">${n ? '编辑记录' : '随手记'}</span>
      <button class="btn-text" data-act="note-save" data-id="${id || ''}">保存</button>
    </div>
    <div class="sheet-body">
      <textarea class="input area tall" data-role="note-text" placeholder="记点什么">${esc(n ? n.text : '')}</textarea>
      ${n ? `<button class="btn text-danger" data-act="note-delete" data-id="${n.id}">删除这条</button>` : ''}
    </div>`);
    setTimeout(() => { const t = $('[data-role="note-text"]'); if (t) t.focus(); }, 100);
    // 保存走独立监听
    const saveBtn = $('[data-act="note-save"]');
    if (saveBtn) {
      saveBtn.onclick = () => {
        const t = $('[data-role="note-text"]');
        const text = (t && t.value || '').trim();
        if (!text) { toast('内容为空'); return; }
        if (n) { n.text = text.slice(0, 1000); n.updatedAt = new Date().toISOString(); save(['notes']); }
        else { M.addNote(db, text); save(['notes']); }
        hideVeil();
        render();
      };
    }
  }

  // ── 设置动作 ──
  function setSkin() {
    const s = state.db.settings;
    askOption('皮肤', [
      ['flat', '扁平', '整页一片，列表紧贴'],
      ['card', '卡片', '每条独立成卡，留白更多'],
    ], s.skin, '换皮肤只改外观，数据不动').then((v) => {
      if (v == null || v === s.skin) return;
      s.skin = v === 'card' ? 'card' : 'flat';
      document.documentElement.dataset.skin = s.skin;
      save(['settings']);
      render();
      toast(s.skin === 'card' ? '已换成卡片皮肤' : '已换成扁平皮肤');
    });
  }
  function editName() {
    const cur = state.db.settings.name || '';
    askText('昵称', '最多 16 个字', cur, { note: '只显示在本机，不会上传' }).then((v) => {
      if (v == null) return;
      state.db.settings.name = v.trim().slice(0, 16);
      save(['settings']); render();
    });
  }
  function editCapacity() {
    const cur = state.db.settings.capacity;
    askText('每日容量', '分钟数，0 表示不计算', String(cur || 0), { numeric: true, note: '填 0 就是不算「今天排了多少」' }).then((v) => {
      if (v == null) return;
      const n = Math.max(0, Math.min(1440, Math.round(Number(v) || 0)));
      state.db.settings.capacity = n;
      save(['settings']); render();
    });
  }
  function pickWeekStart() {
    const s = state.db.settings;
    askOption('一周从哪天开始', [
      ['1', '周一', '工作日习惯'],
      ['6', '周六'],
      ['0', '周日'],
    ], s.weekStart, '影响统计页的「周」和日历的排列').then((v) => {
      if (v == null) return;
      s.weekStart = Number(v);
      save(['settings']); render();
    });
  }
  function toggleRemind() {
    const s = state.db.settings;
    s.remind = !s.remind;
    if (s.remind && P.isApp() && !P.canNotify()) P.askNotify();
    save(['settings']); render();
  }
  function editAhead() {
    const s = state.db.settings;
    askOption('提前多久提醒', [
      ['5', '5 分钟'], ['10', '10 分钟'], ['15', '15 分钟'],
      ['30', '30 分钟'], ['60', '1 小时'], ['120', '2 小时'],
    ], s.remindAhead, '只对设了截止时间的事生效').then((v) => {
      if (v == null) return;
      s.remindAhead = Number(v);
      save(['settings']); render();
    });
  }

  function exportBackup() {
    S.now(state.db).then(() => {
      const text = JSON.stringify(state.db);
      const name = 'daybook-v2-' + M.todayStr();
      let done = false;
      if (P.has('saveBackupZip')) {
        const p = P.saveBackupZip(name + '.zip', 'planbook.json', text);
        if (p) { toast('已导出到 ' + p); done = true; }
      }
      if (!done && P.has('saveBackup')) {
        const p = P.saveBackup(name + '.json', text);
        if (p) { toast('已导出到 ' + p); done = true; }
      }
      if (!done) {
        if (P.download(name + '.json', text)) toast('已下载备份');
        else toast('导出失败');
      }
    });
  }

  function importBackup() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const obj = JSON.parse(String(reader.result || ''));
          ask('用备份覆盖当前数据？', '当前数据会被替换，建议先导出一次。', '覆盖').then((ok) => {
            if (!ok) return;
            const db = Array.isArray(obj.items) ? M.migrateV1(obj) : M.normalizeDb(obj);
            S.clear();
            state.db = db;
            S.save(db);
            S.now(db);
            render();
            toast('已导入 ' + M.plansOf(db).length + ' 条计划');
          });
        } catch (e) { toast('文件不是有效的备份'); }
      };
      reader.readAsText(f);
    };
    input.click();
  }

  function wipeData() {
    ask('清空全部数据？', '计划、记录、计时都会删除，且无法恢复。', '清空').then((ok) => {
      if (!ok) return;
      S.clear();
      try { localStorage.removeItem('planbook.v1'); } catch (e) { }
      state.db = M.newDb();
      S.save(state.db);
      render();
      toast('已清空');
    });
  }

  function openMigrate() {
    let old = null;
    try { old = JSON.parse(localStorage.getItem('planbook.v1') || 'null'); } catch (e) { old = null; }
    const count = old && Array.isArray(old.items) ? old.items.length : 0;
    const cd = old && Array.isArray(old.countdowns) ? old.countdowns.length : 0;
    openSheet(`<div class="sheet-head">
      <button class="icon-btn" data-act="sheet-close">关闭</button>
      <span class="sheet-title">迁移向导</span><span></span>
    </div>
    <div class="sheet-body">
      ${old ? `<div class="panel-note">检测到旧版数据：${count} 条计划、${cd} 个截止日。迁移会覆盖当前 v2 数据，旧数据会保留在 planbook.v1 里。</div>
      <button class="btn" data-act="migrate-run">开始迁移</button>` : '<div class="empty"><div class="empty-t">没有检测到旧版数据</div><div class="empty-s">planbook.v1 不存在</div></div>'}
      <div class="panel-note">回滚：删除 v2 数据后重新加载，会再次从 v1 迁移。</div>
      <button class="btn ghost" data-act="migrate-rollback">回滚到 1.x 数据</button>
    </div>`);
    const run = $('[data-act="migrate-run"]');
    if (run) run.onclick = () => {
      ask('确认迁移？', '当前 v2 数据会被覆盖。', '迁移').then((ok) => {
        if (!ok) return;
        const db = M.migrateV1(old);
        S.clear();
        state.db = db;
        S.save(db);
        S.now(db);
        hideVeil();
        render();
        toast('迁移完成，' + M.plansOf(db).length + ' 条计划');
      });
    };
    const rb = $('[data-act="migrate-rollback"]');
    if (rb) rb.onclick = () => {
      ask('回滚到 1.x？', '会删除当前 v2 数据，重新从 v1 迁移。', '回滚').then((ok) => {
        if (!ok) return;
        S.clear();
        location.reload();
      });
    };
  }

  function aboutApp() {
    const info = P.bootInfo();
    openSheet(`<div class="sheet-head"><button class="icon-btn" data-act="sheet-close">关闭</button><span class="sheet-title">关于</span><span></span></div>
    <div class="sheet-body">
      <div class="about-name">每日计划</div>
      <div class="about-ver">${esc(appVersion())} · 数据只存在本机</div>
      <div class="kv"><span>壳版本</span><b>${esc(P.version() || '浏览器')}</b></div>
      ${info && info.readyMs ? `<div class="kv"><span>启动耗时</span><b>${info.readyMs} ms</b></div>` : ''}
    </div>`);
  }

  function checkUpdate() {
    if (!P.isApp()) { toast('更新只在 App 内可用'); return; }
    toast('正在检查更新…');
    P.check();
  }
  let updateSilent = false;
  function onUpdateResult(r) {
    if (!r) return;
    if (!r.ok) { toast('检查更新失败：' + (r.error || '网络错误')); return; }
    if (!r.hasUpdate) { toast('已是最新版本 ' + (r.current || '')); return; }
    ask('发现新版本 ' + r.tag, '现在下载并安装？', '更新').then((ok) => {
      if (!ok) return;
      if (P.has('updateNow')) P.updateNow(r.url, r.tag);
      else P.update(r.url, r.tag);
    });
  }

  function openEnv() {
    const info = P.envInfo();
    const rows = Object.keys(info || {}).map((k) => `<div class="kv"><span>${esc(k)}</span><b>${esc(typeof info[k] === 'object' ? JSON.stringify(info[k]) : info[k])}</b></div>`).join('');
    openSheet(`<div class="sheet-head"><button class="icon-btn" data-act="sheet-close">关闭</button><span class="sheet-title">环境检测</span><span></span></div>
    <div class="sheet-body">${rows || '<div class="empty"><div class="empty-t">浏览器环境</div><div class="empty-s">没有原生壳信息</div></div>'}
      <div class="kv"><span>存储占用</span><b>${Math.round(S.usage() / 1024)} KB</b></div>
    </div>`);
  }

  function openLogs() {
    const text = P.isApp() ? P.logReadAll() : (localStorage.getItem('planbook.v2.log') || '[]');
    openSheet(`<div class="sheet-head"><button class="icon-btn" data-act="sheet-close">关闭</button><span class="sheet-title">运行日志</span><span></span></div>
    <div class="sheet-body"><pre class="logbox">${esc(text || '暂无日志')}</pre></div>`);
  }

  function openLan() {
    if (!P.isApp()) { toast('局域网同步只在 App 内可用'); return; }
    const self = P.lanSelf() || {};
    const st = P.lanStatus() || {};
    openSheet(`<div class="sheet-head"><button class="icon-btn" data-act="sheet-close">关闭</button><span class="sheet-title">局域网同步</span><span></span></div>
    <div class="sheet-body">
      <div class="kv"><span>本机配对码</span><b>${esc(self.code || state.db.meta.pairCode || '')}</b></div>
      <div class="kv"><span>状态</span><b>${esc(st.state || st.status || '未启动')}</b></div>
      <div class="panel-note">两台设备连同一个 Wi-Fi，一台启动服务，另一台扫描后同步。同步前建议先导出备份。</div>
      <div class="btn-row">
        <button class="btn" data-act="lan-start">启动</button>
        <button class="btn ghost" data-act="lan-scan">扫描</button>
        <button class="btn ghost" data-act="lan-stop">停止</button>
      </div>
      <div id="lanList" class="lan-list"></div>
    </div>`);
    const list = $('#lanList');
    const paint = (arr) => {
      if (!list) return;
      list.innerHTML = (arr && arr.length ? arr : []).map((d) => `<div class="lrow"><span>${esc(d.name || d.id || '设备')}</span><button class="btn small" data-act="lan-sync" data-id="${esc(d.id || '')}">同步</button></div>`).join('') || '<div class="hint">没有发现设备</div>';
    };
    paint(P.lanDevices());
    const start = $('[data-act="lan-start"]');
    if (start) start.onclick = () => { P.lanStart(); toast('已启动'); };
    const stop = $('[data-act="lan-stop"]');
    if (stop) stop.onclick = () => { P.lanStop(); toast('已停止'); };
    const scan = $('[data-act="lan-scan"]');
    if (scan) scan.onclick = () => { P.lanScan(); setTimeout(() => paint(P.lanDevices()), 1200); };
  }

  // 局域网同步按钮在面板里，走单独监听
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="lan-sync"]');
    if (!b) return;
    const id = b.dataset.id;
    if (!id) return;
    P.lanSync(id);
    toast('开始同步…');
  });

  // ── 单元格内联按钮（详情里的进度删除等已由总委托处理）──
  void 0;

  boot();
})();
