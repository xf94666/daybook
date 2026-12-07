/*! 时间日志复刻版 · 待办项（列表 / 看板 / 四象限、新建面板、分组菜单） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;

  function visibleGroups() {
    const s = TJ.db.settings;
    return M.todoGroupsAll(TJ.db).filter((g) => {
      if (g.id === 'done') return s.showCompleted;
      if (g.id === 'abandon') return s.showAbandoned;
      return true;
    });
  }

  function itemHtml(t, opts) {
    opts = opts || {};
    const prio = t.priority || 0;
    const due = t.due ? '<span class="td-due' + (t.due <= M.dayKey(Date.now()) ? ' late' : '') + '">' + TJ.icon('calendar', 14) + t.due + '</span>' : '';
    const desc = t.desc ? '<div class="td-s">' + TJ.esc(t.desc) + '</div>' : '';
    const sel = TJ.state.todoSel[t.id];
    return '<div class="td-item' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') + '" data-act="td:open" data-arg="' + t.id + '" data-long="td:imenu" data-arg="' + t.id + '">' +
      '<button class="td-check' + (t.status === 'done' ? ' on' : '') + '" data-act="td:toggle" data-arg="' + t.id + '">' + (t.status === 'done' ? TJ.icon('check', 14) : '') + '</button>' +
      '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '（无标题）') + '</div>' + desc +
      '<div class="td-meta">' + due + (opts.group ? '<span class="td-grp">' + TJ.esc(opts.group) + '</span>' : '') + '</div></div>' +
      (prio ? '<span class="td-flag p' + prio + '">' + TJ.icon('flag', 16) + '</span>' : '') + '</div>';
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
    const all = (TJ.db.todos || []).filter((t) => t.status === 'open' && !t.archived);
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
      const head = '<div class="topbar"><div class="tb-l"><span class="tb-title">待办项</span>' +
        (TJ.state.todoShowArchived ? '<span class="tb-chip">已归档</span>' : '') + '</div><div class="tb-r">' +
        '<button class="tb-btn" data-act="td:all" title="全选">' + TJ.icon('all') + '</button>' +
        '<button class="tb-btn' + (TJ.state.todoShowArchived ? ' on' : '') + '" data-act="td:archive" title="归档">' + TJ.icon('archive') + '</button>' +
        '<button class="tb-btn" data-act="td:new" title="新建">' + TJ.icon('plus') + '</button>' +
        '<button class="tb-btn" data-act="td:menu" title="更多">' + TJ.icon('more') + '</button></div></div>';
      const body = s.todoView === 'board' ? boardHtml() : (s.todoView === 'quad' ? quadHtml() : listHtml());
      const batch = selCount ? '<div class="td-batch"><span>已选 ' + selCount + ' 项</span>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="done">完成</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="abandon">放弃</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="archive">归档</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="del">删除</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="clear">取消</button></div>' : '';
      return head + '<div class="tl-body todo">' + body + '</div>' + batch;
    },
  };

  // ── 新建 / 编辑面板 ──
  function todoSheet(td, full) {
    const db = TJ.db;
    TJ.td = td || { id: null, title: '', desc: '', due: null, priority: 0, groupId: null };
    const t = TJ.td;
    const groups = M.todoGroupsAll(db).filter((g) => !g.builtin || g.id === 'none');
    const gname = t.groupId ? ((db.todoGroups || []).find((g) => g.id === t.groupId) || {}).name || '未分组' : '未分组';
    const prioName = ['无', '低', '中', '高'][t.priority || 0];
    TJ.openSheet('<div class="sheet-head"><span>' + (t.id ? '编辑待办' : '新建待办') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body td-panel' + (full ? ' full' : '') + '">' +
      '<input id="tdTitle" class="td-in title" placeholder="准备做什么?" value="' + TJ.esc(t.title) + '" maxlength="200">' +
      '<textarea id="tdDesc" class="td-in desc" placeholder="添加描述" maxlength="2000">' + TJ.esc(t.desc) + '</textarea>' +
      '<div class="td-tools">' +
      '<button class="tool" data-act="td:due">' + TJ.icon('calendar', 18) + '<span>' + (t.due || '日期') + '</span></button>' +
      '<button class="tool" data-act="td:prio">' + TJ.icon('flag', 18) + '<span>' + prioName + '</span></button>' +
      '<button class="tool" data-act="td:group">' + TJ.icon('folder', 18) + '<span>' + TJ.esc(gname) + '</span></button>' +
      '<button class="tool" data-act="td:full">' + TJ.icon('expand', 18) + '</button>' +
      '<button class="tool send" data-act="td:save">' + TJ.icon('send', 18) + '</button>' +
      '</div></div>', { cls: 'tdsheet' + (full ? ' fullsheet' : ''), onMount: function (el) { const i = TJ.$('#tdTitle', el); if (i) i.focus(); } });
  }
  function syncTodoInputs() {
    const t = TJ.td; if (!t) return;
    const a = TJ.$('#tdTitle'), b = TJ.$('#tdDesc');
    if (a) t.title = a.value;
    if (b) t.desc = b.value;
  }
  TJ.ACT['td:new'] = () => todoSheet(null, false);
  TJ.ACT['td:open'] = (arg) => {
    if (Object.keys(TJ.state.todoSel).some((k) => TJ.state.todoSel[k])) {
      TJ.state.todoSel[arg] = !TJ.state.todoSel[arg];
      TJ.render();
      return;
    }
    const t = (TJ.db.todos || []).find((x) => x.id === arg);
    if (!t) return;
    todoSheet({ id: t.id, title: t.title, desc: t.desc, due: t.due, priority: t.priority, groupId: t.groupId }, false);
  };
  TJ.ACT['td:save'] = () => {
    syncTodoInputs();
    const t = TJ.td;
    if (!t.title.trim()) { TJ.toast('请输入标题'); return; }
    if (t.id) M.updateTodo(TJ.db, t.id, { title: t.title, desc: t.desc, due: t.due, priority: t.priority, groupId: t.groupId });
    else M.addTodo(TJ.db, { title: t.title, desc: t.desc, due: t.due, priority: t.priority, groupId: t.groupId });
    TJ.closeSheet();
    TJ.render();
  };
  TJ.ACT['td:full'] = () => { syncTodoInputs(); todoSheet(TJ.td, true); };
  TJ.ACT['td:due'] = () => {
    syncTodoInputs();
    const t = TJ.td;
    const today = M.dayKey(Date.now());
    const tmr = M.dayKey(M.addDays(Date.now(), 1));
    const wk = M.dayKey(M.addDays(Date.now(), 7));
    const opt = (v, label) => TJ.rowHtml({ title: label, right: t.due === v ? TJ.icon('check', 18) : '', act: 'td:due:set', arg: v || '' });
    TJ.openSheet('<div class="sheet-head"><span>日期</span><button class="x" data-act="td:back">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + opt('', '无日期') + opt(today, '今天') + opt(tmr, '明天') + opt(wk, '一周后') +
      '<div class="row"><div class="row-m"><div class="row-t">自定义</div></div><div class="row-v"><input type="date" id="tdDate" value="' + (t.due || '') + '" data-chg="td:due:input"></div></div></div>',
    { cls: 'menu' });
  };
  TJ.ACT['td:due:set'] = (arg) => { TJ.td.due = arg || null; todoSheet(TJ.td, false); };
  TJ.ACT['td:due:input'] = (v) => { TJ.td.due = v || null; todoSheet(TJ.td, false); };
  TJ.ACT['td:back'] = () => todoSheet(TJ.td, false);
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
      '<div class="tp-add"><input id="tdNewGroup" placeholder="新分组名称"><button class="btn-mini" data-act="td:group:new">添加</button></div></div>',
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
    const t = (TJ.db.todos || []).find((x) => x.id === arg);
    if (!t) return;
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(t.title || '待办') + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '编辑', act: 'td:menu:edit', arg: arg }) +
      TJ.rowHtml({ title: t.status === 'abandoned' ? '恢复' : '放弃', act: 'td:menu:abandon', arg: arg }) +
      TJ.rowHtml({ title: '归档', act: 'td:menu:archive', arg: arg }) +
      TJ.rowHtml({ title: '删除', act: 'td:menu:del', arg: arg }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:menu:edit'] = (arg) => { TJ.closeSheet(); TJ.ACT['td:open'](arg); };
  TJ.ACT['td:menu:abandon'] = (arg) => { M.abandonTodo(TJ.db, arg); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['td:menu:archive'] = (arg) => { M.updateTodo(TJ.db, arg, { archived: true }); TJ.closeSheet(); TJ.toast('已归档'); TJ.render(); };
  TJ.ACT['td:menu:del'] = (arg) => { TJ.confirm('删除这条待办？', () => { M.removeTodo(TJ.db, arg); TJ.render(); }, '删除'); };

  // ── 顶栏与批量 ──
  TJ.ACT['td:all'] = () => {
    const s = TJ.db.settings;
    const all = [];
    visibleGroups().forEach((g) => M.todosOfGroup(TJ.db, g.id).forEach((t) => all.push(t)));
    const sel = TJ.state.todoSel;
    const anyOff = all.some((t) => !sel[t.id]);
    all.forEach((t) => { sel[t.id] = anyOff; });
    TJ.render();
  };
  TJ.ACT['td:archive'] = () => { TJ.state.todoShowArchived = !TJ.state.todoShowArchived; TJ.render(); };
  TJ.ACT['td:batch'] = (arg) => {
    const ids = Object.keys(TJ.state.todoSel).filter((k) => TJ.state.todoSel[k]);
    if (arg === 'clear') { TJ.state.todoSel = {}; TJ.render(); return; }
    if (!ids.length) return;
    const run = () => {
      ids.forEach((id) => {
        if (arg === 'done') M.toggleTodo(TJ.db, id);
        else if (arg === 'abandon') M.abandonTodo(TJ.db, id);
        else if (arg === 'archive') M.updateTodo(TJ.db, id, { archived: true });
        else if (arg === 'del') M.removeTodo(TJ.db, id);
      });
      TJ.state.todoSel = {};
      TJ.render();
    };
    if (arg === 'del') TJ.confirm('删除选中的 ' + ids.length + ' 条待办？', run, '删除');
    else run();
  };
  TJ.ACT['td:menu'] = () => {
    const s = TJ.db.settings;
    const v = (id, name, ico) => '<button class="vb' + (s.todoView === id ? ' on' : '') + '" data-act="td:view" data-arg="' + id + '">' + TJ.icon(ico, 16) + name + '</button>';
    const sorts = [['created', '创建时间'], ['due', '截止日期'], ['priority', '优先级']];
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
      '<div class="sheet-body">' + opt('created', '创建时间') + opt('due', '截止日期') + opt('priority', '优先级') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:sort:set'] = (arg) => { TJ.db.settings.todoSort = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
})();
