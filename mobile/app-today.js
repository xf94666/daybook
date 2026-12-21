/*! 今天页：A 素页（焦点一件 + 清单 + 其他 sheet） */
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

  /* 积压候选：未排期到今天、且日期不晚于今天；有截止的按截止升序在前，无截止按创建时间升序 */
  function backlog(day) {
    const list = tops().filter((t) => open(t) && t.planDay !== day && (!t.planDay || t.planDay <= day));
    list.sort((a, b) => {
      if (a.due && b.due) return M.parseDay(a.due) - M.parseDay(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return a.createdAt - b.createdAt;
    });
    return list[0] || null;
  }

  function primaryLabel(day) {
    const isToday = day === todayKey();
    const prev = plans(M.dayKey(M.addDays(M.parseDay(day), -1)));
    if (prev.length) return (isToday ? '把昨天 ' : '把前一天 ') + prev.length + ' 件带过来';
    if (backlog(day)) return '帮我挑一件';
    return '写一件';
  }

  /* ── 「其他」sheet 复用的旧行样式（tdy-block/tdy-row 等沿用既有 CSS）── */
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
    return '<div class="tdy-block' + (openKids ? ' open' : '') + '">' +
      '<div class="tdy-row' + (isChild ? ' child' : '') + (done ? ' done' : '') + (parent ? ' parent' : '') + '" data-act="td:open" data-arg="' + t.id + '" data-long="td:imenu">' +
      check + '<div class="tdy-main"><div class="tdy-title">' + TJ.esc(t.title || '') + '</div>' +
      (t.desc ? '<div class="tdy-note">' + TJ.esc(t.desc) + '</div>' : '') +
      metaHtml(t, day) + '</div>' + groupTag +
      ((t.photos || []).length ? '<span class="tdy-photo">' + TJ.icon('view', 14) + (t.photos.length > 1 ? t.photos.length : '') + '</span>' : '') +
      chev + '</div>' +
      (parent && openKids ? '<div class="tdy-children">' + kids.map((k) => rowHtml(k, day, true)).join('') + '</div>' : '') +
      '</div>';
  }

  /* ── 今天主页：素页行（仅勾选 / 标题 / ⋯）── */
  function rowLine(t) {
    const kids = M.todoChildren(TJ.db, t.id);
    const parent = kids.length > 0;
    const check = parent
      ? '<span class="tday-parent-ico">' + TJ.icon('list', 18) + '</span>'
      : '<button class="tday-check" data-act="td:toggle" data-arg="' + t.id + '" aria-label="完成"></button>';
    return '<div class="tday-row" data-act="td:open" data-arg="' + t.id + '">' +
      check + '<span class="tday-row-title">' + TJ.esc(t.title || '') + '</span>' +
      '<button class="tday-dots" data-act="td:imenu" data-arg="' + t.id + '" aria-label="更多">⋯</button></div>';
  }

  TJ.views.today = {
    fab: false,
    render: function () {
      const day = curDay();
      const isToday = day === todayKey();
      const running = M.runningEvent(TJ.db);
      const p = plans(day);

      /* 焦点区：运行态 / 正常态 / 空态 */
      let focusHtml = '';
      let rest = [];
      if (running) {
        const note = (running.note || '').trim();
        const match = p.find((t) => t.title === note);
        const title = match ? match.title : (note || '未命名记录');
        rest = p.filter((t) => t.title !== title);
        const live = TJ.prettyDur(Math.max(0, M.evEnd(running, Date.now()) - running.start));
        focusHtml = '<section class="tday-focus running">' +
          '<div class="tday-kicker"><i></i><span>正在做 · 已记录 <b class="tday-live-num" data-live="' + running.id + '">' + live + '</b></span></div>' +
          '<h1 class="tday-focus-title">' + TJ.esc(title) + '</h1>' +
          '<div class="tday-acts">' +
          '<button class="tday-btn primary" data-act="today:finish">完成</button>' +
          '<button class="tday-btn ghost" data-act="today:drop">放下</button>' +
          '</div></section>';
      } else if (p.length) {
        const focus = p.find((t) => t.id === TJ.state.todayFocusId) || p[0];
        rest = p.filter((t) => t.id !== focus.id);
        const kicker = isToday ? '今天先做这一件' : '先做这一件';
        focusHtml = '<section class="tday-focus">' +
          '<div class="tday-kicker"><i></i><span>' + kicker + '</span></div>' +
          '<h1 class="tday-focus-title">' + TJ.esc(focus.title || '') + '</h1>' +
          '<div class="tday-acts">' +
          '<button class="tday-btn primary" data-act="today:start">' + TJ.icon('play', 12) + ' 开始</button>' +
          '<button class="tday-btn ghost" data-act="today:swap">换一件</button>' +
          '</div></section>';
      } else {
        focusHtml = '<section class="tday-focus empty">' +
          '<div class="tday-kicker"><i></i><span>今天先做一件</span></div>' +
          '<h1 class="tday-focus-title soft">还没定，也没关系。</h1>' +
          '<div class="tday-acts">' +
          '<button class="tday-btn primary" data-act="today:primary">' + TJ.esc(primaryLabel(day)) + '</button>' +
          '<button class="tday-btn ghost" data-act="today:blank">直接开始记录</button>' +
          '</div></section>';
      }

      /* 清单区：rest 标题 + 输入行（空态只留输入行） */
      const empty = !running && !p.length;
      let listHtml = '<section class="tday-list">';
      if (rest.length) listHtml += '<div class="tday-list-head">接下来 <b>' + rest.length + '</b> 件</div>';
      listHtml += rest.map(rowLine).join('');
      const ph = empty ? '今天想做什么？写一件也行' : '加一件今天要做的事';
      listHtml += '<div class="tday-add" id="tdayAdd">' +
        '<span class="tday-add-plus">＋</span>' +
        '<input id="tdayQuickInput" class="tday-add-input" type="text" maxlength="200" placeholder="' + TJ.esc(ph) + '" autocomplete="off" enterkeyhint="done">' +
        '<button class="tday-add-btn" data-act="today:quick:add">加入</button>' +
        '</div></section>';

      /* 页脚「其他」：有已完成或最近截止/长期计划才渲染 */
      const d = dues(day), l = longs(), dn = dones(day);
      const otherN = d.length + l.length;
      let footHtml = '';
      if (dn.length || otherN) {
        const bits = [];
        if (dn.length) bits.push('已完成 ' + dn.length + ' 件');
        if (otherN) bits.push('其他 ' + otherN + ' 件');
        footHtml = '<button class="tday-foot" data-act="today:other"><span>' + bits.join(' · ') + '</span><span class="tday-foot-chev">›</span></button>';
      }

      const headHtml = '<header class="tday-head">' +
        '<button class="tday-date" data-act="tl:date"><b>' + M.fmtDateTitle(day, 'md') + '</b><span>' + M.fmtWeekday(M.parseDay(day)) + '</span>' +
        (isToday ? '<em>今天</em>' : '') + '</button>' +
        '<div class="tday-arrows">' +
        '<button class="tday-arrow" data-act="today:prev" aria-label="前一天">' + TJ.icon('left', 18) + '</button>' +
        '<button class="tday-arrow" data-act="today:next" aria-label="后一天">' + TJ.icon('right', 18) + '</button>' +
        '</div></header>';

      return '<div class="tday-wrap">' + headHtml + focusHtml + listHtml + footHtml + '</div>';
    },
    after: function () {
      const input = TJ.$('#tdayQuickInput');
      if (!input) return;
      const add = TJ.$('#tdayAdd');
      const sync = () => { if (add) add.classList.toggle('has-val', input.value.trim().length > 0); };
      input.addEventListener('input', sync);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); TJ.ACT['today:quick:add'](); }
      });
      sync();
    },
  };

  /* ── 动作 ── */
  TJ.ACT['today:quick:add'] = () => {
    const day = curDay();
    const input = TJ.$('#tdayQuickInput');
    const v = input ? input.value.trim() : '';
    if (!v) return;
    M.addTodo(TJ.db, { title: v, planDay: day });
    TJ.toast('已加入');
    TJ.render();
  };

  TJ.ACT['today:start'] = () => {
    const ev = M.runningEvent(TJ.db);
    if (ev) {
      TJ.toast('已有一件在做，先去结束它');
      TJ.state.tab = 'timeline';
      TJ.render();
      return;
    }
    const day = curDay();
    const p = plans(day);
    const focus = p.find((t) => t.id === TJ.state.todayFocusId) || p[0];
    const title = focus ? (focus.title || '') : '';
    const ne = M.addEvent(TJ.db, { start: Date.now(), note: title, catId: null, tagIds: [] });
    M.startEvent(TJ.db, ne.id);
    TJ.toast('已开始：' + title);
    TJ.render();
  };

  TJ.ACT['today:finish'] = () => {
    const ev = M.runningEvent(TJ.db);
    if (!ev) return;
    M.finishEvent(TJ.db, ev.id); // 返回 null（短于阈值被丢弃）时同样 toast「已记录」
    TJ.toast('已记录');
    TJ.render();
  };

  TJ.ACT['today:drop'] = () => {
    const ev = M.runningEvent(TJ.db);
    if (!ev) return;
    M.removeEvent(TJ.db, ev.id);
    TJ.toast('已放下，不计时');
    TJ.render();
  };

  TJ.ACT['today:swap'] = () => {
    const list = plans(curDay());
    if (list.length <= 1) { TJ.toast('今天只有这一件'); return; }
    const idx = Math.max(0, list.findIndex((t) => t.id === TJ.state.todayFocusId));
    const next = list[(idx + 1) % list.length];
    TJ.state.todayFocusId = next.id;
    TJ.render();
  };

  TJ.ACT['today:primary'] = () => {
    const day = curDay();
    const isToday = day === todayKey();
    const prev = plans(M.dayKey(M.addDays(M.parseDay(day), -1)));
    if (prev.length) {
      prev.forEach((t) => M.updateTodo(TJ.db, t.id, { planDay: day }));
      TJ.toast(isToday ? '已带到今天' : '已带到 ' + M.fmtDateTitle(day, 'md'));
      TJ.render();
      return;
    }
    const cand = backlog(day);
    if (cand) {
      M.updateTodo(TJ.db, cand.id, { planDay: day });
      TJ.state.todayFocusId = cand.id;
      TJ.toast('已挑一件：' + (cand.title || ''));
      TJ.render();
      return;
    }
    TJ.ACT[isToday ? 'td:new:today' : 'td:new']();
  };

  TJ.ACT['today:blank'] = () => { TJ.ACT['tl:add'](); };

  TJ.ACT['today:prev'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(curDay()), -1)); TJ.render(); };
  TJ.ACT['today:next'] = () => { TJ.state.day = M.dayKey(M.addDays(M.parseDay(curDay()), 1)); TJ.render(); };

  TJ.ACT['today:other'] = () => {
    const day = curDay();
    const d = dues(day), l = longs(), dn = dones(day);
    let body = '';
    if (d.length) body += otherSec('最近截止', d, day);
    if (l.length) body += otherSec('长期计划', l, day);
    if (dn.length) body += otherSec('已完成', dn, day);
    if (!body) body = '<div class="tdy-empty">没有其他事项</div>';
    TJ.openSheet('<div class="sheet-head"><span>其他</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body tday-other">' + body + '</div>');
  };
  function otherSec(title, list, day) {
    return '<div class="tday-other-sec"><div class="tday-other-t">' + TJ.esc(title) + '</div>' +
      list.map((t) => rowHtml(t, day, false)).join('') + '</div>';
  }

  /* 旧动作定义保留（新主页 HTML 不再引用） */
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
  TJ.ACT['today:pick'] = (arg) => { TJ.state.day = arg; TJ.render(); };
})();
