/*! 今天页：三块计划、最近截止、长期计划，底部统一已完成 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;

  function todayKey() { return M.dayKey(Date.now()); }
  function curDay() { return TJ.state.day || todayKey(); }
  function open(t) { return t && !t.archived && t.status !== 'done' && t.status !== 'abandoned'; }
  function tops() { return (TJ.db.todos || []).filter((t) => !t.parentId && !t.archived); }
  function byOrd(list) { return list.slice().sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.createdAt - b.createdAt); }
  function groupName(id) {
    const g = M.todoGroupsAll(TJ.db).find((x) => x.id === id);
    return g ? g.name : '未分组';
  }
  function dueDiff(t, day) {
    if (!t.due) return null;
    return Math.round((M.parseDay(t.due) - M.parseDay(day)) / M.DAY);
  }
  function plans(day) { return byOrd(tops().filter((t) => open(t) && t.planDay === day)); }
  function dues(day) {
    const end = M.dayKey(M.addDays(M.parseDay(day), 7));
    return byOrd(tops().filter((t) => open(t) && t.due && t.planDay !== day && t.due <= end));
  }
  function longs() { return byOrd(tops().filter((t) => open(t) && !t.planDay && !t.due)); }
  function dones(day) {
    return byOrd(tops().filter((t) => t.status === 'done' && t.doneAt && M.dayKey(t.doneAt) === day));
  }
  function focusMs(day) {
    const now = Date.now();
    return M.eventsOfDay(TJ.db, day).reduce((sum, ev) => {
      if (ev.status === 'done' || ev.status === 'running') return sum + Math.max(0, M.evEnd(ev, now) - ev.start);
      return sum;
    }, 0);
  }

  function dueBadge(t, day) {
    if (!t.due) return '';
    const d = dueDiff(t, day);
    if (d == null) return '';
    if (d < 0) return '<span class="tdy-badge over">逾期</span>';
    if (d === 0) return '<span class="tdy-badge today">今天</span>';
    return '<span class="tdy-badge' + (d <= 2 ? ' warn' : ' soon') + '">' + d + '天</span>';
  }

  function metaHtml(t, day) {
    const bits = [];
    if (t.due) bits.push('截止 ' + M.fmtDateTitle(t.due, 'md') + ' ' + (t.dueTime || '24:00'));
    else if (!t.planDay) bits.push('无日期');
    if (!bits.length) return '';
    return '<div class="tdy-meta">' + bits.map((x) => '<span>' + TJ.esc(x) + '</span>').join('') +
      dueBadge(t, day) + '</div>';
  }

  function childOpen(id) { return TJ.state.todoChildOpen[id] !== false; }
  function rowHtml(t, day, isChild) {
    const kids = isChild ? [] : M.todoChildren(TJ.db, t.id);
    const parent = kids.length > 0;
    const openKids = parent && childOpen(t.id);
    const done = t.status === 'done';
    const check = parent
      ? '<span class="tdy-parent-ico">' + TJ.icon('list', 18) + '</span>'
      : '<button class="tdy-check' + (done ? ' on' : '') + '" data-act="td:toggle" data-arg="' + t.id + '">' +
        (done ? TJ.icon('check', 13) : '') + '</button>';
    const gname = groupName(t.groupId);
    const groupTag = gname && gname !== '未分组' ? '<span class="tdy-tag">' + TJ.esc(gname) + '</span>' : '';
    const chev = parent ? '<span class="tdy-chev" data-act="td:parent" data-arg="' + t.id + '">' + TJ.icon(openKids ? 'up' : 'down', 16) + '</span>' : '';
    const act = 'td:open';
    return '<div class="tdy-block' + (openKids ? ' open' : '') + '">' +
      '<div class="tdy-row' + (isChild ? ' child' : '') + (done ? ' done' : '') + (parent ? ' parent' : '') + '" data-act="' + act + '" data-arg="' + t.id + '" data-long="td:imenu">' +
      check + '<div class="tdy-main"><div class="tdy-title">' + TJ.esc(t.title || '') + '</div>' +
      (t.desc ? '<div class="tdy-note">' + TJ.esc(t.desc) + '</div>' : '') +
      metaHtml(t, day) + '</div>' + groupTag +
      ((t.photos || []).length ? '<span class="tdy-photo">' + TJ.icon('view', 14) + (t.photos.length > 1 ? t.photos.length : '') + '</span>' : '') +
      chev + '</div>' +
      (parent && openKids ? '<div class="tdy-children">' + kids.map((k) => rowHtml(k, day, true)).join('') + '</div>' : '') +
      '</div>';
  }

  /** 今天页顶部「正在进行」：有记录显示任务和实时计时，没有就给一个轻量入口 */
  function runningHtml() {
    const ev = M.runningEvent(TJ.db);
    if (!ev) {
      return '<button class="tdy-live idle" data-act="tab:go" data-arg="timeline">' +
        '<span class="tdy-live-txt"><b>当前没有进行中的记录</b><i>开始记录，让时间有迹可循</i></span>' +
        '<span class="tdy-live-go">开始记录 →</span></button>';
    }
    const name = (ev.note || '').trim() || (ev.catId ? M.catName(TJ.db, ev.catId) : '') || '未命名记录';
    return '<button class="tdy-live on" data-act="tab:go" data-arg="timeline">' +
      '<span class="tdy-live-dot"></span>' +
      '<span class="tdy-live-txt"><b>' + TJ.esc(name) + '</b><i>记录中 · ' + M.fmtClock(ev.start) + ' 开始</i></span>' +
      '<span class="tdy-live-time" data-live="' + ev.id + '">' +
      TJ.prettyDur(Math.max(0, M.evEnd(ev, Date.now()) - ev.start)) + '</span></button>';
  }

  function emptyHtml(text) { return '<div class="tdy-empty">' + TJ.esc(text || '暂无') + '</div>'; }

  function card(key, title, list, day, opts) {
    opts = opts || {};
    const collapsed = (opts.done && !list.length) || (opts.done
      ? !TJ.db.settings.todayDoneOpen
      : !!(TJ.db.settings.todayCollapsed || {})[key]);
    const count = list.length;
    let body;
    if (list.length) body = list.map((t) => rowHtml(t, day, false)).join('');
    else if (opts.empty || opts.emptyTitle) {
      body = '<div class="tdy-empty-box"><b>' + TJ.esc(opts.emptyTitle || opts.empty) + '</b>' +
        (opts.emptySub ? '<span>' + TJ.esc(opts.emptySub) + '</span>' : '') +
        (opts.addAct ? '<button class="tdy-empty-add" data-act="' + opts.addAct + '" data-arg="' + (opts.addArg || '') + '">' +
          TJ.icon('plus', 14) + TJ.esc(opts.addText || '添加一项') + '</button>' : '') + '</div>';
    } else body = emptyHtml(opts.empty);
    // 空数据的「最近截止」降级成一条紧凑信息行，不占整张卡片
    if (opts.compact && !count) {
      return '<section class="tdy-card compact"><div class="tdy-head static">' +
        '<span class="tdy-card-t">' + title + '</span>' +
        '<span class="tdy-inline-empty">· ' + TJ.esc(opts.empty) + '</span></div></section>';
    }
    return '<section class="tdy-card"><div class="tdy-head">' +
      '<button class="tdy-head-main" data-act="' + (opts.done ? 'today:done' : 'today:collapse') + '" data-arg="' + key + '">' +
      '<span class="tdy-card-t">' + title + '</span><span class="tdy-count">' + count + '</span>' +
      '<span class="tdy-chev">' + TJ.icon(collapsed ? 'down' : 'up', 16) + '</span></button>' +
      (opts.headAdd && count ? '<button class="tdy-head-add" data-act="' + opts.headAdd + '" data-arg="today">' + TJ.icon('plus', 16) + '</button>' : '') +
      '</div>' +
      (collapsed ? '' : '<div class="tdy-list">' + body + '</div>') +
      '</section>';
  }

  function weekHtml(day) {
    const start = M.weekStart(M.parseDay(day));
    const names = ['一', '二', '三', '四', '五', '六', '日'];
    const today = todayKey();
    let h = '<div class="tdy-week">';
    for (let i = 0; i < 7; i++) {
      const ms = start + i * M.DAY, k = M.dayKey(ms);
      const n = tops().filter((t) => t.planDay === k && open(t)).length;
      h += '<button class="tdy-wd' + (k === day ? ' on' : '') + '" data-act="today:pick" data-arg="' + k + '">' +
        '<span class="wd">' + names[i] + '</span><span class="wn">' + new Date(ms).getDate() +
        (n ? '<i class="wbadge">' + n + '</i>' : '') + '</span></button>';
    }
    return h + '</div>';
  }

  function dateHtml(day) {
    const today = todayKey();
    return '<div class="tdy-datenav"><button class="tdy-arrow" data-act="today:prev">' + TJ.icon('left', 18) + '</button>' +
      '<button class="tdy-date" data-act="tl:date"><b>' + M.fmtDateTitle(day, 'md') + '</b>' +
      '<span>' + M.fmtWeekday(M.parseDay(day)) + '</span>' + (day === today ? '<em>今天</em>' : '') + '</button>' +
      '<button class="tdy-arrow" data-act="today:next">' + TJ.icon('right', 18) + '</button></div>';
  }

  function summaryHtml(day) {
    const all = tops().filter((t) => t.planDay === day);
    const done = all.filter((t) => t.status === 'done').length;
    const total = all.length;
    const pct = total ? Math.round(done / total * 100) : 0;
    return '<div class="tdy-progress"><div class="tdy-prog-line">' +
      '<span class="tdy-prog-t">今日进度</span>' +
      '<span class="tdy-prog-n">' + (total ? '<b>' + done + '</b> / ' + total + ' 项完成' : '今天还没有计划') + '</span></div>' +
      '<div class="tdy-prog-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="tdy-prog-sub"><span>专注 <b>' + TJ.prettyDur(focusMs(day)) + '</b></span>' +
      (total ? '<span>完成率 <b>' + pct + '%</b></span>' : '') + '</div></div>';
  }

  TJ.views.today = {
    fab: true,
    fabAct: 'td:new:today',
    render: function () {
      const day = curDay();
      const p = plans(day), d = dues(day), l = longs(), dn = dones(day);
      return '<div class="topbar tdy-top"><div class="tb-l"><span class="tb-title">今天</span></div>' +
        '<div class="tb-r"><button class="tb-btn" data-act="pf:go" data-arg="personal">' + TJ.icon('gear') + '</button>' +
        '<button class="tb-btn bell" data-act="pf:go" data-arg="notify">' + TJ.icon('bell') + '</button></div></div>' +
        '<div class="tdy-wrap">' + runningHtml() + '<div class="today-layout">' +
        '<section class="today-main">' + dateHtml(day) + weekHtml(day) + summaryHtml(day) +
        card('plan', '今日计划', p, day, { headAdd: 'td:new:today', emptyTitle: '今天还没有安排', emptySub: '添加一项计划，开始安排今天的时间', addAct: 'td:new:today', addText: '添加今日计划' }) + '</section>' +
        '<aside class="today-side">' +
        card('due', '最近截止', d, day, { compact: true, empty: '暂时没有即将到期的任务' }) +
        card('long', '长期计划', l, day, { emptyTitle: '还没有长期计划', emptySub: '在待办里添加没有日期的任务，会出现在这里' }) +
        card('done', '已完成', dn, day, { done: true, empty: '还没有完成的任务' }) +
        '</aside></div></div>';
    },
  };

  TJ.ACT['today:collapse'] = (arg) => {
    const c = TJ.db.settings.todayCollapsed || (TJ.db.settings.todayCollapsed = {});
    c[arg] = !c[arg];
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };
  TJ.ACT['today:done'] = () => {
    TJ.db.settings.todayDoneOpen = !TJ.db.settings.todayDoneOpen;
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };
  TJ.ACT['today:prev'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(curDay()), -1)); TJ.render(); };
  TJ.ACT['today:next'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(curDay()), 1)); TJ.render(); };
  TJ.ACT['today:pick'] = (arg) => { TJ.state.day = arg; TJ.render(); };
})();
