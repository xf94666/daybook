/*! 每日计划 · 快捷能力
 *  1) 计时进行中：系统常驻通知（秒表）
 *  2) 计时悬浮窗：可拖动小胶囊
 *  3) planbook:// 外部路由
 *  页面只调 TJ.quick / TJ.syncTimer，原生细节都收在 platform.js。
 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M, P = TJ.P;
  let pending = '';

  function run() { return M.runningEvent(TJ.db); }
  function titleOf(ev) {
    if (!ev) return '计时';
    return ev.note || (ev.catId ? M.catName(TJ.db, ev.catId) : '未命名');
  }
  function catColor(ev) {
    try {
      const c = ev && ev.catId ? TJ.db.categories.filter((x) => x.id === ev.catId)[0] : null;
      return c ? c.color : '';
    } catch (e) { return ''; }
  }

  /** 把当前计时状态同步给通知栏与悬浮窗；只在状态变化时调用 */
  TJ.syncTimer = function () {
    if (!TJ.db) return;
    const s = TJ.db.settings || {};
    const ev = run();
    if (P.has('noticeStart')) {
      if (ev && s.quickNotify !== false) {
        P.noticeStart({ start: ev.start, title: titleOf(ev), color: catColor(ev) });
      } else if (P.has('noticeStop')) {
        P.noticeStop();
      }
    }
    if (P.has('floatShow')) {
      const want = !!(ev && s.quickFloat);
      if (want) P.floatShow({ start: ev.start, title: titleOf(ev), color: catColor(ev) });
      else if (P.floatActive && P.floatActive()) P.floatHide();
    }
  };

  // 计时开始 / 结束 / 删除事件后自动同步（不改变模型行为）
  if (M && typeof M.startEvent === 'function') {
    const origStart = M.startEvent;
    M.startEvent = function () {
      const r = origStart.apply(M, arguments);
      try { TJ.syncTimer(); } catch (e) { }
      return r;
    };
  }
  if (M && typeof M.finishEvent === 'function') {
    const origFinish = M.finishEvent;
    M.finishEvent = function () {
      const r = origFinish.apply(M, arguments);
      try { TJ.syncTimer(); } catch (e) { }
      return r;
    };
  }
  if (M && typeof M.deleteEvent === 'function') {
    const origDel = M.deleteEvent;
    M.deleteEvent = function () {
      const r = origDel.apply(M, arguments);
      try { TJ.syncTimer(); } catch (e) { }
      return r;
    };
  }
  if (M && typeof M.updateEvent === 'function') {
    const origUpd = M.updateEvent;
    M.updateEvent = function () {
      const r = origUpd.apply(M, arguments);
      try { TJ.syncTimer(); } catch (e) { }
      return r;
    };
  }

  // ── 设置开关（我的页调用） ──
  TJ.quick = {
    notifyOn: function () { return TJ.db.settings.quickNotify !== false; },
    floatOn: function () { return !!TJ.db.settings.quickFloat; },
    setNotify: function (v) {
      TJ.db.settings.quickNotify = !!v;
      M.commit(TJ.db, ['settings']);
      if (v && P.askNotify) P.askNotify();
      TJ.syncTimer();
    },
    setFloat: function (v) {
      TJ.db.settings.quickFloat = !!v;
      M.commit(TJ.db, ['settings']);
      if (v) {
        if (!run()) { TJ.toast('开始计时后悬浮窗会出现'); return; }
        P.floatShow({ start: run().start, title: titleOf(run()), color: catColor(run()) });
      } else if (P.floatHide) P.floatHide();
    },
  };

  // ── planbook:// 路由 ──
  function go(tab) {
    if (!TJ.db.settings) return;
    try { TJ.closeSheet(); } catch (e) { }
    if (TJ.state.tab !== tab) {
      if (tab === 'timer') TJ.state.prevTab = TJ.state.tab;
      TJ.state.tab = tab;
      TJ.db.settings.lastTab = tab;
      M.commit(TJ.db, ['settings']);
    }
    TJ.state.page = null;
    TJ.state.pageParams = {};
    TJ.render();
  }

  function startFrom(cat, note) {
    if (run()) { TJ.toast('已在计时：' + titleOf(run())); go('timer'); return; }
    let catId = null;
    if (cat) {
      const hit = (TJ.db.categories || []).filter((c) => c.name === cat || c.id === cat)[0];
      if (hit) catId = hit.id;
    }
    const ev = M.addEvent(TJ.db, { start: Date.now(), catId: catId, note: note || '' });
    M.startEvent(TJ.db, ev.id);
    TJ.state.estFired = false;
    go('timer');
    TJ.toast('已开始：' + (note || (catId ? M.catName(TJ.db, catId) : '未命名')));
  }

  TJ.route = function (uri) {
    if (!uri) return;
    if (!TJ.db) { pending = uri; return; }
    let u;
    try { u = new URL(uri); } catch (e) { return; }
    if (u.protocol !== 'planbook:') return;
    const host = (u.hostname || '').toLowerCase();
    const path = (u.pathname || '').replace(/^\/+/, '').toLowerCase();
    const q = u.searchParams;
    if (host === 'timer') {
      if (path === 'start') startFrom(q.get('cat') || '', q.get('note') || '');
      else go('timer');
      return;
    }
    if (host === 'page') {
      const tab = path || (q.get('tab') || 'timeline');
      if (TJ.views[tab]) go(tab);
      return;
    }
    if (host === 'event' && path === 'new') {
      go('timeline');
      if (TJ.ACT['tl:add']) TJ.ACT['tl:add']();
      return;
    }
    if (host === 'float') {
      TJ.quick.setFloat(path !== 'off');
      go('profile');
      return;
    }
    if (host === 'notify') {
      TJ.quick.setNotify(path !== 'off');
      go('profile');
      return;
    }
  };

  TJ.quick.urlList = function () {
    return [
      { u: 'planbook://timer', d: '打开计时页' },
      { u: 'planbook://timer/start?cat=工作&note=写方案', d: '直接开始计时（分类可省略）' },
      { u: 'planbook://page/todo', d: '打开待办项（可换 stats / profile）' },
      { u: 'planbook://event/new', d: '打开新建事件面板' },
    ];
  };

  if (P && P.on) {
    P.on('route', function (uri) { TJ.route(uri); });
    P.on('overlayPerm', function (r) {
      if (r === 'granted') {
        TJ.toast('悬浮窗权限已开启');
        if (TJ.quick.floatOn()) TJ.quick.setFloat(true);
      } else {
        TJ.toast('没有悬浮窗权限');
      }
    });
  }

  const prevBoot = TJ.onBoot;
  TJ.onBoot = function () {
    if (typeof prevBoot === 'function') { try { prevBoot(); } catch (e) { } }
    if (pending) { const u = pending; pending = ''; TJ.route(u); }
    else if (P.takeRoute) {
      const u = P.takeRoute();
      if (u) TJ.route(u);
    }
    // 冷启动时把上次遗留的计时状态补回通知/悬浮窗
    setTimeout(function () { try { TJ.syncTimer(); } catch (e) { } }, 200);
  };
})();
