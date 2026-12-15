/*! 每日计划 · 我的页与子页（分类管理、标签管理、数据管理、总结管理、个性化、计划、行为链） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M, P = TJ.P;

  function deviceName() {
    try { const n = P && P.deviceName ? P.deviceName() : ''; if (n) return n; } catch (e) { }
    return '本机';
  }

  /** 账户名：填过就用填的；没填先显示本机对外名，避免空白 */
  TJ.accName = function () {
    const n = String((TJ.db.meta && TJ.db.meta.accountName) || '').trim();
    return n || deviceName();
  };

  // ── 我的页 ──
  TJ.views.profile = {
    render: function () {
      const db = TJ.db;
      const days = Math.max(1, Math.round((Date.now() - (db.meta.createdAt || Date.now())) / M.DAY) + 1);
      const grid = [
        ['catManage', '分类管理', 'grid'], ['tagManage', '标签管理', 'tag'], ['dataManage', '数据管理', 'archive'],
        ['summaryManage', '总结管理', 'note'], ['personal', '个性化', 'gear'], ['plan', '计划', 'flag'], ['chain', '行为链', 'link'],
      ];
      const quick = [['widget', '悬浮窗', 'float'], ['bell', '通知栏计时', 'notify'], ['link', 'URL Scheme', 'url']];
      const qv = (id) => {
        if (id === 'float') return P.has('floatShow') ? (TJ.quick.floatOn() ? '已开启' : '未开启') : '仅 App 内';
        if (id === 'notify') return TJ.quick.notifyOn() ? '已开启' : '未开启';
        return '可用';
      };
      const other = [['feedback', '意见反馈'], ['help', '帮助手册'], ['about', '关于']];
      const cell = (g) => '<button class="pf-cell" data-act="pf:go" data-arg="' + g[0] + '">' + TJ.icon(g[2], 24) + '<span>' + g[1] + '</span></button>';
      return '<div class="topbar"><div class="tb-l"><span class="tb-title">我的</span></div><div class="tb-r">' +
        '<button class="tb-btn" data-act="pf:go" data-arg="personal">' + TJ.icon('gear') + '</button>' +
        '<button class="tb-btn bell" data-act="pf:go" data-arg="notice">' + TJ.icon('bell') + '</button></div></div>' +
        '<div class="tl-body profile">' +
        '<div class="card pf-user" data-act="pf:name"><div class="avatar">' + TJ.icon('profile', 34) + '</div>' +
        '<div class="pf-u"><div class="pf-n">' + TJ.esc(db.meta.nickname || '未命名') + '</div>' +
        '<div class="pf-e">' + TJ.esc(db.meta.email || '未填写邮箱') + '</div></div></div>' +
        '<div class="card pf-data"><div class="pf-d"><b>' + db.events.length + '</b><span>事件个数</span></div>' +
        '<div class="pf-sep"></div><div class="pf-d"><b>' + days + '</b><span>使用天数</span></div></div>' +
        '<div class="card pf-grid">' + grid.map(cell).join('') + '</div>' +
        '<div class="card"><div class="cd-h"><span>回收站与诊断</span></div>' +
        TJ.rowHtml({ icon: TJ.icon('trash', 18), title: '回收站', sub: '删除的内容保留 30 天', value: (db.trash || []).length + ' 条', act: 'pf:go', arg: 'trash' }) +
        TJ.rowHtml({ icon: TJ.icon('note', 18), title: '运行日志', sub: '启动耗时与异常，留最近两周', value: (db.logs || []).length + ' 条', act: 'pf:go', arg: 'logs' }) +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>数据与同步</span></div>' +
        TJ.rowHtml({ icon: TJ.icon('profile', 18), title: '账户与云同步', sub: (TJ.cloud && TJ.cloud.loggedIn()) ? '已登录 · 同一账号可多台设备同步' : '登录后可在多台设备间同步；不登录只用本机', value: (TJ.cloud && TJ.cloud.loggedIn()) ? TJ.cloud.username() : '', act: 'pf:go', arg: 'account' }) +
        TJ.rowHtml({ icon: TJ.icon('link', 18), title: '局域网同步', sub: '同一 Wi-Fi 下和另一台设备互传', act: 'pf:go', arg: 'lanSync' }) +
        TJ.rowHtml({ icon: TJ.icon('archive', 18), title: '导出备份', sub: '导出到下载目录', act: 'dm:export' }) +
        TJ.rowHtml({ icon: TJ.icon('save', 18), title: '导入 / 恢复', sub: '从备份文件恢复', act: 'pf:go', arg: 'dataManage' }) +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>快捷计时</span></div>' +
        quick.map((q) => '<div class="row tap" data-act="pf:quick" data-arg="' + q[2] + '"><div class="row-m"><div class="row-t">' + TJ.icon(q[0], 18) + ' ' + q[1] + '</div></div><div class="row-v"><span class="row-st">' + TJ.esc(qv(q[2])) + '</span>' + TJ.icon('right', 16) + '</div></div>').join('') + '</div>' +
        '<div class="card"><div class="cd-h"><span>其他</span></div>' +
        other.map((o) => '<div class="row tap" data-act="pf:go" data-arg="' + o[0] + '"><div class="row-m"><div class="row-t">' + TJ.icon(o[0] === 'feedback' ? 'msg' : (o[0] === 'help' ? 'help' : 'info'), 18) + ' ' + o[1] + '</div></div><div class="row-v">' + TJ.icon('right', 16) + '</div></div>').join('') + '</div>' +
        '</div>';
    },
  };

  TJ.ACT['pf:go'] = (arg) => {
    if (arg === 'notify') { TJ.pushPage('notice'); return; }
    if (TJ.pages[arg]) { TJ.pushPage(arg); return; }
    TJ.toast('页面不存在');
  };
  TJ.ACT['pf:name'] = () => {
    const db = TJ.db;
    TJ.openSheet('<div class="sheet-head"><span>个人信息</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>昵称</label><input id="pfNick" value="' + TJ.esc(db.meta.nickname || '') + '" placeholder="未命名"></div>' +
      '<div class="fm-row"><label>邮箱</label><input id="pfMail" value="' + TJ.esc(db.meta.email || '') + '" placeholder="未填写邮箱"></div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="pf:name:ok">保存</button></div>', { cls: 'picker' });
  };
  /* 账户：目前只有账户名，先让同一个账户能在多台手机上用同一个身份，
     这个名称同时是本机在局域网里的对外名字（另一台设备看到的就叫这个）。 */
  TJ.ACT['ac:open'] = () => {
    if (TJ.cloud && TJ.cloud.loggedIn()) {
      TJ.dialog({
        title: '账号名称',
        body: '已登录云同步时，账号名称跟随云端账号「' + TJ.cloud.username() + '」。需要改本机账户名的话，先退出登录。',
        buttons: [{ text: '知道了', act: 'dlg:close', primary: true }],
      });
      return;
    }
    TJ.openSheet('<div class="sheet-head"><span>账号名称</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      '<div class="fm-row"><label>账号名称</label><input id="acName" maxlength="16" value="' + TJ.esc(TJ.accName()) + '" placeholder="给你的账号起个名字"></div>' +
      '<div class="dim pad">这个名字同时用于「我的」页、局域网里给对方看、备份文件名前缀。登录云同步后会自动跟随云端账号名。最多 16 个字。</div>' +
      '</div><div class="sheet-foot"><button class="btn primary" data-act="ac:save">保存</button></div>', { cls: 'picker' });
  };
  TJ.ACT['ac:save'] = () => {
    const raw = String((TJ.$('#acName') || {}).value || '').replace(/\s+/g, ' ').trim();
    if (!raw) { TJ.toast('账号名称不能为空'); return; }
    const v = raw.slice(0, 16);
    TJ.db.meta.accountName = v;
    M.commit(TJ.db, ['meta']);
    // 原生那头的设备名一起改，局域网广播、/info、发送给对方的 from 都会跟着变
    try { if (P.has && P.has('setDeviceName')) P.setDeviceName(v); } catch (e) { }
    TJ.closeSheet();
    TJ.render();
    TJ.toast('账号名称已更新，局域网里会显示这个名字');
  };

  TJ.ACT['pf:name:ok'] = () => {    TJ.db.meta.nickname = (TJ.$('#pfNick') || {}).value || '';
    TJ.db.meta.email = (TJ.$('#pfMail') || {}).value || '';
    M.commit(TJ.db, ['meta']);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['pf:quick'] = (arg) => {
    if (arg === 'notify') {
      const on = !TJ.quick.notifyOn();
      TJ.quick.setNotify(on);
      if (on && P.has('noticeAllowed') && !P.noticeAllowed()) {
        TJ.dialog({ title: '通知未授权', body: '系统里还没有允许通知，去「设置 → 通知」打开后才能看到计时通知。', buttons: [{ text: '知道了', act: 'dlg:close', primary: true }] });
      } else {
        TJ.toast(on ? '计时通知已开启' : '计时通知已关闭');
      }
      TJ.render();
      return;
    }
    if (arg === 'float') {
      if (!P.has('floatShow')) {
        TJ.dialog({ title: '悬浮窗', body: '悬浮窗只在安装到手机／平板后的 App 内可用，浏览器预览里没有这个能力。', buttons: [{ text: '知道了', act: 'dlg:close', primary: true }] });
        return;
      }
      if (!P.floatCan()) {
        TJ.dialog({
          title: '需要悬浮窗权限', body: '开启后，计时中会在桌面显示一个小胶囊，点一下回到时间线。',
          buttons: [{ text: '去授权', act: 'quick:floatPerm', primary: true }, { text: '取消', act: 'dlg:close' }],
        });
        return;
      }
      const on = !TJ.quick.floatOn();
      TJ.quick.setFloat(on);
      TJ.toast(on ? '悬浮窗已开启' : '悬浮窗已关闭');
      TJ.render();
      return;
    }
    if (arg === 'url') {
      const list = TJ.quick.urlList();
      TJ.openSheet('<div class="sheet-head"><span>URL Scheme</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
        '<div class="sheet-body"><div class="url-tip">在浏览器、快捷指令或自动化里打开下面的地址，可以直接唤起本应用。点一行复制。</div>' +
        list.map((x) => '<div class="url-row tap" data-act="quick:copy" data-arg="' + TJ.esc(x.u) + '"><div class="url-d">' + TJ.esc(x.d) + '</div><code class="url-u">' + TJ.esc(x.u) + '</code></div>').join('') +
        '</div><div class="sheet-foot"><button class="btn ghost" data-act="sheet:close">关闭</button></div>', { cls: 'picker' });
      return;
    }
    TJ.toast('该能力未提供');
  };
  TJ.ACT['quick:copy'] = (u) => {
    if (P.copy) P.copy(u, '已复制');
    TJ.toast('已复制');
  };
  TJ.ACT['quick:floatPerm'] = () => {
    TJ.closeSheet();
    if (P.floatAsk) P.floatAsk();
  };

  // ── 通知 ──
  TJ.pages.notice = {
    render: function () {
      const list = [];
      const run = M.runningEvent(TJ.db);
      if (run) list.push({ t: '正在计时', b: (run.note || (run.catId ? M.catName(TJ.db, run.catId) : '未命名')) + ' · 已进行 ' + TJ.durShort(Date.now() - run.start) });
      const todo = (TJ.db.todos || []).filter((t) => t.status === 'open' && t.due && t.due <= M.dayKey(Date.now()));
      if (todo.length) list.push({ t: '今日到期待办', b: todo.length + ' 条待办已到截止日期' });
      list.push({ t: '本地存储', b: '所有数据仅保存在本机，建议定期在数据管理中导出备份' });
      return pageHead('通知') + '<div class="tl-body">' + list.map((x) =>
        '<div class="card"><div class="cd-h"><span>' + TJ.esc(x.t) + '</span></div><div class="nt-b">' + TJ.esc(x.b) + '</div></div>').join('') + '</div>';
    },
  };

  function pageHead(title, extra) {
    return '<div class="topbar"><div class="tb-l"><button class="tb-btn" data-act="page:back">' + TJ.icon('back') + '</button>' +
      '<span class="tb-title">' + TJ.esc(title) + '</span></div><div class="tb-r">' + (extra || '') + '</div></div>';
  }
  TJ.pageHead = pageHead;

  // ── 分类管理 ──
  function catRows() {
    const db = TJ.db;
    const showArch = !!TJ.state.catShowArchived;
    const sel = TJ.state.catSel || (TJ.state.catSel = {});
    const rows = [];
    const roots = (db.categories || []).filter((c) => !c.parentId && (showArch ? c.archived : !c.archived))
      .sort((a, b) => (a.ord || 0) - (b.ord || 0));
    roots.forEach((r) => {
      const kids = (db.categories || []).filter((c) => c.parentId === r.id && (showArch ? c.archived : !c.archived));
      rows.push(row(r, kids.length, false));
      if (!TJ.state.catCollapsedAll) kids.forEach((k) => rows.push(row(k, 0, true)));
    });
    return rows.join('');
    function row(c, n, sub) {
      const on = !!sel[c.id];
      const ops = TJ.state.catSorting
        ? '<span class="cm-ops"><button class="tb-btn sm" data-act="cm:up" data-arg="' + c.id + '">' + TJ.icon('up', 16) + '</button>' +
          '<button class="tb-btn sm" data-act="cm:down" data-arg="' + c.id + '">' + TJ.icon('down', 16) + '</button></span>'
        : (n ? '<span class="cm-ops"><button class="tb-btn sm" data-act="cm:fold">' + TJ.icon(TJ.state.catCollapsedAll ? 'down' : 'up', 16) + '</button></span>' : '');
      const selBox = TJ.state.catBatch ? '<span class="cm-selbox' + (on ? ' on' : '') + '">' + (on ? TJ.icon('check', 13) : '') + '</span>' : '';
      return '<div class="cm-row' + (sub ? ' sub' : '') + (on ? ' sel' : '') + '" data-act="cm:edit" data-arg="' + c.id + '" data-long="cm:imenu">' +
        '<span class="dot" style="background:' + c.color + '"></span><span class="cm-n">' + TJ.esc(c.name) + '</span>' +
        (n ? '<span class="cm-c">' + n + '</span>' : '') +
        (c.archived ? '<span class="cm-arch">已归档</span>' : '') + selBox + ops + '</div>';
    }
  }
  TJ.pages.catManage = {
    render: function () {
      const selCount = Object.keys(TJ.state.catSel || {}).filter((k) => TJ.state.catSel[k]).length;
      const head = pageHead('分类管理',
        '<button class="tb-btn" data-act="cm:fold" title="折叠全部">' + TJ.icon('collapse') + '</button>' +
        '<button class="tb-btn" data-act="cm:sort" title="排序">' + TJ.icon('sort') + '</button>' +
        '<button class="tb-btn' + (selCount ? ' on' : '') + '" data-act="cm:batch" title="批量">' + TJ.icon('all') + '</button>' +
        '<button class="tb-btn' + (TJ.state.catShowArchived ? ' on' : '') + '" data-act="cm:arch" title="归档">' + TJ.icon('archive') + '</button>' +
        '<button class="tb-btn" data-act="cm:new" title="新增">' + TJ.icon('plus') + '</button>');
      const batch = selCount ? '<div class="td-batch"><span>已选 ' + selCount + ' 项</span>' +
        '<button class="btn-mini" data-act="cm:batch:run" data-arg="archive">归档</button>' +
        '<button class="btn-mini" data-act="cm:batch:run" data-arg="restore">恢复</button>' +
        '<button class="btn-mini" data-act="cm:batch:run" data-arg="del">删除</button>' +
        '<button class="btn-mini" data-act="cm:batch:run" data-arg="clear">取消</button></div>' : '';
      return head + '<div class="tl-body">' + (catRows() || '<div class="empty"><div class="empty-t">没有分类</div></div>') + '</div>' + batch;
    },
  };
  function catSheet(c) {
    const db = TJ.db;
    const isNew = !c;
    const cur = c || { name: '', color: M.PALETTE[(db.categories || []).length % M.PALETTE.length], parentId: null };
    const parents = (db.categories || []).filter((x) => !x.parentId && !x.archived && (!c || x.id !== c.id));
    TJ.openSheet('<div class="sheet-head"><span>' + (isNew ? '添加分类' : '编辑分类') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>名称</label><input id="cmName" value="' + TJ.esc(cur.name) + '" placeholder="分类名称"></div>' +
      '<div class="fm-row"><label>上级分类</label><select id="cmParent"><option value="">无（作为上级分类）</option>' +
      parents.map((p) => '<option value="' + p.id + '"' + (cur.parentId === p.id ? ' selected' : '') + '>' + TJ.esc(p.name) + '</option>').join('') + '</select></div>' +
      '<div class="fm-row"><label>颜色</label><input id="cmColor" type="color" value="' + TJ.esc(cur.color) + '"></div></div>' +
      '<div class="sheet-foot">' + (isNew ? '' : '<button class="btn ghost" data-act="cm:del" data-arg="' + cur.id + '">删除</button>') +
      '<button class="btn primary" data-act="cm:save" data-arg="' + (isNew ? '' : cur.id) + '">保存</button></div>', { cls: 'picker' });
  }
  TJ.ACT['cm:new'] = () => catSheet(null);
  TJ.ACT['cm:edit'] = (arg) => {
    if (TJ.state.catBatch) { TJ.state.catSel[arg] = !TJ.state.catSel[arg]; TJ.render(); return; }
    const c = M.catById(TJ.db, arg);
    if (c) catSheet(c);
  };
  TJ.ACT['cm:imenu'] = (arg) => {
    const c = M.catById(TJ.db, arg);
    if (!c) return;
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(c.name) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '上移', act: 'cm:up', arg: arg }) +
      TJ.rowHtml({ title: '下移', act: 'cm:down', arg: arg }) +
      TJ.rowHtml({ title: '编辑', act: 'cm:menu:edit', arg: arg }) +
      TJ.rowHtml({ title: '删除', act: 'cm:del', arg: arg }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['cm:menu:edit'] = (arg) => { TJ.closeSheet(); const c = M.catById(TJ.db, arg); if (c) catSheet(c); };
  TJ.ACT['cm:save'] = (arg) => {
    const p = { name: (TJ.$('#cmName') || {}).value || '新分类', parentId: (TJ.$('#cmParent') || {}).value || null, color: (TJ.$('#cmColor') || {}).value || '#2F7BF6' };
    if (arg) M.updateCat(TJ.db, arg, p); else M.addCat(TJ.db, p);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['cm:del'] = (arg) => {
    TJ.closeSheet();
    TJ.confirm('删除该分类？其子分类会变成上级分类，相关事件的分类会被清空', () => { M.removeCat(TJ.db, arg); TJ.render(); }, '删除');
  };
  TJ.ACT['cm:fold'] = () => { TJ.state.catCollapsedAll = !TJ.state.catCollapsedAll; TJ.render(); };
  TJ.ACT['cm:sort'] = () => { TJ.state.catSorting = !TJ.state.catSorting; TJ.toast(TJ.state.catSorting ? '用右侧箭头调整顺序' : '已退出排序'); TJ.render(); };
  TJ.ACT['cm:up'] = (arg) => { M.moveCat(TJ.db, arg, -1); TJ.render(); };
  TJ.ACT['cm:down'] = (arg) => { M.moveCat(TJ.db, arg, 1); TJ.render(); };
  TJ.ACT['cm:arch'] = () => { TJ.state.catShowArchived = !TJ.state.catShowArchived; TJ.render(); };
  TJ.ACT['cm:batch'] = () => { TJ.state.catBatch = !TJ.state.catBatch; if (!TJ.state.catBatch) TJ.state.catSel = {}; TJ.toast(TJ.state.catBatch ? '点选分类后可批量操作' : '已退出批量'); TJ.render(); };
  TJ.ACT['cm:batch:run'] = (arg) => {
    const ids = Object.keys(TJ.state.catSel || {}).filter((k) => TJ.state.catSel[k]);
    if (arg === 'clear') { TJ.state.catSel = {}; TJ.state.catBatch = false; TJ.render(); return; }
    if (!ids.length) return;
    const run = () => {
      ids.forEach((id) => {
        if (arg === 'archive') M.updateCat(TJ.db, id, { archived: true });
        else if (arg === 'restore') M.updateCat(TJ.db, id, { archived: false });
        else if (arg === 'del') M.removeCat(TJ.db, id);
      });
      TJ.state.catSel = {}; TJ.state.catBatch = false; TJ.render();
    };
    if (arg === 'del') TJ.confirm('删除选中的 ' + ids.length + ' 个分类？', run, '删除'); else run();
  };

  // ── 标签管理 ──
  TJ.pages.tagManage = {
    render: function () {
      const db = TJ.db;
      const showArch = !!TJ.state.tagShowArchived;
      const tags = (db.tags || []).filter((t) => (showArch ? t.archived : !t.archived));
      const head = pageHead('标签管理',
        '<button class="tb-btn" data-act="tm:batch" title="批量">' + TJ.icon('all') + '</button>' +
        '<button class="tb-btn' + (showArch ? ' on' : '') + '" data-act="tm:arch" title="归档">' + TJ.icon('archive') + '</button>' +
        '<button class="tb-btn" data-act="tm:new" title="新增">' + TJ.icon('plus') + '</button>');
      const selCount = Object.keys(TJ.state.tagSel || {}).filter((k) => TJ.state.tagSel[k]).length;
      const batch = selCount ? '<div class="td-batch"><span>已选 ' + selCount + ' 项</span>' +
        '<button class="btn-mini" data-act="tm:batch:run" data-arg="archive">归档</button>' +
        '<button class="btn-mini" data-act="tm:batch:run" data-arg="restore">恢复</button>' +
        '<button class="btn-mini" data-act="tm:batch:run" data-arg="del">删除</button>' +
        '<button class="btn-mini" data-act="tm:batch:run" data-arg="clear">取消</button></div>' : '';
      const body = tags.length ? '<div class="card">' + tags.map((t) => {
        const on = TJ.state.tagSel && TJ.state.tagSel[t.id];
        return '<div class="cm-row' + (on ? ' sel' : '') + '" data-act="tm:edit" data-arg="' + t.id + '">' +
          '<span class="dot" style="background:' + t.color + '"></span><span class="cm-n">' + TJ.esc(t.name) + '</span>' +
          (t.archived ? '<span class="cm-arch">已归档</span>' : '') +
          (TJ.state.tagBatch ? '<span class="cm-selbox' + (on ? ' on' : '') + '">' + (on ? TJ.icon('check', 13) : '') + '</span>' : '') + '</div>';
      }).join('') + '</div>'
        : '<div class="empty"><div class="empty-ico">' + TJ.icon('tag', 56) + '</div><div class="empty-t">标签是空的！</div>' +
          '<div class="empty-s">标签可以从不同维度定义时间，例如给相同的「学习」分类打上「高效」「低效」标签，' +
          '之后可以在「统计 - 标签」页查看各标签的时长分布。</div>' +
          '<button class="btn primary" data-act="tm:new">添加标签</button></div>';
      return head + '<div class="tl-body">' + body + '</div>' + batch;
    },
  };
  function tagSheet(t) {
    const isNew = !t;
    const cur = t || { name: '', color: M.PALETTE[(TJ.db.tags || []).length % M.PALETTE.length] };
    TJ.openSheet('<div class="sheet-head"><span>' + (isNew ? '添加标签' : '编辑标签') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>名称</label><input id="tmName" value="' + TJ.esc(cur.name) + '" placeholder="标签名称"></div>' +
      '<div class="fm-row"><label>颜色</label><input id="tmColor" type="color" value="' + TJ.esc(cur.color) + '"></div></div>' +
      '<div class="sheet-foot">' + (isNew ? '' : '<button class="btn ghost" data-act="tm:del" data-arg="' + cur.id + '">删除</button>') +
      '<button class="btn primary" data-act="tm:save" data-arg="' + (isNew ? '' : cur.id) + '">保存</button></div>', { cls: 'picker' });
  }
  TJ.ACT['tm:new'] = () => tagSheet(null);
  TJ.ACT['tm:edit'] = (arg) => {
    if (TJ.state.tagBatch) { TJ.state.tagSel[arg] = !TJ.state.tagSel[arg]; TJ.render(); return; }
    const t = M.tagById(TJ.db, arg);
    if (t) tagSheet(t);
  };
  TJ.ACT['tm:save'] = (arg) => {
    const p = { name: (TJ.$('#tmName') || {}).value || '新标签', color: (TJ.$('#tmColor') || {}).value || '#2F7BF6' };
    if (arg) M.updateTag(TJ.db, arg, p); else M.addTag(TJ.db, p);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['tm:del'] = (arg) => { TJ.closeSheet(); TJ.confirm('删除该标签？', () => { M.removeTag(TJ.db, arg); TJ.render(); }, '删除'); };
  TJ.ACT['tm:arch'] = () => { TJ.state.tagShowArchived = !TJ.state.tagShowArchived; TJ.render(); };
  TJ.ACT['tm:batch'] = () => { TJ.state.tagBatch = !TJ.state.tagBatch; TJ.state.tagSel = {}; TJ.toast(TJ.state.tagBatch ? '点选标签后可批量操作' : '已退出批量'); TJ.render(); };
  TJ.ACT['tm:batch:run'] = (arg) => {
    const ids = Object.keys(TJ.state.tagSel || {}).filter((k) => TJ.state.tagSel[k]);
    if (arg === 'clear') { TJ.state.tagSel = {}; TJ.state.tagBatch = false; TJ.render(); return; }
    if (!ids.length) return;
    const run = () => {
      ids.forEach((id) => {
        if (arg === 'archive') M.updateTag(TJ.db, id, { archived: true });
        else if (arg === 'restore') M.updateTag(TJ.db, id, { archived: false });
        else if (arg === 'del') M.removeTag(TJ.db, id);
      });
      TJ.state.tagSel = {}; TJ.state.tagBatch = false; TJ.render();
    };
    if (arg === 'del') TJ.confirm('删除选中的 ' + ids.length + ' 个标签？', run, '删除'); else run();
  };

  // ── 数据管理 ──
  function archList() {
    try { if (P && P.archList) return P.archList() || []; } catch (e) { }
    return [];
  }
  TJ.autoBackup = function (force) {
    const db = TJ.db, s = db.settings;
    if (!s.autoBackup && !force) return false;
    const gap = (s.backupIntervalHours || 24) * 3600000;
    if (!force && db.meta.lastBackupAt && Date.now() - db.meta.lastBackupAt < gap) return false;
    if (!db.events.length && !db.todos.length && !db.journals.length) return false;
    try {
      if (!P || !P.archWrite) return false;
      const name = deviceName() + '(自动备份).bak';
      const ok = P.archWrite(name, M.exportJSON(db));
      if (!ok) return false;
      db.meta.lastBackupAt = Date.now();
      M.commit(db, ['meta']);
      const list = archList().filter((f) => /\(自动备份\)\.bak$/.test(f.name)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      list.slice(5).forEach((f) => { try { P.archDelete(f.name); } catch (e) { } });
      return true;
    } catch (e) { return false; }
  };

  TJ.pages.dataManage = {
    render: function () {
      const db = TJ.db;
      const items = db.events.length + db.todos.length + db.journals.length + db.categories.length + db.tags.length + db.plans.length + db.chains.length;
      const files = archList();
      const kb = Math.round((window.PlanStore ? window.PlanStore.usage() : 0) / 1024);
      const dir = (P && P.archDir ? P.archDir() : '') || '应用内部归档目录';
      const frows = files.map((f) =>
        '<div class="row tap" data-act="dm:file" data-arg="' + TJ.esc(f.name) + '"><div class="row-m"><div class="row-t">' + TJ.esc(f.name) + '</div>' +
        '<div class="row-s">' + Math.max(1, Math.round((f.size || 0) / 1024)) + ' kB · ' + (f.mtime ? M.fmtFullDate(f.mtime) + ' ' + M.fmtClock(f.mtime) : '') + '</div></div>' +
        '<div class="row-v">' + TJ.icon('right', 16) + '</div></div>').join('');
      return pageHead('数据管理') + '<div class="tl-body">' +
        '<div class="banner">数据只保存在本机，建议定期导出备份</div>' +
        '<div class="card"><div class="cd-h"><span>本地(内部)</span><span class="cd-x">' + items + ' 项 · ' + kb + ' kB</span></div>' +
        '<div class="dm-tag">卸载会丢失</div><div class="dm-path">' + TJ.esc(dir) + '</div>' +
        (frows || '<div class="dim pad">还没有备份文件</div>') +
        '<div class="dm-btns"><button class="btn" data-act="dm:backup">立即备份</button>' +
        '<button class="btn ghost" data-act="dm:autoback">' + (db.settings.autoBackup ? '关闭自动备份' : '开启自动备份') + '</button></div></div>' +
        '<div class="card"><div class="cd-h"><span>本地(外部)</span><span class="cd-x">0 项</span></div>' +
        '<div class="dm-tag ok">卸载不丢失</div><div class="dm-path">未设置备份目录</div>' +
        '<div class="dm-btns"><button class="btn" data-act="dm:export">导出到下载目录</button>' +
        '<button class="btn ghost" data-act="dm:import">导入备份</button></div>' +
        '<input type="file" id="dmFile" accept=".json,.bak,application/json,text/plain" hidden data-chg="dm:file:pick"></div>' +
        '<div class="card"><div class="cd-h"><span>其他</span></div>' +
        TJ.rowHtml({ title: '自动备份', sub: '每 ' + (db.settings.backupIntervalHours || 24) + ' 小时备份一次，保留最近 5 份', right: TJ.switchHtml(!!db.settings.autoBackup, 'dm:autotoggle') }) +
        TJ.rowHtml({ title: '清空全部数据', sub: '不可恢复，建议先导出备份', act: 'dm:clear', danger: true }) +
        '</div></div>';
    },
  };
  TJ.ACT['dm:backup'] = () => {
    try {
      if (!P || !P.archWrite) { TJ.toast('当前环境不支持内部归档'); return; }
      const name = deviceName() + '(手动备份).bak';
      const ok = P.archWrite(name, M.exportJSON(TJ.db));
      TJ.toast(ok ? '已备份：' + name : '备份失败');
      TJ.render();
    } catch (e) { TJ.toast('备份失败'); }
  };
  TJ.ACT['dm:autoback'] = () => { TJ.db.settings.autoBackup = !TJ.db.settings.autoBackup; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['dm:autotoggle'] = () => { TJ.db.settings.autoBackup = !TJ.db.settings.autoBackup; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['dm:export'] = () => {
    const name = 'daybook-' + M.dayKey(Date.now()) + '.json';
    try {
      if (P && P.saveBackup) {
        const path = P.saveBackup(name, M.exportJSON(TJ.db));
        if (!path) TJ.diag('error', 'app', '导出备份失败：' + name);
        TJ.toast(path ? '已导出到 ' + path : '导出失败');
        return;
      }
    } catch (e) { TJ.diag('error', 'app', '导出备份出错：' + name); }
    try {
      const blob = new Blob([M.exportJSON(TJ.db)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      TJ.toast('已导出 ' + name);
    } catch (e) { TJ.toast('导出失败'); }
  };
  TJ.ACT['dm:import'] = () => { const f = TJ.$('#dmFile'); if (f) f.click(); else TJ.toast('当前环境不支持选择文件'); };
  TJ.ACT['dm:file:pick'] = (v, el) => {
    const f = el.files && el.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const db = M.importJSON(String(rd.result || ''));
        TJ.confirm('导入将覆盖当前全部数据（' + TJ.db.events.length + ' 条事件）。建议先备份。', () => {
          TJ.db = db;
          window.PlanStore.save(db);
          TJ.toast('导入完成');
          TJ.render();
        }, '覆盖导入');
      } catch (e) { TJ.toast('文件无法识别'); }
    };
    rd.readAsText(f);
  };
  TJ.ACT['dm:file'] = (arg) => {
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(arg) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '恢复此备份', sub: '覆盖当前数据', act: 'dm:file:restore', arg: arg }) +
      TJ.rowHtml({ title: '删除此备份', act: 'dm:file:del', arg: arg }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['dm:file:restore'] = (arg) => {
    TJ.closeSheet();
    try {
      const txt = P && P.archRead ? P.archRead(arg) : '';
      if (!txt) { TJ.toast('读取失败'); return; }
      const db = M.importJSON(txt);
      TJ.confirm('恢复后将覆盖当前全部数据', () => {
        TJ.db = db;
        window.PlanStore.save(db);
        TJ.toast('已恢复');
        TJ.render();
      }, '恢复');
    } catch (e) { TJ.toast('备份文件无法识别'); }
  };
  TJ.ACT['dm:file:del'] = (arg) => {
    TJ.closeSheet();
    TJ.confirm('删除备份文件 ' + arg + '？', () => {
      try { if (P && P.archDelete) P.archDelete(arg); } catch (e) { }
      TJ.render();
    }, '删除');
  };
  TJ.ACT['dm:clear'] = () => {
    TJ.confirm('清空全部数据？此操作不可恢复', () => {
      window.PlanStore.clear();
      TJ.db = M.normalize(M.createDb());
      TJ.db.meta.firstRunDone = true;
      window.PlanStore.save(TJ.db);
      TJ.toast('已清空');
      TJ.render();
    }, '清空');
  };

  // ── 总结管理 ──
  function summaryRows(kw) {
    const db = TJ.db;
    const out = [];
    (db.journals || []).forEach((j) => {
      const text = (j.title || '') + ' ' + (j.body || '');
      if (kw && text.toLowerCase().indexOf(kw) < 0) return;
      out.push({ day: j.day, kind: j.kind === 'morning' ? '晨间日志' : '夜晚总结', text: text.trim() });
    });
    (db.events || []).forEach((e) => {
      if (!e.note) return;
      if (kw && e.note.toLowerCase().indexOf(kw) < 0) return;
      out.push({ day: M.dayKey(e.start), kind: '事件备注', text: e.note });
    });
    out.sort((a, b) => (a.day < b.day ? 1 : -1));
    return out;
  }
  TJ.pages.summaryManage = {
    render: function () {
      const kw = (TJ.state.sumKw || '').toLowerCase();
      const rows = summaryRows(kw);
      const words = rows.reduce((s, r) => s + r.text.replace(/\s/g, '').length, 0);
      return pageHead('总结管理') + '<div class="tl-body">' +
        '<div class="sum-search"><input data-inp="sum:kw" value="' + TJ.esc(TJ.state.sumKw || '') + '" placeholder="输入关键字(搜事件备注、总结内容)"></div>' +
        '<div class="sum-stat">共有' + rows.length + '条数据，总字数：' + words + '</div>' +
        (rows.length ? rows.map((r) => '<div class="card sum-row"><div class="sum-h">' + r.day + ' · ' + r.kind + '</div>' +
          '<div class="sum-b">' + TJ.esc(r.text) + '</div></div>').join('')
          : '<div class="empty"><div class="empty-ico">' + TJ.icon('note', 56) + '</div><div class="empty-t">还没有总结哦</div>' +
            '<div class="empty-s">计时事件备注，晨间日志，夜晚总结 都会被收集到这里~</div></div>') +
        '</div>';
    },
  };
  TJ.ACT['sum:kw'] = (v) => { TJ.state.sumKw = v; TJ.render(); };

  // ── 回收站（删除内容保留 30 天）──
  const TRASH_KIND = { todo: '待办', event: '事件' };
  function trashLabel(it) {
    const d = it && it.data ? it.data : {};
    if (it.kind === 'event') {
      const n = (d.note || '').trim();
      if (n) return n;
      return d.catId ? M.catName(TJ.db, d.catId) + ' 的计时' : '计时事件';
    }
    return (d.title || '').trim() || '未命名待办';
  }
  function trashLeftDays(at) {
    const left = (M.TRASH_KEEP || 30 * M.DAY) - (Date.now() - (at || 0));
    return Math.max(0, Math.ceil(left / M.DAY));
  }
  TJ.pages.trash = {
    render: function () {
      const list = M.trashList(TJ.db);
      const rows = list.length ? list.map((it) =>
        '<div class="row tr-row"><div class="row-m"><div class="row-t"><span class="tr-badge">' + TJ.esc(TRASH_KIND[it.kind] || '条目') + '</span>' +
        TJ.esc(trashLabel(it)) + '</div><div class="row-s">' + M.fmtFullDate(it.at) + ' ' + M.fmtClock(it.at) +
        ' · 还剩 ' + trashLeftDays(it.at) + ' 天</div></div><div class="row-v">' +
        '<button class="tb-btn sm" data-act="tr:restore" data-arg="' + it.id + '">' + TJ.icon('undo', 16) + '</button>' +
        '<button class="tb-btn sm" data-act="tr:drop" data-arg="' + it.id + '">' + TJ.icon('trash', 16) + '</button>' +
        '</div></div>').join('') : '<div class="dim pad">回收站是空的</div>';
      return pageHead('回收站', list.length ? '<button class="tb-btn" data-act="tr:clear">' + TJ.icon('trash') + '</button>' : '') +
        '<div class="tl-body">' +
        '<div class="banner">删除的待办和计时事件会先放这里，保留 30 天，到期自动清除。照片不保留。</div>' +
        '<div class="card"><div class="cd-h"><span>最近删除</span><span class="cd-x">' + list.length + ' 条</span></div>' + rows + '</div></div>';
    },
  };
  TJ.ACT['tr:restore'] = (id) => {
    M.restoreTrash(TJ.db, id);
    TJ.render(); TJ.toast('已恢复到原位置');
  };
  TJ.ACT['tr:drop'] = (id) => {
    TJ.confirm('彻底删除后无法恢复，确定？', () => {
      M.dropTrash(TJ.db, id);
      TJ.render();
    }, '删除');
  };
  TJ.ACT['tr:clear'] = () => {
    TJ.confirm('清空回收站里的全部内容？清空后无法恢复。', () => {
      M.clearTrash(TJ.db);
      TJ.render(); TJ.toast('回收站已清空');
    }, '清空');
  };

  // ── 运行日志（诊断：启动过程、耗时、异常、存储读写）──
  const LOG_LV = { info: '信息', warn: '提醒', error: '异常' };
  const LOG_SRC = { boot: '启动', store: '存储', js: '脚本', render: '渲染', lan: '同步', app: '原生', trash: '回收站', net: '网络' };
  function logExtra(x) {
    if (!x || typeof x !== 'object') return '';
    return Object.keys(x).map((k) => k + '=' + String(x[k])).join(' ');
  }
  function logLine(x) {
    const ex = logExtra(x.extra);
    return '[' + (LOG_LV[x.lv] || '信息') + '] ' + M.fmtFullDate(x.at) + ' ' + M.fmtClockSec(x.at) +
      ' ' + (LOG_SRC[x.src] || x.src) + ' · ' + x.text + (ex ? ' (' + ex + ')' : '');
  }
  function logText() { return M.diagList(TJ.db).map(logLine).join('\n'); }
  TJ.pages.logs = {
    render: function () {
      const list = M.diagList(TJ.db);
      // 同一次启动的条目归一组，最近的启动排在最前
      const groups = [];
      list.forEach((x) => {
        const last = groups[groups.length - 1];
        if (last && last.tag === x.tag) last.items.push(x);
        else groups.push({ tag: x.tag, items: [x] });
      });
      groups.reverse();
      const head = list.length
        ? '<button class="tb-btn" data-act="lg:copy" title="复制全部">' + TJ.icon('copy') + '</button>' +
          '<button class="tb-btn" data-act="lg:clear">' + TJ.icon('trash') + '</button>' : '';
      const body = groups.length ? groups.map((g) => {
        const items = g.items.slice().sort((a, b) => b.at - a.at);
        const errs = items.filter((x) => x.lv === 'error').length;
        const warns = items.filter((x) => x.lv === 'warn').length;
        const first = items[items.length - 1];
        return '<div class="lg-sess"><div class="lg-sess-h"><span>' + M.fmtFullDate(first.at) + ' ' + M.fmtClock(first.at) + ' 启动</span>' +
          '<span class="lg-sess-x">' + items.length + ' 条' + (errs ? ' · ' + errs + ' 异常' : '') + (warns ? ' · ' + warns + ' 提醒' : '') + '</span></div>' +
          items.map((x) => '<div class="lg-item lv-' + x.lv + '"><div class="lg-t"><span class="tr-badge' + (x.lv === 'error' ? ' err' : (x.lv === 'warn' ? ' warn' : '')) + '">' +
            TJ.esc(LOG_SRC[x.src] || x.src) + '</span>' + TJ.esc(x.text) + '</div>' +
            '<div class="lg-s">' + M.fmtClockSec(x.at) + (logExtra(x.extra) ? ' · ' + TJ.esc(logExtra(x.extra)) : '') + '</div></div>').join('') +
          '</div>';
      }).join('') : '<div class="dim pad">还没有日志。启动、报错和存储问题会自动记在这里。</div>';
      return pageHead('运行日志', head) + '<div class="tl-body">' +
        '<div class="banner">记录每次启动的耗时、数据读取与异常，用来排查打不开、白屏、改了没保存。只保留最近 ' + M.LOG_KEEP_DAYS +
        ' 天（两周）' + (M.LOG_LIMIT ? '、最多 ' + M.LOG_LIMIT + ' 条' : '') + '，超了自动删最早的。删了什么东西看回收站，这里不记操作。</div>' + body + '</div>';
    },
  };
  TJ.ACT['lg:copy'] = () => {
    const text = logText();
    if (!text) { TJ.toast('还没有日志'); return; }
    const fallback = () => {
      TJ.openSheet('<div class="sheet-head"><span>日志全文</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
        '<div class="sheet-body"><div class="fm-row"><textarea id="logText" rows="12" readonly>' + TJ.esc(text) + '</textarea></div></div>', { cls: 'picker' });
      setTimeout(() => { const t = TJ.$('#logText'); if (t) { t.focus(); t.select(); } }, 60);
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => TJ.toast('已复制到剪贴板')).catch(fallback);
      } else fallback();
    } catch (e) { fallback(); }
  };
  TJ.ACT['lg:clear'] = () => {
    TJ.confirm('清空全部运行日志？', () => { M.diagClear(TJ.db); TJ.render(); TJ.toast('日志已清空'); }, '清空');
  };

  // ── 个性化 ──
  function optSheet(title, options, cur, act) {
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(title) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + options.map((o) => TJ.rowHtml({ title: o[1], right: cur === o[0] ? TJ.icon('check', 18) : '', act: act, arg: o[0] })).join('') + '</div>',
    { cls: 'menu' });
  }
  TJ.pages.personal = {
    render: function () {
      const s = TJ.db.settings;
      const sw = (ico, title, key, sub) => TJ.rowHtml({ icon: TJ.icon(ico, 18), title: title, sub: sub, right: TJ.switchHtml(!!s[key], 'ps:toggle', key) });
      return pageHead('个性化') + '<div class="tl-body">' +
        '<div class="card">' +
        TJ.rowHtml({ icon: TJ.icon(s.theme === 'dark' ? 'moon' : 'sun', 18), title: '夜间模式', value: s.theme === 'dark' ? '夜间模式' : '白天模式', act: 'ps:theme' }) +
        TJ.rowHtml({ icon: TJ.icon('grid', 18), title: '自定义主页底栏', act: 'ps:tabbar' }) +
        TJ.rowHtml({ icon: TJ.icon('msg', 18), title: '语音播报设置', act: 'ps:speech' }) +
        TJ.rowHtml({ icon: TJ.icon('clock', 18), title: '时长显示格式', value: s.durationFormat === 'dhms' ? '1天 2时 3分' : (s.durationFormat === 'hms' ? '2时 3分 4秒' : '3分 4秒'), act: 'ps:durfmt' }) +
        TJ.rowHtml({ icon: TJ.icon('slider', 18), title: '长按反应时间', sub: '长按条目多久触发操作条', value: (s.longPressMs || 420) + '毫秒', act: 'ps:longpress' }) +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>分类和标签</span></div>' +
        TJ.rowHtml({ icon: TJ.icon('tag', 18), title: '分类和标签的字体色', value: s.fontColor === 'black' ? '黑字' : '白字', act: 'ps:fontcolor' }) +
        sw('folder', '隐藏上级分类', 'hideParentCategory', '分类网格视图下，隐藏有小类的上级分类') +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>计时</span></div>' +
        sw('play', '开始计时时弹窗', 'popupOnStart', '每次开始计时时，弹出选择分类的弹窗') +
        sw('edit', '计时完成后弹窗', 'popupAfterFinish', '每次计时完成后，编辑上一个计时') +
        TJ.rowHtml({ icon: TJ.icon('filter', 18), title: '事件过滤', sub: '完成时不保存小于等于该值的事件', value: (s.filterMinSeconds || 0) + '秒', act: 'ps:filter' }) +
        sw('expand', '无间隙计时', 'gapless', '完成一次分类计时的时候，自动开始下一次计时，不会产生几秒的未记录') +
        sw('widget', '震动反馈', 'vibrate', '') +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>备份</span></div>' +
        sw('archive', '自动备份', 'autoBackup', '启动时按间隔写入内部归档，保留最近 5 份') +
        '</div></div>';
    },
  };
  TJ.ACT['ps:toggle'] = (arg) => {
    const s = TJ.db.settings;
    s[arg] = !s[arg];
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };
  TJ.ACT['ps:theme'] = () => { TJ.db.settings.theme = TJ.db.settings.theme === 'dark' ? 'light' : 'dark'; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['ps:durfmt'] = () => optSheet('时长显示格式', [['dhms', '-天-时-分-秒'], ['hms', '-时-分-秒'], ['ms', '-分-秒']], TJ.db.settings.durationFormat, 'ps:durfmt:set');
  TJ.ACT['ps:durfmt:set'] = (arg) => { TJ.db.settings.durationFormat = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['ps:longpress'] = () => optSheet('长按反应时间', [['300', '300 毫秒（很快）'], ['420', '420 毫秒（默认）'], ['600', '600 毫秒（稳一点）']], String(TJ.db.settings.longPressMs || 420), 'ps:longpress:set');
  TJ.ACT['ps:longpress:set'] = (arg) => { TJ.db.settings.longPressMs = +arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['ps:fontcolor'] = () => optSheet('分类和标签的字体色', [['white', '白字'], ['black', '黑字']], TJ.db.settings.fontColor, 'ps:fontcolor:set');
  TJ.ACT['ps:fontcolor:set'] = (arg) => { TJ.db.settings.fontColor = arg; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['ps:filter'] = () => {
    TJ.openSheet('<div class="sheet-head"><span>事件过滤</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>秒</label><input id="psFilter" type="number" min="0" max="3600" value="' + (TJ.db.settings.filterMinSeconds || 0) + '"></div>' +
      '<div class="dim pad">完成计时时，时长小于等于该值的事件不会被保存。</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="ps:filter:ok">保存</button></div>', { cls: 'picker' });
  };
  TJ.ACT['ps:filter:ok'] = () => { TJ.db.settings.filterMinSeconds = Math.max(0, +((TJ.$('#psFilter') || {}).value || 0)); M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['ps:speech'] = () => {
    const s = TJ.db.settings;
    TJ.openSheet('<div class="sheet-head"><span>语音播报设置</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + TJ.rowHtml({ title: '启用语音播报', right: TJ.switchHtml(!!s.speech, 'ps:speech:on') }) +
      '<div class="fm-row"><label>语速</label><input id="psRate" type="number" step="0.1" min="0.5" max="2" value="' + (s.speechRate || 1) + '"></div>' +
      '<div class="dim pad">部分设备或浏览器不支持语音合成，开启后会提示不可用。</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="ps:speech:ok">保存</button></div>', { cls: 'picker' });
  };
  TJ.ACT['ps:speech:on'] = () => { TJ.db.settings.speech = !TJ.db.settings.speech; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.ACT['ps:speech'](); };
  TJ.ACT['ps:speech:ok'] = () => { TJ.db.settings.speechRate = +((TJ.$('#psRate') || {}).value || 1); M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['ps:tabbar'] = () => {
    const s = TJ.db.settings;
    const all = ['today', 'timeline', 'todo', 'stats', 'profile'];
    let order = (s.tabbar || []).filter((t) => all.indexOf(t) >= 0);
    all.forEach((t) => { if (order.indexOf(t) < 0) order.push(t); });
    const label = { today: '今天', timeline: '时间线', todo: '待办', stats: '统计', profile: '我的' };
    TJ.openSheet('<div class="sheet-head"><span>自定义主页底栏</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + order.map((t, i) =>
        '<div class="row"><div class="row-m"><div class="row-t">' + label[t] + '</div></div><div class="row-v">' +
        '<button class="tb-btn sm" data-act="ps:tabbar:move" data-arg="' + t + '|-1">' + TJ.icon('up', 16) + '</button>' +
        '<button class="tb-btn sm" data-act="ps:tabbar:move" data-arg="' + t + '|1">' + TJ.icon('down', 16) + '</button></div></div>').join('') +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['ps:tabbar:move'] = (arg) => {
    const parts = String(arg).split('|');
    const s = TJ.db.settings;
    const all = ['today', 'timeline', 'todo', 'stats', 'profile'];
    let order = (s.tabbar || []).filter((t) => all.indexOf(t) >= 0);
    all.forEach((t) => { if (order.indexOf(t) < 0) order.push(t); });
    const i = order.indexOf(parts[0]), j = i + (+parts[1]);
    if (i < 0 || j < 0 || j >= order.length) return;
    const t = order[i]; order[i] = order[j]; order[j] = t;
    s.tabbar = order;
    M.commit(TJ.db, ['settings']);
    TJ.closeSheet();
    TJ.ACT['ps:tabbar']();
  };

  // ── 计划 ──
  TJ.pages.plan = {
    render: function () {
      const plans = TJ.db.plans || [];
      const head = pageHead('计划', '<button class="tb-btn" data-act="pl:new">' + TJ.icon('plus') + '</button>');
      const body = plans.length ? plans.map((p) => {
        const today = M.planToday(TJ.db).find((x) => x.plan.id === p.id);
        return '<div class="card pl-card" data-act="pl:edit" data-arg="' + p.id + '"><div class="pl-h"><span class="dot" style="background:' + p.color + '"></span>' +
          '<b>' + TJ.esc(p.title) + '</b><span class="pl-t">' + (p.type === 'duration' ? '时长目标' : '次数目标') + '</span></div>' +
          '<div class="pl-b">今日 ' + (today ? today.value : 0) + ' / ' + p.target + (p.type === 'duration' ? ' 分钟' : ' 次') + '</div></div>';
      }).join('')
        : '<div class="empty"><div class="empty-ico">' + TJ.icon('flag', 56) + '</div><div class="empty-t">还没有添加计划</div>' +
          '<div class="empty-s">点击右上角的 + 号按钮添加一个计划<br>添加计划之后可去往时间线-轴界面打卡</div>' +
          '<button class="btn primary" data-act="pl:new">添加计划</button></div>';
      return head + '<div class="tl-body">' + body + '</div>';
    },
  };
  function planSheet(p) {
    const isNew = !p;
    const cur = p || { title: '', type: 'count', target: 1, color: '#2F7BF6' };
    TJ.openSheet('<div class="sheet-head"><span>' + (isNew ? '添加计划' : '编辑计划') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>标题</label><input id="plTitle" value="' + TJ.esc(cur.title) + '" placeholder="请输入标题"></div>' +
      '<div class="fm-row"><label>类型</label><select id="plType">' +
      '<option value="count"' + (cur.type === 'count' ? ' selected' : '') + '>自定义次数目标</option>' +
      '<option value="duration"' + (cur.type === 'duration' ? ' selected' : '') + '>自定义时长目标</option></select></div>' +
      '<div class="fm-row"><label>目标</label><input id="plTarget" type="number" min="1" value="' + (cur.target || 1) + '"></div>' +
      '<div class="fm-row"><label>颜色</label><input id="plColor" type="color" value="' + TJ.esc(cur.color) + '"></div></div>' +
      '<div class="sheet-foot">' + (isNew ? '' : '<button class="btn ghost" data-act="pl:del" data-arg="' + cur.id + '">删除</button>') +
      '<button class="btn primary" data-act="pl:save" data-arg="' + (isNew ? '' : cur.id) + '">保存</button></div>', { cls: 'picker' });
  }
  TJ.ACT['pl:new'] = () => planSheet(null);
  TJ.ACT['pl:edit'] = (arg) => { const p = (TJ.db.plans || []).find((x) => x.id === arg); if (p) planSheet(p); };
  TJ.ACT['pl:save'] = (arg) => {
    const p = { title: (TJ.$('#plTitle') || {}).value || '新计划', type: (TJ.$('#plType') || {}).value || 'count',
      target: Math.max(1, +((TJ.$('#plTarget') || {}).value || 1)), color: (TJ.$('#plColor') || {}).value || '#2F7BF6' };
    if (arg) M.updatePlan(TJ.db, arg, p); else M.addPlan(TJ.db, p);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['pl:del'] = (arg) => { TJ.closeSheet(); TJ.confirm('删除该计划？', () => { M.removePlan(TJ.db, arg); TJ.render(); }, '删除'); };

  // ── 行为链 ──
  TJ.pages.chain = {
    render: function () {
      const chains = TJ.db.chains || [];
      const head = pageHead('行为链', '<button class="tb-btn" data-act="ch:help">' + TJ.icon('help') + '</button>');
      const body = chains.length ? chains.map((c) =>
        '<div class="card ch-card"><div class="ch-h"><b>' + TJ.esc(c.name) + '</b><span class="ch-n">' + c.steps.length + ' 步</span>' +
        '<button class="btn-mini" data-act="ch:start" data-arg="' + c.id + '">开始</button>' +
        '<button class="tb-btn sm" data-act="ch:edit" data-arg="' + c.id + '">' + TJ.icon('edit', 16) + '</button></div>' +
        '<div class="ch-steps">' + c.steps.map((s, i) => '<span class="ch-step"><i>' + (i + 1) + '</i>' + TJ.esc(s.catId ? M.catName(TJ.db, s.catId) : '无分类') +
          (s.minutes ? ' ' + s.minutes + '分' : '') + '</span>').join('') + '</div></div>').join('')
        : '<div class="empty"><div class="empty-ico">' + TJ.icon('link', 56) + '</div><div class="empty-t">行为链是空的</div>' +
          '<div class="empty-s">点击右上角的 ? 号按钮查看行为链的功能介绍哦</div>' +
          '<button class="btn primary" data-act="ch:new">添加行为链</button></div>';
      return head + '<div class="tl-body">' + body + '</div>';
    },
  };
  TJ.ACT['ch:help'] = () => {
    TJ.dialog({
      title: '行为链是什么',
      html: '<div class="tip-list">行为链把一组固定动作按顺序串起来，例如「起床 → 洗漱 → 早餐」。<br>' +
        '开始后会在当前时间创建第一步的事件并进入计时；完成后可继续下一步，' +
        '适合把每天重复的流程一次性记录下来，减少逐条创建的麻烦。</div>',
      buttons: [{ text: '知道了', act: 'dlg:close', primary: true }],
    });
  };
  function chainSheet(c) {
    const db = TJ.db;
    const isNew = !c;
    const cur = c ? JSON.parse(JSON.stringify(c)) : { name: '', steps: [{ catId: null, minutes: 0, note: '' }] };
    TJ.ch = cur;
    const cats = M.catFlat(db);
    const stepRows = cur.steps.map((s, i) =>
      '<div class="ch-row"><span class="ch-i">' + (i + 1) + '</span>' +
      '<select data-chg="ch:cat" data-arg="' + i + '"><option value="">无分类</option>' +
      cats.map((x) => '<option value="' + x.id + '"' + (s.catId === x.id ? ' selected' : '') + '>' + TJ.esc(x.name) + '</option>').join('') + '</select>' +
      '<input type="number" min="0" value="' + (s.minutes || 0) + '" data-chg="ch:min" data-arg="' + i + '" placeholder="分钟">' +
      '<button class="tb-btn sm" data-act="ch:del:step" data-arg="' + i + '">' + TJ.icon('close', 16) + '</button></div>').join('');
    TJ.openSheet('<div class="sheet-head"><span>' + (isNew ? '添加行为链' : '编辑行为链') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>名称</label><input id="chName" value="' + TJ.esc(cur.name) + '" placeholder="例如：晨间流程"></div>' +
      '<div class="cd-h"><span>步骤</span><button class="btn-mini" data-act="ch:add:step">添加步骤</button></div>' + stepRows + '</div>' +
      '<div class="sheet-foot">' + (isNew ? '' : '<button class="btn ghost" data-act="ch:del" data-arg="' + cur.id + '">删除</button>') +
      '<button class="btn primary" data-act="ch:save" data-arg="' + (isNew ? '' : cur.id) + '">保存</button></div>', { cls: 'picker' });
  }
  TJ.ACT['ch:new'] = () => chainSheet(null);
  TJ.ACT['ch:edit'] = (arg) => { const c = (TJ.db.chains || []).find((x) => x.id === arg); if (c) chainSheet(c); };
  TJ.ACT['ch:add:step'] = () => { syncChainName(); TJ.ch.steps.push({ catId: null, minutes: 0, note: '' }); chainSheet(TJ.ch); };
  TJ.ACT['ch:del:step'] = (arg) => { syncChainName(); TJ.ch.steps.splice(+arg, 1); chainSheet(TJ.ch); };
  TJ.ACT['ch:cat'] = (v, el) => { TJ.ch.steps[+el.dataset.arg].catId = v || null; };
  TJ.ACT['ch:min'] = (v, el) => { TJ.ch.steps[+el.dataset.arg].minutes = +v || 0; };
  function syncChainName() { const i = TJ.$('#chName'); if (i) TJ.ch.name = i.value; }
  TJ.ACT['ch:save'] = (arg) => {
    syncChainName();
    const c = TJ.ch;
    if (!c.name.trim()) { TJ.toast('请输入名称'); return; }
    if (!c.steps.length) { TJ.toast('请至少添加一个步骤'); return; }
    if (arg) M.updateChain(TJ.db, arg, { name: c.name, steps: c.steps }); else M.addChain(TJ.db, { name: c.name, steps: c.steps });
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['ch:del'] = (arg) => { TJ.closeSheet(); TJ.confirm('删除该行为链？', () => { M.removeChain(TJ.db, arg); TJ.render(); }, '删除'); };
  TJ.ACT['ch:start'] = (arg) => {
    const r = M.startChain(TJ.db, arg, 0);
    if (!r) { TJ.toast('该行为链没有步骤'); return; }
    M.startEvent(TJ.db, r.event.id);
    TJ.state.day = M.dayKey(Date.now());
    TJ.toast('已开始第 1 步');
    TJ.ACT['tab:go']('timeline');
  };

  // ── 其他 ──
  // ── 关于：检查更新 / GitHub ──
  const REPO_REL = 'https://github.com/xf94666/daybook/releases';
  TJ.upd = { checking: false, downloading: false, pct: 0, result: null };

  TJ.pages.about = {
    render: function () {
      let ver = '';
      try { ver = P && P.version ? P.version() : ''; } catch (e) { }
      const u = TJ.upd || {};
      let sub = '从 GitHub Releases 检查新版本';
      if (u.checking) sub = '正在检查…';
      else if (u.downloading) sub = '下载中 ' + (u.pct || 0) + '%';
      else if (u.result && u.result.ok === false) sub = '检查失败：' + (u.result.error || '网络错误');
      else if (u.result && u.result.ok && u.result.hasUpdate) sub = '发现新版本 ' + (u.result.tag || '');
      else if (u.result && u.result.ok) sub = '已是最新版本';
      return pageHead('关于') + '<div class="tl-body">' +
        '<div class="card ab-card"><div class="ab-ico">' + TJ.icon('clock', 44) + '</div>' +
        '<div class="ab-t">每日计划</div>' +
        '<div class="ab-v">版本 ' + TJ.esc(ver || '开发版') + '</div></div>' +
        '<div class="card">' +
        TJ.rowHtml({ icon: TJ.icon('down', 18), title: '检查更新', sub: sub, act: 'upd:check' }) +
        TJ.rowHtml({ icon: TJ.icon('link', 18), title: 'GitHub 页面', sub: 'github.com/xf94666/daybook', act: 'upd:github' }) +
        '</div>' +
        '<div class="ab-note">所有数据只保存在本机，卸载前请先在「数据管理」里导出备份。</div>' +
        '</div>';
    },
  };
  TJ.ACT['upd:check'] = () => {
    const u = TJ.upd;
    if (u.checking || u.downloading) { TJ.toast('正在进行中，请稍等'); return; }
    if (!P.has('check')) {
      TJ.toast('浏览器里查不了，直接去 GitHub 看');
      TJ.ACT['upd:github']();
      return;
    }
    u.checking = true; u.result = null;
    TJ.render();
    P.check();
  };
  TJ.ACT['upd:download'] = (arg) => {
    const p = String(arg).split('|');
    TJ.closeSheet();
    const u = TJ.upd;
    u.downloading = true; u.pct = 0;
    if (TJ.state.page === 'about') TJ.render();
    TJ.toast('开始下载更新包…');
    if (P.has('updateNow')) P.updateNow(p[0], p[1]);
  };
  TJ.ACT['upd:install'] = () => { TJ.closeSheet(); if (P.has('updInstall')) P.updInstall(); };
  TJ.ACT['upd:github'] = () => {
    if (P.has('openExternal')) { P.openExternal(REPO_REL); return; }
    try { window.open(REPO_REL, '_blank'); } catch (e) { TJ.toast('请手动访问 ' + REPO_REL); }
  };
  if (P && P.on) {
    P.on('update', (r) => {
      const u = TJ.upd;
      u.checking = false; u.downloading = false; u.pct = 0;
      u.result = r && typeof r === 'object' ? r : { ok: false, error: '无响应' };
      if (TJ.state.page === 'about') TJ.render();
      if (!r || !r.ok) { TJ.toast('检查失败：' + ((r && r.error) || '网络错误')); return; }
      if (r.hasUpdate) {
        TJ.dialog({
          title: '发现新版本',
          html: '当前版本 ' + TJ.esc(r.current || '') + '<br>最新版本 <b>' + TJ.esc(r.tag || '') + '</b><br><br>下载后点安装即可升级，数据不会丢。',
          buttons: [{ text: '稍后', act: 'dlg:close' },
            { text: '下载并安装', act: 'upd:download', arg: (r.url || '') + '|' + (r.tag || ''), primary: true }],
        });
      } else {
        TJ.toast('已是最新版本');
      }
    });
    P.on('updateProgress', (pct) => {
      const u = TJ.upd;
      const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      if (u.pct === v) return;
      u.pct = v; u.downloading = true;
      if (TJ.state.page === 'about') TJ.render();
    });
    P.on('updateSaved', (name, path) => {
      const u = TJ.upd;
      u.downloading = false; u.pct = 100;
      if (TJ.state.page === 'about') TJ.render();
      TJ.dialog({
        title: '下载完成',
        html: '安装包已保存到：<br><span class="dlg-path">' + TJ.esc(path || name || '') + '</span><br><br>点「安装」交给系统安装器。',
        buttons: [{ text: '稍后', act: 'dlg:close' }, { text: '安装', act: 'upd:install', primary: true }],
      });
    });
    P.on('updateFailed', () => {
      const u = TJ.upd;
      u.downloading = false; u.pct = 0;
      if (TJ.state.page === 'about') TJ.render();
      TJ.toast('下载失败，请稍后重试');
    });
  }
  TJ.pages.help = {
    render: function () {
      const items = [
        ['时间线', '顶栏可切换日期与视图；右下角 + 添加事件；点事件可编辑；绿色「开始」进入计时，红色「完成」结束。'],
        ['五种视图', '点顶栏的视图按钮或长按底栏「时间线」切换轴、块、日、日程、周。'],
        ['待办项', '支持列表、看板两种视图；长按条目会弹出操作条，可直接上移／下移调整顺序、换分组、加子待办，不用先点进编辑。'],
        ['计时', '在时间线点「开始」或编辑事件后开始计时，条目上会实时显示已进行时长；点「完成」结束。'],
        ['统计', '日常页看当天构成，分析页按分类单独分析，标签页看标签维度。'],
        ['我的', '分类与标签管理、数据备份、个性化设置、计划与行为链。'],
        ['回收站与运行日志', '删掉的待办和计时事件会先在「回收站」里保留 30 天，期间可以恢复或彻底删除，到期自动清除。「运行日志」记每次启动的耗时、读取的数据量、报错和存储失败，只保留最近两周（最多 800 条），用来排查打不开、白屏、改了没保存；页面右上角可以一键复制全文。'],
      ];
      return pageHead('帮助手册') + '<div class="tl-body">' + items.map((x) =>
        '<div class="card"><div class="cd-h"><span>' + x[0] + '</span></div><div class="hp-b">' + x[1] + '</div></div>').join('') + '</div>';
    },
  };
  TJ.pages.feedback = {
    render: function () {
      return pageHead('意见反馈') + '<div class="tl-body"><div class="card"><div class="cd-h"><span>反馈内容</span></div>' +
        '<textarea id="fbText" class="fb-text" placeholder="写下你的想法或遇到的问题"></textarea>' +
        '<div class="dm-btns"><button class="btn primary" data-act="fb:save">保存到本机</button></div>' +
        '<div class="dim pad">本地版没有服务器，反馈会保存到本机，可在数据管理中随备份一起导出。</div></div>' +
        ((TJ.db.meta.feedbacks || []).length ? '<div class="card"><div class="cd-h"><span>已保存的反馈</span></div>' +
          TJ.db.meta.feedbacks.map((f) => '<div class="sum-b">' + M.fmtFullDate(f.at) + '：' + TJ.esc(f.text) + '</div>').join('') + '</div>' : '') +
        '</div>';
    },
  };
  TJ.ACT['fb:save'] = () => {
    const t = TJ.$('#fbText');
    const text = t ? t.value.trim() : '';
    if (!text) { TJ.toast('请输入内容'); return; }
    const list = TJ.db.meta.feedbacks || (TJ.db.meta.feedbacks = []);
    list.push({ at: Date.now(), text: text });
    M.commit(TJ.db, ['meta']);
    TJ.toast('已保存');
    TJ.render();
  };
})();
