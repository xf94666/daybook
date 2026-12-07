/*! 时间日志复刻版 · 待办项（列表 / 看板 / 四象限、新建面板、分组菜单、子待办） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;

  function todayKey() { return M.dayKey(Date.now()); }
  function dueTimeText(t) { return t.dueTime || '24:00'; }
  function dateText(t) {
    if (t.planDay === todayKey()) return '今天';
    if (t.due) return M.fmtDateTitle(t.due, 'md') + ' ' + dueTimeText(t);
    return '';
  }
  function dueHtml(t) {
    const text = dateText(t);
    if (!text) return '';
    const late = !!t.due && t.due < todayKey();
    return '<span class="td-due' + (late ? ' late' : '') + '">' + TJ.icon('calendar', 12) + TJ.esc(text) + '</span>';
  }
  function priorityName(p) { return ['无', '低', '中', '高'][p || 0]; }
  function groupName(id) {
    return id ? (((TJ.db.todoGroups || []).find((g) => g.id === id) || {}).name || '未分组') : '未分组';
  }

  function visibleGroups() {
    const s = TJ.db.settings;
    return M.todoGroupsAll(TJ.db).filter((g) => {
      if (g.id === 'done') return s.showCompleted;
      if (g.id === 'abandon') return s.showAbandoned;
      return true;
    });
  }

  function childOpen(id) { return TJ.state.todoChildOpen[id] !== false; }
  function selBox(on, act, arg) {
    if (!TJ.state.todoBatchMode) return '';
    return '<button class="td-selbox' + (on ? ' on' : '') + '" data-act="' + act + '" data-arg="' + arg + '">' +
      (on ? TJ.icon('check', 14) : '') + '</button>';
  }

  function childHtml(t) {
    const sel = TJ.state.todoSel[t.id];
    return '<div class="td-item td-child' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') + '" data-act="' + (TJ.state.todoBatchMode ? 'td:select' : 'td:open') + '" data-arg="' + t.id + '" data-long="td:imenu">' +
      '<button class="td-check' + (t.status === 'done' ? ' on' : '') + '" data-act="td:toggle" data-arg="' + t.id + '">' + (t.status === 'done' ? TJ.icon('check', 13) : '') + '</button>' +
      '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '') + '</div>' +
      (t.desc ? '<div class="td-s">' + TJ.esc(t.desc) + '</div>' : '') +
      (dateText(t) ? '<div class="td-meta">' + dueHtml(t) + '</div>' : '') +
      '</div>' + (t.priority ? '<span class="td-flag p' + t.priority + '">' + TJ.icon('flag', 14) + '</span>' : '') +
      selBox(sel, 'td:select', t.id) + '</div>';
  }

  function itemHtml(t, opts) {
    opts = opts || {};
    const kids = M.todoChildren(TJ.db, t.id);
    const sel = TJ.state.todoSel[t.id];

    if (kids.length) {
      const p = M.todoProgress(TJ.db, t);
      const open = childOpen(t.id);
      return '<div class="td-block' + (open ? ' open' : '') + '">' +
        '<div class="td-item td-parent' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') + '" data-act="' + (TJ.state.todoBatchMode ? 'td:select' : 'td:parent') + '" data-arg="' + t.id + '" data-long="td:imenu">' +
        '<span class="td-parent-ico">' + TJ.icon('list', 18) + '</span>' +
        '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '') + '</div>' +
        (t.desc ? '<div class="td-s">' + TJ.esc(t.desc) + '</div>' : '') +
        '<div class="td-meta">' + dueHtml(t) + '<span class="td-kids">' + p.done + '/' + p.total + ' 项</span></div></div>' +
        selBox(sel, 'td:select', t.id) +
        '<span class="td-chev">' + TJ.icon(open ? 'up' : 'down', 16) + '</span></div>' +
        (open ? '<div class="td-children">' + kids.map(childHtml).join('') +
          '<div class="td-child-add"><button class="td-child-addbtn" data-act="td:child:new" data-arg="' + t.id + '">＋ 添加子待办</button>' +
          '<button class="td-child-batch" data-act="td:child:batch" data-arg="' + t.id + '">批量</button></div></div>' : '') +
        '</div>';
    }

    const due = dueHtml(t);
    const desc = t.desc ? '<div class="td-s">' + TJ.esc(t.desc) + '</div>' : '';
    return '<div class="td-item' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') +
      '" data-act="' + (TJ.state.todoBatchMode ? 'td:select' : 'td:open') + '" data-arg="' + t.id + '" data-long="td:imenu">' +
      '<button class="td-check' + (t.status === 'done' ? ' on' : '') + '" data-act="td:toggle" data-arg="' + t.id + '">' + (t.status === 'done' ? TJ.icon('check', 14) : '') + '</button>' +
      '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '') + '</div>' + desc +
      ((due || opts.group) ? '<div class="td-meta">' + due + (opts.group ? '<span class="td-grp">' + TJ.esc(opts.group) + '</span>' : '') + '</div>' : '') +
      '</div>' + (t.priority ? '<span class="td-flag p' + t.priority + '">' + TJ.icon('flag', 16) + '</span>' : '') +
      selBox(sel, 'td:select', t.id) + '</div>';
  }

  function listHtml() {
    const s = TJ.db.settings;
    const collapsed = s.todoCollapsed || {};
    return visibleGroups().map((g) => {
      const items = M.sortTodos(M.todosOfGroup(TJ.db, g.id), s.todoSort);
      const isCol = !!collapsed[g.id];
      const rows = items.length ? items.map((t) => itemHtml(t)).join('') : '';
      return '<div class="card td-group td-g-' + g.id + '"><div class="td-gh" data-act="td:collapse" data-arg="' + g.id + '">' +
        '<span class="td-gn">' + TJ.esc(g.name) + '</span><span class="td-gc">' + items.length + '</span>' +
        '<span class="td-gm" data-act="td:gmenu" data-arg="' + g.id + '">' + TJ.icon('more', 16) + '</span>' +
        '<span class="td-ga">' + TJ.icon(isCol ? 'down' : 'up', 16) + '</span></div>' +
        (isCol || !rows ? '' : '<div class="td-list">' + rows + '</div>') + '</div>';
    }).join('');
  }

  function boardHtml() {
    const s = TJ.db.settings;
    return '<div class="td-board">' + visibleGroups().map((g) => {
      const items = M.sortTodos(M.todosOfGroup(TJ.db, g.id), s.todoSort);
      return '<div class="td-col"><div class="td-colh"><span>' + TJ.esc(g.name) + '</span><i>' + items.length + '</i></div>' +
        '<div class="td-colb">' + (items.map((t) => itemHtml(t)).join('') || '<div class="td-empty">暂无内容</div>') + '</div></div>';
    }).join('') + '</div>';
  }

  function quadHtml() {
    const s = TJ.db.settings;
    const titles = { 1: '重要且紧急', 2: '重要不紧急', 3: '不重要但紧急', 4: '不重要不紧急' };
    const all = (TJ.db.todos || []).filter((t) => !t.parentId && t.status === 'open' && !t.archived);
    const buckets = { 1: [], 2: [], 3: [], 4: [] };
    M.sortTodos(all, s.todoSort).forEach((t) => buckets[M.quadrantOf(t)].push(t));
    return '<div class="td-quad">' + [1, 2, 3, 4].map((q) =>
      '<div class="td-q q' + q + '"><div class="td-qh">' + titles[q] + '<i>' + buckets[q].length + '</i></div>' +
      '<div class="td-qb">' + (buckets[q].map((t) => itemHtml(t)).join('') || '<div class="td-empty">暂无</div>') + '</div></div>').join('') + '</div>';
  }

  TJ.views.todo = {
    fab: true,
    fabAct: 'td:new',
    render: function () {
      const s = TJ.db.settings;
      const selCount = Object.keys(TJ.state.todoSel).filter((k) => TJ.state.todoSel[k]).length;
      const head = '<div class="topbar"><div class="tb-l"><span class="tb-title">待办</span>' +
        (TJ.state.todoShowArchived ? '<span class="tb-chip">已归档</span>' : '') + '</div><div class="tb-r">' +
        '<button class="tb-btn' + (TJ.state.todoBatchMode ? ' on' : '') + '" data-act="td:all" title="多选">' + TJ.icon('all') + '</button>' +
        '<button class="tb-btn' + (TJ.state.todoShowArchived ? ' on' : '') + '" data-act="td:archive" title="归档">' + TJ.icon('archive') + '</button>' +
        '<button class="tb-btn" data-act="td:new" title="新建">' + TJ.icon('plus') + '</button>' +
        '<button class="tb-btn" data-act="td:menu" title="更多">' + TJ.icon('more') + '</button></div></div>';
      const body = s.todoView === 'board' ? boardHtml() : (s.todoView === 'quad' ? quadHtml() : listHtml());
      const batch = TJ.state.todoBatchMode ? '<div class="td-batch"><span>已选 ' + selCount + ' 项</span>' +
        (selCount ? '<button class="btn-mini" data-act="td:batch" data-arg="done">完成</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="abandon">放弃</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="archive">归档</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="del">删除</button>' : '') +
        '<button class="btn-mini" data-act="td:batch" data-arg="clear">取消</button></div>' : '';
      return head + '<div class="tl-body todo">' + body + '</div>' + batch;
    },
  };

  // ── 新建 / 编辑面板 ──
  function blankTodo(over) {
    return Object.assign({ id: null, title: '', desc: '', planDay: null, due: null, dueTime: null,
      priority: 0, groupId: null, parentId: null }, over || {});
  }
  function dateMode(t) {
    if (t.planDay === todayKey()) return 'today';
    if (t.due) return 'due';
    return 'none';
  }
  function todoSheet(td, full) {
    const db = TJ.db;
    TJ.td = blankTodo(td || {});
    const t = TJ.td;
    const editing = !!t.id;
    const child = !!t.parentId;
    const mode = dateMode(t);
    const title = editing ? '编辑待办' : (child ? '添加子待办' : '添加待办');
    const chip = (m, label) => '<button class="td-datechip' + (mode === m ? ' on' : '') + '" data-act="td:date" data-arg="' + m + '">' + label + '</button>';
    const dueInput = mode === 'due'
      ? '<div class="td-due-row">' +
        '<input type="date" id="tdDue" class="td-due-input" value="' + TJ.esc(t.due || todayKey()) + '" data-chg="td:date:due">' +
        '<button type="button" class="td-time-btn" id="tdTimeBtn" data-act="td:time:pick">' + TJ.esc(t.dueTime || '24:00') + '</button>' +
        '<input type="time" id="tdDueTime" class="td-time-native" value="' + TJ.esc(t.dueTime || '') + '" data-chg="td:date:dueTime">' +
        '</div>'
      : '';
    const addChild = editing && !child
      ? '<button class="td-addchild" data-act="td:child:new" data-arg="' + t.id + '">＋ 添加子待办</button>'
      : '';
    const foot = editing
      ? '<div class="sheet-foot"><button class="btn primary" data-act="td:save">保存</button></div>'
      : '<div class="sheet-foot"><button class="btn ghost" data-act="td:save:continue">继续添加</button><button class="btn primary" data-act="td:save">添加</button></div>';
    const dateBlock = '<div class="td-datebar"><div class="td-label">日期</div>' +
      '<div class="td-datechips">' + chip('today', '今天') + chip('none', '无日期') + chip('due', '截止日期') + '</div>' + dueInput + '</div>';

    TJ.openSheet('<div class="sheet-head"><span>' + title + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body td-panel' + (full ? ' full' : '') + '">' +
      '<label class="td-label" for="tdTitle">标题</label>' +
      '<input id="tdTitle" class="td-in title" value="' + TJ.esc(t.title) + '" maxlength="200" autocomplete="off">' +
      '<label class="td-label" for="tdDesc">备注</label>' +
      '<textarea id="tdDesc" class="td-in desc" maxlength="2000">' + TJ.esc(t.desc) + '</textarea>' +
      '<div class="td-tools">' +
      '<button class="tool" data-act="td:prio">' + TJ.icon('flag', 16) + '<span>' + priorityName(t.priority) + '</span></button>' +
      '<button class="tool" data-act="td:group">' + TJ.icon('folder', 16) + '<span>' + TJ.esc(groupName(t.groupId)) + '</span></button>' +
      '</div>' + addChild + '</div>' + dateBlock + foot,
    { cls: 'tdsheet' + (full ? ' fullsheet' : ''), onMount: function (el) {
      const i = TJ.$('#tdTitle', el);
      if (i) { i.focus(); try { i.setSelectionRange(0, 0); } catch (e) { } }
    } });
  }
  function syncTodoInputs() {
    const t = TJ.td; if (!t) return;
    const a = TJ.$('#tdTitle'), b = TJ.$('#tdDesc');
    if (a) t.title = a.value;
    if (b) t.desc = b.value;
  }
  function saveTodo(close) {
    syncTodoInputs();
    const t = TJ.td;
    if (!t || !String(t.title || '').trim()) { TJ.toast('请输入标题'); return null; }
    let saved;
    if (t.id) {
      saved = M.updateTodo(TJ.db, t.id, { title: t.title, desc: t.desc, planDay: t.planDay || null,
        due: t.due || null, dueTime: t.dueTime || null, priority: t.priority || 0, groupId: t.groupId || null });
    } else {
      saved = M.addTodo(TJ.db, { title: t.title, desc: t.desc, planDay: t.planDay || null,
        due: t.due || null, dueTime: t.dueTime || null, priority: t.priority || 0, groupId: t.groupId || null, parentId: t.parentId || null });
    }
    if (!saved) { TJ.toast('保存失败'); return null; }
    TJ.render();
    if (close) TJ.closeSheet();
    return saved;
  }

  TJ.ACT['td:new'] = () => todoSheet(blankTodo(), false);
  TJ.ACT['td:new:today'] = () => todoSheet(blankTodo({ planDay: todayKey() }), false);
  TJ.ACT['td:open'] = (arg) => {
    if (TJ.state.todoBatchMode) { TJ.ACT['td:select'](arg); return; }
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    todoSheet({ id: t.id, title: t.title, desc: t.desc, planDay: t.planDay, due: t.due, dueTime: t.dueTime,
      priority: t.priority, groupId: t.groupId, parentId: t.parentId }, false);
  };
  TJ.ACT['td:select'] = (arg) => {
    TJ.state.todoSel[arg] = !TJ.state.todoSel[arg];
    TJ.render();
  };
  TJ.ACT['td:parent'] = (arg) => {
    if (TJ.state.todoBatchMode) { TJ.ACT['td:select'](arg); return; }
    TJ.state.todoChildOpen[arg] = !childOpen(arg);
    TJ.render();
  };
  TJ.ACT['td:child:new'] = (arg) => {
    const p = M.todoById(TJ.db, arg);
    if (!p) return;
    todoSheet(blankTodo({ parentId: p.id, planDay: p.planDay, due: p.due, dueTime: p.dueTime, groupId: p.groupId }), false);
  };
  TJ.ACT['td:save'] = () => { saveTodo(true); };
  TJ.ACT['td:save:continue'] = () => {
    const saved = saveTodo(false);
    if (!saved) return;
    const t = TJ.td;
    TJ.td = blankTodo({ planDay: t.planDay, due: t.due, dueTime: t.dueTime, priority: t.priority, groupId: t.groupId, parentId: t.parentId });
    todoSheet(TJ.td, false);
  };
  TJ.ACT['td:date'] = (arg) => {
    syncTodoInputs();
    const t = TJ.td;
    if (arg === 'today') { t.planDay = todayKey(); t.due = null; t.dueTime = null; }
    else if (arg === 'none') { t.planDay = null; t.due = null; t.dueTime = null; }
    else if (arg === 'due') { t.planDay = null; t.due = t.due || todayKey(); }
    todoSheet(t, false);
  };
  TJ.ACT['td:date:due'] = (v) => {
    const t = TJ.td; if (!t) return;
    t.planDay = null;
    t.due = v || todayKey();
  };
  TJ.ACT['td:date:dueTime'] = (v, el) => {
    const t = TJ.td; if (!t) return;
    t.dueTime = v || null;
    const btn = TJ.$('#tdTimeBtn');
    if (btn) btn.textContent = v || '24:00';
  };
  TJ.ACT['td:time:pick'] = () => {
    const el = TJ.$('#tdDueTime');
    if (!el) return;
    try { if (el.showPicker) { el.showPicker(); return; } } catch (e) { }
    el.focus(); el.click();
  };
  TJ.ACT['td:prio'] = () => {
    syncTodoInputs();
    TJ.td.priority = ((TJ.td.priority || 0) + 1) % 4;
    todoSheet(TJ.td, false);
  };
  TJ.ACT['td:group'] = () => {
    syncTodoInputs();
    const t = TJ.td;
    const groups = (TJ.db.todoGroups || []);
    const rows = [TJ.rowHtml({ title: '未分组', right: !t.groupId ? TJ.icon('check', 18) : '', act: 'td:group:set', arg: '' })]
      .concat(groups.map((g) => TJ.rowHtml({ title: g.name, right: t.groupId === g.id ? TJ.icon('check', 18) : '', act: 'td:group:set', arg: g.id })));
    TJ.openSheet('<div class="sheet-head"><span>分组</span><button class="x" data-act="td:back">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + rows.join('') +
      '<div class="tp-add"><input id="tdNewGroup" placeholder="分组名称"><button class="btn-mini" data-act="td:group:new">添加</button></div></div>',
    { cls: 'menu' });
  };
  TJ.ACT['td:group:set'] = (arg) => { TJ.td.groupId = arg || null; todoSheet(TJ.td, false); };
  TJ.ACT['td:group:new'] = () => {
    const i = TJ.$('#tdNewGroup');
    const name = i ? i.value.trim() : '';
    if (!name) { TJ.toast('请输入分组名称'); return; }
    const g = M.addTodoGroup(TJ.db, name);
    TJ.td.groupId = g.id;
    todoSheet(TJ.td, false);
  };
  TJ.ACT['td:back'] = () => todoSheet(TJ.td, false);

  // ── 子待办批量 ──
  function childBatchSheet(parentId) {
    const p = M.todoById(TJ.db, parentId);
    if (!p) return;
    const kids = M.todoChildren(TJ.db, parentId);
    const pick = TJ.state.todoChildPick || (TJ.state.todoChildPick = {});
    const rows = kids.map((k) =>
      '<div class="row tap" data-act="td:child:pick" data-arg="' + k.id + '"><div class="row-m"><div class="row-t">' +
      TJ.esc(k.title || '') + '</div></div><div class="row-v">' + (pick[k.id] ? TJ.icon('check', 18) : '') + '</div></div>').join('');
    TJ.openSheet('<div class="sheet-head"><span>子待办</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + (rows || '<div class="td-empty">暂无子待办</div>') + '</div>' +
      '<div class="sheet-foot"><button class="btn ghost" data-act="td:child:batch:del" data-arg="' + parentId + '">删除</button>' +
      '<button class="btn primary" data-act="td:child:batch:edit" data-arg="' + parentId + '">编辑</button></div>',
    { cls: 'menu' });
  }
  function batchIds(parentId) {
    const kids = M.todoChildren(TJ.db, parentId);
    const pick = TJ.state.todoChildPick || {};
    return kids.filter((k) => pick[k.id]).map((k) => k.id);
  }
  TJ.ACT['td:child:batch'] = (arg) => { TJ.state.todoChildPick = {}; childBatchSheet(arg); };
  TJ.ACT['td:child:pick'] = (arg) => {
    const pick = TJ.state.todoChildPick || (TJ.state.todoChildPick = {});
    pick[arg] = !pick[arg];
    const parentId = (TJ.db.todos.find((t) => t.id === arg) || {}).parentId;
    if (parentId) childBatchSheet(parentId);
  };
  TJ.ACT['td:child:batch:del'] = (arg) => {
    const ids = batchIds(arg);
    if (!ids.length) { TJ.toast('请选择子待办'); return; }
    TJ.confirm('删除选中的 ' + ids.length + ' 个子待办？', () => {
      ids.forEach((id) => M.removeTodo(TJ.db, id));
      TJ.state.todoChildPick = {};
      TJ.state.todoChildOpen[arg] = true;
      TJ.closeSheet(); TJ.render();
    }, '删除');
  };
  TJ.ACT['td:child:batch:edit'] = (arg) => {
    const ids = batchIds(arg);
    if (!ids.length) { TJ.toast('请选择子待办'); return; }
    TJ.state.todoBatchIds = ids;
    TJ.openSheet('<div class="sheet-head"><span>日期</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '今天', act: 'td:child:batch:date', arg: 'today' }) +
      TJ.rowHtml({ title: '无日期', act: 'td:child:batch:date', arg: 'none' }) +
      '<div class="row"><div class="row-m"><div class="row-t">截止日期</div></div><div class="row-v"><input type="date" value="' + todayKey() + '" data-chg="td:child:batch:due" data-arg="' + arg + '"></div></div>' +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:child:batch:date'] = (arg) => {
    const ids = TJ.state.todoBatchIds || [];
    const parentId = ids.length ? (M.todoById(TJ.db, ids[0]) || {}).parentId : null;
    ids.forEach((id) => M.updateTodo(TJ.db, id, { planDay: arg === 'today' ? todayKey() : null, due: null, dueTime: null }));
    if (parentId) { M.syncTodoParent(TJ.db, parentId); TJ.state.todoChildOpen[parentId] = true; }
    TJ.state.todoChildPick = {};
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['td:child:batch:due'] = (v, el) => {
    const ids = TJ.state.todoBatchIds || [];
    const parentId = ids.length ? (M.todoById(TJ.db, ids[0]) || {}).parentId : null;
    ids.forEach((id) => M.updateTodo(TJ.db, id, { planDay: null, due: v || null, dueTime: null }));
    if (parentId) { M.syncTodoParent(TJ.db, parentId); TJ.state.todoChildOpen[parentId] = true; }
    TJ.state.todoChildPick = {};
    TJ.closeSheet(); TJ.render();
  };

  // ── 条目与分组操作 ──
  TJ.ACT['td:toggle'] = (arg) => { M.toggleTodo(TJ.db, arg); TJ.vibrate(15); TJ.render(); };
  TJ.ACT['td:collapse'] = (arg) => {
    const c = TJ.db.settings.todoCollapsed || (TJ.db.settings.todoCollapsed = {});
    c[arg] = !c[arg];
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };
  TJ.ACT['td:gmenu'] = (arg, el) => {
    const g = M.todoGroupsAll(TJ.db).find((x) => x.id === arg);
    if (!g) return;
    const rows = [];
    if (!g.builtin) {
      rows.push(TJ.rowHtml({ title: '重命名分组', act: 'td:gmenu:rename', arg: arg }));
      rows.push(TJ.rowHtml({ title: '删除分组', act: 'td:gmenu:del', arg: arg }));
    }
    rows.push(TJ.rowHtml({ title: '新建分组', act: 'td:gmenu:new', arg: arg }));
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(g.name) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + rows.join('') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:gmenu:new'] = () => {
    TJ.openSheet('<div class="sheet-head"><span>新建分组</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="tp-add"><input id="gName" placeholder="分组名称"><button class="btn-mini" data-act="td:gmenu:new:ok">添加</button></div></div>', { cls: 'menu' });
  };
  TJ.ACT['td:gmenu:new:ok'] = () => {
    const i = TJ.$('#gName');
    const n = i ? i.value.trim() : '';
    if (!n) { TJ.toast('请输入名称'); return; }
    M.addTodoGroup(TJ.db, n);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['td:gmenu:rename'] = (arg) => {
    const g = (TJ.db.todoGroups || []).find((x) => x.id === arg);
    if (!g) return;
    TJ.openSheet('<div class="sheet-head"><span>重命名</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="tp-add"><input id="gName" value="' + TJ.esc(g.name) + '"><button class="btn-mini" data-act="td:gmenu:rename:ok" data-arg="' + arg + '">保存</button></div></div>', { cls: 'menu' });
  };
  TJ.ACT['td:gmenu:rename:ok'] = (arg) => {
    const i = TJ.$('#gName');
    const n = i ? i.value.trim() : '';
    if (!n) { TJ.toast('请输入名称'); return; }
    M.updateTodoGroup(TJ.db, arg, { name: n });
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['td:gmenu:del'] = (arg) => {
    TJ.confirm('删除该分组？分组内的待办会回到未分组', () => { M.removeTodoGroup(TJ.db, arg); TJ.render(); }, '删除');
  };
  TJ.ACT['td:imenu'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    const kids = M.todoChildren(TJ.db, arg);
    const rows = [
      TJ.rowHtml({ title: '上移', act: 'td:move', arg: arg + '|-1' }),
      TJ.rowHtml({ title: '下移', act: 'td:move', arg: arg + '|1' }),
      TJ.rowHtml({ title: '移动到分组', act: 'td:movegroup', arg: arg }),
    ];
    if (!t.parentId) rows.push(TJ.rowHtml({ title: '添加子待办', act: 'td:child:new', arg: arg }));
    rows.push(TJ.rowHtml({ title: '编辑', act: 'td:menu:edit', arg: arg }));
    if (kids.length) rows.push(TJ.rowHtml({ title: '批量管理子待办', act: 'td:child:batch', arg: arg }));
    if (!kids.length) rows.push(TJ.rowHtml({ title: t.status === 'abandoned' ? '恢复' : '放弃', act: 'td:menu:abandon', arg: arg }));
    rows.push(TJ.rowHtml({ title: '归档', act: 'td:menu:archive', arg: arg }));
    rows.push(TJ.rowHtml({ title: '删除', act: 'td:menu:del', arg: arg }));
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(t.title || '待办') + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + rows.join('') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:move'] = (arg) => {
    const p = String(arg).split('|');
    const t = M.todoById(TJ.db, p[0]);
    if (!t) return;
    const scope = TJ.state.tab === 'today' ? 'today' : 'todo';
    if (scope === 'todo') { TJ.db.settings.todoSort = 'manual'; M.commit(TJ.db, ['settings']); }
    const ok = M.moveTodo(TJ.db, p[0], +p[1], scope);
    TJ.closeSheet();
    if (!ok) TJ.toast('已经到边上了');
    TJ.render();
  };
  TJ.ACT['td:movegroup'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    const rows = [TJ.rowHtml({ title: '未分组', right: !t.groupId ? TJ.icon('check', 18) : '', act: 'td:movegroup:set', arg: arg + '|' })]
      .concat((TJ.db.todoGroups || []).map((g) => TJ.rowHtml({ title: g.name, right: t.groupId === g.id ? TJ.icon('check', 18) : '', act: 'td:movegroup:set', arg: arg + '|' + g.id })));
    TJ.openSheet('<div class="sheet-head"><span>移动到分组</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + rows.join('') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:movegroup:set'] = (arg) => {
    const p = String(arg).split('|');
    const id = p[0], gid = p[1] || null;
    const t = M.todoById(TJ.db, id);
    if (!t) return;
    M.updateTodo(TJ.db, id, { groupId: gid });
    M.todoChildren(TJ.db, id).forEach((k) => M.updateTodo(TJ.db, k.id, { groupId: gid }));
    TJ.closeSheet(); TJ.toast('已移动'); TJ.render();
  };
  TJ.ACT['td:menu:edit'] = (arg) => { TJ.closeSheet(); TJ.ACT['td:open'](arg); };
  TJ.ACT['td:menu:abandon'] = (arg) => { M.abandonTodo(TJ.db, arg); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['td:menu:archive'] = (arg) => {
    const kids = M.todoChildren(TJ.db, arg);
    kids.forEach((k) => M.updateTodo(TJ.db, k.id, { archived: true }));
    M.updateTodo(TJ.db, arg, { archived: true });
    TJ.closeSheet(); TJ.toast('已归档'); TJ.render();
  };
  TJ.ACT['td:menu:del'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    const n = t ? M.todoChildren(TJ.db, t.id).length : 0;
    TJ.confirm(n ? '删除这条待办及其 ' + n + ' 个子待办？' : '删除这条待办？', () => { M.removeTodo(TJ.db, arg); TJ.render(); }, '删除');
  };

  // ── 顶栏与批量 ──
  TJ.ACT['td:all'] = () => {
    const all = [];
    visibleGroups().forEach((g) => M.todosOfGroup(TJ.db, g.id).forEach((t) => all.push(t)));
    const sel = TJ.state.todoSel;
    if (!TJ.state.todoBatchMode) {
      TJ.state.todoBatchMode = true;
      all.forEach((t) => { sel[t.id] = true; });
    } else {
      const anyOff = all.some((t) => !sel[t.id]);
      all.forEach((t) => { sel[t.id] = anyOff; });
    }
    TJ.render();
  };
  TJ.ACT['td:archive'] = () => { TJ.state.todoShowArchived = !TJ.state.todoShowArchived; TJ.render(); };
  TJ.ACT['td:batch'] = (arg) => {
    const ids = Object.keys(TJ.state.todoSel).filter((k) => TJ.state.todoSel[k]);
    if (arg === 'clear') { TJ.state.todoSel = {}; TJ.state.todoBatchMode = false; TJ.render(); return; }
    if (!ids.length) return;
    const run = () => {
      ids.forEach((id) => {
        if (arg === 'done') M.toggleTodo(TJ.db, id);
        else if (arg === 'abandon') M.abandonTodo(TJ.db, id);
        else if (arg === 'archive') M.updateTodo(TJ.db, id, { archived: true });
        else if (arg === 'del') M.removeTodo(TJ.db, id);
      });
      TJ.state.todoSel = {};
      TJ.state.todoBatchMode = false;
      TJ.render();
    };
    if (arg === 'del') TJ.confirm('删除选中的 ' + ids.length + ' 条待办？', run, '删除');
    else run();
  };
  TJ.ACT['td:menu'] = () => {
    const s = TJ.db.settings;
    const v = (id, name, ico) => '<button class="vb' + (s.todoView === id ? ' on' : '') + '" data-act="td:view" data-arg="' + id + '">' + TJ.icon(ico, 16) + name + '</button>';
    const sorts = [['manual', '手动'], ['created', '创建时间'], ['due', '截止日期'], ['priority', '优先级']];
    TJ.openSheet('<div class="sheet-head"><span>待办项</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="more-views">' + v('list', '列表', 'list') + v('board', '看板', 'board') + v('quad', '四象限', 'quad') + '</div>' +
      TJ.rowHtml({ title: '排序', value: (sorts.find((x) => x[0] === s.todoSort) || sorts[0])[1], act: 'td:sort' }) +
      TJ.rowHtml({ title: '显示已完成', right: TJ.switchHtml(!!s.showCompleted, 'td:toggle2', 'showCompleted') }) +
      TJ.rowHtml({ title: '显示已放弃', right: TJ.switchHtml(!!s.showAbandoned, 'td:toggle2', 'showAbandoned') }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:view'] = (arg) => { TJ.db.settings.todoView = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['td:toggle2'] = (arg) => { TJ.db.settings[arg] = !TJ.db.settings[arg]; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['td:sort'] = () => {
    const s = TJ.db.settings;
    const opt = (k, label) => TJ.rowHtml({ title: label, right: s.todoSort === k ? TJ.icon('check', 18) : '', act: 'td:sort:set', arg: k });
    TJ.openSheet('<div class="sheet-head"><span>排序</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + opt('manual', '手动') + opt('created', '创建时间') + opt('due', '截止日期') + opt('priority', '优先级') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:sort:set'] = (arg) => { TJ.db.settings.todoSort = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
})();
