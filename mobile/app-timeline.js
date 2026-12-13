/*! 每日计划 · 时间线（五种视图、周条、更多菜单、日历） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;
  const VIEWS = [
    { id: 'axis', name: '轴' }, { id: 'block', name: '块' }, { id: 'day', name: '日' },
    { id: 'schedule', name: '日程' }, { id: 'week', name: '周' },
  ];
  TJ.VIEWS = VIEWS;

  function viewName(id) { const v = VIEWS.find((x) => x.id === id); return v ? v.name : '轴'; }
  TJ.viewName = viewName;

  function catTag(ev) {
    const s = TJ.db.settings;
    const name = ev.catId ? M.catName(TJ.db, ev.catId) : '无分类';
    const color = ev.catId ? M.catColor(TJ.db, ev.catId) : '#C9CED6';
    const fc = s.fontColor === 'black' ? '#1b1d21' : '#fff';
    return '<span class="cat-tag" style="background:' + color + ';color:' + fc + '">' + TJ.esc(name) + '</span>';
  }
  TJ.catTag = catTag;

  function catRibbon(ev) {
    const s = TJ.db.settings;
    const name = ev.catId ? M.catName(TJ.db, ev.catId) : '无分类';
    const color = ev.catId ? M.catColor(TJ.db, ev.catId) : '#C9CED6';
    const fc = s.fontColor === 'black' ? '#1b1d21' : '#fff';
    return '<span class="cat-ribbon" style="background:' + color + ';color:' + fc + '">' + TJ.esc(name) + '</span>';
  }
  TJ.catRibbon = catRibbon;

  function tagChips(ev) {
    return (ev.tagIds || []).map((id) => {
      const t = M.tagById(TJ.db, id);
      if (!t) return '';
      return '<span class="cat-tag sm" style="' + TJ.catStyle(t.color) + '">' + TJ.esc(t.name) + '</span>';
    }).join('');
  }

  /** 跨天片段在当天结束的，结束时间显示 24:00 而不是 00:00 */
  function endClock(ev) {
    if (ev && ev._clipTail) return '24:00';
    return M.fmtClock((ev && (ev.end || ev.start)) || 0);
  }

  function evRow(ev) {
    const s = TJ.db.settings;
    const now = Date.now();
    const st = ev.status;
    const title = st === 'running'
      ? '<span class="ev-title" data-live="' + ev.id + '">' + TJ.durShort(Math.max(0, M.evEnd(ev, now) - ev.start)) + '</span>'
      : (st === 'done'
        ? '<span class="ev-title">' + TJ.durShort(M.evDuration(ev, now)) + '</span>'
        : '<span class="ev-title">' + M.fmtClockSec(ev.start) + '</span>');
    const status = st === 'todo' ? '<span class="st-tag todo">未开始</span>'
      : (st === 'running' ? '<span class="st-tag run">进行中</span>' : '');
    const note = ev.note ? '<div class="ev-note">' + TJ.esc(ev.note) + '</div>' : '';
    const btn = st === 'todo' ? '<button class="ev-btn go" data-act="ev:start" data-arg="' + ev.id + '">开始</button>'
      : (st === 'running' ? '<button class="ev-btn stop" data-act="ev:finish" data-arg="' + ev.id + '">完成</button>' : '');
    return '<div class="ev' + (st === 'running' ? ' running' : '') + (s.compact ? ' compact' : '') + '">' +
      '<div class="ev-time"><b>' + M.fmtClock(ev.start) + '</b><i>' + endClock(ev) + '</i></div>' +
      '<div class="ev-dot"></div>' +
      '<div class="ev-card" data-act="ev:edit" data-arg="' + ev.id + '">' + catRibbon(ev) +
      '<div class="ev-main">' + title + status + (s.compact ? '' : tagChips(ev)) + note + '</div>' +
      '</div>' + btn + '</div>';
  }
  TJ.evRow = evRow;

  function gapRow(g) {
    return '<div class="ev gap' + (TJ.db.settings.compact ? ' compact' : '') + '">' +
      '<div class="ev-time"><b>' + M.fmtClock(g.start) + '</b><i>' + M.fmtClock(g.end) + '</i></div>' +
      '<div class="ev-dot hollow"></div>' +
      '<div class="ev-card"><div class="ev-main"><span class="ev-title dim">未记录</span>' +
      '<span class="st-tag none">' + TJ.durShort(g.ms) + '</span></div></div></div>';
  }

  function journalCard(kind) {
    const j = M.getJournal(TJ.db, TJ.state.day, kind);
    const title = kind === 'morning' ? '晨间日志' : '夜晚总结';
    const has = j && (j.title || j.body);
    const body = has ? (j.title ? '<b>' + TJ.esc(j.title) + '</b> ' : '') + TJ.esc(j.body).slice(0, 80) : '点击输入' + title;
    return '<div class="jr" data-act="tl:journal" data-arg="' + kind + '">' +
      '<span class="jr-ico">' + TJ.icon(kind === 'morning' ? 'sun' : 'moon', 22) + '</span>' +
      '<div class="card journal"><div class="jc-t">' + title + '</div>' +
      '<div class="jc-b' + (has ? '' : ' dim') + '">' + body + '</div></div></div>';
  }

  function planCard() {
    const list = M.planToday(TJ.db, TJ.state.day);
    if (!list.length) return '';
    return '<div class="card plans"><div class="jc-t">' + TJ.icon('flag', 18) + '<span>计划打卡</span></div>' +
      list.map((x) => '<div class="plan-row"><span class="dot" style="background:' + x.plan.color + '"></span>' +
        '<span class="pn">' + TJ.esc(x.plan.title) + '</span>' +
        '<span class="pv">' + x.value + ' / ' + x.plan.target + (x.plan.type === 'duration' ? ' 分钟' : ' 次') + '</span>' +
        '<button class="btn-mini" data-act="plan:check" data-arg="' + x.plan.id + '">打卡</button></div>').join('') + '</div>';
  }

  // ── 轴视图 · 积木式 ──
  function flowTitle(ev) {
    const raw = String(ev.note || '').trim();
    const lines = raw ? raw.split(/\n+/) : [];
    return { title: lines[0] || (ev.catId ? M.catName(TJ.db, ev.catId) : '未命名记录'), note: lines.slice(1).join('\n') };
  }

  function flowEvent(ev, seq) {
    const now = Date.now();
    const st = ev.status;
    const tt = flowTitle(ev);
    const cat = ev.catId ? M.catName(TJ.db, ev.catId) : '';
    const color = ev.catId ? M.catColor(TJ.db, ev.catId) : '#A9AFBA';
    const tag = cat ? '<span class="tlf-tag" style="' + TJ.catStyle(color) + '">' + TJ.esc(cat) + '</span>' : '';
    const range = M.fmtClock(ev.start) + (ev.end ? ' – ' + endClock(ev) : '');
    const title = TJ.esc(tt.title) + (seq ? ' · 第 ' + seq + ' 段' : '');
    // 三态：待开始 / 记录中 / 已完成，文字、颜色、按钮各不相同
    const state = st === 'todo' ? '<span class="tlf-state todo">待开始</span>'
      : (st === 'running' ? '<span class="tlf-state run">记录中</span>' : '<span class="tlf-state done">已完成</span>');
    const act = st === 'todo'
      ? '<button class="tlf-act go" data-act="ev:start" data-arg="' + ev.id + '">开始</button>'
      : (st === 'running' ? '<button class="tlf-act stop" data-act="ev:finish" data-arg="' + ev.id + '">完成</button>' : '');
    let extra = '';
    if (st === 'running') extra = '<b class="tlf-live" data-live="' + ev.id + '">' + TJ.prettyDur(Math.max(0, M.evEnd(ev, now) - ev.start)) + '</b>';
    else if (st === 'done') extra = '<b class="tlf-dur">用时 ' + TJ.prettyDur(M.evDuration(ev, now)) + '</b>';
    else extra = '<i class="tlf-pending">尚未计时</i>';
    return '<div class="tlf-item' + (st === 'running' ? ' running' : '') + (st === 'done' ? ' done-item' : '') + '">' +
      '<div class="tlf-time"><b>' + M.fmtClock(ev.start) + '</b><i>' + (ev.end ? endClock(ev) : '') + '</i></div>' +
      '<div class="tlf-rail"><span class="tlf-dot' + (st === 'todo' ? ' hollow' : (st === 'done' ? ' finished' : '')) + '"' +
      (st === 'running' ? ' style="background:#16A085"' : '') + '></span></div>' +
      '<div class="tlf-card" data-act="ev:edit" data-arg="' + ev.id + '">' +
      '<div class="tlf-head"><span class="tlf-title">' + title + '</span>' + state + act + '</div>' +
      '<div class="tlf-meta">' + tag + '<span>' + range + '</span>' + extra + '</div>' +
      (tt.note ? '<div class="tlf-note">' + TJ.esc(tt.note) + '</div>' : '') +
      '</div></div>';
  }

  function flowGap(g) {
    return '<div class="tlf-item tlf-gap"><div class="tlf-time"><b>' + M.fmtClock(g.start) + '</b><i>' + M.fmtClock(g.end) + '</i></div>' +
      '<div class="tlf-rail"><span class="tlf-dot hollow"></span></div>' +
      '<div class="tlf-card"><span>空档 ' + TJ.prettyDur(g.ms) + '</span>' +
      '<button class="tlf-gap-add" data-act="tl:gap:add" data-arg="' + g.start + '|' + g.end + '">＋ 补一段</button></div></div>';
  }

  function flowNow() {
    const now = Date.now();
    return '<div class="tlf-item tlf-now"><div class="tlf-time"><b>' + M.fmtClock(now) + '</b><i>现在</i></div>' +
      '<div class="tlf-rail"><span class="tlf-dot"></span></div>' +
      '<div class="tlf-card"><span class="tlf-now-ico">' + TJ.icon('plus', 16) + '</span>' +
      '<div class="tlf-now-main"><div class="tlf-now-t">添加下一段记录</div><div class="tlf-now-s">计划从 ' + M.fmtClock(now) + ' 开始</div></div>' +
      '<button class="tlf-now-add" data-act="tl:add">添加记录 →</button></div></div>';
  }

  function flowHtml() {
    const s = TJ.db.settings;
    const day = TJ.state.day;
    const today = M.dayKey(Date.now());
    const evs = M.eventsOfDay(TJ.db, day);
    const first = evs.length ? Math.min.apply(null, evs.map((e) => e.start)) : null;
    const last = evs.length ? Math.max.apply(null, evs.map((e) => M.evEnd(e, Date.now()))) : null;
    const gaps = s.showUnrecorded && evs.length
      ? M.gapsOfRange(TJ.db, M.parseDay(day), M.parseDay(day) + M.DAY)
        .filter((g) => g.start >= first && g.end <= last) : [];
    // 同名记录（含未命名）按时间顺序加「第 N 段」，仅用于展示，不写库
    const titleCount = {}, seenTitle = {};
    evs.forEach((e) => { const t = flowTitle(e).title; titleCount[t] = (titleCount[t] || 0) + 1; });
    const merged = evs.map((e) => {
      const t = flowTitle(e).title;
      seenTitle[t] = (seenTitle[t] || 0) + 1;
      const seq = titleCount[t] > 1 ? seenTitle[t] : 0;
      return { t: e.start, html: flowEvent(e, seq) };
    })
      .concat(gaps.map((g) => ({ t: g.start, html: flowGap(g) })))
      .sort((a, b) => a.t - b.t);
    if (s.reverse) merged.reverse();
    let rows = merged.map((m) => m.html).join('');
    if (!evs.length && !gaps.length) rows = '<div class="tlf-empty">这天还没有记录</div>';
    const focus = evs.reduce((sum, ev) => (ev.status === 'done' || ev.status === 'running'
      ? sum + Math.max(0, M.evEnd(ev, Date.now()) - ev.start) : sum), 0);
    return '<div class="tlf-sum"><b>' + evs.length + '</b> 段记录 <i>·</i> 专注 <b class="focus">' + TJ.prettyDur(focus) + '</b></div>' +
      '<div class="tlf-flow">' + rows + (day === today ? flowNow() : '') + '</div>';
  }

  // ── 块视图 ──
  function blockHtml() {
    const s = TJ.db.settings;
    const from = M.parseDay(TJ.state.day), to = from + M.DAY;
    const evs = M.eventsInRange(TJ.db, from, to).map((e) => M.clip(e, from, to)).filter(Boolean);
    const slot = 300000;
    const cells = [];
    for (let i = 0; i < 288; i++) {
      const t0 = from + i * slot, t1 = t0 + slot;
      let hit = null;
      for (let k = 0; k < evs.length; k++) { if (evs[k].start < t1 && evs[k].end > t0) { hit = evs[k]; break; } }
      cells.push({ i: i, ev: hit ? hit.ev : null, color: hit ? M.catColor(TJ.db, hit.ev.catId) : '' });
    }
    const rows = [];
    for (let h = 0; h < 24; h++) {
      const rowCells = cells.slice(h * 12, h * 12 + 12);
      const has = rowCells.some((c) => c.ev);
      if (s.blockCollapsed && !has) continue;
      rows.push('<div class="blk-row"><span class="blk-h">' + M.pad(h) + '</span>' +
        rowCells.map((c) => '<i class="bc' + (c.ev ? '' : ' void') + '" style="' + (c.color ? 'background:' + c.color : '') + '"' +
          (c.ev ? ' data-act="blk:cell" data-arg="' + c.ev.id + '"' : ' data-act="blk:empty" data-arg="' + c.i + '"') + '></i>').join('') + '</div>');
    }
    const catMs = {};
    evs.forEach((c) => { const k = c.ev.catId || '__none__'; catMs[k] = (catMs[k] || 0) + c.ms; });
    const open = TJ.state.blkOpen || (TJ.state.blkOpen = {});
    let chips = '';
    M.catRoots(TJ.db).forEach((r) => {
      const kids = M.catChildren(TJ.db, r.id);
      const ms = (catMs[r.id] || 0) + kids.reduce((a, k) => a + (catMs[k.id] || 0), 0);
      chips += '<div class="lg-chip" style="' + TJ.catStyle(r.color) + '"><span>' + TJ.esc(r.name) + '</span>' +
        (ms ? '<i>' + TJ.durShort(ms) + '</i>' : '') +
        (kids.length ? '<button class="lg-x" data-act="blk:open" data-arg="' + r.id + '">' + TJ.icon(open[r.id] ? 'up' : 'down', 14) + '</button>' : '') + '</div>';
      if (kids.length && open[r.id]) {
        kids.forEach((k) => {
          chips += '<div class="lg-chip sub" style="' + TJ.catStyle(k.color) + '"><span>' + TJ.esc(k.name) + '</span>' +
            (catMs[k.id] ? '<i>' + TJ.durShort(catMs[k.id]) + '</i>' : '') + '</div>';
        });
      }
    });
    if (catMs.__none__) {
      chips += '<div class="lg-chip" style="' + TJ.catStyle('#B8BDC7') + '"><span>无分类</span><i>' + TJ.durShort(catMs.__none__) + '</i></div>';
    }
    return '<div class="blk-wrap"><div class="blk-grid">' + rows.join('') + '</div>' +
      '<div class="blk-side">' +
      '<div class="blk-tools">' +
      '<button class="tb-btn' + (s.blockCollapsed ? ' on' : '') + '" data-act="blk:collapse" title="折叠全部">' + TJ.icon('collapse', 18) + '</button>' +
      '<button class="tb-btn" data-act="blk:setting" title="设置">' + TJ.icon('gear', 18) + '</button>' +
      '<button class="tb-btn" data-act="tl:add" title="编辑">' + TJ.icon('edit', 18) + '</button>' +
      '<button class="tb-btn' + (s.blockLocked ? ' on' : '') + '" data-act="blk:lock" title="锁定">' + TJ.icon('lock', 18) + '</button>' +
      '</div>' +
      '<button class="blk-leg-t" data-act="blk:legend">' + TJ.icon(s.blockShowLegend ? 'up' : 'down', 18) + '</button>' +
      (s.blockShowLegend ? '<div class="blk-legend">' + (chips || '<div class="dim">暂无分类</div>') + '</div>' : '') +
      '</div></div>';
  }

  // ── 日 / 周 / 日程 网格 ──
  const HOUR_H = 56;
  function gridHtml(mode) {
    const s = TJ.db.settings;
    const dayMs = M.parseDay(TJ.state.day);
    const cols = mode === 'day' ? 1 : 7;
    const from = mode === 'day' ? dayMs : M.weekStart(dayMs);
    const to = from + cols * M.DAY;
    const now = Date.now();
    const evs = M.eventsInRange(TJ.db, from, to, now).map((e) => M.clip(e, from, to, now)).filter(Boolean);
    const useEvs = mode === 'schedule' ? evs.filter((c) => c.ev.planned) : evs;
    let head = '';
    if (cols === 7) {
      head = '<div class="g-head"><span class="g-corner"></span>' +
        Array.from({ length: 7 }, (_, i) => {
          const d = from + i * M.DAY;
          const on = M.dayKey(d) === TJ.state.day;
          return '<span class="g-day' + (on ? ' on' : '') + '" data-act="tl:pickday" data-arg="' + M.dayKey(d) + '">' +
            M.fmtWeekday(d).replace('周', '') + '<b>' + new Date(d).getDate() + '</b></span>';
        }).join('') + '</div>';
    }
    const hours = Array.from({ length: 24 }, (_, h) =>
      '<div class="g-hour"><span class="g-h">' + M.pad(h) + ':00</span><div class="g-line"></div><div class="g-line half"></div></div>').join('');
    const colW = 100 / cols;
    let blocks = '';
    useEvs.forEach((c) => {
      const d = new Date(c.start);
      const dayIdx = cols === 7 ? Math.floor((M.startOfDay(c.start) - from) / M.DAY) : 0;
      const top = (d.getHours() * 60 + d.getMinutes()) / 60 * HOUR_H;
      const hgt = Math.max(18, c.ms / 3600000 * HOUR_H);
      const color = M.catColor(TJ.db, c.ev.catId);
      blocks += '<div class="g-ev" data-act="ev:edit" data-arg="' + c.ev.id + '" style="top:' + top + 'px;height:' + hgt + 'px;left:calc(' +
        (dayIdx * colW) + '% + 44px);width:calc(' + colW + '% - 48px);background:' + color + '">' +
        '<span class="g-ev-t">' + M.fmtClock(c.start) + ' ' + TJ.esc(c.ev.catId ? M.catName(TJ.db, c.ev.catId) : '无分类') + '</span>' +
        (c.ev.note ? '<span class="g-ev-n">' + TJ.esc(c.ev.note) + '</span>' : '') + '</div>';
    });
    let nowLine = '';
    if (now >= from && now < to) {
      const d = new Date(now);
      const top = (d.getHours() * 60 + d.getMinutes()) / 60 * HOUR_H;
      const idx = cols === 7 ? Math.floor((M.startOfDay(now) - from) / M.DAY) : 0;
      nowLine = '<div class="g-now" style="top:' + top + 'px;left:calc(' + (idx * colW) + '% + 44px);width:calc(' + colW + '% - 44px)">' +
        '<span class="g-now-t">' + M.fmtClock(now) + '</span></div>';
    }
    const extra = mode === 'schedule'
      ? '<div class="sched-bar"><button class="btn primary" data-act="sched:add">' + TJ.icon('plus', 16) + '添加时间段日程</button></div>'
      : '';
    return '<div class="grid-wrap ' + mode + '">' + head +
      '<div class="g-body" style="height:' + (24 * HOUR_H) + 'px">' + hours +
      '<div class="g-cols">' + Array.from({ length: cols }, (_, i) =>
        '<div class="g-col" data-act="grid:empty" data-arg="' + (mode + '|' + i) + '" style="width:' + colW + '%"></div>').join('') + '</div>' +
      blocks + nowLine + '</div></div>' + extra;
  }

  const WK_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function weekBarHtml() {
    const today = M.dayKey(Date.now());
    const ws = M.weekStart(M.parseDay(TJ.state.day));
    const todo = {};
    TJ.db.events.forEach((e) => { if (e.status === 'todo') { const k = M.dayKey(e.start); todo[k] = (todo[k] || 0) + 1; } });
    return '<div class="weekbar">' + Array.from({ length: 7 }, (_, i) => {
      const d = ws + i * M.DAY;
      const k = M.dayKey(d);
      const isToday = k === today;
      const on = k === TJ.state.day;
      return '<button class="wb-day' + (isToday ? ' today' : '') + (on ? ' on' : '') + '" data-act="tl:pickday" data-arg="' + k + '">' +
        '<span class="wb-w">' + WK_EN[(new Date(d).getDay() + 6) % 7] + '</span>' +
        (isToday ? '<span class="wb-today">今' + (todo[k] ? '<i>' + todo[k] + '</i>' : '') + '</span>'
          : '<span class="wb-d">' + new Date(d).getDate() + '</span>') + '</button>';
    }).join('') + '</div>';
  }

  function viewBarHtml() {
    const cur = TJ.db.settings.view;
    return '<div class="viewbar">' + VIEWS.map((v) =>
      '<button class="vb' + (v.id === cur ? ' on' : '') + '" data-act="tl:view" data-arg="' + v.id + '">' + v.name + '</button>').join('') + '</div>';
  }

  function dateNavHtml() {
    const day = TJ.state.day;
    const today = M.dayKey(Date.now());
    return '<div class="tlf-datenav"><button class="tlf-arrow" data-act="tl:prevday">' + TJ.icon('left', 18) + '</button>' +
      '<button class="tlf-datemain" data-act="tl:date"><b>' + M.fmtDateTitle(day, 'md') + '</b><span>' + M.fmtWeekday(M.parseDay(day)) + '</span>' +
      (day === today ? '<span class="tlf-pill">今天</span>' : '<span class="tlf-pill" data-act="tl:today">今天</span>') + '</button>' +
      '<button class="tlf-arrow" data-act="tl:nextday">' + TJ.icon('right', 18) + '</button></div>';
  }

  function topbarHtml() {
    return '<div class="topbar"><div class="tb-l"><span class="tb-title">时间线</span></div><div class="tb-r">' +
      '<button class="tb-btn" data-act="tl:date" title="日期">' + TJ.icon('calendar') + '</button>' +
      '<button class="tb-btn tint-blue" data-act="tl:search" title="搜索">' + TJ.icon('search') + '</button>' +
      '<button class="tb-btn" data-act="tl:viewbar" title="视图">' + TJ.icon('sort') + '</button>' +
      '<button class="tb-btn tint-blue" data-act="tl:more" title="更多">' + TJ.icon('more') + '</button>' +
      '</div></div>';
  }

  /** 当天统计侧栏（平板右栏）：段数、专注时长、当前状态、分类分布 */
  function timelineSideHtml() {
    const day = TJ.state.day;
    const now = Date.now();
    const evs = M.eventsOfDay(TJ.db, day);
    const counted = evs.filter((e) => e.status === 'done' || e.status === 'running');
    const focus = counted.reduce((sum, e) => sum + Math.max(0, M.evEnd(e, now) - e.start), 0);
    const running = evs.find((e) => e.status === 'running');
    const byCat = {};
    counted.forEach((e) => {
      const k = e.catId || '';
      const ms = Math.max(0, M.evEnd(e, now) - e.start);
      if (!byCat[k]) byCat[k] = { ms: 0, n: 0 };
      byCat[k].ms += ms;
      byCat[k].n += 1;
    });
    const catRows = Object.keys(byCat).sort((a, b) => byCat[b].ms - byCat[a].ms).map((k) => {
      const name = k ? M.catName(TJ.db, k) : '未分类';
      const color = k ? M.catColor(TJ.db, k) : '#C9CED6';
      const pct = focus ? Math.round(byCat[k].ms / focus * 100) : 0;
      return '<div class="tl-side-row"><span class="dot" style="background:' + color + '"></span>' +
        '<span class="tl-side-n">' + TJ.esc(name) + '</span>' +
        '<span class="tl-side-v">' + byCat[k].n + ' 段 · ' + TJ.prettyDur(byCat[k].ms) + '</span></div>' +
        '<div class="tl-side-bar"><i style="width:' + pct + '%;background:' + color + '"></i></div>';
    }).join('');
    // 有记录但还没开始计时的，单独提示，不混进分类统计
    const pending = evs.length - counted.length;
    const pendingTip = pending > 0
      ? '<div class="tl-side-tip">另有 ' + pending + ' 段记录尚未计时</div>' : '';
    // 空状态分三种：当天没记录 / 有记录但都还没计时 / 有可统计的数据
    const rows = catRows ? catRows + pendingTip : '<div class="tdy-empty">' +
      (evs.length ? '这些记录还没有计时，暂时无法统计' : '这天还没有记录') + '</div>';
    return '<aside class="tl-side">' +
      '<section class="tdy-card"><div class="tl-side-h">当天统计</div><div class="tl-side-metrics">' +
      '<div class="tl-metric"><b>' + evs.length + '</b><span>段记录</span></div>' +
      '<div class="tl-metric"><b>' + TJ.prettyDur(focus) + '</b><span>专注时长</span></div>' +
      '<div class="tl-metric"><b>' + (running ? '进行中' : '空闲') + '</b><span>当前状态</span></div>' +
      '</div></section>' +
      '<section class="tdy-card"><div class="tl-side-h">分类分布</div>' + rows + '</section></aside>';
  }

  TJ.views.timeline = {
    fab: true,
    fabAct: 'tl:add',
    render: function () {
      const v = TJ.db.settings.view;
      let body = '';
      if (v === 'block') body = blockHtml();
      else if (v === 'day') body = gridHtml('day');
      else if (v === 'week') body = gridHtml('week');
      else if (v === 'schedule') body = gridHtml('schedule');
      else body = flowHtml();
      const sub = TJ.state.viewBar ? viewBarHtml() : (v === 'axis' ? '' : weekBarHtml());
      const wrapped = v === 'axis'
        ? '<div class="timeline-layout"><div class="timeline-main">' + body + '</div>' + timelineSideHtml() + '</div>'
        : body;
      return topbarHtml() + dateNavHtml() + sub + '<div class="tl-body">' + wrapped + '</div>';
    },
    after: function () {
      const v = TJ.db.settings.view;
      if (v === 'axis') {
        const run = M.runningEvent(TJ.db);
        if (run && M.dayKey(run.start) === TJ.state.day) {
          const el = TJ.$('.tlf-item.running');
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
        }
      } else if (v === 'day' || v === 'week' || v === 'schedule') {
        const body = TJ.$('.g-body');
        if (body) {
          const now = new Date();
          const top = (now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_H;
          const scroller = TJ.$('#main');
          if (scroller) scroller.scrollTop = Math.max(0, top - 160);
        }
      }
    },
  };

  // ── 更多菜单 ──
  function moreSheet() {
    const s = TJ.db.settings;
    const views = VIEWS.map((v) => '<button class="vb' + (v.id === s.view ? ' on' : '') + '" data-act="tl:view" data-arg="' + v.id + '">' + v.name + '</button>').join('');
    const item = (title, key, sub) => TJ.rowHtml({ title: title, sub: sub, right: TJ.switchHtml(!!s[key], 'more:toggle', key) });
    TJ.openSheet('<div class="sheet-head"><span>更多</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="more-views">' + views + '</div>' +
      TJ.rowHtml({ title: '倒序', right: TJ.switchHtml(!!s.reverse, 'more:toggle', 'reverse') }) +
      TJ.rowHtml({ title: '交互方式', value: s.interact === 'edit' ? '编辑' : '详情', act: 'more:interact' }) +
      item('未记录', 'showUnrecorded') +
      item('简略视图', 'compact') +
      item('无间隙计时', 'gapless', '完成一项计时后直接开始下一次') +
      TJ.rowHtml({ title: '自定义日期显示', value: s.dateFormat === 'md' ? '12月07日' : (s.dateFormat === 'ymd' ? '2026-12-07' : '周一 12月7日'), act: 'more:datefmt' }) +
      TJ.rowHtml({ title: '开始语音播报', act: 'more:speak' }) +
      TJ.rowHtml({ title: '复制全天事件', act: 'more:copy' }) +
      TJ.rowHtml({ title: '粘贴覆盖全天', act: 'more:paste' }) +
      TJ.rowHtml({ title: '导出全天到剪贴板', act: 'more:export' }) +
      '</div>', { cls: 'menu' });
  }

  // ── 日历选择 ──
  function dateSheet() {
    const cur = M.parseDay(TJ.state.day);
    const m0 = M.monthStart(cur);
    const first = new Date(m0);
    const lead = (first.getDay() + 6) % 7;
    const days = [];
    const m1 = M.monthEnd(cur);
    for (let d = m0; d < m1; d = M.addDays(d, 1)) days.push(d);
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-x"></span>';
    const today = M.dayKey(Date.now());
    days.forEach((d) => {
      const k = M.dayKey(d);
      cells += '<button class="cal-d' + (k === TJ.state.day ? ' on' : '') + (k === today ? ' today' : '') + '" data-act="date:pick" data-arg="' + k + '">' + new Date(d).getDate() + '</button>';
    });
    TJ.openSheet('<div class="sheet-head"><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button>' +
      '<span>选择日期</span><span class="w40"></span></div><div class="sheet-body cal">' +
      '<div class="cal-bar"><button class="tb-btn" data-act="cal:prev">' + TJ.icon('left', 18) + '</button>' +
      '<span class="cal-t">' + first.getFullYear() + '年' + (first.getMonth() + 1) + '月</span>' +
      '<button class="tb-btn" data-act="cal:next">' + TJ.icon('right', 18) + '</button></div>' +
      '<div class="cal-w">' + ['一', '二', '三', '四', '五', '六', '日'].map((x) => '<span>' + x + '</span>').join('') + '</div>' +
      '<div class="cal-g">' + cells + '</div>' +
      '<div class="cal-f"><button class="btn ghost" data-act="tl:today">回到今天</button></div></div>', { cls: 'center' });
    TJ.state.calMonth = m0;
  }

  // ── 动作 ──
  TJ.ACT['tl:date'] = dateSheet;
  TJ.ACT['cal:prev'] = () => { TJ.state.day = M.dayKey(M.addDays(TJ.state.calMonth || M.parseDay(TJ.state.day), -1)); dateSheet(); };
  TJ.ACT['cal:next'] = () => { TJ.state.day = M.dayKey(M.addDays(TJ.state.calMonth || M.parseDay(TJ.state.day), 32)); dateSheet(); };
  TJ.ACT['date:pick'] = (arg) => { TJ.state.day = arg; TJ.closeSheet(); TJ.render(); };
  TJ.ACT['tl:today'] = () => { TJ.state.day = M.dayKey(Date.now()); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['tl:prevday'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(TJ.state.day), -1)); TJ.render(); };
  TJ.ACT['tl:nextday'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(TJ.state.day), 1)); TJ.render(); };
  TJ.ACT['tl:gap:add'] = (arg) => {
    const p = String(arg).split('|');
    TJ.openEventPanel(null, { start: +p[0], end: +p[1] });
  };
  TJ.ACT['tl:pickday'] = (arg) => { TJ.state.day = arg; TJ.render(); };
  TJ.ACT['tl:viewbar'] = () => { TJ.state.viewBar = !TJ.state.viewBar; TJ.render(); };
  TJ.ACT['tl:view'] = (arg) => {
    TJ.db.settings.view = arg;
    M.commit(TJ.db, ['settings']);
    TJ.state.viewBar = false;
    TJ.closeSheet();
    TJ.render();
  };
  TJ.ACT['tl:search'] = () => TJ.pushPage('search');
  TJ.ACT['tl:more'] = moreSheet;
  TJ.ACT['tl:add'] = () => {
    // 开始时间接上一段的结束，「当前」用现在，两端一起给出这段空档
    const now = Date.now();
    const last = M.lastEndBefore(TJ.db, now);
    const start = (last && last <= now && now - last < 12 * 3600000) ? last : now;
    TJ.openEventPanel(null, { start: start, end: Math.max(now, start) });
  };
  TJ.ACT['tl:journal'] = (arg) => TJ.pushPage('journal', { kind: arg, day: TJ.state.day });
  TJ.ACT['ev:edit'] = (arg) => TJ.openEventPanel(arg, {});
  TJ.ACT['ev:start'] = (arg) => {
    const cur = M.evById(TJ.db, arg);
    // 事件已有分类时不再弹分类选择
    if (TJ.db.settings.popupOnStart && !(cur && cur.catId)) {
      TJ.openCatPicker(null, (catId) => {
        M.updateEvent(TJ.db, arg, { catId: catId });
        M.startEvent(TJ.db, arg);
        TJ.vibrate(20); TJ.render();
      }, true);
      return;
    }
    M.startEvent(TJ.db, arg); TJ.vibrate(20); TJ.render();
  };
  TJ.ACT['ev:finish'] = (arg) => {
    const ev = M.evById(TJ.db, arg);
    const done = M.finishEvent(TJ.db, arg);
    TJ.vibrate(30);
    if (TJ.db.settings.speech && ev) TJ.speak('已完成 ' + (ev.catId ? M.catName(TJ.db, ev.catId) : '计时'));
    TJ.render();
    if (TJ.db.settings.popupAfterFinish && done) TJ.openEventPanel(done.id, {});
  };
  TJ.ACT['plan:check'] = (arg) => { M.checkInPlan(TJ.db, arg, 1, TJ.state.day); TJ.toast('已打卡'); TJ.render(); };
  TJ.ACT['sched:add'] = () => TJ.openEventPanel(null, { planned: true, start: Date.now() });
  TJ.ACT['grid:empty'] = (arg, el, ev) => {
    const parts = String(arg).split('|');
    const mode = parts[0], idx = +parts[1] || 0;
    const base = mode === 'day' ? M.parseDay(TJ.state.day) : M.weekStart(M.parseDay(TJ.state.day)) + idx * M.DAY;
    const rect = el.getBoundingClientRect();
    const y = (ev && ev.clientY != null ? ev.clientY : rect.top) - rect.top;
    const mins = Math.max(0, Math.min(1439, Math.round(y / HOUR_H * 60)));
    const start = base + mins * 60000;
    TJ.openEventPanel(null, { start: start, planned: mode === 'schedule' });
  };
  TJ.ACT['blk:cell'] = (arg) => {
    if (TJ.db.settings.blockLocked) { TJ.toast('已锁定，先解锁再编辑'); return; }
    TJ.openEventPanel(arg, {});
  };
  TJ.ACT['blk:empty'] = (arg) => {
    if (TJ.db.settings.blockLocked) { TJ.toast('已锁定，先解锁再编辑'); return; }
    const from = M.parseDay(TJ.state.day);
    TJ.openEventPanel(null, { start: from + (+arg) * 300000 });
  };
  TJ.ACT['blk:collapse'] = () => { TJ.db.settings.blockCollapsed = !TJ.db.settings.blockCollapsed; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['blk:lock'] = () => { TJ.db.settings.blockLocked = !TJ.db.settings.blockLocked; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['blk:setting'] = () => {
    const s = TJ.db.settings;
    TJ.openSheet('<div class="sheet-head"><span>块视图设置</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '显示分类图例', right: TJ.switchHtml(!!s.blockShowLegend, 'blk:legend') }) +
      TJ.rowHtml({ title: '折叠空白小时', right: TJ.switchHtml(!!s.blockCollapsed, 'blk:collapse') }) +
      TJ.rowHtml({ title: '锁定（防止误触）', right: TJ.switchHtml(!!s.blockLocked, 'blk:lock') }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['blk:legend'] = () => { TJ.db.settings.blockShowLegend = !TJ.db.settings.blockShowLegend; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['blk:open'] = (arg) => {
    const open = TJ.state.blkOpen || (TJ.state.blkOpen = {});
    open[arg] = !open[arg];
    TJ.render();
  };
  TJ.ACT['more:toggle'] = (arg) => {
    const s = TJ.db.settings;
    s[arg] = !s[arg];
    M.commit(TJ.db, ['settings']);
    if (arg === 'gapless') TJ.toast(s.gapless ? '无间隙计时已开启' : '无间隙计时已关闭');
    moreSheet();
    TJ.render();
  };
  TJ.ACT['more:interact'] = () => {
    const s = TJ.db.settings;
    TJ.openSheet('<div class="sheet-head"><span>交互方式</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '点击事件直接编辑', sub: '与原应用一致', right: s.interact === 'edit' ? TJ.icon('check', 18) : '', act: 'more:interact:set', arg: 'edit' }) +
      TJ.rowHtml({ title: '点击事件看详情', sub: '再点一次才进入编辑', right: s.interact === 'detail' ? TJ.icon('check', 18) : '', act: 'more:interact:set', arg: 'detail' }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['more:interact:set'] = (arg) => { TJ.db.settings.interact = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['more:datefmt'] = () => {
    const s = TJ.db.settings;
    const opt = (k, label) => TJ.rowHtml({ title: label, right: s.dateFormat === k ? TJ.icon('check', 18) : '', act: 'more:datefmt:set', arg: k });
    TJ.openSheet('<div class="sheet-head"><span>自定义日期显示</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + opt('md', '12月07日') + opt('ymd', '2026-12-07') + opt('weekday', '周一 12月7日') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['more:datefmt:set'] = (arg) => { TJ.db.settings.dateFormat = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['more:speak'] = () => {
    const s = TJ.db.settings;
    s.speech = true; M.commit(TJ.db, ['settings']);
    TJ.closeSheet();
    TJ.speak('现在开始记录时间');
  };
  TJ.ACT['more:copy'] = () => {
    const txt = M.dayToText(TJ.db, TJ.state.day);
    if (!txt) { TJ.toast('当天没有事件'); return; }
    TJ.closeSheet(); TJ.copyText(txt);
  };
  TJ.ACT['more:export'] = () => {
    const txt = M.dayToText(TJ.db, TJ.state.day);
    TJ.closeSheet(); TJ.copyText(txt || '');
  };
  TJ.ACT['more:paste'] = () => {
    TJ.closeSheet();
    TJ.readClipboard((txt) => {
      if (!txt) { TJ.toast('剪贴板为空或无法读取'); return; }
      const rows = M.parseDayText(TJ.db, txt, TJ.state.day);
      if (!rows.length) { TJ.toast('未识别到「08:00-09:00 分类」格式的内容'); return; }
      TJ.confirm('将覆盖 ' + TJ.state.day + ' 的 ' + M.eventsOfDay(TJ.db, TJ.state.day).length + ' 条事件，导入 ' + rows.length + ' 条', () => {
        M.removeEventsOfDay(TJ.db, TJ.state.day);
        rows.forEach((r) => M.addEvent(TJ.db, r));
        TJ.toast('已覆盖导入 ' + rows.length + ' 条'); TJ.render();
      }, '覆盖');
    });
  };
})();
