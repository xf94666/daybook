/*! 每日计划 · 界面核心
 *  状态、路由、渲染调度、弹层、提示、事件委托、通用组件（滚轮、开关、图标）。
 *  各视图文件只负责注册 views / pages / ACT。
 */
(function (root) {
  'use strict';
  const M = root.PlanModel;
  const P = root.PlanPlatform;

  const TJ = root.TJ = {
    M: M,
    P: P,
    views: {},
    pages: {},
    ACT: {},
    tickers: [],
    db: null,
    state: {
      tab: 'today',
      prevTab: 'today',
      page: null,
      pageParams: {},
      day: M.dayKey(Date.now()),
      viewBar: false,
      search: { kw: '', cats: [], done: false },
      statsTab: 'daily',
      statsDay: M.dayKey(Date.now()),
      analysisAnchor: null,
      todoSel: {},
      todoBatchMode: false,
      todoChildOpen: {},
      todoChildPick: {},
      todoBatchIds: [],
      lanDevices: [],
      draft: {},
      blockPick: null,
      bootReady: false,
    },
  };

  // ── 运行诊断（记启动过程、耗时、异常，用于排查打开慢 / 白屏 / 没保存）──
  const T0 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
  const pendingDiag = [];
  TJ.sinceBoot = function () {
    const now = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
    return Math.max(0, Math.round(now - T0));
  };
  function briefErr(e) {
    if (!e) return '';
    if (typeof e === 'string') return e.slice(0, 150);
    const msg = e.message || e.reason || e.name || String(e);
    const at = e.filename ? ' @' + String(e.filename).split('/').pop() + (e.lineno ? ':' + e.lineno : '') : '';
    const stack = (e.stack && !e.filename) ? ' ' + String(e.stack).split('\n')[0] : '';
    return (String(msg) + at + stack).replace(/\s+/g, ' ').slice(0, 160);
  }
  TJ.diag = function (lv, src, text, extra) {
    const rec = { lv: lv, src: src, text: String(text || ''), extra: extra };
    if (!rec.text) return 0;
    if (!TJ.db) { if (pendingDiag.length < 40) pendingDiag.push(rec); return 0; }
    try { return M.diag(TJ.db, rec.lv, rec.src, rec.text, rec.extra); } catch (e) { return 0; }
  };
  root.addEventListener('error', (e) => {
    let msg = e && e.message;
    if (!msg) msg = '资源加载失败：' + String((e && e.target && (e.target.src || e.target.href)) || '未知');
    TJ.diag('error', 'js', '页面报错：' + msg + (e && e.lineno ? ' @' + String(e.filename || '').split('/').pop() + ':' + e.lineno : ''));
  });
  root.addEventListener('unhandledrejection', (e) => {
    TJ.diag('error', 'js', '未处理的 Promise：' + briefErr(e && e.reason));
  });
  if (root.PlanStore && root.PlanStore.onError) {
    root.PlanStore.onError((msg, e) => {
      TJ.diag('error', 'store', String(msg || '存储错误') + '：' + briefErr(e));
    });
  }

  // ── 基础工具 ──
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  TJ.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]); };
  TJ.$ = function (sel, el) { return (el || document).querySelector(sel); };
  TJ.$$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  TJ.now = function () { return Date.now(); };
  TJ.dur = function (ms) { return M.fmtDuration(ms, TJ.db.settings.durationFormat); };
  TJ.durShort = function (ms) { return M.fmtShort(ms); };
  TJ.prettyDur = function (ms) {
    const s = Math.max(0, Math.round((ms || 0) / 1000));
    const h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
    if (h) return h + '小时' + (mi ? mi + '分' : '');
    if (mi) return mi + '分钟';
    return se + '秒';
  };

  const ICONS = {
    timeline: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    today: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18"/><path d="M8 14h3M8 17h6"/>',
    todo: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
    stats: '<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M21 12A9 9 0 0 0 12 3v9z" fill="currentColor" stroke="none" opacity=".25"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
    view: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.6" stroke-width="2.8" stroke-dasharray="2.6 3.37"/>',
    bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    send: '<path d="M4 12l16-8-6 16-3-6z"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    collapse: '<path d="M4 6h16M4 18h16M8 12h8"/>',
    filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
    slider: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V17h7v-3.1A6 6 0 0 0 12 3z"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    check: '<path d="M5 12l5 5L20 6"/>',
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>',
    board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="11" rx="1"/><rect x="17" y="4" width="4" height="14" rx="1"/>',
    quad: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h18"/>',
    sort: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    note: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 8h.01"/>',
    msg: '<path d="M4 5h16v11H9l-5 4z"/>',
    widget: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
    float: '<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M3 12h3M18 12h3"/>',
    nfc: '<path d="M6 8a6 6 0 0 0 0 8M18 8a6 6 0 0 1 0 8M9 10a3 3 0 0 0 0 4M15 10a3 3 0 0 1 0 4"/>',
    url: '<path d="M4 12h16M12 4l8 8-8 8"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    all: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 12l3 3 7-7"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h9a7 7 0 1 1 0 14H8"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  };
  TJ.icon = function (name, size) {
    const body = ICONS[name] || ICONS.info;
    const s = size || 24;
    return '<svg class="ic" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  };

  /** 分类色 → 浅色底 + 同色系深字的芯片样式，保证全站分类芯片观感一致 */
  TJ.catStyle = function (hex) {
    const h = String(hex || '#8A93A3').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const r = parseInt(full.substr(0, 2), 16) || 0;
    const g = parseInt(full.substr(2, 2), 16) || 0;
    const b = parseInt(full.substr(4, 2), 16) || 0;
    const dark = '#' + [r, g, b].map((v) => Math.round(v * 0.62).toString(16).padStart(2, '0')).join('');
    return 'background:#' + full + '26;color:' + dark + ';';
  };

  // ── 主题与页面骨架 ──
  TJ.applyTheme = function () {
    const t = TJ.db.settings.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#121417' : '#F5F6F8');
  };

  TJ.render = function () {
    if (!TJ.db) return;
    TJ.applyTheme();
    const main = TJ.$('#main');
    const bar = TJ.$('#tabbar');
    const fab = TJ.$('#fab');
    TJ.tickers.forEach((fn) => { try { fn(); } catch (e) { } });
    TJ.tickers = [];
    if (TJ.state.page) {
      const pg = TJ.pages[TJ.state.page];
      main.className = 'main page-mode';
      main.innerHTML = pg ? pg.render(TJ.state.pageParams) : '';
      bar.hidden = true;
      if (fab) fab.hidden = true;
      if (pg && pg.after) pg.after(TJ.state.pageParams);
      return;
    }
    const v = TJ.views[TJ.state.tab] || TJ.views.timeline;
    main.className = 'main tab-' + TJ.state.tab;
    main.innerHTML = v.render();
    bar.hidden = false;
    if (fab) {
      fab.hidden = !(v.fab === true);
      fab.dataset.act = v.fabAct || 'tl:add';
    }
    TJ.renderTabbar();
    if (v.after) v.after();
  };

  TJ.renderTabbar = function () {
    const bar = TJ.$('#tabbar');
    const s = TJ.db.settings;
    const label = { today: '今天', timeline: '时间线', todo: '待办', stats: '统计', profile: '我的' };
    const ico = { today: 'today', timeline: 'timeline', todo: 'todo', stats: 'stats', profile: 'profile' };
    let tabs = Array.isArray(s.tabbar) ? s.tabbar.filter((t) => label[t]) : [];
    if (!tabs.length) tabs = ['today', 'timeline', 'todo', 'stats', 'profile'];
    if (tabs.indexOf('today') < 0) tabs.unshift('today');
    let badge = 0;
    const today = M.dayKey(Date.now());
    if (tabs.indexOf('today') >= 0) {
      // 红点只说明“今天还有没做完的待办”，不再拿整库未开始事件当角标
      badge = (TJ.db.todos || []).filter((t) => !t.parentId && !t.archived && t.status === 'open'
        && (t.planDay === today || (t.due && t.due <= today))).length;
    }
    bar.innerHTML = tabs.map((t) => {
      const on = t === TJ.state.tab;
      const b = (t === 'today' && badge) ? '<i class="badge">' + badge + '</i>' : '';
      return '<button class="tab' + (on ? ' on' : '') + '" data-act="tab:go" data-arg="' + t + '">' +
        '<span class="ticon">' + TJ.icon(ico[t], 24) + b + '</span><span class="tlabel">' + label[t] + '</span></button>';
    }).join('');
  };

  // ── 弹层 ──
  TJ.openSheet = function (html, opts) {
    const veil = TJ.$('#veil');
    const sheet = TJ.$('#sheet');
    opts = opts || {};
    sheet.className = 'sheet ' + (opts.cls || '');
    sheet.innerHTML = html;
    veil.hidden = false;
    document.body.classList.add('locked');
    TJ.state.sheet = opts;
    if (opts.onMount) opts.onMount(sheet);
  };
  TJ.closeSheet = function () {
    const veil = TJ.$('#veil');
    if (!veil || veil.hidden) return false;
    veil.hidden = true;
    TJ.$('#sheet').innerHTML = '';
    document.body.classList.remove('locked');
    const s = TJ.state.sheet;
    TJ.state.sheet = null;
    if (s && s.onClose) s.onClose();
    return true;
  };
  TJ.dialog = function (o) {
    const btns = (o.buttons || [{ text: '确定', act: 'dlg:ok' }]).map((b) =>
      '<button class="btn ' + (b.danger ? 'danger-solid' : (b.primary ? 'primary' : 'ghost')) + '" data-act="' + (b.act || 'dlg:close') + '"' +
      (b.arg != null ? ' data-arg="' + TJ.esc(b.arg) + '"' : '') + '>' + TJ.esc(b.text) + '</button>').join('');
    TJ.openSheet('<div class="dialog' + (o.danger ? ' is-danger' : '') + '"><div class="dlg-t">' + TJ.esc(o.title || '提示') + '</div>' +
      '<div class="dlg-b">' + (o.html || TJ.esc(o.body || '')) + '</div><div class="dlg-f">' + btns + '</div></div>',
    { cls: 'center', onMount: o.onMount });
    TJ.state.sheet.dlg = o;
  };
  /** 确认框：默认按危险操作渲染，确认按钮为红色 */
  TJ.confirm = function (text, onYes, yesText, opts) {
    const o = opts || {};
    TJ._yes = onYes;
    TJ.dialog({ title: o.title || '确认', body: text, danger: o.danger !== false, buttons: [
      { text: o.cancelText || '取消', act: 'dlg:close' },
      { text: yesText || '确定', act: 'dlg:yes', danger: o.danger !== false, primary: o.danger === false }] });
  };
  TJ.toast = function (msg, ms) {
    const t = TJ.$('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(TJ._toastTimer);
    TJ._toastTimer = setTimeout(() => { t.hidden = true; }, ms || 1800);
  };

  // ── 子页 ──
  TJ.pushPage = function (name, params) {
    TJ.state.page = name;
    TJ.state.pageParams = params || {};
    TJ.render();
    const sc = TJ.$('#main');
    if (sc) sc.scrollTop = 0;
  };
  TJ.popPage = function () {
    if (!TJ.state.page) return false;
    TJ.state.page = null;
    TJ.state.pageParams = {};
    TJ.render();
    return true;
  };

  // ── 通用组件 ──
  TJ.switchHtml = function (on, act, arg) {
    return '<button class="switch' + (on ? ' on' : '') + '" data-act="' + act + '" data-arg="' + TJ.esc(arg || '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '"><i></i></button>';
  };
  TJ.rowHtml = function (o) {
    return '<div class="row' + (o.act ? ' tap' : '') + (o.danger ? ' danger' : '') + '"' + (o.act ? ' data-act="' + o.act + '" data-arg="' + TJ.esc(o.arg || '') + '"' : '') + '>' +
      '<div class="row-m"><div class="row-t">' +
      (o.icon ? '<span class="row-ico">' + o.icon + '</span>' : '') + TJ.esc(o.title) + '</div>' +
      (o.sub ? '<div class="row-s">' + TJ.esc(o.sub) + '</div>' : '') + '</div>' +
      '<div class="row-v">' + (o.value ? '<span class="row-val">' + TJ.esc(o.value) + '</span>' : '') +
      (o.right || (o.act ? TJ.icon('right', 18) : '')) + '</div></div>';
  };
  /* 滚轮选择器：loop=true 时把列表复制 3 份，滚到边界就搬回中间那份，
     所以 23→00、59→00 能一直往下滚（标准做法，scroll-snap 下也看不出接缝） */
  TJ.wheelHtml = function (id, items, value, loop) {
    const h = 40;
    const n = items.length;
    const copies = loop === false ? 1 : 3;
    const idx = Math.max(0, items.findIndex((x) => String(x.v) === String(value)));
    let list = [];
    for (let c = 0; c < copies; c++) list = list.concat(items);
    return '<div class="wheel" data-wheel="' + id + '" data-h="' + h + '" data-n="' + n +
      '" data-copies="' + copies + '" data-value="' + TJ.esc(items[idx] ? items[idx].v : '') + '">' +
      '<div class="wheel-pad"></div>' +
      list.map((it) => '<div class="wheel-item" data-v="' + TJ.esc(it.v) + '">' + TJ.esc(it.label) + '</div>').join('') +
      '<div class="wheel-pad"></div></div>';
  };
  TJ.mountWheels = function (el) {
    TJ.$$('.wheel', el).forEach((w) => {
      const h = +w.dataset.h || 40;
      const items = TJ.$$('.wheel-item', w);
      const n = +w.dataset.n || items.length;
      const copies = +w.dataset.copies || 1;
      const span = n * h;
      const cur = w.dataset.value;
      let idx = items.findIndex((x) => x.dataset.v === String(cur));
      if (idx < 0) idx = 0;
      if (copies > 1) idx = n + (idx % n); // 起手放在中间那份
      w.scrollTop = idx * h;
      const mark = () => {
        const i = Math.max(0, Math.min(items.length - 1, Math.round(w.scrollTop / h)));
        items.forEach((it, k) => it.classList.toggle('on', k === i));
      };
      mark();
      let raf = 0;
      w.addEventListener('scroll', () => {
        // 循环：滚过边界整份搬回来，内容重复所以看不出跳
        if (copies > 1) {
          const top = w.scrollTop;
          if (top < span * 0.5) { w.scrollTop = top + span; return; }
          if (top > span * 1.5) { w.scrollTop = top - span; return; }
        }
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; mark(); });
      }, { passive: true });
      w.addEventListener('click', (e) => {
        const it = e.target.closest('.wheel-item');
        if (!it) return;
        const k = items.indexOf(it);
        if (copies > 1) {
          // 点到哪份都落到中间那份的同值位置，避免越点越靠边
          w.scrollTop = (span + (k % n)) * h;
        } else {
          w.scrollTop = k * h;
        }
      });
    });
  };
  TJ.wheelValue = function (id, el) {
    const w = (el || document).querySelector('[data-wheel="' + id + '"]');
    if (!w) return null;
    const h = +w.dataset.h || 40;
    const items = TJ.$$('.wheel-item', w);
    const n = +w.dataset.n || items.length;
    const i = Math.max(0, Math.min(items.length - 1, Math.round(w.scrollTop / h)));
    const j = ((i % n) + n) % n;
    return items[j] ? items[j].dataset.v : null;
  };
  TJ.hourItems = function () {
    const out = [];
    for (let i = 0; i < 24; i++) out.push({ v: i, label: M.pad(i) });
    return out;
  };
  TJ.minItems = function (step) {
    const out = [];
    for (let i = 0; i < 60; i += (step || 1)) out.push({ v: i, label: M.pad(i) });
    return out;
  };
  TJ.timeWheelHtml = function (prefix, ms) {
    const d = new Date(ms);
    return '<div class="tw"><span class="tw-c">:</span>' +
      TJ.wheelHtml(prefix + 'H', TJ.hourItems(), d.getHours()) +
      TJ.wheelHtml(prefix + 'M', TJ.minItems(1), d.getMinutes()) + '</div>';
  };
  TJ.readTime = function (prefix, baseDay) {
    const h = +(TJ.wheelValue(prefix + 'H') || 0);
    const mi = +(TJ.wheelValue(prefix + 'M') || 0);
    return M.parseDay(baseDay) + h * 3600000 + mi * 60000;
  };

  // ── 能力封装 ──
  TJ.copyText = function (text) {
    try {
      if (P && P.isApp && P.isApp() && P.has('copy')) { P.call('copy', text); TJ.toast('已复制到剪贴板'); return true; }
    } catch (e) { }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => TJ.toast('已复制到剪贴板'), () => TJ.toast('复制失败'));
      return true;
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      TJ.toast('已复制到剪贴板'); return true;
    } catch (e) { TJ.toast('复制失败'); return false; }
  };
  TJ.readClipboard = function (cb) {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(cb, () => cb(''));
      return;
    }
    cb('');
  };
  TJ.vibrate = function (ms) {
    if (!TJ.db.settings.vibrate) return;
    try { if (navigator.vibrate) navigator.vibrate(ms || 30); } catch (e) { }
  };
  TJ.speak = function (text) {
    if (!TJ.db.settings.speech) { TJ.toast('语音播报已关闭，可在个性化中开启'); return; }
    try {
      if (root.speechSynthesis) { root.speechSynthesis.cancel(); root.speechSynthesis.speak(new SpeechSynthesisUtterance(text)); return; }
    } catch (e) { }
    TJ.toast('当前环境不支持语音播报');
  };
  TJ.beep = function () {
    const kind = TJ.db.settings.estimateSound;
    if (!kind || kind === 'none') return;
    try {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = kind === 'soft' ? 520 : 880;
      g.gain.value = 0.08;
      o.connect(g); g.connect(ctx.destination);
      o.start(); setTimeout(() => { o.stop(); ctx.close(); }, 420);
    } catch (e) { }
  };

  // ── 事件委托 ──
  TJ.bind = function () {
    // 卡片里的输入框被软键盘顶住时，自动把那一行滚到可视区
    const sheetEl = TJ.$('#sheet');
    if (sheetEl && !sheetEl.dataset.focusBound) {
      sheetEl.dataset.focusBound = '1';
      sheetEl.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '')) return;
        const toCenter = () => {
          const box = el.closest('.sheet-body');
          if (!box) return;
          const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
          if (r.top < b.top + 56 || r.bottom > b.bottom - 72) {
            const top = box.scrollTop + (r.top - b.top) - 72;
            try { box.scrollTo({ top: top, behavior: 'smooth' }); } catch (x) { box.scrollTop = top; }
          }
        };
        setTimeout(toCenter, 60);
        setTimeout(toCenter, 330);   // 等软键盘把可视区压小之后再校一次
      });
    }
    document.addEventListener('click', (e) => {
      if (TJ._longFired) { TJ._longFired = false; return; }
      const el = e.target.closest('[data-act]');
      if (!el) {
        if (e.target.id === 'veil') TJ.closeSheet();
        return;
      }
      const fn = TJ.ACT[el.dataset.act];
      if (!fn) return;
      e.preventDefault();
      e.stopPropagation();
      try { fn(el.dataset.arg, el, e); } catch (err) { TJ.toast('操作失败：' + (err && err.message ? err.message : err)); }
    });
    document.addEventListener('input', (e) => {
      const el = e.target.closest('[data-inp]');
      if (!el) return;
      const fn = TJ.ACT[el.dataset.inp];
      if (fn) fn(el.value, el, e);
    });
    document.addEventListener('change', (e) => {
      const el = e.target.closest('[data-chg]');
      if (!el) return;
      const fn = TJ.ACT[el.dataset.chg];
      if (fn) fn(el.value, el, e);
    });
    document.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-long]');
      if (!el) return;
      e.preventDefault();
      const fn = TJ.ACT[el.dataset.long];
      if (fn) fn(el.dataset.arg, el, e);
    });
    let pressTimer = null;
    let pressXY = null;
    document.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('[data-long]');
      if (!el) return;
      clearTimeout(pressTimer);
      pressXY = { x: e.clientX, y: e.clientY };
      const ms = Math.max(220, Math.min(900, (TJ.db && TJ.db.settings && TJ.db.settings.longPressMs) || 420));
      pressTimer = setTimeout(() => {
        const fn = TJ.ACT[el.dataset.long];
        if (fn) {
          TJ._longFired = true;
          try { TJ.vibrate(15); } catch (err) { }
          fn(el.dataset.arg, el, e);
        }
      }, ms);
    });
    ['pointerup', 'pointercancel'].forEach((ev) => {
      document.addEventListener(ev, () => { clearTimeout(pressTimer); pressXY = null; });
    });
    // 手指轻微抖动不算滑动，超过 12px 才取消长按（原来一动就取消，很难按出来）
    document.addEventListener('pointermove', (e) => {
      if (!pressXY) return;
      if (Math.abs(e.clientX - pressXY.x) > 12 || Math.abs(e.clientY - pressXY.y) > 12) {
        clearTimeout(pressTimer);
        pressXY = null;
      }
    }, { passive: true });
  };

  TJ.ACT['dlg:close'] = () => TJ.closeSheet();
  TJ.ACT['dlg:yes'] = () => { const f = TJ._yes; TJ.closeSheet(); if (f) f(); };
  TJ.ACT['sheet:close'] = () => TJ.closeSheet();
  TJ.ACT['page:back'] = () => TJ.popPage();
  TJ.ACT['tab:go'] = (arg) => {
    if (arg === 'timer') arg = 'timeline';
    if (!TJ.views[arg] || arg === TJ.state.tab) return;
    TJ.state.tab = arg;
    TJ.db.settings.lastTab = arg;
    TJ.render();
  };

  // ── 实时刷新 ──
  TJ.startTicker = function () {
    setInterval(() => {
      if (!TJ.db) return;
      const now = Date.now();
      TJ.$$('[data-live]').forEach((el) => {
        const id = el.dataset.live;
        const ev = M.evById(TJ.db, id);
        if (!ev) return;
        el.textContent = TJ.prettyDur(Math.max(0, M.evEnd(ev, now) - ev.start));
      });
      TJ.$$('[data-live-clock]').forEach((el) => { el.textContent = M.fmtClockSec(now); });
    }, 1000);
  };

  TJ.boot = async function () {
    const S = root.PlanStore;
    const marks = [];
    const mark = (lv, src, text, extra) => marks.push({ lv: lv, src: src, text: text, extra: extra });
    M.resetDiag();
    let ver = 'web';
    try { if (P && P.version) ver = String(P.version() || 'web'); } catch (e) { }
    mark('info', 'boot', '开始启动', { ver: ver });

    let fresh = false;
    let migrated = false;
    let legacyError = '';
    let bootError = '';
    const tLoad = TJ.sinceBoot();
    try {
      const raw = await S.load();
      migrated = !!(raw && raw.meta && raw.meta.legacyMigratedAt && !raw.meta.seeded);
      legacyError = (raw && raw.meta && raw.meta.legacyMigrationError) || '';
      fresh = !(raw && raw.meta && raw.meta.seeded);
      TJ.db = M.normalize(raw);
      mark('info', 'store', '读取完成：' + (S.count ? S.count() : 0) + ' 个分片 / ' +
        (TJ.db.events || []).length + ' 条事件 / ' + (TJ.db.todos || []).length + ' 条待办', {
        ms: TJ.sinceBoot() - tLoad,
        kb: S.usage ? Math.round(S.usage() / 1024) : 0,
      });
      if (fresh) mark('warn', 'store', '本机没有找到旧数据，已新建空库');
      if (migrated) mark('info', 'store', '已自动导入 2.0.x 旧数据', { kb: S.usage ? Math.round(S.usage() / 1024) : 0 });
      if (legacyError) mark('error', 'store', '旧数据导入失败', { err: legacyError });
      if (migrated) await S.saveAll(TJ.db);
      else if (fresh) M.commit(TJ.db);
      const pruned = M.pruneTrash(TJ.db, Date.now());
      if (pruned) {
        M.commit(TJ.db, ['trash']);
        mark('info', 'trash', '清理过期回收站：' + pruned + ' 条');
      }
    } catch (e) {
      bootError = briefErr(e);
      TJ.db = M.createDb();
      M.normalize(TJ.db);
      mark('error', 'store', '启动读取数据失败，已改用空库', { err: bootError });
    }
    const warn = TJ.$('#bootWarn');
    if (warn) warn.hidden = true;
    TJ.state.tab = TJ.db.settings.lastTab || 'today';
    if (!TJ.views[TJ.state.tab] || TJ.state.tab === 'timer') TJ.state.tab = 'today';
    TJ.state.view = TJ.db.settings.view || 'axis';
    if (P && P.isApp && P.isApp()) { try { P.ready(); } catch (e) { TJ.diag('warn', 'app', '通知原生就绪失败：' + briefErr(e)); } }
    TJ.bind();
    TJ.startTicker();
    const tRender = TJ.sinceBoot();
    try {
      TJ.render();
      mark('info', 'boot', '首屏渲染完成', { ms: TJ.sinceBoot() - tRender, tab: TJ.state.tab });
    } catch (e) {
      mark('error', 'render', '首屏渲染失败：' + briefErr(e));
      TJ.diag('error', 'render', '首屏渲染失败：' + briefErr(e));
    }
    TJ.state.bootReady = true;
    mark('info', 'boot', '启动完成', { ms: TJ.sinceBoot() });
    if (pendingDiag.length) M.diagMany(TJ.db, pendingDiag.splice(0));
    M.diagMany(TJ.db, marks);
    if (migrated) TJ.toast('已自动导入 2.0.x 旧数据');
    if (legacyError) TJ.toast('旧数据导入失败：' + legacyError);
    if (TJ.lanBoot) { try { TJ.lanBoot(); } catch (e) { TJ.diag('warn', 'lan', '局域网同步启动失败：' + briefErr(e)); } }
    if (P && P.on) {
      P.on('back', () => {
        if (TJ.closeSheet()) return true;
        if (TJ.popPage()) return true;
        return false;
      });
    }
    if (TJ.onBoot) TJ.onBoot();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', TJ.boot);
  else TJ.boot();
})(window);
