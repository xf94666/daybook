/*! 每日计划 · 待办项（列表 / 看板 / 四象限、新建面板、分组菜单、子待办） */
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
  /* ── 图片：小图原样保留，只有过大才重新编码（长边 1080，逐步降质）── */
  const PHOTO_MAX = 4;             // 每条待办最多几张
  const PHOTO_EDGE = 1080;         // 长边上限
  const PHOTO_SOFT = 260 * 1024;   // 小于这个字节数就不动它
  const PHOTO_HARD = 420 * 1024;   // 压到这个以内才收

  function photoStrip(t, small) {
    const ps = t.photos || [];
    if (!ps.length) return '';
    const show = ps.slice(0, small ? 2 : 3);
    return '<div class="td-photos' + (small ? ' sm' : '') + '">' + show.map((p, i) =>
      '<img class="td-photo" src="' + p.data + '" data-act="td:photo" data-arg="' + t.id + '|' + i + '">').join('') +
      (ps.length > show.length ? '<span class="td-photo-n">+' + (ps.length - show.length) + '</span>' : '') + '</div>';
  }

  function compressImage(file, cb) {
    const reader = new FileReader();
    reader.onerror = () => cb(null);
    reader.onload = function () {
      const src = String(reader.result || '');
      if (!src) { cb(null); return; }
      const img = new Image();
      img.onerror = () => cb(null);
      img.onload = function () {
        const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
        const scale = Math.min(1, PHOTO_EDGE / Math.max(w0, h0 || 1));
        // 本来就小：原图直接用，不做任何重编码，保证细节
        if (file.size <= PHOTO_SOFT && scale >= 1) { cb({ data: src, w: w0, h: h0 }); return; }
        const w = Math.round(w0 * scale) || 1, h = Math.round(h0 * scale) || 1;
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0, w, h);
        let q = 0.82, out = cv.toDataURL('image/jpeg', q);
        while (out.length > PHOTO_HARD && q > 0.45) { q -= 0.12; out = cv.toDataURL('image/jpeg', q); }
        cb({ data: out, w: w, h: h });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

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

  /** 备注：默认只露前 60 字（两行），点一下才展开全文 */
  const NOTE_CLAMP = 60;
  function noteHtml(t) {
    const s = String(t.desc || '').trim();
    if (!s) return '';
    const long = s.replace(/\s+/g, ' ').length > NOTE_CLAMP || /\n/.test(s);
    const open = !!(TJ.state.noteOpen && TJ.state.noteOpen[t.id]);
    return '<div class="td-note' + (long ? ' clamp' : '') + (open ? ' open' : '') + '"' +
      (long ? ' data-act="td:note" data-arg="' + t.id + '"' : '') + '>' + TJ.esc(s) + '</div>';
  }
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
      noteHtml(t) +
      (dateText(t) ? '<div class="td-meta">' + dueHtml(t) + '</div>' : '') +
      photoStrip(t, true) +
      '</div>' +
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
        '<div class="td-item td-parent' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') + '" data-act="' + (TJ.state.todoBatchMode ? 'td:select' : 'td:open') + '" data-arg="' + t.id + '" data-long="td:imenu">' +
        '<span class="td-parent-ico">' + TJ.icon('list', 18) + '</span>' +
        '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '') + '</div>' +
        noteHtml(t) +
        '<div class="td-meta">' + dueHtml(t) + '<span class="td-kids">' + p.done + '/' + p.total + ' 项</span></div></div>' +
        selBox(sel, 'td:select', t.id) +
        '<span class="td-chev" data-act="td:parent" data-arg="' + t.id + '">' + TJ.icon(open ? 'up' : 'down', 16) + '</span></div>' +
        (open ? '<div class="td-children">' + kids.map(childHtml).join('') +
          '<div class="td-child-add"><button class="td-child-addbtn" data-act="td:child:new" data-arg="' + t.id + '">＋ 添加子待办</button>' +
          '<button class="td-child-batch" data-act="td:child:batch" data-arg="' + t.id + '">批量</button></div></div>' : '') +
        '</div>';
    }

    const due = dueHtml(t);
    const desc = noteHtml(t);
    return '<div class="td-item' + (t.status === 'done' ? ' done' : '') + (sel ? ' sel' : '') +
      '" data-act="' + (TJ.state.todoBatchMode ? 'td:select' : 'td:open') + '" data-arg="' + t.id + '" data-long="td:imenu">' +
      '<button class="td-check' + (t.status === 'done' ? ' on' : '') + '" data-act="td:toggle" data-arg="' + t.id + '">' + (t.status === 'done' ? TJ.icon('check', 14) : '') + '</button>' +
      '<div class="td-main"><div class="td-t">' + TJ.esc(t.title || '') + '</div>' + desc +
      ((due || opts.group) ? '<div class="td-meta">' + due + (opts.group ? '<span class="td-grp">' + TJ.esc(opts.group) + '</span>' : '') + '</div>' : '') +
      photoStrip(t) +
      '</div>' +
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

  /** 顶部快速统计：未完成 / 已完成 / 已放弃 */
  function quickStatsHtml() {
    const tops = (TJ.db.todos || []).filter((t) => !t.parentId && !t.archived);
    const n = (st) => tops.filter((t) => (t.status || 'open') === st).length;
    return '<div class="todo-stats">' +
      '<div class="todo-stat"><b>' + n('open') + '</b><span>未完成</span></div>' +
      '<div class="todo-stat"><b>' + n('done') + '</b><span>已完成</span></div>' +
      '<div class="todo-stat"><b>' + n('abandoned') + '</b><span>已放弃</span></div></div>';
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
      const body = s.todoView === 'board' ? boardHtml() : '<div class="todo-groups">' + listHtml() + '</div>';
      const batch = TJ.state.todoBatchMode ? '<div class="td-batch"><span>已选 ' + selCount + ' 项</span>' +
        (selCount ? '<button class="btn-mini" data-act="td:batch" data-arg="done">完成</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="abandon">放弃</button>' +
        '<button class="btn-mini" data-act="td:batch" data-arg="archive">归档</button>' +
        '<button class="btn-mini danger" data-act="td:batch" data-arg="del">删除</button>' : '') +
        '<button class="btn-mini" data-act="td:batch" data-arg="clear">取消</button></div>' : '';
      return head + '<div class="tl-body todo">' + quickStatsHtml() + body + '</div>' + batch;
    },
  };

  // ── 新建 / 编辑面板 ──
  function blankTodo(over) {
    return Object.assign({ id: null, title: '', desc: '', planDay: null, due: null, dueTime: null,
      groupId: null, parentId: null, photos: [], kids: null, status: 'open' }, over || {});
  }
  function dateMode(t) {
    if (t.planDay === todayKey()) return 'today';
    if (t.due) return 'due';
    return 'none';
  }

  /** 编辑父级时把已有子待办带进面板，新建时是空数组 */
  function loadKids(t) {
    if (!t.id || t.parentId) return [];
    return M.todoChildren(TJ.db, t.id).map((k) => ({ id: k.id, title: k.title || '', orig: k.title || '' }));
  }

  /** 小节内容：只在点了图标后才渲染进面板 */
  function kidsBody(t) {
    const list = t.kids || [];
    const rows = list.map((k, i) =>
      '<div class="tdlg-kid"><span class="tdlg-kid-i">' + (i + 1) + '</span>' +
      '<input class="tdlg-kid-in" data-chg="td:kid" data-arg="' + i + '" value="' + TJ.esc(k.title || '') + '" maxlength="200" placeholder="子待办内容">' +
      '<button class="tdlg-kid-del" data-act="td:kid:del" data-arg="' + i + '">' + TJ.icon('close', 14) + '</button></div>').join('');
    return '<div class="td-sec-body">' + (rows || '<div class="tdlg-hint">还没有子待办</div>') +
      '<button class="tdlg-add-sub" data-act="td:kid:add">＋ 添加子待办</button></div>';
  }

  function photoBody(t) {
    const list = t.photos || [];
    const n = list.length;
    const thumbs = list.map((p, i) =>
      '<div class="tdlg-ph"><img src="' + p.data + '" alt=""><button data-act="td:photo:del" data-arg="' + i + '">' +
      TJ.icon('close', 12) + '</button></div>').join('');
    return '<div class="td-sec-body"><div class="tdlg-imgs">' +
      (thumbs || '<div class="tdlg-hint">还没有图片</div>') +
      (n >= PHOTO_MAX ? '' : '<label class="tdlg-add-ph">＋' +
        '<input type="file" accept="image/*" multiple class="td-ph-input" data-chg="td:photo:file"></label>') +
      '</div><div class="tdlg-hint">最多 ' + PHOTO_MAX + ' 张，已用 ' + n + ' 张</div></div>';
  }

  function groupBody(t) {
    const groups = (TJ.db.todoGroups || []).filter((g) => g.id !== 'done' && g.id !== 'abandon');
    const chip = (id, name) => '<button class="tdlg-chip' + ((t.groupId || '') === id ? ' on' : '') +
      '" data-act="td:group:set" data-arg="' + TJ.esc(id) + '">' + TJ.esc(name) + '</button>';
    return '<div class="td-sec-body"><div class="tdlg-chips">' + chip('', '未分组') +
      groups.map((g) => chip(g.id, g.name)).join('') + '</div>' +
      '<div class="tp-add"><input id="tdNewGroup" placeholder="新建分组"><button class="btn-mini" data-act="td:group:new">添加</button></div></div>';
  }
  function todoSheet(td, full, noFocus) {
    const db = TJ.db;
    if (!noFocus) {
      // 打开面板时默认全部收起；从「子待办」入口进来时例外
      if (!TJ.state.kidAutoOpen) { TJ.state.kidOpen = false; TJ.state.tdSec = null; }
      TJ.state.tdKeepSec = false;
    }
    TJ.state.kidAutoOpen = false;
    TJ.td = blankTodo(td || {});
    const t = TJ.td;
    if (!Array.isArray(t.kids)) t.kids = loadKids(t);
    if (!Array.isArray(t.photos)) t.photos = [];
    const editing = !!t.id;
    const child = !!t.parentId;
    const mode = dateMode(t);
    const openSec = TJ.state.tdSec || null;
    const title = editing ? '编辑待办' : (child ? '添加子待办' : '添加待办');
    const dateValue = mode === 'today' ? '今天'
      : (mode === 'due' ? ((t.due || todayKey()).slice(5).replace('-', '/') + ' ' + (t.dueTime || '24:00'))
        : (t.planDay ? M.fmtDateTitle(t.planDay, 'md') : '长期'));
    const chip = (m, label) => '<button class="tdlg-chip' + (mode === m ? ' on' : '') + '" data-act="td:date" data-arg="' + m + '">' + label + '</button>';
    const dueInput = mode === 'due'
      ? '<div class="tdlg-due">' +
        '<input type="date" id="tdDue" class="tdlg-due-input" value="' + TJ.esc(t.due || todayKey()) + '" data-chg="td:date:due">' +
        '<button type="button" class="tdlg-time-btn" id="tdTimeBtn" data-act="td:time:pick">' + TJ.esc(t.dueTime || '24:00') + '</button>' +
        '<input type="time" id="tdDueTime" class="tdlg-time-native" value="' + TJ.esc(t.dueTime || '') + '" data-chg="td:date:dueTime">' +
        '</div>'
      : '';
    const datePanel = '<div class="td-sec-body"><div class="tdlg-chips">' +
      chip('today', '今天') + chip('none', '长期') + chip('due', '截止日期') + '</div>' + dueInput +
      '<div class="tdlg-hint">长期 = 没有具体日期的待办，只在未分组和长期提醒里出现</div></div>';
    const canGiveUp = editing && !(t.kids || []).length;
    const foot = editing
      ? '<div class="tdlg-foot"><button class="tdlg-btn ghost danger" data-act="td:sheet:del" data-arg="' + t.id + '">删除</button>' +
        '<button class="tdlg-btn primary" data-act="td:save">保存修改</button></div>'
      : '<div class="tdlg-foot"><button class="tdlg-btn ghost" data-act="td:save:continue">保存并继续添加</button>' +
        '<button class="tdlg-btn primary" data-act="td:save">添加并关闭</button></div>';
    // 四个设置入口挤在一行图标里，默认全部收起，点哪个展开哪个
    const barBtn = (k, ic, label, value) =>
      '<button class="td-bar-b' + (openSec === k ? ' on' : '') + '" data-act="td:sec" data-arg="' + k + '">' +
      '<span class="td-bar-ic">' + TJ.icon(ic, 18) + '</span>' +
      '<span class="td-bar-t">' + label + '</span><span class="td-bar-v">' + TJ.esc(value) + '</span></button>';
    const bar = '<div class="td-bar">' +
      barBtn('date', 'calendar', '日期', dateValue) +
      barBtn('group', 'folder', '分组', groupName(t.groupId)) +
      (child ? '' : barBtn('kids', 'all', '子待办', ((t.kids || []).length ? (t.kids || []).length + ' 项' : '无'))) +
      barBtn('photo', 'grid', '图片', ((t.photos || []).length ? (t.photos || []).length + ' 张' : '无')) +
      '</div>';
    const panel = !openSec ? ''
      : openSec === 'date' ? '<div class="td-sec">' + datePanel + '</div>'
        : openSec === 'group' ? '<div class="td-sec">' + groupBody(t) + '</div>'
          : openSec === 'kids' ? '<div class="td-sec">' + kidsBody(t) + '</div>'
            : '<div class="td-sec">' + photoBody(t) + '</div>';

    TJ.openSheet('<div class="sheet-head tdlg-head"><span>' + title + '</span>' +
      '<button class="x" data-act="sheet:close" aria-label="关闭">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body tdlg-body">' +
      '<div class="td-box">' +
      '<input id="tdTitle" class="tdlg-title" value="' + TJ.esc(t.title) + '" maxlength="200" autocomplete="off" placeholder="任务标题（必填）">' +
      '<p class="tdlg-err" id="tdTitleError" hidden>请先填写待办标题</p>' +
      '<textarea id="tdDesc" class="tdlg-desc" maxlength="2000" placeholder="备注（选填），写点细节或补充信息">' + TJ.esc(t.desc) + '</textarea>' +
      '</div>' + bar + panel +
      (canGiveUp ? '<button class="tdlg-abandon' + (t.status === 'abandoned' ? ' on' : '') + '" data-act="td:sheet:abandon" data-arg="' + t.id + '">' +
        TJ.icon(t.status === 'abandoned' ? 'check' : 'flag', 16) + '<span>' + (t.status === 'abandoned' ? '恢复此待办' : '放弃此待办') + '</span></button>' : '') +
      '</div>' + foot,
    { cls: 'tdsheet tdcard tdlg' + (full ? ' fullsheet' : ''), onMount: function (el) {
      const ti = TJ.$('#tdTitle', el);
      const err = TJ.$('#tdTitleError', el);
      if (ti) ti.addEventListener('input', function () {
        if (ti.value.trim()) { ti.removeAttribute('aria-invalid'); if (err) err.hidden = true; }
      });
      if (noFocus) return;
      const i = ti;
      if (i) { i.focus(); try { i.setSelectionRange(0, 0); } catch (e) { } }
    } });
  }
  /** 折叠状态的兄弟待办，防止切换分组等操作把它重置 */
  TJ.state.kidOpen = false;
  /** 编辑面板里当前展开的小节（null = 全部收起） */
  TJ.state.tdSec = null;
  TJ.state.tdKeepSec = false;
  /** 列表里哪条备注被手动展开 */
  TJ.state.noteOpen = {};
  /** 点图标展开/收起对应小节 */
  TJ.ACT['td:sec'] = (arg) => {
    syncTodoInputs();
    TJ.state.tdSec = (TJ.state.tdSec === arg) ? null : arg;
    redrawSheet();
  };
  TJ.ACT['td:kid:toggle'] = () => {
    syncTodoInputs();
    TJ.state.tdSec = (TJ.state.tdSec === 'kids') ? null : 'kids';
    redrawSheet();
  };
  /** 标题为空时给内联校验，而不是只弹 toast */
  function showTitleError() {
    const i = TJ.$('#tdTitle');
    const e = TJ.$('#tdTitleError');
    if (i) { i.setAttribute('aria-invalid', 'true'); i.focus(); }
    if (e) e.hidden = false;
    return false;
  }
  function clearTitleError() {
    const i = TJ.$('#tdTitle');
    const e = TJ.$('#tdTitleError');
    if (i) i.removeAttribute('aria-invalid');
    if (e) e.hidden = true;
  }
  /** 面板里所有输入先落回 TJ.td，再继续做动作（避免重渲染丢内容） */
  function syncTodoInputs() {
    const t = TJ.td; if (!t) return;
    const a = TJ.$('#tdTitle'), b = TJ.$('#tdDesc');
    if (a) t.title = a.value;
    if (b) t.desc = b.value;
    TJ.$$('[data-chg="td:kid"]').forEach((el, i) => { if (t.kids[i]) t.kids[i].title = el.value; });
  }

  /** 子待办随父级一起保存：新增的建出来，改过的更新，清空的删掉 */
  function saveKids(parent, t) {
    if (!parent || !t || t.parentId) return 0;
    const fresh = M.todoById(TJ.db, parent.id) || parent;
    let n = 0;
    (t.kids || []).forEach((k) => {
      const title = String(k.title || '').trim();
      if (k.id) {
        if (!title) { M.removeTodo(TJ.db, k.id); n++; }
        else if (title !== (k.orig || '')) { M.updateTodo(TJ.db, k.id, { title: title }); n++; }
      } else if (title) {
        M.addTodo(TJ.db, { title: title, parentId: fresh.id, planDay: fresh.planDay || null,
          due: fresh.due || null, dueTime: fresh.dueTime || null, groupId: fresh.groupId || null });
        n++;
      }
    });
    if (n) M.syncTodoParent(TJ.db, fresh.id);
    return n;
  }

  function saveTodo(close) {
    syncTodoInputs();
    const t = TJ.td;
    if (!t || !String(t.title || '').trim()) { showTitleError(); return null; }
    clearTitleError();
    const photos = (t.photos || []).slice(0, PHOTO_MAX);
    let saved;
    if (t.id) {
      saved = M.updateTodo(TJ.db, t.id, { title: t.title, desc: t.desc, planDay: t.planDay || null,
        due: t.due || null, dueTime: t.dueTime || null, groupId: t.groupId || null, photos: photos });
    } else {
      saved = M.addTodo(TJ.db, { title: t.title, desc: t.desc, planDay: t.planDay || null,
        due: t.due || null, dueTime: t.dueTime || null, groupId: t.groupId || null, parentId: t.parentId || null, photos: photos });
    }
    if (!saved) { TJ.toast('保存失败'); return null; }
    saveKids(saved, t);
    TJ.render();
    if (close) TJ.closeSheet();
    return saved;
  }
  /** 只存图片/子待办这类面板内改动，不写库；重绘后把滚动位置放回去，不跳回顶部 */
  function redrawSheet() {
    syncTodoInputs();
    const box = TJ.$('.sheet-body');
    const top = box ? box.scrollTop : 0;
    todoSheet(TJ.td, false, true);
    const nb = TJ.$('.sheet-body');
    if (nb && top) nb.scrollTop = top;
  }
  TJ.ACT['td:photo:file'] = (v, el) => {
    const files = Array.prototype.slice.call((el && el.files) || [])
      .filter((f) => /^image\//.test(f.type || '')).slice(0, PHOTO_MAX);
    if (!files.length) return;
    syncTodoInputs();
    const t = TJ.td; if (!t) return;
    let left = files.length;
    const out = [];
    files.forEach((f, i) => {
      compressImage(f, function (p) {
        if (p) out[i] = p;
        if (--left === 0) {
          t.photos = (t.photos || []).concat(out.filter(Boolean)).slice(0, PHOTO_MAX);
          redrawSheet();
        }
      });
    });
  };
  TJ.ACT['td:photo:del'] = (arg) => {
    syncTodoInputs();
    const t = TJ.td; if (!t) return;
    t.photos.splice(+arg, 1);
    redrawSheet();
  };
  TJ.ACT['td:photo'] = (arg) => {
    const p = String(arg).split('|');
    const t = M.todoById(TJ.db, p[0]);
    const ph = t && t.photos && t.photos[+p[1]];
    if (!ph) return;
    TJ.openSheet('<div class="sheet-head"><span>图片</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body td-ph-view"><img src="' + ph.data + '" alt=""></div>', { cls: 'photosheet' });
  };
  TJ.ACT['td:kid:add'] = () => {
    syncTodoInputs();
    const t = TJ.td; if (!t) return;
    if (!Array.isArray(t.kids)) t.kids = [];
    t.kids.push({ id: null, title: '', orig: '' });
    redrawSheet();
    const ins = TJ.$$('[data-chg="td:kid"]');
    const last = ins[ins.length - 1];
    if (last) { last.focus(); try { last.setSelectionRange(0, 0); } catch (e) { } }
  };
  TJ.ACT['td:kid:del'] = (arg) => {
    syncTodoInputs();
    const t = TJ.td; if (!t) return;
    t.kids.splice(+arg, 1);
    redrawSheet();
  };
  TJ.ACT['td:kid'] = (v, el) => {
    const t = TJ.td; if (!t || !Array.isArray(t.kids)) return;
    const i = +(el && el.dataset ? el.dataset.arg : -1);
    if (t.kids[i]) t.kids[i].title = v;
  };

  TJ.ACT['td:sheet:abandon'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    if (M.todoChildren(TJ.db, arg).length) { TJ.toast('父级不能放弃，先处理子待办'); return; }
    M.abandonTodo(TJ.db, arg);
    TJ.closeSheet();
    TJ.render();
  };
  TJ.ACT['td:sheet:del'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    const n = t ? M.todoChildren(TJ.db, t.id).length : 0;
    TJ.confirm(n ? '删除这条待办及其 ' + n + ' 个子待办？' : '删除这条待办？进回收站保留 30 天', () => {
      M.removeTodo(TJ.db, arg);
      TJ.closeSheet();
      TJ.render();
      TJ.toast('已放入回收站');
    }, '删除');
  };

  TJ.ACT['td:new'] = () => todoSheet(blankTodo(), false);
  TJ.ACT['td:new:today'] = () => todoSheet(blankTodo({ planDay: todayKey() }), false);
  TJ.ACT['td:open'] = (arg) => {
    if (TJ.state.todoBatchMode) { TJ.ACT['td:select'](arg); return; }
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    todoSheet({ id: t.id, title: t.title, desc: t.desc, planDay: t.planDay, due: t.due, dueTime: t.dueTime,
      groupId: t.groupId, parentId: t.parentId, status: t.status, photos: (t.photos || []).slice() }, false);
  };
  TJ.ACT['td:select'] = (arg) => {
    TJ.state.todoSel[arg] = !TJ.state.todoSel[arg];
    TJ.render();
  };
  /** 展开/收起这条待办的完整备注 */
  TJ.ACT['td:note'] = (arg) => {
    if (!TJ.state.noteOpen) TJ.state.noteOpen = {};
    TJ.state.noteOpen[arg] = !TJ.state.noteOpen[arg];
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
    // 打开父级面板，展开子待办区并补一行空白子待办
    TJ.state.kidOpen = true;
    TJ.state.kidAutoOpen = true;
    TJ.state.tdSec = 'kids';
    TJ.ACT['td:open'](p.id);
    TJ.ACT['td:kid:add']();
  };
  TJ.ACT['td:save'] = () => { saveTodo(true); };
  TJ.ACT['td:save:continue'] = () => {
    const saved = saveTodo(false);
    if (!saved) return;
    const t = TJ.td;
    TJ.td = blankTodo({ planDay: t.planDay, due: t.due, dueTime: t.dueTime, groupId: t.groupId, parentId: t.parentId });
    todoSheet(TJ.td, false);
  };
  TJ.ACT['td:date'] = (arg) => {
    syncTodoInputs();
    const t = TJ.td;
    if (arg === 'today') { t.planDay = todayKey(); t.due = null; t.dueTime = null; }
    else if (arg === 'none') { t.planDay = null; t.due = null; t.dueTime = null; }
    else if (arg === 'due') { t.planDay = null; t.due = t.due || todayKey(); }
    redrawSheet();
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
  TJ.ACT['td:group:set'] = (arg) => { syncTodoInputs(); TJ.td.groupId = arg || null; redrawSheet(); };
  TJ.ACT['td:group:new'] = () => {
    const i = TJ.$('#tdNewGroup');
    const name = i ? i.value.trim() : '';
    if (!name) { TJ.toast('请输入分组名称'); return; }
    syncTodoInputs();
    const g = M.addTodoGroup(TJ.db, name);
    TJ.td.groupId = g.id;
    redrawSheet();
  };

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
  // 长按 → 操作面板：标题 + 快捷图标 + 三个主操作 + 统计摘要（借原版那种浮起的卡片形态）
  function quickBar(id) {
    const t = M.todoById(TJ.db, id);
    if (!t) return;
    TJ.state.qbId = id;
    const kids = M.todoChildren(TJ.db, id);
    const st = M.dashStats(TJ.db);
    const ico = (act, name, label, arg) => '<button class="qb2-ico" data-act="' + act + '" data-arg="' + arg + '">' +
      TJ.icon(name, 20) + '<span>' + label + '</span></button>';
    const main = (act, cls, label, arg) => '<button class="qb2-main' + cls + '" data-act="' + act + '" data-arg="' + arg + '">' + label + '</button>';
    const maxMs = Math.max(1, st.maxMs || 1);
    const dots = st.days.map((d) => {
      const lv = d.ms <= 0 ? 0 : Math.min(4, Math.ceil(d.ms / maxMs * 4));
      return '<i class="qb2-dot lv' + lv + '" title="' + TJ.esc(d.day) + '"></i>';
    }).join('');
    const hours = Math.floor(st.totalMs / 3600000);
    const mins = Math.round((st.totalMs % 3600000) / 60000);
    TJ.openSheet(
      '<div class="qb2-head"><span>' + TJ.esc(t.title || '待办') + '</span>' +
      '<button class="x" data-act="qb:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="qb2-sec">常用</div>' +
      '<div class="qb2-icos">' +
      ico('td:menu:edit', 'edit', '编辑', id) +
      ico('td:movegroup', 'folder', '换分组', id) +
      (t.parentId ? '' : ico('td:child:new', 'plus', '子待办', id)) +
      (kids.length ? ico('td:child:batch', 'all', '批量', id)
        : ico('td:qabandon', t.status === 'abandoned' ? 'check' : 'flag', t.status === 'abandoned' ? '恢复' : '放弃', id)) +
      '</div>' +
      '<div class="qb2-sec">排序</div>' +
      '<div class="qb2-mainrow">' +
      main('td:move', '', '↑ 上移', id + '|-1') +
      main('td:move', '', '↓ 下移', id + '|1') +
      '</div>' +
      '<div class="qb2-danger">' + main('td:menu:del', ' danger', '删除这个待办', id) + '</div>' +
      '<div class="qb2-sec">统计</div>' +
      '<div class="qb2-card">' +
      '<div class="qb2-heat"><span>周热力图</span><div class="qb2-dots">' + dots + '</div></div>' +
      '<div class="qb2-nums">' +
      '<div class="qb2-n"><b>' + st.totalCount + '</b><span>累计次数</span></div>' +
      '<div class="qb2-n"><b>' + hours + '</b><span>小时</span><b>' + mins + '</b><span>分钟</span></div>' +
      '</div>' +
      '<div class="qb2-note">本周完成 ' + st.doneThisWeek + ' 项' +
      (st.streak ? ' · 连续记录 ' + st.streak + ' 天' : '') + '</div>' +
      '</div>',
      { cls: 'center qbar qb2' });
  }
  TJ.ACT['qb:close'] = () => { TJ.state.qbId = null; TJ.closeSheet(); };
  TJ.ACT['td:qabandon'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    if (!t) return;
    if (M.todoChildren(TJ.db, arg).length) { TJ.toast('父级不能放弃'); return; }
    M.abandonTodo(TJ.db, arg);
    TJ.state.qbId = null;
    TJ.closeSheet();
    TJ.render();
  };
  TJ.ACT['td:imenu'] = (arg) => quickBar(arg);
  TJ.ACT['td:move'] = (arg) => {
    const p = String(arg).split('|');
    const t = M.todoById(TJ.db, p[0]);
    if (!t) return;
    const scope = TJ.state.tab === 'today' ? 'today' : 'todo';
    if (scope === 'todo') { TJ.db.settings.todoSort = 'manual'; M.commit(TJ.db, ['settings']); }
    const ok = M.moveTodo(TJ.db, p[0], +p[1], scope);
    if (ok) TJ.vibrate(10);
    TJ.render();
    if (TJ.state.qbId === p[0]) quickBar(p[0]); else TJ.closeSheet();
    if (!ok) TJ.toast('已经到边上了');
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
    TJ.toast('已移动');
    TJ.render();
    const back = TJ.state.qbId;
    if (back && M.todoById(TJ.db, back)) quickBar(back); else TJ.closeSheet();
  };
  TJ.ACT['td:menu:edit'] = (arg) => { TJ.state.qbId = null; TJ.closeSheet(); TJ.ACT['td:open'](arg); };
  TJ.ACT['td:menu:abandon'] = (arg) => { TJ.state.qbId = null; M.abandonTodo(TJ.db, arg); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['td:menu:archive'] = (arg) => {
    const kids = M.todoChildren(TJ.db, arg);
    kids.forEach((k) => M.updateTodo(TJ.db, k.id, { archived: true }));
    M.updateTodo(TJ.db, arg, { archived: true });
    TJ.state.qbId = null;
    TJ.closeSheet(); TJ.toast('已归档'); TJ.render();
  };
  TJ.ACT['td:menu:del'] = (arg) => {
    const t = M.todoById(TJ.db, arg);
    const n = t ? M.todoChildren(TJ.db, t.id).length : 0;
    TJ.confirm(n ? '删除这条待办及其 ' + n + ' 个子待办？' : '删除这条待办？进回收站保留 30 天', () => {
      TJ.state.qbId = null;
      M.removeTodo(TJ.db, arg);
      TJ.render(); TJ.toast('已放入回收站');
    }, '删除');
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
    const sorts = [['manual', '手动'], ['created', '创建时间'], ['due', '截止日期']];
    TJ.openSheet('<div class="sheet-head"><span>待办项</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="more-views">' + v('list', '列表', 'list') + v('board', '看板', 'board') + '</div>' +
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
      '<div class="sheet-body">' + opt('manual', '手动') + opt('created', '创建时间') + opt('due', '截止日期') + '</div>', { cls: 'menu' });
  };
  TJ.ACT['td:sort:set'] = (arg) => { TJ.db.settings.todoSort = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
})();
