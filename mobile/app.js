(function () {
  // ── 出错记录：页面脚本一旦抛错，什么都不显示，用户只看到空白。
  // 这里先把错误记到 localStorage，再去「设置 · 环境检测」里就能看到（也方便反馈）
  const ERR_KEY = 'planbook.err';
  function recordErr(kind, msg) {
    try {
      let arr = [];
      try { arr = JSON.parse(localStorage.getItem(ERR_KEY) || '[]'); } catch (e) {}
      if (!Array.isArray(arr)) arr = [];
      arr.unshift({ t: Date.now(), k: kind, m: String(msg == null ? '' : msg).slice(0, 400) });
      localStorage.setItem(ERR_KEY, JSON.stringify(arr.slice(0, 5)));
    } catch (e) {}
  }
  window.addEventListener('error', (e) => {
    let where = '';
    try { where = ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0); } catch (x) {}
    recordErr('error', (e.message || 'error') + where);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason;
    recordErr('promise', (r && (r.message || r)) || 'promise rejection');
  });
  try {
  // 脚本已经开始跑了，先把兜底提示收起来；真出错时在下面 catch 里再放出来
  try { const bw0 = document.getElementById('bootWarn'); if (bw0) bw0.style.display = 'none'; } catch (e) {}

  const KEY = 'planbook.v1';
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const shift = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  const todayStr = () => ymd(new Date());
  // 配对码：6 位数字，纯本地生成，用来和另一台设备对号
  const genPairCode = () => String(Math.floor(100000 + Math.random() * 900000));

  // ── 设置项（要在 db 初始化之前定义好）──
  const STAT_WINS = ['all', '365', '90', '30'];
  const LOG_LEVELS = ['debug', 'info', 'error', 'off'];
  const LOG_LIMITS = [100, 500, 1000, 3000];
  const LIM_MIN = 50, LIM_MAX = 5000;
  const BOOT_LIMITS = [1000, 2000, 4000, 0];
  const BOOT_LABEL = { 1000: '1 秒', 2000: '2 秒', 4000: '4 秒', 0: '关闭' };
  const SET_DEF = { statsWin: 'all', logLevel: 'info', logLimit: 1000, protectErr: true, bootLimit: 2000, reorder: false, discover: false, name: '', skin: 'flat', guard: { on: false, mode: 'block', start: 1410, end: 390, scope: 'all', apps: [] }, tabs: ['today', 'line', 'count', 'review', 'settings'] };
  const SKIN_LABEL = { flat: '扁平', card: '卡片' };
  const SKINS = ['flat', 'card'];
  const TAB_KEYS = ['today', 'line', 'count', 'review', 'settings'];
  const TAB_NAME = { today: '今天', line: '时间线', count: '倒计时', review: '回顾', settings: '设置' };

  let db = load();
  let day = todayStr();
  let view = 'today';
  let calY = 0, calM = 0;
  const openDays = new Set();
  let undoState = null;
  let toastTimer = 0;

  // ── 存储 ──
  /** 把任意来源的 settings 收敛成合法值，缺项补默认 */
  function normSet(raw) {
    const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const out = {};
    out.statsWin = STAT_WINS.indexOf(String(s.statsWin)) >= 0 ? String(s.statsWin) : SET_DEF.statsWin;
    out.logLevel = LOG_LEVELS.indexOf(String(s.logLevel)) >= 0 ? String(s.logLevel) : SET_DEF.logLevel;
    const lim = Number(s.logLimit);
    out.logLimit = (lim >= LIM_MIN && lim <= LIM_MAX) ? Math.round(lim) : SET_DEF.logLimit;
    out.protectErr = s.protectErr === false ? false : SET_DEF.protectErr;
    const bl = Number(s.bootLimit);
    out.bootLimit = BOOT_LIMITS.indexOf(bl) >= 0 ? bl : SET_DEF.bootLimit;
    out.reorder = s.reorder === true;
    out.discover = s.discover === true;
    // 底栏顺序：只留认识的键，缺的按默认顺序补回末尾，保证五个图标一个不少
    const want = Array.isArray(s.tabs) ? s.tabs.map(String) : [];
    const kept = [];
    want.forEach((k) => { if (TAB_KEYS.indexOf(k) >= 0 && kept.indexOf(k) < 0) kept.push(k); });
    TAB_KEYS.forEach((k) => { if (kept.indexOf(k) < 0) kept.push(k); });
    out.tabs = kept;
    out.lite = s.lite === true;
    // 界面样式：flat = 现在的扁平行式，card = 白卡片；只影响视觉，不动数据
    out.skin = SKINS.indexOf(String(s.skin)) >= 0 ? String(s.skin) : SET_DEF.skin;
    // 设备名：同步时对方看到的名字，最多 16 个字，留空就用机型
    out.name = String(s.name == null ? '' : s.name).replace(/["`\\]/g, '').trim().slice(0, 16);
    // 夜间守卫：时段与模式，壳层按它排闹钟、到点断网
    const g = (s.guard && typeof s.guard === 'object') ? s.guard : {};
    out.guard = {
      on: g.on === true,
      mode: g.mode === 'remind' ? 'remind' : 'block',
      start: clampMin(g.start, SET_DEF.guard.start),
      end: clampMin(g.end, SET_DEF.guard.end),
      scope: g.scope === 'picked' ? 'picked' : 'all',
      apps: Array.isArray(g.apps) ? g.apps.filter((p) => typeof p === 'string' && p).slice(0, 60) : [],
    };
    return out;
  }
  function clampMin(v, dft) {
    const n = Math.round(Number(v));
    if (!isFinite(n) || n < 0 || n > 1439) return dft;
    return n;
  }
  function set() {
    if (!db.settings) db.settings = normSet(null);
    return db.settings;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.items)) {
          if (typeof d.nextId !== 'number') d.nextId = d.items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
          if (!d.notes || typeof d.notes !== 'object' || Array.isArray(d.notes)) d.notes = {};
          if (!Array.isArray(d.countdowns)) d.countdowns = [];
          if (!Array.isArray(d.trash)) d.trash = [];
          if (!Array.isArray(d.recs)) d.recs = [];
          if (typeof d.recNextId !== 'number') d.recNextId = d.recs.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
          if (!Array.isArray(d.peers)) d.peers = [];
          if (!/^\d{6}$/.test(String(d.pairCode || ''))) d.pairCode = genPairCode();
          if (!d.cdNextId || typeof d.cdNextId !== 'number') d.cdNextId = d.countdowns.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
          d.settings = normSet(d.settings);
          return d;
        }
      }
    } catch (e) {}
    return { v: 1, nextId: 1, items: [], notes: {}, countdowns: [], cdNextId: 1, trash: [], recs: [], recNextId: 1, settings: normSet(null), pairCode: genPairCode(), peers: [] };
  }
  function save() {
    const prev = localStorage.getItem(KEY);
    if (prev) localStorage.setItem(KEY + '.bak', prev);
    localStorage.setItem(KEY, JSON.stringify(db));
    lanPush();
  }

  // ── 输入草稿：正在打字但还没保存的那一段，先放这里，被杀进程也能捡回来 ──
  const DRAFT_KEY = 'planbook.draft';
  let draftTimer = null;
  function draftSet(rec) {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.assign({ at: new Date().toISOString() }, rec))); } catch (e) {}
    }, 300);
  }
  function draftDrop() {
    clearTimeout(draftTimer);
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
  }
  function restoreDraft() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) {}
    if (!d || typeof d.text !== 'string' || !d.text.trim()) { draftDrop(); return; }
    try {
      if (d.kind === 'note' && d.day) {
        db.notes = db.notes || {};
        db.notes[d.day] = d.text;
        save(); draftDrop();
        toast('上次没写完的小结已放回');
      } else if (d.kind === 'item') {
        const it = d.id ? db.items.find((x) => x.id === d.id) : null;
        if (it) it.content = d.text;
        else if (d.day) {
          db.items.push({ id: db.nextId++, day: d.day, content: d.text, done: false, createdAt: new Date().toISOString() });
        }
        save(); draftDrop();
        toast('上次没写完的一条已放回');
      } else {
        draftDrop();
      }
    } catch (e) {}
  }
  // 排序值：老数据没有 ord，就按 id 当排序值；拖过一次之后每条都会有 ord（10、20、30…）
  const effOrd = (i) => (typeof i.ord === 'number' ? i.ord : (i.id || 0));
  const itemsOf = (d) => db.items.filter((i) => i.day === d).sort((a, b) => effOrd(a) - effOrd(b) || (a.id - b.id));
  function nextOrd(d) {
    const xs = db.items.filter((i) => i.day === d);
    return (xs.length ? xs.reduce((m, i) => Math.max(m, effOrd(i)), 0) : 0) + 10;
  }
  function setOrdByDom(d, ids) {
    ids.forEach((id, k) => {
      const it = db.items.find((x) => x.id === id);
      if (it) it.ord = (k + 1) * 10;
    });
  }

  // ── 日志（只存本机，条数与级别在「设置」里可调；错误可单独保留）──
  const LOG_KEY = 'planbook.logs';
  let logs = [];
  try {
    const r = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
    if (Array.isArray(r)) logs = r.filter((x) => x && x.t && x.m);
  } catch (e) { logs = []; }

  function logVisible(kind) {
    const lv = set().logLevel;
    if (lv === 'off') return false;
    if (lv === 'error') return kind === 'error';
    if (lv === 'info') return kind !== 'io';
    return true;                       // debug：四类全记
  }

  function trimLogs() {
    const lim = set().logLimit || 1000;
    if (!set().protectErr) {
      if (logs.length > lim) logs.splice(0, logs.length - lim);
      return;
    }
    // 普通日志按上限裁，错误单独留最多 30 条，谁都挤不掉谁
    const others = logs.filter((l) => l.k !== 'error');
    const errs = logs.filter((l) => l.k === 'error');
    const keepO = others.slice(Math.max(0, others.length - lim));
    const keepE = errs.slice(Math.max(0, errs.length - 30));
    logs = keepO.concat(keepE).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  }
  trimLogs();

  function logEvent(kind, msg) {
    try {
      if (!logVisible(kind)) return;
      const l = { t: new Date().toISOString(), k: String(kind || 'info').slice(0, 8), m: String(msg || '').slice(0, 300) };
      logs.push(l);
      trimLogs();
      localStorage.setItem(LOG_KEY, JSON.stringify(logs));
      // 壳子存在时同时追加进文件：文件是真正的 append，不吃 localStorage 的整块重写代价
      if (window.PlanApp && window.PlanApp.logAppend) {
        window.PlanApp.logAppend(l.t + ' [' + l.k + '] ' + l.m);
      }
    } catch (e) {}
  }
  window.addEventListener('error', (e) => {
    const f = String((e && e.filename) || '').split('/').pop();
    logEvent('error', (e && e.message ? e.message : '脚本错误') + (f ? ' @' + f + ':' + e.lineno : ''));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason ? (e.reason.message || String(e.reason)) : '未知';
    logEvent('error', 'Promise 异常：' + r);
  });

  // ── 今天 ──
  /** 一周刻度：日期只在大标题出现一次，这里只交代「这一周在哪天、哪几天有内容」 */
  function renderWeek() {
    const box = $('weekStrip');
    if (!box) return;
    const d = new Date(day + 'T00:00:00');
    const dow = (d.getDay() + 6) % 7;              // 周一为 0
    const start = shift(day, -dow);
    const names = ['一', '二', '三', '四', '五', '六', '日'];
    const t = todayStr();
    box.innerHTML = '';
    const scale = document.createElement('div');
    scale.className = 'wscale';
    for (let i = 0; i < 7; i++) {
      const ds = shift(start, i);
      const dd = new Date(ds + 'T00:00:00');
      const has = itemsOf(ds).length > 0 || !!(db.notes && db.notes[ds]);
      const b = document.createElement('button');
      // 实心长段 = 正在看的那天；浅蓝段 = 今天；深一点的灰 = 这天有内容
      b.className = 'wseg' + (ds === day ? ' on' : '') + (ds === t ? ' tod' : '') + (has ? ' has' : '');
      b.setAttribute('aria-label', dd.getMonth() + 1 + '月' + dd.getDate() + '日 周' + names[i]);
      b.innerHTML = '<i></i>';
      b.addEventListener('click', () => { if (ds !== day) { day = ds; renderToday(); } });
      scale.appendChild(b);
    }
    box.appendChild(scale);
    const cal = document.createElement('button');
    cal.className = 'wcal';
    cal.setAttribute('aria-label', '打开日历');
    cal.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v3.4M16 3v3.4M3.5 10h17"/></svg>';
    cal.addEventListener('click', () => showCal(false));
    box.appendChild(cal);
  }

  /** 「接下来」：把最近一个倒计时接到今天页，两页不再是断的 */
  function renderNext() {
    const el = $('nextCd');
    if (!el) return;
    const t = todayStr();
    const up = db.countdowns
      .filter((c) => !c.done && c.due && c.due >= t)
      .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))[0];
    if (!up) { el.hidden = true; return; }
    el.hidden = false;
    el.querySelector('.nt').textContent = up.title;
    const n = cdDays(up);
    el.querySelector('.nd').textContent = n === 0 ? '今天' : n + ' 天后';
    el.onclick = (e) => { e.preventDefault(); setView('count'); };
  }

  function renderToday() {
    renderWeek();
    renderNext();
    const d = new Date(day + 'T00:00:00');
    const isToday = day === todayStr();
    $('dateBtn').classList.toggle('today', isToday);
    $('d1').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日';

    const tags = $('tags');
    tags.innerHTML = '';
    const wk = document.createElement('span');
    wk.className = 'tag wk';
    wk.textContent = WEEK[d.getDay()];
    tags.appendChild(wk);
    if (isToday) {
      const now = document.createElement('span');
      now.className = 'tag now';
      now.textContent = '今天';
      tags.appendChild(now);
    } else {
      const go = document.createElement('span');
      go.className = 'tag go';
      go.textContent = '回到今天';
      go.addEventListener('click', (e) => {
        e.stopPropagation();          // 这个标签在日期按钮里，别连带把日历打开
        day = todayStr();
        renderToday();
      });
      tags.appendChild(go);
    }

    const items = itemsOf(day);
    const list = $('list');
    list.innerHTML = '';
    list.classList.add('reorder');
    // 空列表不再画第二套空状态：抬头那行已经在说「暂无计划」，
    // 再加一个居中的大圆圈就是把同一句话说两遍
    // 已完成的沉底并加分组；其余（含已记为未完成的）保持原位不乱跳，
    // 点一下放弃就结束，不该再把它「滑」到另一个组里去
    const fin = items.filter((i) => i.done);
    const pend = items.filter((i) => !i.done && !i.skip);
    const drop = items.filter((i) => i.skip && !i.done);
    const ordered = items.filter((i) => !i.done).concat(fin);
    let grpDone = false;
    ordered.forEach((it) => {
      if (it.done && !grpDone) {
        grpDone = true;
        const g = document.createElement('li');
        g.className = 'grp';
        g.innerHTML = '已完成 ' + fin.length + '<s></s>';
        list.appendChild(g);
      }
      const li = document.createElement('li');
      li.className = 'item' + (it.done ? ' done' : '') + (it.skip && !it.done ? ' skip' : '');
      li.dataset.id = String(it.id);

      const chk = document.createElement('button');
      chk.className = 'check';
      chk.setAttribute('aria-checked', it.done ? 'true' : 'false');
      chk.setAttribute('aria-label', it.skip && !it.done ? '已放弃' : '完成');
      chk.addEventListener('click', () => {
        if (it.skip && !it.done) { toast('这条已放弃，去明天那条里做'); return; }
        toggleItem(it);
      });

      const txt = document.createElement('div');
      txt.className = 'txt';
      txt.textContent = it.content;
      // 顺延来的标一下来源，不然第二天看到一条凭空出现的任务会莫名其妙
      if (it.fromId) {
        const tag = document.createElement('span');
        tag.className = 'from';
        tag.textContent = '顺延';
        txt.appendChild(tag);
      }
      // 放弃是「当天没做成」，光靠变灰说不清，给一个明说的标记
      if (it.skip && !it.done) {
        const tag = document.createElement('span');
        tag.className = 'from fail';
        tag.textContent = '失败';
        txt.appendChild(tag);
      }
      // 有点详情可补写：点一下进详情页，长按就地改名（原来那套快捷输入还留着）
      txt.addEventListener('click', (e) => {
        if (activeEdit) {
          // 正在编辑这一条：点它只是移动光标，别跳去详情；点别的条目则先把这条收掉
          if (activeEdit.input && activeEdit.input.parentNode === txt) return;
          try { activeEdit.close(true); } catch (err) {}
        }
        if (Date.now() < suppressTill) return;
        openDetail('plan', it);
      });
      onLongPress(txt, () => {
        if (activeEdit && activeEdit.input && activeEdit.input.parentNode === txt) return;
        if (activeEdit) { try { activeEdit.close(true); } catch (e2) {} }
        editItem(it, txt);
      });

      const more = document.createElement('button');
      more.className = 'del';
      more.textContent = '⋯';
      more.setAttribute('aria-label', '更多操作');
      more.addEventListener('click', (e) => { e.stopPropagation(); openItemMenu(it); });

      li.append(chk, txt, more);
      list.appendChild(li);
    });
    // 「再加一件」不用了：底部常驻输入条就是添加入口，重复的按钮只会占地方

    const total = items.length, done = fin.length, dropN = drop.length;
    const pct = total ? Math.round(done / total * 100) : 0;
    $('ringFg').style.strokeDashoffset = String(113.1 * (1 - pct / 100));
    $('ringNum').textContent = total ? pct + '%' : '—';
    $('ptext').classList.toggle('done', total > 0 && done === total);
    if (!total) {
      $('plabel').textContent = '暂无计划';
      $('psub').textContent = '写一条，从最小的一件事开始';
    } else if (done === total) {
      $('plabel').textContent = '全部完成 🎉';
      $('psub').textContent = '共 ' + total + ' 件，今天收工';
    } else {
      $('plabel').textContent = '已完成 ' + done + ' / ' + total;
      // 放弃的不算「待完成」，否则会一直挂在那里催人
      $('psub').textContent = '待完成 ' + pend.length + ' 件' + (dropN ? ' · 放弃 ' + dropN + ' 件' : '');
    }

    // 小结 / 日记
    const nBox = $('noteBox'), nCnt = $('noteCount');
    $('noteTitle').textContent = isToday ? '今天的小结' : ((d.getMonth() + 1) + '月' + d.getDate() + '日 · 小结');
    const note = (db.notes && db.notes[day]) || '';
    if (document.activeElement !== nBox) nBox.value = note;
    nCnt.textContent = note ? note.length + ' 字' : '自动保存';
    renderCarry();
  }

  function toggleItem(it) {
    it.done = !it.done;
    it.doneAt = it.done ? new Date().toISOString() : null;
    save(); hideCal(); refresh(); buzz(12);
    logEvent('action', (it.done ? '完成：' : '取消完成：') + String(it.content).slice(0, 40));
  }

  // 当前正在就地编辑的输入框：键盘被收起时用它判断要不要把「新建的空条目」撤掉
  let activeEdit = null;

  function editItem(it, node, isNew) {
    // 已经在改这一条：别重建输入框，否则光标每次都被踢回末尾
    if (activeEdit && activeEdit.input && activeEdit.input.parentNode === node) return;
    const old = it.content;
    const input = document.createElement('input');
    input.value = old;
    input.className = 'itInput';
    input.setAttribute('enterkeyhint', 'done');
    node.replaceChildren(input);
    input.focus();
    input.setSelectionRange(old.length, old.length);
    let closed = false;
    const close = (keep) => {
      if (closed) return;
      closed = true;
      if (activeEdit && activeEdit.input === input) activeEdit = null;
      // 输入框被替换掉时 WebView 不一定补发 focusout，这里主动收尾，免得底栏一直藏着
      try { input.blur(); } catch (e) {}
      document.body.classList.remove('kb');
      const v = input.value.trim();
      if (keep && v) {
        it.content = v;
        save();
        draftDrop();
        node.textContent = it.content;
        if (v !== old) logEvent('action', (isNew ? '新增计划：' : '修改计划：') + v.slice(0, 40));
      } else if (isNew) {
        // 新建的空条目：没写字就直接撤掉，不留在列表里
        const i = db.items.findIndex((x) => x.id === it.id);
        if (i >= 0) db.items.splice(i, 1);
        save();
        draftDrop();
        renderToday();
      } else {
        node.textContent = it.content;
        draftDrop();
      }
    };
    activeEdit = { input: input, close: close, isNew: !!isNew };
    input.addEventListener('input', () => { draftSet({ kind: 'item', day: it.day, id: it.id, text: input.value }); });
    input.addEventListener('blur', () => close(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); close(true); }
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
    });
  }

  // ── 条目更多操作 / 专注计时 / 昨天顺延 ──
  let menuItem = null;
  function openItemMenu(it) {
    menuItem = it;
    $('itemTitle').textContent = it.content.slice(0, 20) || '这条计划';
    // 已经结掉的（完成/放弃）不再给「专注」和「放弃」：这两项对它没有意义
    const closed = !!it.done || !!it.skip;
    $('itemFocus').hidden = closed;
    $('itemSkip').hidden = closed;
    $('itemVeil').classList.add('show');
  }
  function closeItemMenu() { $('itemVeil').classList.remove('show'); }
  const dayShift = (d, n) => {
    const t = new Date(d + 'T00:00:00');
    t.setDate(t.getDate() + n);
    return ymd(t);
  };
  function moveItemTo(it, d) {
    if (!it || !d) return;
    if (it.day === d) { toast('已经是这一天了'); return; }
    const from = it.day;
    it.day = d;
    it.ord = nextOrd(d);
    save(); refresh();
    logEvent('action', '改日期：' + it.content.slice(0, 30) + ' ' + cnDate(from) + '→' + cnDate(d));
    toast('已改到 ' + cnDate(d));
  }
  function copyItemTo(it, d) {
    const cp = Object.assign({}, it, {
      id: db.nextId++, day: d, content: it.content, done: false,
      createdAt: new Date().toISOString(), doneAt: null, ord: nextOrd(d)
    });
    db.items.push(cp);
    save(); refresh();
    logEvent('action', '复制计划到 ' + cnDate(d) + '：' + it.content.slice(0, 30));
    toast('已复制一份到 ' + cnDate(d));
  }

  // 放弃：只是给当天这条记一个「没做成」，到此为止。
  // 不再自动复制到明天——第二天它会出现在「昨日 N 条未完成」的提示里，
  // 想接着做就点导入，不想做就让它过去。点完这一下，这条就没有后续动作了。
  function markSkipped(it) {
    if (!it || it.done || it.skip) return false;
    it.skip = true;
    it.skipAt = new Date().toISOString();
    return true;
  }

  function skipItem(it) {
    if (!it) return;
    if (it.done) { toast('这条已经完成了'); return; }
    if (it.skip) { toast('这条已经记过未完成'); return; }
    if (!markSkipped(it)) return;
    save(); refresh();
    logEvent('action', '记为未完成：' + it.content.slice(0, 30) + ' ' + cnDate(it.day));
    toast('已记为未完成 · 明天可在提示里导入');
  }
  // 专注计时：只在本机跑，结束震动 + 记一条；中途退出应用就以结束时刻为准
  let focusTimer = 0, focusEnd = 0, focusItem = null, focusMin = 25;
  function focusLeft() { return Math.max(0, Math.round((focusEnd - Date.now()) / 1000)); }
  function paintFocus() {
    const left = focusLeft();
    $('focusTime').textContent = pad(Math.floor(left / 60)) + ':' + pad(left % 60);
  }
  function startFocus(it, min) {
    focusItem = it || null;
    focusMin = min || 25;
    focusEnd = Date.now() + focusMin * 60 * 1000;
    $('focusBar').hidden = false;
    document.body.classList.add('focus');
    $('focusLab').textContent = focusItem ? '专注 · ' + focusItem.content.slice(0, 10) : '专注';
    paintFocus();
    clearInterval(focusTimer);
    focusTimer = setInterval(() => {
      paintFocus();
      if (focusLeft() <= 0) finishFocus(true);
    }, 1000);
    if (focusItem && !focusItem.done) $('focusLab').textContent = '专注中 · ' + focusItem.content.slice(0, 10);
    logEvent('action', '开始专注 ' + focusMin + ' 分钟' + (focusItem ? '：' + focusItem.content.slice(0, 30) : ''));
  }
  function finishFocus(done) {
    clearInterval(focusTimer);
    focusTimer = 0;
    $('focusBar').hidden = true;
    document.body.classList.remove('focus');
    if (!done) { toast('已结束专注'); return; }
    buzz(220);
    toast('专注 ' + focusMin + ' 分钟完成' + (focusItem ? ' · ' + focusItem.content.slice(0, 14) : ''));
    db.focus = (db.focus || []).slice(-199).concat([{
      day: todayStr(), at: new Date().toISOString(), mins: focusMin,
      itemId: focusItem ? focusItem.id : 0
    }]);
    save();
    logEvent('action', '专注完成 ' + focusMin + ' 分钟' + (focusItem ? '：' + focusItem.content.slice(0, 30) : ''));
  }
  /** 昨天没做完的条目：今天一进来就提示一次，可以一键顺延 */
  function carryItems() {
    const y = dayShift(todayStr(), -1);
    if (db.carrySkip === y) return [];
    // 记为未完成的也算「没做完」：第二天照样出现在提示里，能导入就导入
    return itemsOf(y).filter((i) => !i.done);
  }
  function renderCarry() {
    const bar = $('carryBar');
    if (!bar) return;
    const list = (day === todayStr()) ? carryItems() : [];
    if (!list.length) { bar.hidden = true; return; }
    $('carryTxt').textContent = '昨日有 ' + list.length + ' 条未完成';
    bar.hidden = false;
  }

  // ── 时间线：随手记，一分钟内的连续记录合成一条 ──
  const REC_WIN = 60000;   // 合并窗口：60 秒
  const hhmm = (iso) => {
    const d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const recsOf = (d) => (db.recs || [])
    .filter((r) => r.day === d)
    .sort((a, b) => new Date(a.at) - new Date(b.at) || (a.id - b.id));

  function renderLine() {
    const rs = recsOf(day);
    const d = dateOf(day);
    const isToday = day === todayStr();

    // 头部与「今天」页同一套：大日期 + 标签
    const d1 = $('lineD1');
    if (d1) d1.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    const db_ = $('lineDateBtn');
    if (db_) db_.classList.toggle('today', isToday);
    const tags = $('lineTags');
    if (tags) {
      tags.innerHTML = '';
      const wk = document.createElement('span');
      wk.className = 'tag wk';
      wk.textContent = WEEK[d.getDay()];
      tags.appendChild(wk);
      if (isToday) {
        const tp = document.createElement('span');
        tp.className = 'tag now';
        tp.textContent = '今天';
        tags.appendChild(tp);
      } else {
        // 和今天页一样：不在今天时给一颗能点的「回到今天」
        const go = document.createElement('span');
        go.className = 'tag go';
        go.textContent = '回到今天';
        go.addEventListener('click', (e) => {
          e.stopPropagation();      // 这颗在日期按钮里，别连带把日历打开
          day = todayStr();
          renderLine();
        });
        tags.appendChild(go);
      }
    }

    // 状态卡：几点开始记、记了几条
    const sum = $('lineSum'), sub = $('lineSub');
    if (sum) sum.textContent = rs.length ? '已记 ' + rs.length + ' 条' : '这天空着';
    if (sub) {
      sub.textContent = rs.length
        ? hhmm(rs[0].at) + ' – ' + hhmm(rs[rs.length - 1].at) + ' · 点一条可看详情'
        : '点右下角的 ＋，记下这一刻';
    }
    const ring = $('lineRing'), num = $('lineNum');
    if (num) num.textContent = String(rs.length);
    if (ring) {
      // 这里不是进度，是个「条数」徽章：画整圈，别用 12 格去切
      ring.style.strokeDasharray = '113.1';
      ring.style.strokeDashoffset = '0';
    }

    const list = $('lineList');
    if (!list) return;
    list.innerHTML = '';
    const empty = $('lineEmpty');
    if (empty) {
      empty.hidden = !!rs.length;
      const bub = empty.querySelector('.bubble');
      if (bub && !bub.__bound) {
        bub.__bound = true;
        bub.addEventListener('click', () => { openRec(null); buzz(8); });
      }
    }
    rs.forEach((r) => {
      const li = document.createElement('li');
      li.className = 'tl-row';
      li.dataset.id = String(r.id);

      const t = document.createElement('span');
      t.className = 'tl-t';
      t.textContent = hhmm(r.at);

      const dot = document.createElement('span');
      dot.className = 'tl-dot';

      const txt = document.createElement('span');
      txt.className = 'tl-txt';
      txt.textContent = r.text;
      if (r.det) {
        const dt = document.createElement('i');
        dt.textContent = r.det;
        txt.appendChild(dt);
      }

      const more = document.createElement('button');
      more.className = 'tl-more';
      more.textContent = '⋯';
      more.setAttribute('aria-label', '这条记录的操作');
      more.addEventListener('click', (e) => { e.stopPropagation(); recMenu(r); });

      // 点一下看详情（补写内容、复制、删除）；长按直接就地改文字
      li.addEventListener('click', () => { if (Date.now() < suppressTill) return; openDetail('rec', r); });
      onLongPress(li, () => openRec(r));

      li.append(t, dot, txt, more);
      list.appendChild(li);
    });
  }

  /** 记一条：和上一条差不到 60 秒就接在后面；force 就强制另起 */
  function addRec(text, force) {
    const body = String(text || '').trim().slice(0, 300);
    if (!body) return false;
    const now = Date.now();
    const rs = recsOf(day);
    const last = rs.length ? rs[rs.length - 1] : null;
    const lastMs = last ? new Date(last.upd || last.at).getTime() : 0;
    if (!force && last && now - lastMs <= REC_WIN) {
      last.text = (String(last.text) + ' · ' + body).slice(0, 500);
      last.upd = new Date(now).toISOString();
      logEvent('action', '记录追加到 ' + hhmm(last.at) + '：' + body.slice(0, 40));
    } else {
      db.recs.push({ id: db.recNextId++, day, at: new Date(now).toISOString(), upd: new Date(now).toISOString(), text: body });
      logEvent('action', '记录一条：' + body.slice(0, 40));
    }
    save();
    return true;
  }

  function delRec(r) {
    const idx = db.recs.findIndex((x) => x.id === r.id);
    if (idx < 0) return;
    const gone = db.recs[idx];
    db.recs.splice(idx, 1);
    save(); renderLine(); buzz(8);
    toast('已删除 · 点此撤销', () => {
      db.recs.splice(Math.min(idx, db.recs.length), 0, gone);
      save(); renderLine(); toast('已恢复');
    });
  }

  // 输入条：新建 / 改一条共用；长按「记」= 强制另起一条
  let recEditId = 0;
  function openRec(rec) {
    recEditId = rec ? rec.id : 0;
    const bar = $('recBar');
    bar.hidden = false;
    document.body.classList.add('rec');
    $('recTxt').value = rec ? rec.text : '';
    $('recTxt').placeholder = rec ? '改这一条，回车就存' : '记下这一刻，回车就存';
    $('recSend').textContent = rec ? '存' : '记';
    setTimeout(() => { try { $('recTxt').focus(); } catch (e) {} }, 80);
  }
  function closeRec() {
    recEditId = 0;
    document.body.classList.remove('rec');
    $('recBar').hidden = true;
    $('recTxt').value = '';
    try { $('recTxt').blur(); } catch (e) {}
  }
  function submitRec(force) {
    const v = $('recTxt').value;
    if (!String(v || '').trim()) { toast('先写点什么'); return; }
    if (recEditId) {
      const r = db.recs.find((x) => x.id === recEditId);
      if (r) { r.text = String(v).trim().slice(0, 300); r.upd = new Date().toISOString(); save(); }
      closeRec(); renderLine(); refreshTodayIfShown(); toast('改好了');
      return;
    }
    const ok = addRec(v, force);
    closeRec(); renderLine();
    if (ok) { toast(force ? '另起了一条' : '记下了'); buzz(8); }
  }

  // 底栏顺序：设置里能上下移动，按 order 排
  function applyTabOrder() {
    const order = set().tabs || TAB_KEYS;
    document.querySelectorAll('.tab').forEach((b) => {
      const i = order.indexOf(b.dataset.view);
      b.style.order = i >= 0 ? String(i) : '99';
    });
  }
  function renderOrd() {
    const box = $('ordList');
    if (!box) return;
    const order = (set().tabs || TAB_KEYS.slice()).slice();
    box.innerHTML = '';
    order.forEach((k, i) => {
      const row = document.createElement('div');
      row.className = 'ordrow';
      const nm = document.createElement('span');
      nm.className = 'ordn';
      nm.textContent = (i + 1) + '. ' + (TAB_NAME[k] || k);
      const up = document.createElement('button');
      up.className = 'ordb'; up.textContent = '↑'; up.disabled = i === 0;
      up.addEventListener('click', () => moveTab(i, -1));
      const dn = document.createElement('button');
      dn.className = 'ordb'; dn.textContent = '↓'; dn.disabled = i === order.length - 1;
      dn.addEventListener('click', () => moveTab(i, 1));
      row.append(nm, up, dn);
      box.appendChild(row);
    });
  }
  function moveTab(i, d) {
    const order = (set().tabs || TAB_KEYS.slice()).slice();
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
    db.settings = Object.assign({}, set(), { tabs: order });
    save(); applyTabOrder(); renderOrd(); buzz(8);
  }

  function removeItem(it) {
    const idx = db.items.findIndex((x) => x.id === it.id);
    if (idx < 0) return;
    const gone = db.items[idx];
    db.trash = db.trash || [];
    db.trash.unshift(Object.assign({}, gone, { deletedAt: new Date().toISOString() }));
    if (db.trash.length > 50) db.trash.length = 50;
    undoState = { item: db.items[idx], idx };
    db.items.splice(idx, 1);
    save(); refresh(); buzz(8);
    logEvent('action', '删除计划：' + String(gone.content).slice(0, 40));
    toast('已删除 · 进回收站了，也能点此撤销', () => {
      if (!undoState) return;
      db.trash = (db.trash || []).filter((x) => x.id !== undoState.item.id);
      db.items.splice(Math.min(undoState.idx, db.items.length), 0, undoState.item);
      undoState = null;
      save(); refresh(); toast('已恢复');
    });
  }

  let trashOpen = false;

  function renderTrash() {
    const list = db.trash || [];
    const note = $('setTrashNote');
    if (note) note.textContent = list.length ? list.length + ' 条' : '空的';
    const box = $('trashList');
    if (!box) return;
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<div class="tempty">回收站为空</div>';
      return;
    }
    list.forEach((it) => {
      const r = document.createElement('div');
      r.className = 'trow';
      const tt = document.createElement('span'); tt.className = 'tt'; tt.textContent = it.content;
      const tm = document.createElement('span'); tm.className = 'tm'; tm.textContent = cnDate(it.day);
      const tr = document.createElement('button'); tr.className = 'tr'; tr.textContent = '恢复';
      tr.addEventListener('click', (e) => { e.stopPropagation(); restoreTrash(it); renderTrash(); });
      const tx = document.createElement('button'); tx.className = 'tx'; tx.textContent = '×';
      tx.setAttribute('aria-label', '彻底删除');
      tx.addEventListener('click', (e) => { e.stopPropagation(); purgeTrash(it); renderTrash(); });
      r.append(tt, tm, tr, tx);
      box.appendChild(r);
    });
  }

  function restoreTrash(it) {
    db.trash = (db.trash || []).filter((x) => x.id !== it.id);
    if (!db.items.some((x) => x.id === it.id)) {
      const clean = Object.assign({}, it);
      delete clean.deletedAt;
      db.items.push(clean);
    }
    save(); logEvent('action', '从回收站恢复：' + String(it.content).slice(0, 40));
    toast('已恢复到 ' + cnDate(it.day));
    renderHistory(); refreshTodayIfShown();
  }

  function purgeTrash(it) {
    db.trash = (db.trash || []).filter((x) => x.id !== it.id);
    save(); logEvent('action', '彻底删除：' + String(it.content).slice(0, 40));
    toast('已彻底删除');
    renderHistory();
  }

  function refreshTodayIfShown() { if (view === 'today') renderToday(); }

  // ── 历史 ──
  function dayList() {
    const map = new Map();
    db.items.forEach((i) => {
      const s = map.get(i.day) || { day: i.day, total: 0, done: 0 };
      s.total++; if (i.done) s.done++;
      map.set(i.day, s);
    });
    return [...map.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  }

  function renderHistory() {
    const q = ($('q').value || '').trim().toLowerCase();
    const all = dayList();
    let days = all;
    if (q) {
      days = all
        .map((d) => Object.assign({}, d, { hits: itemsOf(d.day).filter((i) => i.content.toLowerCase().includes(q)) }))
        .filter((d) => d.hits.length);
    }
    $('histSum').textContent = q
      ? (days.length ? '命中 ' + days.length + ' 天' : '没找到相关的记录')
      : (all.length ? all.length + ' 天记录 · 共 ' + db.items.length + ' 条' : '暂无记录');

    const box = $('histList');
    box.innerHTML = '';
    if (!days.length) {
      box.innerHTML = q
        ? '<div class="empty"><div class="bubble"><span>?</span></div><p>没有匹配的记录</p><small>换个关键词试试</small></div>'
        : '<div class="empty"><div class="bubble"><span>＋</span></div><p>暂无记录</p><small>点击 ＋ 添加</small></div>';
      return;
    }

    let lastMonth = '';
    days.forEach((ds) => {
      const d = new Date(ds.day + 'T00:00:00');
      const mk = d.getFullYear() + '-' + (d.getMonth() + 1);
      if (mk !== lastMonth) {
        lastMonth = mk;
        const m = document.createElement('div');
        m.className = 'mhead';
        m.textContent = d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月';
        box.appendChild(m);
      }

      const isOpen = q ? true : openDays.has(ds.day);
      const cardEl = document.createElement('div');
      cardEl.className = 'hcard';

      const row = document.createElement('button');
      row.className = 'hrow';
      const dateEl = document.createElement('span'); dateEl.className = 'hdate';
      dateEl.textContent = pad(d.getMonth() + 1) + '/' + pad(d.getDate());
      const wkEl = document.createElement('span'); wkEl.className = 'hwk';
      wkEl.textContent = WEEK[d.getDay()].replace('周', '');
      const barEl = document.createElement('span'); barEl.className = 'hbar';
      const fillEl = document.createElement('i');
      fillEl.style.width = Math.round(ds.done / ds.total * 100) + '%';
      barEl.appendChild(fillEl);
      const numEl = document.createElement('span'); numEl.className = 'hnum';
      numEl.textContent = ds.done + '/' + ds.total;
      const chev = document.createElement('span'); chev.className = 'chev';
      chev.textContent = isOpen ? '⌄' : '›';
      row.append(dateEl, wkEl, barEl, numEl, chev);
      row.addEventListener('click', () => {
        if (q) return;
        if (openDays.has(ds.day)) openDays.delete(ds.day); else openDays.add(ds.day);
        renderHistory();
      });

      const body = document.createElement('div');
      body.className = 'hbody';
      if (isOpen) {
        const ul = document.createElement('ul');
        (q ? ds.hits : itemsOf(ds.day)).forEach((it) => {
          const li = document.createElement('li');
          if (it.done) li.classList.add('on');
          const dot = document.createElement('span'); dot.className = 'dotc';
          const span = document.createElement('span'); span.textContent = it.content;
          li.append(dot, span);
          li.addEventListener('click', () => toggleItem(it));
          ul.appendChild(li);
        });
        body.appendChild(ul);

        const nt = db.notes && db.notes[ds.day];
        if (nt) {
          const n = document.createElement('div');
          n.className = 'hnote';
          n.textContent = nt;
          body.appendChild(n);
        }
      }

      cardEl.append(row, body);
      box.appendChild(cardEl);
    });
  }

  // ── 统计 ──
  const HM_KEY = 'planbook.hmRange';
  const HM_MAX_DAYS = 366;
  const HM_PRESETS = [
    { k: 'week', label: '一周', days: 7 },
    { k: 'month', label: '一月', days: 30 },
    { k: 'year', label: '一年', days: 365 }
  ];

  const dateOf = (s) => new Date(s + 'T00:00:00');
  const diffDays = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
  const cnDate = (s) => Number(s.slice(5, 7)) + '月' + Number(s.slice(8, 10)) + '日';
  /** 手输的日期归一到 YYYY-MM-DD；认 2026-12-15 / 2026/12/15 / 2026.12.15 / 20261215，非法返回空 */
  function parseDay(str) {
    let s = String(str || '').trim()
      .replace(/[年/.]/g, '-').replace(/月/g, '-').replace(/日/g, '-')
      .replace(/-+$/, '').replace(/^-+/, '');
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return '';
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return y + '-' + pad(mo) + '-' + pad(d);
  }

  function presetRange(k) {
    const p = HM_PRESETS.filter((x) => x.k === k)[0] || HM_PRESETS[1];
    const en = todayStr();
    return { mode: p.k, start: shift(en, -(p.days - 1)), end: en };
  }

  function loadRange() {
    try {
      const raw = JSON.parse(localStorage.getItem(HM_KEY) || 'null');
      if (raw && typeof raw.start === 'string' && typeof raw.end === 'string'
        && /^\d{4}-\d{2}-\d{2}$/.test(raw.start) && /^\d{4}-\d{2}-\d{2}$/.test(raw.end)
        && raw.start <= raw.end && diffDays(raw.start, raw.end) < HM_MAX_DAYS) {
        const mode = HM_PRESETS.some((p) => p.k === raw.mode) ? raw.mode : 'custom';
        return { mode, start: raw.start, end: raw.end };
      }
    } catch (e) {}
    return null;
  }

  let hmRange = loadRange() || presetRange('month');

  function saveRange() {
    try { localStorage.setItem(HM_KEY, JSON.stringify(hmRange)); } catch (e) {}
  }

  function renderHmRange() {
    const box = $('hmRange');
    box.innerHTML = '';
    HM_PRESETS.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hm-seg' + (hmRange.mode === p.k ? ' on' : '');
      b.textContent = p.label;
      b.setAttribute('aria-pressed', hmRange.mode === p.k ? 'true' : 'false');
      b.addEventListener('click', () => {
        hmRange = presetRange(p.k);
        saveRange(); buzz(6); renderStats();
      });
      box.appendChild(b);
    });
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'hm-seg' + (hmRange.mode === 'custom' ? ' on' : '');
    c.textContent = '自定义';
    c.setAttribute('aria-pressed', hmRange.mode === 'custom' ? 'true' : 'false');
    c.addEventListener('click', openRangeSheet);
    box.appendChild(c);
  }

  function openRangeSheet() {
    const st = $('rngStart'), en = $('rngEnd'), t = todayStr();
    // 结束日期默认就是「使用者的今天」
    en.value = t;
    const keepStart = hmRange && hmRange.mode === 'custom' && hmRange.end === t && hmRange.start <= t;
    st.value = keepStart ? hmRange.start : shift(t, -29);
    syncRngStart(); syncRngEnd();
    $('rngApply').onclick = applyRange;
    $('rngClose').onclick = () => $('rngVeil').classList.remove('show');
    $('rngVeil').classList.add('show');
  }

  function applyRange() {
    const st = $('rngStart').value, en = $('rngEnd').value;
    if (!st || !en) { toast('两个日期都要选'); return; }
    if (st > en) { toast('开始时间不能晚于结束时间'); return; }
    if (diffDays(st, en) >= HM_MAX_DAYS) { toast('范围最长一年'); return; }
    hmRange = { mode: 'custom', start: st, end: en };
    saveRange();
    $('rngVeil').classList.remove('show');
    buzz(6);
    renderStats();
  }

  function streaks(daySet, today) {
    let cur = 0, s = today;
    if (!daySet.has(s)) s = shift(s, -1);
    while (daySet.has(s)) { cur++; s = shift(s, -1); }
    let best = 0, run = 0, prev = '';
    [...daySet].sort().forEach((d) => {
      run = (prev && shift(prev, 1) === d) ? run + 1 : 1;
      if (run > best) best = run;
      prev = d;
    });
    return { cur, best };
  }

  // 近 7 天小柱条：一根柱子 = 当天完成比例；柱顶不写数字，只在顶上给一个总完成率
  function renderWeekStrip(map) {
    const box = $('wStrip');
    if (!box) return;
    box.innerHTML = '';
    const t = todayStr();
    const wks = ['日', '一', '二', '三', '四', '五', '六'];
    let allDone = 0, allTotal = 0;
    for (let i = -6; i <= 0; i++) {
      const ds = shift(t, i);
      const rec = map.get(ds);
      const total = rec ? rec.total : 0;
      const done = rec ? (rec.done || 0) : 0;
      allDone += done; allTotal += total;

      const col = document.createElement('div');
      col.className = 'wcol' + (i === 0 ? ' now' : '') + (total ? '' : ' void');
      const bar = document.createElement('div');
      bar.className = 'wbar';
      const fill = document.createElement('i');
      fill.className = 'wfill';
      fill.style.height = (total && done) ? Math.max(12, Math.round(done / total * 100)) + '%' : '0';
      bar.appendChild(fill);
      const lab = document.createElement('span');
      lab.className = 'wd';
      lab.textContent = i === 0 ? '今' : wks[dateOf(ds).getDay()];
      col.appendChild(bar); col.appendChild(lab);
      col.title = ds + ' · ' + (total ? '完成 ' + done + '/' + total : '没有记录');
      box.appendChild(col);
    }
    const sum = $('wSum');
    if (sum) sum.textContent = allTotal ? Math.round(allDone / allTotal * 100) + '%' : '—';
  }

  function renderStats() {
    let days = dayList();
    let its = db.items;
    const win = set().statsWin;
    if (win !== 'all') {
      const cut = shift(todayStr(), -(Number(win) - 1));
      days = days.filter((d) => d.day >= cut);
      its = its.filter((i) => i.day >= cut);
    }
    const map = new Map(days.map((d) => [d.day, d]));
    const total = its.length;
    const done = its.filter((i) => i.done).length;
    const rate = total ? Math.round(done / total * 100) : 0;

    $('bigRate').innerHTML = rate + '<span class="pct">%</span>';
    $('bigSub').textContent = total
      ? '完成率 · ' + total + ' 条计划里完成 ' + done + ' 条' + (win === 'all' ? '' : ' · 最近 ' + win + ' 天')
      : '完成率 · 暂无记录';
    $('mDays').textContent = days.length;
    $('mItems').textContent = total;
    $('mStreak').textContent = streaks(new Set(days.map((d) => d.day)), todayStr()).cur;
    $('mBest').textContent = streaks(new Set(days.map((d) => d.day)), todayStr()).best;
    renderWeekStrip(map);
    // 热力图：以周日为一列，范围由顶部按钮（一周／一月／一年／自定义）决定
    const grid = $('hmGrid'), months = $('hmMonths');
    grid.innerHTML = ''; months.innerHTML = '';
    renderHmRange();

    const t = todayStr();
    const st = hmRange.start, en = hmRange.end;
    const colStart = dateOf(st); colStart.setDate(colStart.getDate() - colStart.getDay());
    const colEnd = dateOf(en); colEnd.setDate(colEnd.getDate() - colEnd.getDay());
    const cols = Math.floor(diffDays(ymd(colStart), ymd(colEnd)) / 7) + 1;
    months.style.gridTemplateColumns = 'repeat(' + cols + ',14px)';

    let lastMonth = -1;
    for (let c = 0; c < cols; c++) {
      const cs = new Date(colStart); cs.setDate(colStart.getDate() + c * 7);
      const mid = new Date(cs); mid.setDate(cs.getDate() + 3);
      const ref = (ymd(mid) > en || ymd(mid) < st) ? cs : mid;
      const mi = ref.getMonth() + 1;
      const lab = document.createElement('span');
      if (mi !== lastMonth) { lab.textContent = mi + '月'; lastMonth = mi; }
      months.appendChild(lab);

      for (let r = 0; r < 7; r++) {
        const d = new Date(cs); d.setDate(cs.getDate() + r);
        const ds = ymd(d);
        const b = document.createElement('button');
        b.className = 'hm-cell';
        b.style.animationDelay = (c * 13) + 'ms';
        if (ds < st || ds > en || ds > t) {
          b.style.visibility = 'hidden';
        } else {
          const rec = map.get(ds);
          const n = rec ? rec.total : 0;
          const lv = n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n === 3 ? 3 : 4;
          if (lv) b.classList.add('l' + lv);
          if (ds === t) b.classList.add('now');
          b.title = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + (n ? n + ' 条' : '没记录');
          b.setAttribute('aria-label', b.title);
          if (n) b.addEventListener('click', () => { day = ds; setView('today'); });
        }
        grid.appendChild(b);
      }
    }
    const spanTxt = st === en ? cnDate(st) : cnDate(st) + ' – ' + cnDate(en);
    $('hmTip').textContent = spanTxt + ' · ' + (days.length
      ? '点格子可跳回那天'
      : '暂无记录，记录后显示');
    renderHmSide(its, st, en);
  }

  // 热力图右侧（平板才有）：这段时间的具体数字，别让右边空一大片
  function renderHmSide(its, st, en) {
    const box = $('hmSide');
    if (!box) return;
    box.innerHTML = '';
    const total = its.length;
    const done = its.filter((i) => i.done).length;
    const byDay = new Map();
    its.forEach((i) => byDay.set(i.day, (byDay.get(i.day) || 0) + 1));
    let busyDay = '', busyN = 0;
    byDay.forEach((n, d) => { if (n > busyN) { busyN = n; busyDay = d; } });
    const span = Math.min(365, diffDays(st, en) + 1);
    const rows = [
      ['完成率', total ? Math.round(done / total * 100) + '%' : '—'],
      ['有记录的日子', byDay.size + ' / ' + span + ' 天'],
      ['最忙一天', busyDay ? cnDate(busyDay) + ' · ' + busyN + ' 条' : '—'],
      ['平均每天', total ? (total / span).toFixed(1) + ' 条' : '—']
    ];
    box.innerHTML = '<div class="hmside-h">这段时间</div>' + rows
      .map(([k, v]) => '<div class="hmside-row"><span>' + k + '</span><b>' + v + '</b></div>')
      .join('');
  }

  // ── 日历 ──
  function renderCalendar() {
    $('calTitle').textContent = calY + ' 年 ' + calM + ' 月';
    const grid = $('calGrid');
    grid.innerHTML = '';
    const lead = new Date(calY, calM - 1, 1).getDay();
    const total = new Date(calY, calM, 0).getDate();
    const t = todayStr();
    for (let i = 0; i < lead; i++) {
      const c = document.createElement('div'); c.className = 'cell';
      const b = document.createElement('button'); b.className = 'blank';
      c.appendChild(b); grid.appendChild(c);
    }
    for (let n = 1; n <= total; n++) {
      const ds = calY + '-' + pad(calM) + '-' + pad(n);
      const its = itemsOf(ds);
      const c = document.createElement('div'); c.className = 'cell';
      const b = document.createElement('button');
      b.textContent = n;
      if (ds === t) b.classList.add('today');
      if (ds === day) b.classList.add('sel');
      if (its.length) {
        b.classList.add('has');
        const dot = document.createElement('span'); dot.className = 'dot';
        b.appendChild(dot);
        if (its.every((i) => i.done)) b.classList.add('full');
      }
      b.addEventListener('click', () => {
        day = ds;
        hideCal();
        if (calFromLine) { calFromLine = false; setView('line'); renderLine(); }
        else setView('today');
      });
      c.appendChild(b); grid.appendChild(c);
    }
  }
  let calFromLine = false;
  function showCal(fromLine) {
    calFromLine = fromLine === true;
    calY = Number(day.slice(0, 4)); calM = Number(day.slice(5, 7)); renderCalendar(); $('veil').classList.add('show');
  }
  function hideCal() { $('veil').classList.remove('show'); }

  // ── 日期选择：WebView 里原生 input[type=date] 弹不出选择器，统一用自绘日历 ──
  let pickY = 0, pickM = 0, pickCur = '', pickCb = null, pickAllowClear = false;

  function renderPick() {
    $('pickTitle').textContent = pickY + ' 年 ' + pickM + ' 月';
    const grid = $('pickGrid');
    grid.innerHTML = '';
    const lead = new Date(pickY, pickM - 1, 1).getDay();
    const total = new Date(pickY, pickM, 0).getDate();
    const t = todayStr();
    for (let i = 0; i < lead; i++) {
      const c = document.createElement('div'); c.className = 'cell';
      const b = document.createElement('button'); b.className = 'blank';
      c.appendChild(b); grid.appendChild(c);
    }
    for (let n = 1; n <= total; n++) {
      const ds = pickY + '-' + pad(pickM) + '-' + pad(n);
      const c = document.createElement('div'); c.className = 'cell';
      const b = document.createElement('button');
      b.textContent = n;
      if (ds === t) b.classList.add('today');
      if (ds === pickCur) b.classList.add('sel');
      b.addEventListener('click', () => {
        const cb = pickCb; pickCb = null;
        closePick();
        if (cb) cb(ds);
      });
      c.appendChild(b); grid.appendChild(c);
    }
  }
  function openPick(cur, opts) {
    opts = opts || {};
    pickCb = opts.onPick || null;
    pickAllowClear = !!opts.allowClear;
    pickCur = /^\d{4}-\d{2}-\d{2}$/.test(cur || '') ? cur : '';
    const base = pickCur || todayStr();
    pickY = Number(base.slice(0, 4));
    pickM = Number(base.slice(5, 7));
    $('pickClear').style.display = pickAllowClear ? 'block' : 'none';
    renderPick();
    $('pickVeil').classList.add('show');
  }
  function closePick() { $('pickVeil').classList.remove('show'); }

  /** 把「按钮 + 隐藏输入」这一对绑成日期字段 */
  function bindDate(btnId, txtId, inputId, opts) {
    const sync = () => {
      const v = $(inputId).value;
      $(txtId).textContent = /^\d{4}-\d{2}-\d{2}$/.test(v)
        ? cnDate(v) + ' · ' + WEEK[dateOf(v).getDay()]
        : '未设置';
    };
    $(btnId).addEventListener('click', () => {
      openPick($(inputId).value, {
        allowClear: !!(opts && opts.allowClear),
        onPick: (v) => { $(inputId).value = v; sync(); }
      });
    });
    sync();
    return sync;
  }

  // ── 备份 ──
  function exportFile() {
    const json = JSON.stringify(db, null, 2);
    const zipName = 'planbook-' + todayStr() + '.zip';
    const jsonName = 'planbook-' + todayStr() + '.json';
    // App 里：交给原生写进「下载」目录（WebView 不支持 blob 下载）。
    // 默认打成 zip：条数多了（全是重复字段名）能省一半以上体积
    if (window.PlanApp && window.PlanApp.saveBackupZip) {
      let path = '';
      try { path = window.PlanApp.saveBackupZip(zipName, 'planbook.json', json); } catch (e) { path = ''; }
      if (path) {
        logEvent('io', '导出备份 zip 到 ' + path);
        toast('已导出压缩包，在「下载」里');
        return;
      }
    }
    if (window.PlanApp && window.PlanApp.saveBackup) {
      let path = '';
      try { path = window.PlanApp.saveBackup(jsonName, json); } catch (e) { path = ''; }
      logEvent(path ? 'io' : 'error', path ? '导出备份到 ' + path : '导出备份失败');
      toast(path ? '已保存到 ' + path : '保存失败');
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = jsonName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('已导出 ' + db.items.length + ' 条');
  }

  // 合并一份备份（json 与 zip 最后都走到这里）
  function mergeBackup(incoming) {
    const list = Array.isArray(incoming) ? incoming : (incoming.items || []);
    if (!Array.isArray(list)) throw new Error('bad');
    let added = 0;
    list.forEach((i) => {
      if (!i || !i.day || !i.content) return;
      if (db.items.some((x) => x.day === i.day && x.content === i.content)) return;
      db.items.push({
        id: db.nextId++, day: i.day, content: String(i.content).slice(0, 500),
        done: !!i.done, createdAt: i.createdAt || new Date().toISOString(), doneAt: i.doneAt || null,
        ord: nextOrd(i.day)
      });
      added++;
    });
    const rcs = (incoming && Array.isArray(incoming.recs)) ? incoming.recs : [];
    rcs.forEach((r) => {
      if (!r || !r.day || !r.text || !r.at) return;
      const at = String(r.at);
      if (db.recs.some((x) => x.day === r.day && String(x.at) === at && x.text === String(r.text).slice(0, 500))) return;
      db.recs.push({ id: db.recNextId++, day: String(r.day), at: at, upd: r.upd || at, text: String(r.text).slice(0, 500) });
      added++;
    });
    const cds = (incoming && Array.isArray(incoming.countdowns)) ? incoming.countdowns : [];
    cds.forEach((c) => {
      if (!c || !c.title) return;
      const due = (typeof c.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.due)) ? c.due : null;
      if (db.countdowns.some((x) => x.title === c.title && x.due === due)) return;
      db.countdowns.push({
        id: db.cdNextId++, title: String(c.title).slice(0, 120), due: due,
        remind: c.remind !== false, done: !!c.done, createdAt: c.createdAt || new Date().toISOString()
      });
      added++;
    });
    save(); refresh(); syncReminders();
    logEvent('io', '导入完成：新增 ' + added + ' 条');
    toast(added ? '合并了 ' + added + ' 条' : '没有新的内容');
  }

  function importFile(file) {
    if (/\.zip$/i.test(file.name || '')) {
      if (!(window.PlanApp && window.PlanApp.unzipText)) { toast('当前版本不支持导入压缩包'); return; }
      const fz = new FileReader();
      fz.onload = () => {
        const s = String(fz.result || '');
        const b64 = s.slice(s.indexOf(',') + 1);
        let txt = '';
        try { txt = window.PlanApp.unzipText(b64) || ''; } catch (e) { txt = ''; }
        if (!txt) { logEvent('error', '导入 zip 失败：解压不出内容'); toast('压缩包解不开'); return; }
        try { mergeBackup(JSON.parse(txt)); }
        catch (e) { logEvent('error', '导入失败：' + (e && e.message ? e.message : '解析异常')); toast('文件解析失败'); }
      };
      fz.readAsDataURL(file);
      return;
    }
    const fr = new FileReader();
    fr.onload = () => {
      try { mergeBackup(JSON.parse(fr.result)); }
      catch (e) { logEvent('error', '导入失败：' + (e && e.message ? e.message : '解析异常')); toast('文件解析失败'); }
    };
    fr.readAsText(file);
  }

  // ── 倒计时 ──
  let cdEdit = null;

  function cdDays(c) { return c.due ? diffDays(todayStr(), c.due) : null; }
  function cdRank(c) {
    if (c.done) return 3;
    if (!c.due) return 2;
    return cdDays(c) < 0 ? 1 : 0;   // 未到期 → 已过期 → 未设日期 → 已完成
  }
  function cdSort(a, b) {
    const ra = cdRank(a), rb = cdRank(b);
    if (ra !== rb) return ra - rb;
    if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
    return a.id - b.id;
  }
  // 副行只写「哪一天」；还剩几天由右侧数字列负责，两处都写等于说两遍
  function cdMeta(c) {
    if (!c.due) return '';
    const d = dateOf(c.due);
    const s = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WEEK[d.getDay()];
    return s;
  }
  const BELL = '<svg viewBox="0 0 24 24"><path d="M6.2 9.4a5.8 5.8 0 1111.6 0v3.4l1.5 2.5a.75.75 0 01-.64 1.13H5.34a.75.75 0 01-.64-1.13l1.5-2.5z"/><path d="M9.7 18.4a2.5 2.5 0 004.6 0"/></svg>';

  function syncReminders() {
    if (!window.PlanApp || !window.PlanApp.setReminders) return;
    const list = (db.countdowns || [])
      .filter((c) => !c.done && c.remind !== false && c.due)
      .slice(0, 64)
      .map((c) => ({ id: c.id, due: c.due, title: c.title }));
    try { window.PlanApp.setReminders(JSON.stringify(list)); } catch (e) {}
  }

  function renderCount() {
    const all = (db.countdowns || []).slice().sort(cdSort);
    const live = all.filter((c) => !c.done);
    const soon = live.filter((c) => c.due && cdDays(c) >= 0);
    $('cSum').textContent = !all.length
      ? '暂无节点'
      : (live.length
        ? live.length + ' 个待处理' + (soon.length ? ' · 最近 ' + cnDate(soon[0].due) + '（' + (cdDays(soon[0]) === 0 ? '今天' : '还剩 ' + cdDays(soon[0]) + ' 天') + '）' : '')
        : '已全部完成');

    const box = $('cList');
    box.innerHTML = '';
    if (!all.length) {
      box.innerHTML = '<li class="empty"><div class="bubble"><span>＋</span></div><p>暂无倒计时</p><small>点击 ＋ 添加</small></li>';
      const bub = box.querySelector('.bubble');
      if (bub) bub.addEventListener('click', () => openDetail('count', null, { isNew: true }));
      return;
    }

    const doneCount = all.filter((c) => c.done).length;
    let grpDone = false;
    all.forEach((c) => {
      if (c.done && !grpDone) {
        grpDone = true;
        const g = document.createElement('li');
        g.className = 'grp';
        g.innerHTML = '已完成 ' + doneCount + '<s></s>';
        box.appendChild(g);
      }
      const n = cdDays(c);
      const li = document.createElement('li');
      li.dataset.id = String(c.id);
      li.className = 'citem'
        + (c.done ? ' done' : '')
        + (!c.done && c.due && n < 0 ? ' past' : '');

      const num = document.createElement('div');
      num.className = 'cnum' + (!c.done && c.due && n === 0 ? ' today' : '');
      const nb = document.createElement('b');
      const ns = document.createElement('span');
      if (c.done) { nb.textContent = '已完成'; ns.textContent = ''; }
      else if (!c.due) { nb.textContent = '—'; ns.textContent = '待定日期'; }
      else if (n === 0) { nb.textContent = '今天'; ns.textContent = '到期'; }
      else if (n > 0) { nb.textContent = n; ns.textContent = '天'; }
      else { nb.textContent = -n; ns.textContent = '天前'; }
      num.append(nb, ns);

      const body = document.createElement('div');
      body.className = 'cbody';
      const tt = document.createElement('b');
      tt.className = 'ctt';
      tt.tabIndex = 0;
      tt.addEventListener('click', (e) => { e.stopPropagation(); if (activeEdit) return; editCd(c, tt); });
      tt.textContent = c.title;
      const mt = document.createElement('span');
      mt.className = 'cmeta';
      mt.textContent = cdMeta(c);
      body.append(tt, mt);

      const bell = document.createElement('button');
      bell.className = 'cbell';
      bell.setAttribute('aria-label', '到期提醒');
      bell.setAttribute('aria-checked', (!c.done && c.remind !== false && c.due) ? 'true' : 'false');
      bell.innerHTML = BELL;
      bell.addEventListener('click', (e) => { e.stopPropagation(); toggleCdBell(c); });

      li.append(num, body, bell);
      li.addEventListener('click', () => {
        if (activeEdit) { try { activeEdit.close(true); } catch (e) {} }
        openDetail('count', c);
      });
      box.appendChild(li);
    });

    if (all.length) {
      const ghost = document.createElement('button');
      ghost.className = 'ghost';
      ghost.type = 'button';
      ghost.innerHTML = '<span style="font-size:15px">＋</span> 再加一件';
      ghost.addEventListener('click', () => openDetail('count', null, { isNew: true }));
      box.appendChild(ghost);
    }
  }

  function editCd(c, node, isNew) {
    if (c.done) { toast('这条已完成，先取消完成再改'); return; }
    if (activeEdit && activeEdit.input && activeEdit.input.parentNode === node) return;
    const old = c.title;
    const input = document.createElement('input');
    input.value = old;
    input.className = 'itInput cdInput';
    input.setAttribute('enterkeyhint', 'done');
    input.placeholder = '要倒数的什么事？';
    input.maxLength = 120;
    node.replaceChildren(input);
    input.focus();
    input.setSelectionRange(old.length, old.length);
    let closed = false;
    const close = (keep) => {
      if (closed) return;
      closed = true;
      if (activeEdit && activeEdit.input === input) activeEdit = null;
      try { input.blur(); } catch (e) {}
      document.body.classList.remove('kb');
      const v = input.value.trim();
      if (keep && v) {
        c.title = v.slice(0, 120);
        save();
        buzz(8);
        logEvent('action', (isNew ? '添加倒计时：' : '修改倒计时：') + v.slice(0, 40));
        renderCount();
        if (isNew) toast('已添加 · 点这条可以补截止日期');
      } else if (isNew) {
        db.countdowns = (db.countdowns || []).filter((x) => x.id !== c.id);
        save(); renderCount();
      } else {
        node.textContent = c.title;
      }
    };
    activeEdit = { input: input, close: close, isNew: !!isNew };
    input.addEventListener('blur', () => close(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); close(true); }
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
    });
  }

  function toggleCdBell(c) {
    if (c.done) { toast('这条已完成'); return; }
    if (!c.due) { toast('先给它设个截止日期'); return; }
    c.remind = c.remind === false;
    save(); renderCount(); syncReminders(); buzz(6);
    logEvent('action', (c.remind ? '开启' : '关闭') + '提醒：' + c.title.slice(0, 30));
    if (c.remind) {
      if (window.PlanApp && window.PlanApp.askNotify && !window.PlanApp.canNotify()) {
        window.PlanApp.askNotify();
        toast('已开启提醒 · 请允许通知权限');
      } else toast('已开启提醒，到那天会弹通知');
    } else toast('已关闭提醒');
  }

  function openDue(c) {
    cdEdit = c || null;
    $('dueTitle').value = c ? c.title : '';
    $('dueDate').value = (c && c.due) ? c.due : '';
    syncDue();
    $('dueRemind').setAttribute('aria-checked', (!c || c.remind !== false) ? 'true' : 'false');
    $('dueDone').setAttribute('aria-checked', (c && c.done) ? 'true' : 'false');
    $('dueDel').style.display = c ? 'block' : 'none';
    $('dueVeil').classList.add('show');
  }
  function closeDue() { $('dueVeil').classList.remove('show'); }

  function saveDue() {
    if (!cdEdit) return;
    const t = $('dueTitle').value.trim();
    if (!t) { toast('事项不能为空'); return; }
    cdEdit.title = t.slice(0, 120);
    cdEdit.due = $('dueDate').value || null;
    cdEdit.remind = $('dueRemind').getAttribute('aria-checked') === 'true';
    cdEdit.done = $('dueDone').getAttribute('aria-checked') === 'true';
    save(); closeDue(); renderCount(); syncReminders(); buzz(8);
    logEvent('action', '倒计时保存：' + cdEdit.title.slice(0, 30) + (cdEdit.due ? ' · ' + cdEdit.due : ' · 无截止日期') + (cdEdit.remind ? ' · 提醒开' : ' · 提醒关'));
    if (cdEdit.remind && cdEdit.due) {
      if (window.PlanApp && window.PlanApp.askNotify && !window.PlanApp.canNotify()) window.PlanApp.askNotify();
      toast('已保存 · 到那天会提醒你');
    } else toast('已保存');
  }

  function delDue() {
    if (!cdEdit) return;
    const gone = cdEdit.title;
    db.countdowns = (db.countdowns || []).filter((x) => x.id !== cdEdit.id);
    cdEdit = null;
    save(); closeDue(); renderCount(); syncReminders(); buzz(8);
    logEvent('action', '删除倒计时：' + gone.slice(0, 40));
    toast('已删除');
  }

  // ── 设置 ──
  const LEVEL_LABEL = { debug: '详细', info: '常规', error: '仅错误', off: '关闭' };
  const STAT_LABEL = { all: '全部记录', 365: '最近一年', 90: '最近 90 天', 30: '最近 30 天' };

  function segs(boxId, list, cur, onPick) {
    const box = $(boxId);
    box.innerHTML = '';
    list.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg' + (String(cur) === String(it.v) ? ' on' : '');
      b.textContent = it.t;
      b.setAttribute('aria-pressed', String(cur) === String(it.v) ? 'true' : 'false');
      b.addEventListener('click', () => onPick(it.v));
      box.appendChild(b);
    });
  }

  let limEditing = false;
  // ── 选项弹层：设置里点一行进来选，选完自动关 ──
  function openOpt(title, note, items, cur, cb) {
    $('optTitle').textContent = title;
    $('optNote').textContent = note || '';
    $('optNote').hidden = !note;
    const box = $('optList');
    box.innerHTML = '';
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'optrow' + (String(it.v) === String(cur) ? ' on' : '');
      const t = document.createElement('span');
      t.textContent = it.t;
      const c = document.createElement('i');
      c.textContent = '✓';
      b.append(t, c);
      b.addEventListener('click', () => {
        closeOpt();
        buzz(6);
        cb(it.v);
      });
      box.appendChild(b);
    });
    $('optVeil').classList.add('show');
  }
  function closeOpt() { $('optVeil').classList.remove('show'); }

  // ── 界面样式：只改 html 上的 data-skin，两套样式表都在，切换零加载、不闪 ──
  function applySkin(name) {
    const v = SKINS.indexOf(String(name)) >= 0 ? String(name) : 'flat';
    document.documentElement.dataset.skin = v;
    return v;
  }

  function renderSettings() {
    const st = set();
    $('setStatNote').textContent = STAT_LABEL[st.statsWin];
    $('setBootNote').textContent = st.bootLimit ? '超过 ' + BOOT_LABEL[st.bootLimit] : '不记录';
    $('setLogNote').textContent = LEVEL_LABEL[st.logLevel];
    $('setLimNote').textContent = st.logLimit + ' 条';
    $('setOrderNote').textContent = '5 个 · 第 ' + (st.tabs.indexOf('line') + 1) + ' 位是时间线';
    $('setSkinNote').textContent = SKIN_LABEL[st.skin] || '扁平';
    try { $('guardVal').textContent = guardLabel(); } catch (e) {}
    try {
      $('nameVal').textContent = st.name ? st.name : (deviceName() || '自动');
    } catch (e) { $('nameVal').textContent = '—'; }
    try {
      const ed = envData();
      $('storeVal').textContent = fmtB((Number(ed.cacheSize) || 0) + (Number(ed.dataSize) || 0) + (Number(ed.apkSize) || 0));
    } catch (e) { $('storeVal').textContent = '—'; }
    $('diagVal').textContent = LEVEL_LABEL[st.logLevel] + ' · ' + logs.length + ' 条';
    $('exportVal').textContent = (window.PlanApp && window.PlanApp.saveBackupZip) ? '压缩包' : 'JSON';
    $('setProtect').setAttribute('aria-checked', st.protectErr ? 'true' : 'false');
    $('limRow').hidden = !limEditing;
    $('limCustom').placeholder = LIM_MIN + '–' + LIM_MAX;
    $('pairCodeBtn').textContent = fmtCode(ownCode());
    renderLan();
    renderPeers();
    renderTrash();
  }

  // 检查更新里「已下载的包」只剩一处逻辑：点检查更新时直接用，设置页不再单列一行
  function updLocalInfo() {
    try {
      return window.PlanApp && window.PlanApp.updLocal ? JSON.parse(window.PlanApp.updLocal()) : null;
    } catch (e) {
      return null;
    }
  }

  // ── 诊断 ──
  /** 启动耗时超线就留一条日志，方便事后回看是哪几次慢了 */
  function bootReport() {
    if (!window.PlanApp || !window.PlanApp.bootInfo) return;
    try {
      const b = JSON.parse(window.PlanApp.bootInfo());
      const lim = set().bootLimit;
      if (!lim || !b.readyMs || b.readyMs <= lim) return;
      const msg = '启动用 ' + b.readyMs + ' ms，超过提醒线 ' + lim + ' ms'
        + (b.crashes ? '；渲染进程重建 ' + b.crashes + ' 次' : '')
        + (b.timeouts ? '；超时 ' + b.timeouts + ' 次' : '');
      logEvent(b.readyMs > lim * 2 ? 'error' : 'slow', msg);
    } catch (e) {}
  }

  function fmtLogTime(iso) {
    const d = new Date(iso);
    return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function diagText() {
    let ver = '网页预览';
    if (window.PlanApp) { try { ver = 'App ' + window.PlanApp.version(); } catch (e) {} }
    const head = '每日计划 · 诊断日志\n'
      + '版本：' + ver + '\n'
      + '导出时间：' + new Date().toLocaleString('zh-CN') + '\n'
      + '计划 ' + db.items.length + ' 条 / 倒计时 ' + (db.countdowns || []).length + ' 个 / 回收站 ' + (db.trash || []).length + ' 条\n\n';
    if (!logs.length) return head + '（暂无日志）';
    return head + logs.map((l) => '[' + l.t + '] ' + l.k + '  ' + l.m).join('\n');
  }
  function renderDiag() {
    let ver = '网页预览';
    if (window.PlanApp) { try { ver = 'App ' + window.PlanApp.version(); } catch (e) {} }
    let size = 0;
    try { const raw = localStorage.getItem(KEY); size = raw ? raw.length : 0; } catch (e) {}
    const rows = [
      ['版本', ver],
      ['数据', db.items.length + ' 条计划 / ' + (db.countdowns || []).length + ' 个倒计时 / ' + (db.trash || []).length + ' 条回收站'],
      ['本机存储', size ? (Math.round(size / 1024 * 10) / 10) + ' KB' : '—'],
      ['日志', logs.length + ' 条 · 保留 ' + set().logLimit]
    ];
    if (window.PlanApp && window.PlanApp.logFileInfo) {
      try {
        const fi = window.PlanApp.logFileInfo();
        if (fi) rows.push(['日志文件', fi]);
      } catch (e) {}
    }
    if (window.PlanApp && window.PlanApp.bootInfo) {
      try {
        const b = JSON.parse(window.PlanApp.bootInfo());
        const lim = set().bootLimit;
        const grade = !b.readyMs ? '' : (lim && b.readyMs > lim ? (b.readyMs > lim * 2 ? ' · 很慢' : ' · 偏慢') : ' · 正常');
        const bits = [];
        bits.push(b.readyMs ? '就绪 ' + b.readyMs + ' ms' + grade : '就绪 —');
        if (b.crashes) bits.push('重建 ' + b.crashes + ' 次');
        if (b.timeouts) bits.push('超时 ' + b.timeouts + ' 次');
        if (b.retries) bits.push('手动重试 ' + b.retries + ' 次');
        if (b.lastAt) bits.push(b.lastAt);
        rows.push(['启动', bits.join(' · ')]);
        const hist = String(b.history || '').split(';').filter((x) => x)
          .map((x) => x.split('@')[0]).slice(-4);
        if (hist.length > 1) rows.push(['最近启动', hist.join(' / ') + ' ms']);
      } catch (e) {}
    }
    $('dinfo').innerHTML = rows
      .map((r) => '<b>' + r[0] + '</b><span>' + r[1].replace(/</g, '&lt;') + '</span>')
      .join('');

    const box = $('dlogBox');
    box.innerHTML = '';
    if (!logs.length) {
      box.innerHTML = '<div class="dempty">暂无日志</div>';
      return;
    }
    // 上限可以开很大，但面板一次只渲染最近 200 条，免得几千条 DOM 卡住
    const SHOW = 200;
    const shown = logs.slice(Math.max(0, logs.length - SHOW));
    if (logs.length > SHOW) {
      const tip = document.createElement('div');
      tip.className = 'dempty';
      tip.textContent = '仅显示最近 ' + SHOW + ' 条';
      box.appendChild(tip);
    }
    shown.reverse().forEach((l) => {
      const el = document.createElement('div');
      el.className = 'dlog' + (l.k === 'error' ? ' err' : '');
      const tm = document.createElement('time'); tm.textContent = fmtLogTime(l.t);
      const kk = document.createElement('span'); kk.className = 'kk'; kk.textContent = l.k;
      const mm = document.createElement('span'); mm.className = 'mm'; mm.textContent = l.m;
      el.append(tm, kk, mm);
      box.appendChild(el);
    });
  }

  function exportLogs() {
    let txt = diagText();
    if (window.PlanApp && window.PlanApp.logReadAll) {
      try {
        const all = window.PlanApp.logReadAll();
        if (all && all.trim()) txt = '# 每日计划 完整日志（文件，条数不受面板上限限制）\n' + all;
      } catch (e) {}
    }
    const name = 'planbook-logs-' + todayStr() + '.txt';
    if (window.PlanApp && window.PlanApp.saveBackup) {
      let path = '';
      try { path = window.PlanApp.saveBackup(name, txt); } catch (e) { path = ''; }
      if (path) { logEvent('io', '导出日志到 ' + path); toast('日志已保存到 ' + path); }
      else { logEvent('error', '导出日志失败'); toast('导出失败'); }
      return;
    }
    const blob = new Blob([txt], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('日志已导出');
  }

  function copyLogs() {
    const txt = diagText();
    const done = () => { toast('已复制到剪贴板'); };
    const fail = () => { toast('复制失败，改用“导出日志”'); };
    try {
      if (window.PlanApp && window.PlanApp.copy) { window.PlanApp.copy(txt, '已复制到剪贴板'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(fail);
        return;
      }
    } catch (e) {}
    fail();
  }

  // ── 一键反馈：带诊断信息跳到 GitHub 新建 issue（GitHub 本身没有免登录上报接口，这是最省的做法）──
  function reportText(maxLogs) {
    const st = set();
    const L = ['[每日计划] 反馈', ''];
    let ver = '网页预览';
    try { if (window.PlanApp) ver = 'App ' + window.PlanApp.version(); } catch (e) {}
    L.push('- 版本：' + ver);
    try { if (window.PlanApp && window.PlanApp.device) L.push('- 设备：' + window.PlanApp.device()); } catch (e) {}
    try {
      if (window.PlanApp && window.PlanApp.bootInfo) {
        const b = JSON.parse(window.PlanApp.bootInfo());
        L.push('- 启动：就绪 ' + (b.readyMs || 0) + ' ms · 超时 ' + (b.timeouts || 0) + ' 次 · 重建 '
          + (b.crashes || 0) + ' 次' + (b.lastAt ? ' · ' + b.lastAt : ''));
        const h = String(b.history || '').split(';').filter((x) => x).map((x) => x.split('@')[0]);
        if (h.length) L.push('- 最近启动：' + h.join(' / ') + ' ms');
      }
    } catch (e) {}
    L.push('- 数据：' + db.items.length + ' 条计划 / ' + (db.countdowns || []).length
      + ' 个倒计时 / ' + (db.trash || []).length + ' 条回收站');
    L.push('- 日志：' + logs.length + ' 条（级别 ' + LEVEL_LABEL[st.logLevel] + '）');
    L.push('', '**发生了什么**：', '（写一下当时的情况，比如白屏多久、之前做了什么）', '');
    const tail = logs.slice(-maxLogs);
    if (tail.length) {
      L.push('最近日志：');
      tail.forEach((l) => L.push(fmtLogTime(l.t) + ' [' + l.k + '] ' + l.m));
    }
    return L.join('\n');
  }

  function reportIssue() {
    const full = reportText(30);
    const short = reportText(6);
    let ver = '';
    try { ver = window.PlanApp ? 'App ' + window.PlanApp.version() : '网页版'; } catch (e) {}
    const url = 'https://github.com/xf94666/daybook/issues/new?title='
      + encodeURIComponent('反馈：' + ver)
      + '&body=' + encodeURIComponent(short.slice(0, 1100));
    try {
      if (window.PlanApp && window.PlanApp.copy) {
        window.PlanApp.copy(full, '完整诊断已复制；在 GitHub 页面里直接粘贴即可');
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full).catch(() => {});
        toast('完整诊断已复制');
      }
    } catch (e) {}
    try {
      if (window.PlanApp && window.PlanApp.openExternal) window.PlanApp.openExternal(url);
      else window.open(url, '_blank');
    } catch (e) {}
    logEvent('action', '打开 GitHub 反馈页');
  }

  // ── 视图 ──
  let lastView = 'today';
  function setView(v) {
    if (view !== 'settings' && v !== view) lastView = view;
    view = v;
    // 离开时间线时收掉「记下这一刻」输入条，避免它留在别的页面上
    if (v !== 'line' && !$('recBar').hidden) closeRec();
    ['today', 'line', 'review', 'count', 'settings'].forEach((k) => $('v-' + k).classList.toggle('on', k === v));
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $('dock').style.display = v === 'today' ? 'block' : 'none';
    const cp = $('composer');
    if (cp) cp.classList.toggle('on', v === 'today');
    document.body.classList.toggle('nodock', v !== 'today');
    fitPad();
    refresh();
  }
  function fitPad() {
    const b = document.getElementById('bottom');
    document.querySelector('.pad').style.height = (b ? b.offsetHeight + 14 : 150) + 'px';
  }
  function refresh() {
    if (view === 'today') renderToday();
    else if (view === 'line') renderLine();
    else if (view === 'review') { renderStats(); renderHistory(); }
    else if (view === 'count') renderCount();
    else renderSettings();
  }

  // ── 返回键：先收掉最上层的编辑/浮层，再退回上一页；都处理不了才交回系统 ──
  function __back() {
    if (activeEdit && activeEdit.close) { activeEdit.close(false); return true; }
    if (!$('recBar').hidden) { closeRec(); return true; }
    if ($('envVeil').classList.contains('show')) { $('envVeil').classList.remove('show'); return true; }
    if ($('storeVeil').classList.contains('show')) { $('storeVeil').classList.remove('show'); return true; }
    if ($('ordVeil').classList.contains('show')) { $('ordVeil').classList.remove('show'); return true; }
    if ($('nameVeil').classList.contains('show')) { $('nameVeil').classList.remove('show'); return true; }
    if ($('appVeil').classList.contains('show')) { closeApps(); return true; }
    if ($('guardVeil').classList.contains('show')) { $('guardVeil').classList.remove('show'); guardPoll(false); return true; }
    if ($('camVeil').classList.contains('show')) { closeCam(); return true; }
    if ($('cfmVeil').classList.contains('show')) { closeCfm(); return true; }
    if ($('pickVeil').classList.contains('show')) { closePick(); return true; }
    if ($('dueVeil').classList.contains('show')) { closeDue(); return true; }
    if ($('pairVeil').classList.contains('show')) { closePair(); return true; }
    if ($('scanVeil').classList.contains('show')) { $('scanVeil').classList.remove('show'); return true; }
    if ($('qrVeil').classList.contains('show')) { $('qrVeil').classList.remove('show'); return true; }
    if ($('rngVeil').classList.contains('show')) { $('rngVeil').classList.remove('show'); return true; }
    if ($('diagVeil').classList.contains('show')) { $('diagVeil').classList.remove('show'); return true; }
    if ($('optVeil').classList.contains('show')) { closeOpt(); return true; }
    if ($('trashVeil').classList.contains('show')) { $('trashVeil').classList.remove('show'); return true; }
    if ($('detVeil').classList.contains('show')) { closeDetail(); return true; }
    if ($('itemVeil').classList.contains('show')) { closeItemMenu(); return true; }
    if ($('veil').classList.contains('show')) { hideCal(); return true; }
    if (view !== 'today') { setView(lastView || 'today'); return true; }
    return false;
  }
  window.__back = __back;

  function toast(msg, action) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('act', !!action);
    el.onclick = action ? () => { action(); el.classList.remove('show'); } : null;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), action ? 4000 : 1800);
  }
  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

  // ── 事件 ──
  $('addBtn').addEventListener('click', () => openDetail('plan', null, { isNew: true }));
  $('prev').addEventListener('click', () => { day = shift(day, -1); renderToday(); });
  $('next').addEventListener('click', () => { day = shift(day, 1); renderToday(); });
  $('dateBtn').addEventListener('click', () => showCal(false));
  $('lineDateBtn').addEventListener('click', () => showCal(true));
  $('veil').addEventListener('click', (e) => { if (e.target === $('veil')) hideCal(); });
  $('calPrev').addEventListener('click', () => { calM--; if (calM < 1) { calM = 12; calY--; } renderCalendar(); });
  $('calNext').addEventListener('click', () => { calM++; if (calM > 12) { calM = 1; calY++; } renderCalendar(); });
  // 整年跳：月历场景里翻年比翻月省事，年份跨得多时好用
  $('calPrevY').addEventListener('click', () => { calY--; renderCalendar(); });
  $('calNextY').addEventListener('click', () => { calY++; renderCalendar(); });
  $('goToday').addEventListener('click', () => { day = todayStr(); hideCal(); setView('today'); });
  $('exportBtn').addEventListener('click', exportFile);
  $('importBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });

  // 倒计时：点＋就地新建、编辑、提醒开关
  const syncDue = bindDate('dueDateBtn', 'dueDateTxt', 'dueDate', { allowClear: false });
  const syncRngStart = bindDate('rngStartBtn', 'rngStartTxt', 'rngStart');
  const syncRngEnd = bindDate('rngEndBtn', 'rngEndTxt', 'rngEnd');
  $('pickPrev').addEventListener('click', () => { pickM--; if (pickM < 1) { pickM = 12; pickY--; } renderPick(); });
  $('pickNext').addEventListener('click', () => { pickM++; if (pickM > 12) { pickM = 1; pickY++; } renderPick(); });
  $('pickPrevY').addEventListener('click', () => { pickY--; renderPick(); });
  $('pickNextY').addEventListener('click', () => { pickY++; renderPick(); });
  $('pickToday').addEventListener('click', () => {
    const cb = pickCb; pickCb = null;
    const t = todayStr();
    closePick();
    if (cb) cb(t);
  });
  $('pickClear').addEventListener('click', () => {
    const cb = pickCb; pickCb = null;
    closePick();
    if (cb) cb('');
  });
  $('pickVeil').addEventListener('click', (e) => { if (e.target === $('pickVeil')) closePick(); });

  $('dueClose').addEventListener('click', closeDue);
  $('dueSave').addEventListener('click', saveDue);
  $('dueDel').addEventListener('click', delDue);
  $('dueClear').addEventListener('click', () => { $('dueDate').value = ''; syncDue(); });
  $('dueRemind').addEventListener('click', () => {
    const on = $('dueRemind').getAttribute('aria-checked') !== 'true';
    $('dueRemind').setAttribute('aria-checked', on ? 'true' : 'false');
    if (on && window.PlanApp && window.PlanApp.askNotify && !window.PlanApp.canNotify()) window.PlanApp.askNotify();
  });
  $('dueDone').addEventListener('click', () => {
    const on = $('dueDone').getAttribute('aria-checked') !== 'true';
    $('dueDone').setAttribute('aria-checked', on ? 'true' : 'false');
  });
  $('dueVeil').addEventListener('click', (e) => { if (e.target === $('dueVeil')) closeDue(); });

  // 诊断日志
  $('diagBtn').addEventListener('click', () => { renderDiag(); $('diagVeil').classList.add('show'); });
  $('diagClose').addEventListener('click', () => $('diagVeil').classList.remove('show'));
  $('diagClear').addEventListener('click', () => {
    logs = [];
    try { localStorage.removeItem(LOG_KEY); } catch (e) {}
    renderDiag(); toast('日志已清空');
  });
  $('diagExport').addEventListener('click', exportLogs);
  $('diagCopy').addEventListener('click', copyLogs);
  $('diagReport').addEventListener('click', reportIssue);
  $('diagVeil').addEventListener('click', (e) => { if (e.target === $('diagVeil')) $('diagVeil').classList.remove('show'); });

  // 设置（独立页面，底栏第 4 个图标进入）
  $('setBack').addEventListener('click', () => setView(lastView || 'today'));
  // 条目操作层
  $('itemClose').addEventListener('click', closeItemMenu);
  $('itemVeil').addEventListener('click', (e) => { if (e.target === $('itemVeil')) closeItemMenu(); });
  $('itemDel').addEventListener('click', () => { const it = menuItem; closeItemMenu(); if (it) removeItem(it); });
  $('itemSkip').addEventListener('click', () => { const it = menuItem; closeItemMenu(); if (it) skipItem(it); });
  $('itemTomorrow').addEventListener('click', () => { const it = menuItem; closeItemMenu(); if (it) moveItemTo(it, dayShift(it.day, 1)); });
  $('itemCopy').addEventListener('click', () => { const it = menuItem; closeItemMenu(); if (it) copyItemTo(it, dayShift(it.day, 1)); });
  $('itemMove').addEventListener('click', () => {
    const it = menuItem;
    closeItemMenu();
    if (!it) return;
    openPick(it.day, { onPick: (v) => moveItemTo(it, v) });
  });
  $('itemFocus').addEventListener('click', () => { const it = menuItem; closeItemMenu(); startFocus(it, 25); });
  $('focusEnd').addEventListener('click', () => finishFocus(false));
  // 昨天没做完 → 导入到今天。
  // 导入是复制：昨天那几条留在原地（该是未完成就还显示未完成），
  // 今天新增副本并标「顺延」。搬走的话回顾页会变成每天都 100%。
  $('carryBtn').addEventListener('click', () => {
    const list = carryItems();
    if (!list.length) { renderCarry(); return; }
    let n = 0;
    list.forEach((it) => {
      // 同一条已经导入过就不再建第二份
      if (db.items.some((x) => x.day === day && x.fromId === it.id)) return;
      db.items.push(Object.assign({}, it, {
        id: db.nextId++, day: day, done: false, skip: false, skipAt: null,
        doneAt: null, fromId: it.id,
        createdAt: new Date().toISOString(), ord: nextOrd(day)
      }));
      n++;
    });
    save(); refresh(); renderCarry();
    if (n) {
      logEvent('action', '导入 ' + n + ' 条到 ' + cnDate(day));
      toast('已导入 ' + n + ' 条到今天');
    } else {
      toast('这些已经导入过了');
    }
  });
  $('carrySkip').addEventListener('click', () => {
    db.carrySkip = dayShift(todayStr(), -1);
    save(); renderCarry();
  });
  $('optClose').addEventListener('click', closeOpt);
  $('optVeil').addEventListener('click', (e) => { if (e.target === $('optVeil')) closeOpt(); });
  $('trashClose').addEventListener('click', () => $('trashVeil').classList.remove('show'));
  $('trashVeil').addEventListener('click', (e) => { if (e.target === $('trashVeil')) $('trashVeil').classList.remove('show'); });
  $('trashBtn').addEventListener('click', () => { renderTrash(); $('trashVeil').classList.add('show'); });
  $('rowSkin').addEventListener('click', () => {
    openOpt('界面样式', '',
      SKINS.map((v) => ({ v: v, t: SKIN_LABEL[v] })), set().skin, (v) => {
        set().skin = applySkin(v); save(); renderSettings();
        logEvent('action', '界面样式改为「' + SKIN_LABEL[set().skin] + '」');
      });
  });
  $('rowStat').addEventListener('click', () => {
    openOpt('统计范围', '完成率与天数按此范围统计。',
      STAT_WINS.map((v) => ({ v: v, t: STAT_LABEL[v] })), set().statsWin, (v) => {
        set().statsWin = v; save(); renderSettings(); renderStats();
      });
  });
  $('rowBoot').addEventListener('click', () => {
    openOpt('启动慢提醒', '超过设定时长后写入日志。',
      BOOT_LIMITS.map((v) => ({ v: v, t: v ? '超过 ' + BOOT_LABEL[v] : BOOT_LABEL[v] })), set().bootLimit, (v) => {
        set().bootLimit = v; save(); renderSettings();
        logEvent('action', '启动慢提醒改为「' + BOOT_LABEL[v] + '」');
      });
  });
  $('rowLog').addEventListener('click', () => {
    openOpt('记录级别', '决定写入日志的事件范围。',
      LOG_LEVELS.map((v) => ({ v: v, t: LEVEL_LABEL[v] })), set().logLevel, (v) => {
        set().logLevel = v; save(); renderSettings();
        logEvent('action', '日志级别改为「' + LEVEL_LABEL[v] + '」');
      });
  });
  $('rowLim').addEventListener('click', () => {
    const preset = LOG_LIMITS.indexOf(set().logLimit) >= 0;
    const items = LOG_LIMITS.map((v) => ({ v: v, t: String(v) + ' 条' })).concat([{ v: 'custom', t: '自定义' }]);
    openOpt('面板显示条数', '面板最多显示的条数。',
      items, limEditing ? 'custom' : (preset ? set().logLimit : 'custom'), (v) => {
        if (v === 'custom') {
          limEditing = true;
          renderSettings();
          const inp = $('limCustom');
          inp.value = '';
          setTimeout(() => { try { inp.focus(); } catch (e) {} }, 20);
          return;
        }
        limEditing = false;
        set().logLimit = v; save(); trimLogs(); renderSettings();
      });
  });
  $('setProtect').addEventListener('click', () => {
    const st = set();
    st.protectErr = !st.protectErr;
    save(); buzz(6); trimLogs(); renderSettings();
  });
  $('setReset').addEventListener('click', () => {
    db.settings = normSet(null);
    save(); trimLogs(); renderSettings(); renderStats(); renderToday();
    toast('设置已恢复默认');
  });
  // ── 局域网同步（第一版）：允许被发现 → 搜设备 → 选一台 → 确认 → 输对方的码 → 拉取/合并/推回 ──
  const fmtCode = (c) => String(c || '').replace(/^(\d{3})(\d{3})$/, '$1 $2');
  function ownCode() {
    if (!/^\d{6}$/.test(String(db.pairCode || ''))) db.pairCode = genPairCode();
    return db.pairCode;
  }
  function dump() {
    return JSON.stringify({ v: 1, items: db.items, notes: db.notes || {}, countdowns: db.countdowns || [], recs: db.recs || [] });
  }
  /** 把当前数据推给壳子，别的设备来拉时拿到的就是它 */
  function lanPush() {
    if (window.PlanApp && window.PlanApp.lanSetSnapshot) {
      try { window.PlanApp.lanSetSnapshot(dump()); } catch (e) {}
    }
  }
  /** 壳子收到别人的快照后调这个：并进来，再返回合并后的快照 */
  window.__lanMerge = function (payload) {
    let remote = null;
    try { remote = typeof payload === 'string' ? JSON.parse(payload) : payload; } catch (e) { remote = null; }
    if (!remote) return JSON.stringify({ json: '', added: 0, changed: 0 });
    let added = 0, changed = 0;
    (remote.items || []).forEach((i) => {
      if (!i || !i.day || !i.content) return;
      const hit = db.items.find((x) => x.day === i.day && x.content === String(i.content).slice(0, 500));
      if (!hit) {
        db.items.push({
          id: db.nextId++, day: i.day, content: String(i.content).slice(0, 500),
          done: !!i.done, createdAt: i.createdAt || new Date().toISOString(), doneAt: i.doneAt || null,
          ord: nextOrd(i.day)
        });
        added++;
      } else if (i.done && !hit.done) {
        hit.done = true;
        hit.doneAt = i.doneAt || new Date().toISOString();
        changed++;
      }
    });
    const notes = remote.notes || {};
    Object.keys(notes).forEach((d) => {
      if (!db.notes[d] && notes[d]) { db.notes[d] = String(notes[d]).slice(0, 5000); changed++; }
    });
    (remote.recs || []).forEach((r) => {
      if (!r || !r.day || !r.text || !r.at) return;
      const at = String(r.at);
      if (db.recs.some((x) => x.day === r.day && String(x.at) === at && x.text === String(r.text).slice(0, 500))) return;
      db.recs.push({
        id: db.recNextId++, day: String(r.day), at: at,
        upd: r.upd || at, text: String(r.text).slice(0, 500)
      });
      added++;
    });
    (remote.countdowns || []).forEach((c) => {
      if (!c || !c.title) return;
      const due = (typeof c.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.due)) ? c.due : null;
      if (db.countdowns.some((x) => x.title === c.title && x.due === due)) return;
      db.countdowns.push({
        id: db.cdNextId++, title: String(c.title).slice(0, 120), due,
        remind: c.remind !== false, done: !!c.done, createdAt: c.createdAt || new Date().toISOString()
      });
      added++;
    });
    if (added || changed) { save(); refresh(); }
    const out = dump();
    lanPush();
    logEvent('io', '同步合入：新增 ' + added + ' 条，变更 ' + changed + ' 条');
    return JSON.stringify({ json: out, added: added, changed: changed });
  };

  let lanOn = false, pendingPeer = null, scanTimer = 0, syncTimer = 0;
  function lanState() {
    try { return JSON.parse(window.PlanApp.lanSelf()); } catch (e) { return { on: false, ip: '', port: 0 }; }
  }
  function renderLan() {
    const st = lanState();
    lanOn = !!st.on;
    $('setDiscover').setAttribute('aria-checked', lanOn ? 'true' : 'false');
    $('lanSelfNote').textContent = (lanOn && st.ip) ? '本机 ' + st.ip + ' : ' + st.port : '连接时输入此码';
  }
  // 启动/重载后把 Java 那边的服务状态跟设置对齐：设置里开着就起服务，关了且服务还在就关掉
  function syncLanBoot() {
    if (!window.PlanApp || !window.PlanApp.lanStart) return;
    const want = !!set().discover;
    const st = lanState();
    if (want && !st.on) {
      const port = window.PlanApp.lanStart(ownCode());
      if (!port) { db.settings.discover = false; save(); }
    } else if (!want && st.on) {
      window.PlanApp.lanStop();
    }
    renderLan();
  }
  function renderPeers() {
    const box = $('pairList');
    if (!box) return;
    const list = db.peers || [];
    $('pairNote').textContent = list.length ? list.length + ' 台已配对' : '搜索局域网设备';
    box.innerHTML = '';
    list.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'crow';
      const lab = document.createElement('span');
      const name = p.name || '每日计划';
      lab.textContent = name + (p.host ? ' · ' + p.host : '') + ' · ' + fmtCode(p.code);
      const btn = document.createElement('button');
      btn.className = 'seg';
      btn.type = 'button';
      btn.textContent = '解除';
      btn.addEventListener('click', () => {
        db.peers = (db.peers || []).filter((x) => x.code !== p.code || x.host !== p.host);
        save(); renderSettings(); logEvent('action', '解除配对：' + p.code);
      });
      row.append(lab, btn);
      box.appendChild(row);
    });
  }

  function renderScanList() {
    const box = $('scanList');
    let list = [];
    try { list = JSON.parse(window.PlanApp.lanDevices()); } catch (e) { list = []; }
    if (!list.length) {
      if (!box.querySelector('.tempty')) box.innerHTML = '<div class="tempty">未发现附近设备</div>';
      return;
    }
    box.innerHTML = '';
    list.forEach((d) => {
      const b = document.createElement('button');
      b.className = 'devrow';
      b.type = 'button';
      const n = document.createElement('span');
      n.textContent = d.name || '每日计划';
      const ip = document.createElement('em');
      ip.textContent = d.host + ':' + String(d.port);
      const ar = document.createElement('b');
      ar.textContent = '›';
      b.append(n, ip, ar);
      b.addEventListener('click', () => {
        pendingPeer = d;
        $('scanVeil').classList.remove('show');
        openPair();
      });
      box.appendChild(b);
    });
  }
  // ── 本机二维码：手写一个只做「版本 4 / 纠错 L / 掩码 0」的编码器
  //    要编的内容是 pb1|ip|port|code，最长 40 字节左右，版本 4（33×33、80 数据码字）足够
  //    只支持单块（v4-L 正好 1 块），所以不用交织，代码短很多
  const QR_SIZE = 33, QR_DATA = 80, QR_EC = 20;
  const QR_EXP = new Array(512), QR_LOG = new Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { QR_EXP[i] = x; QR_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255];
  })();
  const qrMul = (a, b) => (a && b ? QR_EXP[QR_LOG[a] + QR_LOG[b]] : 0);
  function qrEc(data, deg) {
    let gen = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let a = 0; a < gen.length; a++) {
        next[a] ^= gen[a];
        next[a + 1] ^= qrMul(gen[a], QR_EXP[i]);
      }
      gen = next;
    }
    const out = data.concat(new Array(deg).fill(0));
    for (let i = 0; i < data.length; i++) {
      const f = out[i];
      if (!f) continue;
      for (let j = 0; j < gen.length; j++) out[i + j] ^= qrMul(gen[j], f);
    }
    return out.slice(data.length);
  }
  function qrCodewords(text) {
    const s = String(text).replace(/[^\x20-\x7e]/g, '?').slice(0, 60);
    const bits = [];
    const push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    push(4, 4);
    push(s.length, 8);
    for (let i = 0; i < s.length; i++) push(s.charCodeAt(i), 8);
    const cap = QR_DATA * 8;
    for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cw.push(v);
    }
    let pad = 0xec;
    while (cw.length < QR_DATA) { cw.push(pad); pad = pad === 0xec ? 0x11 : 0xec; }
    return cw.concat(qrEc(cw, QR_EC));
  }
  /** 返回 33×33 的 0/1 点阵（1 = 黑） */
  function qrMatrix(text) {
    const n = QR_SIZE;
    const m = [];
    for (let r = 0; r < n; r++) m.push(new Array(n).fill(null));
    const put = (r, c, v) => { if (r >= 0 && r < n && c >= 0 && c < n) m[r][c] = v; };
    // 三个定位图形 + 分隔符
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r0, c0]) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inner = r >= 0 && c >= 0 && r <= 6 && c <= 6;
          const on = inner && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          put(r0 + r, c0 + c, on ? 1 : 0);
        }
      }
    });
    // 定时图形
    for (let i = 8; i < n - 8; i++) { put(6, i, i % 2 === 0 ? 1 : 0); put(i, 6, i % 2 === 0 ? 1 : 0); }
    // 校正图形（v4 只有中心 (26,26) 一个）
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const edge = Math.max(Math.abs(r), Math.abs(c));
        put(26 + r, 26 + c, edge === 2 || (r === 0 && c === 0) ? 1 : 0);
      }
    }
    // 格式信息的位置先占位，稍后统一写
    for (let i = 0; i < 9; i++) { if (m[8][i] === null) m[8][i] = 0; if (m[i][8] === null) m[i][8] = 0; }
    for (let i = 0; i < 8; i++) { m[8][n - 1 - i] = 0; m[n - 1 - i][8] = 0; }
    m[n - 8][8] = 1; // 固定的黑模块
    // 数据：从右下角两列一组往上蛇形填
    const cw = qrCodewords(text);
    let row = n - 1, inc = -1, bit = 7, byte = 0;
    for (let col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (let k = 0; k < 2; k++) {
          const c = col - k;
          if (m[row][c] !== null) continue;
          let on = byte < cw.length ? (cw[byte] >>> bit) & 1 : 0;
          if ((row + c) % 2 === 0) on ^= 1; // 掩码 0
          m[row][c] = on;
          bit--;
          if (bit < 0) { bit = 7; byte++; }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    // 格式信息：纠错等级 L(=01) + 掩码 0，带上 BCH 校验
    const fd = (1 << 3) | 0;
    let v = fd << 10;
    for (let i = 4; i >= 0; i--) if ((v >>> (10 + i)) & 1) v ^= 0x537 << i;
    const fbits = ((fd << 10) | v) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = (fbits >>> i) & 1;
      if (i < 6) m[i][8] = on;
      else if (i < 8) m[i + 1][8] = on;
      else m[n - 15 + i][8] = on;
      if (i < 8) m[8][n - 1 - i] = on;
      else if (i < 9) m[8][15 - i] = on;
      else m[8][14 - i] = on;
    }
    m[n - 8][8] = 1;
    return m;
  }
  window.__qrMatrix = qrMatrix; // 调试/自测用
  window.__camHit = camHit; // 调试/自测用：跳过相机直接走扫码结果

  function ownPayload() {
    const st = lanState();
    return 'pb1|' + (st.ip || '') + '|' + (st.port || 0) + '|' + ownCode();
  }
  function drawQr() {
    const cv = $('qrCanvas');
    if (!cv) return;
    const m = qrMatrix(ownPayload());
    const n = m.length, quiet = 4, total = n + quiet * 2;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const px = Math.round(216 * dpr);
    cv.width = px; cv.height = px;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#0f172a';
    const cell = px / total;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!m[r][c]) continue;
        ctx.fillRect(Math.round((c + quiet) * cell), Math.round((r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  function openQr() {
    if (!window.PlanApp || !window.PlanApp.lanStart) { toast('这个版本还不支持'); return; }
    // 「允许被发现」默认关着：这里不替用户偷偷打开，只提示，由他自己点
    lanPush();
    renderLan();
    drawQr();
    const st = lanState();
    const need = $('qrNeed');
    if (need) need.hidden = st.on;
    $('qrTip').textContent = st.on
      ? (st.ip || '未连接 Wi-Fi') + ' · ' + fmtCode(ownCode())
      : '未开启「允许被发现」';
    $('qrVeil').classList.add('show');
  }

  function openScan() {
    if (!window.PlanApp || !window.PlanApp.lanScan) { toast('这个版本还不支持'); return; }
    // 同样不自动开，只提示；要开就由用户点「现在打开」
    renderLan();
    const on = lanState().on;
    const need = $('scanNeed');
    if (need) need.hidden = on;
    $('scanVeil').classList.add('show');
    clearInterval(scanTimer);
    if (!on) {
      // 没开发现就别空转，直接说清要先开
      $('scanList').innerHTML = '<div class="tempty">未开启「允许被发现」，无法搜索</div>';
      $('scanTip').textContent = '等开启';
      return;
    }
    $('scanList').innerHTML = '<div class="tempty">正在搜索…</div>';
    $('scanTip').textContent = '搜索中';
    window.PlanApp.lanScan();
    let n = 0;
    scanTimer = setInterval(() => {
      n++;
      renderScanList();
      if (n >= 6) {
        clearInterval(scanTimer);
        let list = [];
        try { list = JSON.parse(window.PlanApp.lanDevices()); } catch (e) {}
        $('scanTip').textContent = list.length ? '搜到 ' + list.length + ' 台' : '没搜到，确认两台在同一个 Wi-Fi';
      }
    }, 500);
  }
  function openPair() {
    $('pairInput').value = '';
    $('pairTitle').textContent = pendingPeer ? ('输入 ' + (pendingPeer.name || '对方') + ' 的配对码') : '输入配对码';
    $('pairVeil').classList.add('show');
    setTimeout(() => { try { $('pairInput').focus(); } catch (e) {} }, 40);
  }
  function closePair() { $('pairVeil').classList.remove('show'); }
  function submitPair() {
    const digits = String($('pairInput').value || '').replace(/\D/g, '');
    if (digits.length !== 6) { toast('配对码是 6 位数字'); return; }
    if (digits === ownCode()) { toast('这是本机的码，填对方的'); return; }
    if (!pendingPeer) { closePair(); return; }
    const peer = pendingPeer;
    pendingPeer = null;
    closePair();
    syncWith(peer, digits);
  }
  /** 拿到对方的地址和码之后要做的都一样：拉、合、推，然后轮询结果 */
  function syncWith(peer, digits) {
    toast('正在同步…');
    window.PlanApp.lanSync(peer.host, peer.port, digits);
    clearInterval(syncTimer);
    let n = 0;
    syncTimer = setInterval(() => {
      n++;
      let st = {};
      try { st = JSON.parse(window.PlanApp.lanStatus()); } catch (e) {}
      if (st.state === 'done') {
        clearInterval(syncTimer);
        db.peers = db.peers || [];
        if (!db.peers.some((p) => p.code === digits && p.host === peer.host)) {
          db.peers.push({ code: digits, name: peer.name, host: peer.host, at: new Date().toISOString() });
        }
        save(); renderSettings(); buzz(10);
        toast(st.added ? '同步完成，新增 ' + st.added + ' 条' : '同步完成，没有新内容');
        logEvent('action', '局域网同步完成：' + peer.host + ' 新增 ' + (st.added || 0));
      } else if (st.state === 'fail') {
        clearInterval(syncTimer);
        toast(st.err === 'pull' ? '连不上，或配对码不对' : '同步没成功，稍后再试');
        logEvent('error', '局域网同步失败：' + (st.err || 'unknown'));
      } else if (n > 24) {
        clearInterval(syncTimer);
        toast('同步超时，请重试');
      }
    }, 500);
  }

  // ── 扫码连接：相机 + BarcodeDetector（壳里已补了 CAMERA 权限和 onPermissionRequest）
  let camStream = null, camTimer = 0, camAsk = null;
  window.__camPerm = function (r) {
    if (!camAsk) return;
    const f = camAsk;
    camAsk = null;
    f(r === 'granted');
  };
  function stopCam() {
    clearTimeout(camTimer);
    camTimer = 0;
    if (camStream) {
      camStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
      camStream = null;
    }
    const v = $('camVideo');
    if (v) { try { v.srcObject = null; } catch (e) {} }
  }
  function closeCam() {
    stopCam();
    $('camVeil').classList.remove('show');
  }
  function askCam() {
    return new Promise((resolve) => {
      if (!window.PlanApp.cameraState || window.PlanApp.cameraState() === 'granted') { resolve(true); return; }
      camAsk = resolve;
      window.PlanApp.cameraAsk();
      setTimeout(() => { if (camAsk) { camAsk = null; resolve(false); } }, 12000);
    });
  }
  function camHit(host, port, code) {
    closeCam();
    if (code === ownCode()) { toast('这是本机的二维码，请扫描对方设备'); return; }
    buzz(10);
    logEvent('action', '扫码：' + host + ':' + port);
    openCfm({ name: '对方', host: host, port: port }, code);
  }

  // ── 扫到之后先看差异、再确认：只拉对方数据算「会新增多少」，不写入
  let cfmPeer = null, cfmCode = '', cfmTimer = 0;
  function diffWith(remote) {
    let add = 0, done = 0;
    (remote.items || []).forEach((i) => {
      if (!i || !i.content) return;
      const hit = (db.items || []).filter((x) => x.day === i.day && x.content === i.content)[0];
      if (!hit) add++;
      else if (i.done && !hit.done) done++;
    });
    const notes = remote.notes || {};
    Object.keys(notes).forEach((d) => { if (!db.notes[d] && notes[d]) add++; });
    (remote.countdowns || []).forEach((c) => {
      if (!c || !c.title) return;
      const due = (/^\d{4}-\d{2}-\d{2}$/.test(c.due) ? c.due : null);
      if (!(db.countdowns || []).some((x) => x.title === c.title && x.due === due)) add++;
    });
    return { add: add, done: done };
  }
  function openCfm(peer, code) {
    if (!window.PlanApp || !window.PlanApp.lanPreview) { toast('这个版本还不支持'); return; }
    cfmPeer = peer;
    cfmCode = code;
    $('cfmPeer').textContent = peer.host + ' : ' + peer.port;
    $('cfmCode').textContent = fmtCode(code);
    $('cfmTip').textContent = '正在读取对方数据…';
    $('cfmOk').disabled = true;
    $('cfmVeil').classList.add('show');
    clearInterval(cfmTimer);
    window.PlanApp.lanPreview(peer.host, peer.port, code);
    let n = 0;
    cfmTimer = setInterval(() => {
      n++;
      let st = {};
      try { st = JSON.parse(window.PlanApp.lanStatus()); } catch (e) {}
      if (st.state === 'previewed') {
        clearInterval(cfmTimer);
        let remote = {};
        try { remote = JSON.parse(st.json || '{}'); } catch (e) { remote = {}; }
        const d = diffWith(remote);
        let tip;
        if (d.add === 0 && d.done === 0) tip = '没有新内容，同步时会把本机数据推送到对方';
        else if (d.add === 0) tip = d.done + ' 条待办将标记为已完成';
        else tip = '将新增 ' + d.add + ' 条' + (d.done ? '，另有 ' + d.done + ' 条标记为已完成' : '');
        $('cfmTip').textContent = tip;
        $('cfmOk').disabled = false;
      } else if (st.state === 'fail') {
        clearInterval(cfmTimer);
        $('cfmTip').textContent = st.err === 'pull' ? '无法连接对方，请确认配对码是否正确' : '读取对方数据失败';
        $('cfmOk').disabled = true;
      } else if (n > 24) {
        clearInterval(cfmTimer);
        $('cfmTip').textContent = '对方无响应，请重试';
      }
    }, 400);
  }
  function closeCfm() {
    clearInterval(cfmTimer);
    $('cfmVeil').classList.remove('show');
  }
  function commitCfm() {
    if ($('cfmOk').disabled || !cfmPeer) return;
    const peer = cfmPeer;
    const code = cfmCode;
    $('cfmOk').disabled = true;
    $('cfmTip').textContent = '正在同步…';
    clearInterval(cfmTimer);
    window.PlanApp.lanCommit();
    let n = 0;
    cfmTimer = setInterval(() => {
      n++;
      let st = {};
      try { st = JSON.parse(window.PlanApp.lanStatus()); } catch (e) {}
      if (st.state === 'done') {
        clearInterval(cfmTimer);
        db.peers = db.peers || [];
        if (!db.peers.some((p) => p.code === code && p.host === peer.host)) {
          db.peers.push({ code: code, name: peer.name, host: peer.host, at: new Date().toISOString() });
        }
        save(); renderSettings(); buzz(10);
        closeCfm();
        toast(st.added ? '同步完成，共更新 ' + st.added + ' 条' : '同步完成，没有新内容');
        logEvent('action', '扫码同步完成：' + peer.host + ' ' + (st.added || 0) + ' 条');
      } else if (st.state === 'fail') {
        clearInterval(cfmTimer);
        $('cfmOk').disabled = false;
        $('cfmTip').textContent = '同步失败，请稍后重试';
        logEvent('error', '扫码同步失败：' + (st.err || 'unknown'));
      } else if (n > 24) {
        clearInterval(cfmTimer);
        $('cfmOk').disabled = false;
        $('cfmTip').textContent = '同步超时，请重试';
      }
    }, 500);
  }
  /** 开相机：刚授权完那一下 WebView 偶尔会失败，重试两轮，再不行才报错 */
  function grabCam() {
    const tries = [
      () => navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
      () => navigator.mediaDevices.getUserMedia({ video: true, audio: false }),
    ];
    let i = 0;
    const next = () => {
      if (i >= tries.length) return Promise.resolve(null);
      const wait = i === 0 ? 0 : 600;
      return new Promise((r) => setTimeout(r, wait))
        .then(() => tries[i]())
        .catch(() => { i++; return next(); });
    };
    return next().then((s) => {
      if (s) return s;
      return new Promise((r) => setTimeout(r, 700))
        .then(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
        .catch(() => null);
    });
  }
  async function openCam() {
    if (!window.PlanApp || !window.PlanApp.cameraAsk) { toast('这个版本还不支持'); return; }
    if (!('BarcodeDetector' in window)) { toast('这个版本不支持扫码'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('打不开相机'); return; }
    const ok = await askCam();
    if (!ok) { toast('要相机权限才能扫'); return; }
    $('camTip').textContent = '对准对方的二维码';
    $('camVeil').classList.add('show');
    camStream = await grabCam();
    if (!camStream) {
      closeCam();
      toast('相机没打开，检查一下权限');
      return;
    }
    const v = $('camVideo');
    v.srcObject = camStream;
    try { await v.play(); } catch (e) {}
    camLoop();
  }
  function camLoop() {
    let det = null;
    try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; }
    if (!det) { closeCam(); toast('这个版本不支持扫码'); return; }
    const cv = $('camCanvas');
    let busy = false;
    const tick = () => {
      if (!camStream) return;
      camTimer = setTimeout(tick, 240);
      if (busy) return;
      const v = $('camVideo');
      if (!v || !v.videoWidth) return;
      busy = true;
      Promise.resolve()
        .then(() => {
          cv.width = v.videoWidth;
          cv.height = v.videoHeight;
          cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
          return det.detect(cv);
        })
        .then((codes) => {
          busy = false;
          if (!codes || !codes.length) return;
          const text = String(codes[0].rawValue || '');
          const m = /^pb1\|([0-9A-Za-z.\-]+)\|(\d{1,5})\|(\d{6})$/.exec(text);
          if (m) camHit(m[1], Number(m[2]), m[3]);
          else $('camTip').textContent = '这不是每日计划的码';
        })
        .catch(() => { busy = false; });
    };
    tick();
  }


  $('setDiscover').addEventListener('click', () => {
    if (!window.PlanApp || !window.PlanApp.lanStart) { toast('这个版本还不支持'); return; }
    if (lanState().on) {
      window.PlanApp.lanStop();
      toast('已停止被发现');
    } else {
      const port = window.PlanApp.lanStart(ownCode());
      if (!port) { toast('端口被占用，未能开启'); }
      else { lanPush(); toast('已开启，其他设备可搜索到本机'); }
    }
    buzz(6);
    db.settings.discover = lanState().on;
    save(); renderSettings();
    logEvent('action', '允许被发现：' + (lanState().on ? '开' : '关'));
  });
  $('qrRow').addEventListener('click', openQr);
  $('camRow').addEventListener('click', openCam);
  $('camClose').addEventListener('click', closeCam);
  $('camVeil').addEventListener('click', (e) => { if (e.target === $('camVeil')) closeCam(); });
  $('cfmOk').addEventListener('click', commitCfm);
  $('cfmClose').addEventListener('click', closeCfm);
  $('cfmVeil').addEventListener('click', (e) => { if (e.target === $('cfmVeil')) closeCfm(); });
  $('qrClose').addEventListener('click', () => $('qrVeil').classList.remove('show'));
  $('qrVeil').addEventListener('click', (e) => { if (e.target === $('qrVeil')) $('qrVeil').classList.remove('show'); });
  $('lanScanRow').addEventListener('click', openScan);
  $('scanClose').addEventListener('click', () => $('scanVeil').classList.remove('show'));
  $('scanAgain').addEventListener('click', () => openScan());

  // 「允许被发现」由用户点按钮才开，开完顺手刷新当前这个弹层
  function enableDiscover(fromScan) {
    if (!window.PlanApp || !window.PlanApp.lanStart) { toast('这个版本还不支持'); return; }
    if (!lanState().on) {
      const port = window.PlanApp.lanStart(ownCode());
      if (!port) { toast('端口被占用，未能开启'); return; }
    }
    db.settings.discover = true;
    save(); lanPush(); renderLan(); renderSettings(); buzz(6);
    toast('已打开「允许被发现」');
    if (fromScan) {
      $('scanNeed').hidden = true;
      $('scanList').innerHTML = '<div class="tempty">正在搜索…</div>';
      $('scanTip').textContent = '搜索中';
      clearInterval(scanTimer);
      let n = 0;
      scanTimer = setInterval(() => {
        n++;
        renderScanList();
        if (n >= 6) {
          clearInterval(scanTimer);
          let list = [];
          try { list = JSON.parse(window.PlanApp.lanDevices()); } catch (e) {}
          $('scanTip').textContent = list.length ? '搜到 ' + list.length + ' 台' : '没搜到，确认两台在同一个 Wi-Fi';
        }
      }, 500);
      if (window.PlanApp.lanScan) window.PlanApp.lanScan();
    } else {
      $('qrNeed').hidden = true;
      drawQr();
      const st = lanState();
      $('qrTip').textContent = (st.ip || '未连接 Wi-Fi') + ' · ' + fmtCode(ownCode());
    }
  }
  $('qrOpen').addEventListener('click', () => enableDiscover(false));
  $('scanOpen').addEventListener('click', () => enableDiscover(true));
  $('scanVeil').addEventListener('click', (e) => { if (e.target === $('scanVeil')) $('scanVeil').classList.remove('show'); });
  $('pairCodeRow').addEventListener('click', () => {
    db.pairCode = genPairCode();
    save(); renderSettings(); buzz(6);
    if (lanState().on) window.PlanApp.lanStart(db.pairCode);
    if ($('qrVeil').classList.contains('show')) {
      drawQr();
      const st = lanState();
      $('qrTip').textContent = (st.ip || '未连接 Wi-Fi') + ' · ' + fmtCode(ownCode());
    }
    logEvent('action', '更换配对码：' + db.pairCode);
  });
  $('pairClose').addEventListener('click', closePair);
  $('pairOk').addEventListener('click', submitPair);
  $('pairInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitPair(); } });
  $('pairVeil').addEventListener('click', (e) => { if (e.target === $('pairVeil')) closePair(); });

  // ── 按住拖动排序（设置里打开「按住可拖动排序」才生效）
  //    触屏走 touch 事件；桌面/鼠标环境走 mouse 事件，两条腿共用同一套拖动逻辑
  let dg = null, suppressTill = 0;

  function dragBegin(li, y, x) {
    dg = { li, y, x, active: false, base: 0, off: 0 };
    dg.timer = setTimeout(dragStart, 300);
  }
  function dragStart() {
    if (!dg) return;
    const li = dg.li;
    dg.active = true;
    dg.base = li.getBoundingClientRect().top;
    dg.off = dg.y - dg.base;
    li.classList.add('drag');
    document.body.classList.add('dragging');
    buzz(12);
  }
  function dragSwap(ref, where, y) {
    const li = dg.li;
    li.style.transform = 'none';
    if (where === 'after') ref.after(li); else ref.before(li);
    dg.base = li.getBoundingClientRect().top;
    li.style.transform = 'translateY(' + (y - dg.off - dg.base) + 'px)';
  }
  /** 返回 true 表示这次移动已经被拖动手势吃掉了（调用方别再滚动页面） */
  function dragMoveTo(y, x, stop) {
    if (!dg) return false;
    if (!dg.active) {
      if (Math.abs(y - dg.y) > 10 || Math.abs(x - dg.x) > 10) { clearTimeout(dg.timer); dg = null; }
      return false;
    }
    if (stop) stop();
    const li = dg.li;
    li.style.transform = 'translateY(' + (y - dg.off - dg.base) + 'px)';
    const r = li.getBoundingClientRect();
    const c = r.top + r.height / 2;
    const nx = li.nextElementSibling, pv = li.previousElementSibling;
    if (nx && nx.classList && nx.classList.contains('item')) {
      const nr = nx.getBoundingClientRect();
      if (c > nr.top + nr.height / 2) { dragSwap(nx, 'after', y); return true; }
    }
    if (pv && pv.classList && pv.classList.contains('item')) {
      const pr = pv.getBoundingClientRect();
      if (c < pr.top + pr.height / 2) { dragSwap(pv, 'before', y); return true; }
    }
    return true;
  }
  function dragFinish() {
    if (!dg) return;
    clearTimeout(dg.timer);
    const wasActive = dg.active;
    const li = dg.li;
    dg = null;
    if (!wasActive) return;
    li.style.transform = '';
    li.classList.remove('drag');
    document.body.classList.remove('dragging');
    const ids = Array.from($('list').querySelectorAll('li.item')).map((n) => Number(n.dataset.id));
    setOrdByDom(day, ids);
    save();
    suppressTill = Date.now() + 380;
    renderToday();
    buzz(8);
    logEvent('action', '调整顺序：' + ids.join(','));
  }

  function dragTarget(e) {
    const tgt = e.target;
    if (!tgt || !tgt.closest) return null;
    if (tgt.closest('.check,.del')) return null;
    return tgt.closest('li.item');
  }
  $('list').addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const li = dragTarget(e);
    if (!li) return;
    const t = e.touches[0];
    dragBegin(li, t.clientY, t.clientX);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    dragMoveTo(t.clientY, t.clientX, () => e.preventDefault());
  }, { passive: false });
  document.addEventListener('touchend', dragFinish, { passive: true });
  document.addEventListener('touchcancel', dragFinish, { passive: true });

  // 鼠标（电脑浏览器、以及部分 WebView 环境会把注入事件当鼠标）
  $('list').addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const li = dragTarget(e);
    if (!li) return;
    dragBegin(li, e.clientY, e.clientX);
  });
  document.addEventListener('mousemove', (e) => { dragMoveTo(e.clientY, e.clientX, null); });
  document.addEventListener('mouseup', dragFinish);

  // 拖完那一下别顺带把条目点进编辑态
  $('list').addEventListener('click', (e) => {
    if (Date.now() < suppressTill) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  $('list').addEventListener('contextmenu', (e) => e.preventDefault());

  function applyLim(silent) {
    const st = set();
    const v = Math.round(Number($('limCustom').value));
    if (!v || v < LIM_MIN || v > LIM_MAX) {
      if (!silent) toast('填 ' + LIM_MIN + '–' + LIM_MAX + ' 之间的数字');
      return false;
    }
    st.logLimit = v;
    limEditing = false;
    save(); trimLogs(); renderSettings(); buzz(6);
    toast('面板改为保留 ' + v + ' 条');
    logEvent('action', '面板保留条数改为 ' + v);
    return true;
  }
  $('limCustom').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyLim(true); }
  });
  $('limCustom').addEventListener('blur', () => {
    if (limEditing) setTimeout(() => { if (limEditing) applyLim(true); }, 60);
  });

  // 小结自动保存（停手 600ms 落盘）
  let noteTimer = null;
  let noteLogged = '';
  $('noteBox').addEventListener('input', () => {
    const box = $('noteBox'), at = day;
    draftSet({ kind: 'note', day: at, text: box.value });
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      db.notes = db.notes || {};
      const v = box.value.trim();
      if (v) db.notes[at] = box.value; else delete db.notes[at];
      save();
      draftDrop();
      if (at === day) $('noteCount').textContent = v ? v.length + ' 字' : '自动保存';
      // 同一天只记一条，免得边打边存把日志刷满
      if (v && noteLogged !== at) { noteLogged = at; logEvent('action', '写下小结：' + at + ' · ' + v.length + ' 字'); }
    }, 600);
  });
  $('q').addEventListener('input', () => { if (view === 'review') renderHistory(); });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  let sx = 0, sy = 0;
  document.body.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  document.body.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    if (view === 'today' && Math.abs(dx) > 60 && Math.abs(dy) < 50 && !$('veil').classList.contains('show')) {
      day = shift(day, dx < 0 ? 1 : -1); renderToday();
    }
  }, { passive: true });

  // ── 更新 ──
  let updateSilent = false;
  const UP_KEY = 'planbook.updateCheckedAt';
  const UP_FAIL_KEY = 'planbook.updateFailed';

  // 把 Java 抛上来的英文报错翻成人能看懂的一句话
  function friendlyNetError(msg) {
    const s = String(msg || '');
    if (/Unable to resolve host|No address associated|UnknownHost/i.test(s)) return '这台设备解析不了 GitHub 域名';
    if (/timeout|timed out/i.test(s)) return '连接超时，可能被网络拦住了';
    if (/connection closed|connection reset|broken pipe|EOF/i.test(s)) return '连接被中途断开，可能挂了加速/VPN';
    if (/SSL|handshake|cert/i.test(s)) return '安全连接握手失败';
    if (/HTTP 4|HTTP 5|HTTP [0-9]{3}/i.test(s)) return 'GitHub 返回了错误';
    if (/没连上|跳转没给地址/i.test(s)) return s;
    return s ? s.replace(/[_]+/g, ' ').slice(0, 40) : '网络错误';
  }

  window.__updateResult = function (r) {
    const silent = updateSilent;
    updateSilent = false;
    if (!r || !r.ok) {
      const why = friendlyNetError((r && r.error) || '');
      logEvent('error', '检查更新失败：' + why);
      if (!silent) {
        const url = 'https://github.com/xf94666/daybook/releases/latest';
        toast('检查更新失败：' + why + ' · 点此打开发布页', () => {
          logEvent('action', '打开发布页 ' + url);
          try {
            if (window.PlanApp && window.PlanApp.openExternal) window.PlanApp.openExternal(url);
            else window.open(url, '_blank');
          } catch (e) {
            logEvent('error', '打开发布页失败：' + e);
          }
        });
      }
      return;
    }
    if (!r.hasUpdate) {
      logEvent('update', '已是最新版本 ' + (r.current || ''));
      try { localStorage.removeItem(UP_FAIL_KEY); } catch (e) {} // 装成功了，下次回到直装
      try { $('verLine').textContent = '已是最新 ' + (r.current || ''); } catch (e) {}
      if (!silent) toast('已是最新版本 ' + (r.current || ''));
      return;
    }
    logEvent('update', '发现新版本 ' + r.tag);
    try { $('verLine').textContent = '有新版本 ' + r.tag; } catch (e) {}
    // 已经下过同版本的包：不再下一遍，直接拉起安装器
    const local = updLocalInfo();
    if (local && local.has && (!local.tag || local.tag === r.tag)) {
      logEvent('update', '已有同版本安装包，跳过下载直接装：' + r.tag);
      try { $('verLine').textContent = '已下载 ' + r.tag; } catch (e) {}
      toast('用已下载好的 ' + r.tag + ' 安装包，正在打开安装器');
      window.PlanApp.updInstall();   // 直接用那个包，不再走下载
      return;
    }
    const needPick = (() => { try { return !!localStorage.getItem(UP_FAIL_KEY); } catch (e) { return false; } })();
    if (!silent && window.PlanApp) {
      // 默认直接 App 内下载安装；只有上次装失败过，才让用户选下载方式
      try {
        if (needPick && window.PlanApp.update) { logEvent('update', '上次安装失败，改为选择下载方式 ' + r.tag); window.PlanApp.update(r.url, r.tag); }
        else if (window.PlanApp.updateNow) { logEvent('update', '直接 App 内下载 ' + r.tag); window.PlanApp.updateNow(r.url, r.tag); }
        else window.PlanApp.update(r.url, r.tag);
      } catch (e) {
        logEvent('error', '发起更新失败：' + e);
        toast('更新发起失败，请稍后再试');
      }
    } else {
      toast('发现新版本 ' + r.tag + ' · 点此选下载方式', () => {
        if (window.PlanApp) window.PlanApp.update(r.url, r.tag);
      });
    }
  };
  window.__updateFailed = function () {
    logEvent('error', '更新下载或安装失败');
    try { localStorage.setItem(UP_FAIL_KEY, '1'); } catch (e) {}
    toast('安装没完成 · 包留着，再点一次检查更新会直接装它，不用重下');
    const bar = $('upBar');
    if (bar) bar.classList.remove('show');
  };
  // 壳子下完包、交给安装器之前通知一声：告诉用户文件落在哪，以后能直接找到
  window.__updateSaved = function (name, path) {
    logEvent('update', '安装包已保存：' + path);
    try { localStorage.setItem('planbook.gotApk', name + '|' + path); } catch (e) {}
    toast('安装包已存到 ' + path.split('/').slice(-2).join('/') + ' · 没装成再点检查更新就行');
  };
  // 壳子把下载进度推过来，页面上直接显示进度条（通知栏里也会有一条）
  window.__updateProgress = function (pct) {
    const bar = $('upBar'), txt = $('upTxt'), fill = $('upFill');
    if (!bar || !txt || !fill) return;
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    bar.classList.add('show');
    txt.textContent = p >= 100 ? '下载完成 · 正在打开安装器' : '正在下载更新 ' + p + '%';
    fill.style.width = p + '%';
    if (p >= 100) setTimeout(() => bar.classList.remove('show'), 4000);
  };
  // 输入时把底栏和悬浮＋收起来：键盘弹起后它会正好盖在小结输入框上
  const isField = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  document.addEventListener('focusin', (e) => {
    if (!isField(e.target)) return;
    document.body.classList.add('kb');
    // 详情弹层里点输入框时把它滚到可视区中间，别被键盘压住
    if ($('detVeil').classList.contains('show')) {
      setTimeout(() => { try { e.target.scrollIntoView({ block: 'center' }); } catch (err) {} }, 120);
    }
  });
  document.addEventListener('focusout', (e) => { if (isField(e.target)) document.body.classList.remove('kb'); });
  // 以「没有键盘时的视口高度」为基准判断键盘是否还在：adjustResize 会让 innerHeight 一起变小，
  // 用 innerHeight - visualViewport.height 反而永远是 0，判断不出来
  let baseH = window.innerHeight;
  const kbCheck = () => {
    try {
      const h = window.innerHeight;
      if (h > baseH) baseH = h;
      const open = h < baseH - 120;
      document.body.classList.toggle('kbfix', open);
      // 键盘被系统收起了（按返回键）但输入框还留着焦点时，把底栏放回来
      if (!open) {
        document.body.classList.remove('kb');
        // 键盘一收起就把这次编辑收尾：有字就存下，没字（新建空行）就撤掉，
        // 免得输入框停在编辑态让人以为没保存
        if (activeEdit) {
          const a = activeEdit;
          activeEdit = null;
          a.close(String(a.input.value || '').trim().length > 0);
        }
        // 自定义条数：输完把键盘一收就当场生效
        if (limEditing) { try { applyLim(true); } catch (e) {} }
      }
    } catch (e) {}
  };
  window.addEventListener('resize', kbCheck);
  window.addEventListener('orientationchange', () => { setTimeout(() => { baseH = window.innerHeight; kbCheck(); }, 300); });
  kbCheck();
  // 原生壳里可以让 Java 往诊断日志里补一条
  window.__log = function (k, m) { try { logEvent(k, m); } catch (e) {} };

  if (window.PlanApp) {
    try { $('verLine').textContent = '当前 ' + window.PlanApp.version(); } catch (e) {}
    const last = Number(localStorage.getItem(UP_KEY) || 0);
    if (Date.now() - last > 6 * 3600 * 1000) {
      localStorage.setItem(UP_KEY, String(Date.now()));
      setTimeout(() => { updateSilent = true; try { window.PlanApp.check(); } catch (e) {} }, 1500);
    }
  }

  // 「关于项目」：和检查更新分开，就是一条去 GitHub 的入口
  $('relBtn').addEventListener('click', () => {
    const url = 'https://github.com/xf94666/daybook';
    logEvent('action', '打开项目主页');
    try {
      if (window.PlanApp && window.PlanApp.openExternal) window.PlanApp.openExternal(url);
      else window.open(url, '_blank');
    } catch (e) {
      toast('打不开浏览器，链接是 ' + url);
    }
  });

  $('updateBtn').addEventListener('click', () => {
    if (!window.PlanApp) { toast('更新只在 App 内可用'); return; }
    toast('正在检查更新…');
    window.PlanApp.check();
  });
  // 长按「检查更新」直接开项目发布页：想看说明或自己下包时用
  let updHold = 0;
  $('updateBtn').addEventListener('pointerdown', () => {
    updHold = setTimeout(() => {
      const url = 'https://github.com/xf94666/daybook/releases';
      logEvent('action', '长按打开发布页');
      buzz(10);
      try {
        if (window.PlanApp.openExternal) window.PlanApp.openExternal(url);
        else window.open(url, '_blank');
      } catch (e) {}
    }, 520);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
    $('updateBtn').addEventListener(ev, () => clearTimeout(updHold)));

  // ── 时间线页与底栏顺序的交互 ──
  $('recAdd').addEventListener('click', () => { openDetail('rec', null, { isNew: true }); buzz(8); });
  $('recSend').addEventListener('click', () => submitRec(false));
  $('recTxt').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitRec(false); }
  });
  // 长按「记/存」= 跳过一分钟窗口，强制另起一条
  let recHold = 0;
  $('recSend').addEventListener('pointerdown', () => {
    recHold = setTimeout(() => { recHold = 0; buzz(10); submitRec(true); }, 520);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
    $('recSend').addEventListener(ev, () => { if (recHold) clearTimeout(recHold); recHold = 0; }));
  $('linePrev').addEventListener('click', () => { if (!recEditId) closeRec(); day = shift(day, -1); renderLine(); });
  $('lineNext').addEventListener('click', () => { if (!recEditId) closeRec(); day = shift(day, 1); renderLine(); });
  $('rowOrder').addEventListener('click', () => { renderOrd(); $('ordVeil').classList.add('show'); });
  $('rowName').addEventListener('click', () => {
    $('nameTxt').value = set().name || '';
    $('nameAuto').textContent = set().name ? '现在：' + set().name : '留空就用机型名';
    $('nameVeil').classList.add('show');
    setTimeout(() => { try { $('nameTxt').focus(); } catch (e) {} }, 240);
  });
  $('nameClose').addEventListener('click', () => $('nameVeil').classList.remove('show'));
  $('nameVeil').addEventListener('click', (e) => { if (e.target === $('nameVeil')) $('nameVeil').classList.remove('show'); });
  $('nameSave').addEventListener('click', saveDeviceName);
  $('nameTxt').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveDeviceName(); } });

  // 夜间守卫
  $('rowGuard').addEventListener('click', () => { renderGuard(); $('guardVeil').classList.add('show'); guardPoll(true); });
  const closeGuard = () => { $('guardVeil').classList.remove('show'); guardPoll(false); };
  $('guardClose').addEventListener('click', closeGuard);
  $('guardVeil').addEventListener('click', (e) => { if (e.target === $('guardVeil')) closeGuard(); });
  $('guardSwitch').addEventListener('click', () => guardSave({ on: !guardCfg().on }));
  $('guardStart').addEventListener('change', () => guardSave({ start: toMin($('guardStart').value) }));
  $('guardEnd').addEventListener('change', () => guardSave({ end: toMin($('guardEnd').value) }));
  document.querySelectorAll('#guardMode button').forEach((b) => {
    b.addEventListener('click', () => guardSave({ mode: b.dataset.mode }));
  });
  // 临时放行必须长按 1.5 秒：手一滑就放开，等于白设
  let freeTimer = 0, freeDone = false;
  $('guardFree').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    freeDone = false;
    clearTimeout(freeTimer);
    freeTimer = setTimeout(() => {
      freeDone = true;
      const api = guardApi();
      if (!api || !api.guardRelease) { toast('临时放行只在 App 里有效'); return; }
      try { api.guardRelease(10); } catch (err) {}
      toast('放行 10 分钟，到点自动接回来');
      setTimeout(renderGuard, 800);
    }, 1500);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => {
    $('guardFree').addEventListener(ev, () => { if (freeTimer) { clearTimeout(freeTimer); freeTimer = 0; } });
  });
  $('guardFree').addEventListener('click', (e) => {
    e.preventDefault();
    if (!freeDone) toast('长按 1.5 秒才放行');
    freeDone = false;
  });
  // 断网范围：选应用（可搜）
  $('rowScope').addEventListener('click', () => {
    appSel.clear();
    (guardCfg().apps || []).forEach((p) => appSel.add(p));
    $('appSearch').value = '';
    renderAppList();
    $('appVeil').classList.add('show');
    setTimeout(() => { try { $('appSearch').focus(); } catch (e) {} }, 200);
  });
  $('appClose').addEventListener('click', closeApps);
  $('appVeil').addEventListener('click', (e) => { if (e.target === $('appVeil')) closeApps(); });
  $('appSearch').addEventListener('input', renderAppList);
  $('appSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('appSearch').blur(); } });
  $('appSave').addEventListener('click', saveApps);
  // 精准定时：去系统的「闹钟和提醒」里开
  $('rowExact').addEventListener('click', () => {
    if (!(window.PlanApp && window.PlanApp.guardExactAsk)) { toast('这一步只在 App 里能做'); return; }
    try { window.PlanApp.guardExactAsk(); } catch (e) { toast('未能打开设置页'); return; }
    toast('在系统页里允许「每日计划」设置闹钟和提醒，回来就准点了');
  });
  $('ordClose').addEventListener('click', () => $('ordVeil').classList.remove('show'));
  $('ordVeil').addEventListener('click', (e) => { if (e.target === $('ordVeil')) $('ordVeil').classList.remove('show'); });

  // 设备：环境检测 / 存储占用
  $('rowEnv').addEventListener('click', () => { renderEnv(); $('envVeil').classList.add('show'); });
  $('envClose').addEventListener('click', () => $('envVeil').classList.remove('show'));
  $('envVeil').addEventListener('click', (e) => { if (e.target === $('envVeil')) $('envVeil').classList.remove('show'); });
  $('envAgain').addEventListener('click', () => { renderEnv(); toast('已重新检测'); });
  // 一键修复：开平稳模式 + 清缓存 + 重建页面，专治「闪一下、显示不全」
  $('envFix').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    db.settings = Object.assign({}, set(), { lite: true });
    save(); applyLite();
    let freed = 0;
    try {
      if (window.PlanApp && window.PlanApp.clearCache) freed = Number(JSON.parse(window.PlanApp.clearCache()).freed) || 0;
    } catch (err) {}
    logEvent('action', '修复显示：平稳模式开 + 清缓存 ' + freed + ' 字节');
    try { localStorage.removeItem(ERR_KEY); } catch (err) {}
    toast('已开平稳模式、清掉 ' + fmtB(freed) + '，马上重建页面');
    setTimeout(() => {
      if (window.PlanApp && window.PlanApp.reloadPage) window.PlanApp.reloadPage();
      else { btn.disabled = false; location.reload(); }
    }, 650);
  });
  $('envReload').addEventListener('click', () => {
    if (!(window.PlanApp && window.PlanApp.reloadPage)) { toast('重建页面只在 App 内可用'); return; }
    logEvent('action', '手动重建页面');
    window.PlanApp.reloadPage();
  });
  $('liteSwitch').addEventListener('click', () => {
    db.settings = Object.assign({}, set(), { lite: !set().lite });
    save(); applyLite();
    toast(set().lite ? '平稳模式已开 · 背景渐变关掉' : '平稳模式已关');
  });
  // 兼容渲染：交给壳层关掉 WebView 硬件加速，会重建页面
  $('softSwitch').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const on = btn.getAttribute('aria-checked') !== 'true';
    if (!(window.PlanApp && window.PlanApp.setSoftRender)) { toast('兼容渲染只在 App 内可用'); return; }
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    logEvent('action', '兼容渲染 ' + (on ? '开' : '关'));
    toast(on ? '已开兼容渲染，页面重开中' : '已关兼容渲染，页面重开中');
    setTimeout(() => window.PlanApp.setSoftRender(on), 500);
  });
  $('rowStore').addEventListener('click', () => { renderStore(); $('storeVeil').classList.add('show'); });
  $('storeClose').addEventListener('click', () => $('storeVeil').classList.remove('show'));
  $('storeVeil').addEventListener('click', (e) => { if (e.target === $('storeVeil')) $('storeVeil').classList.remove('show'); });
  $('storeClear').addEventListener('click', (e) => clearCacheNow(e.currentTarget));

  // ── 环境检测 / 存储占用 ──
  const fmtB = (b) => {
    const n = Number(b) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return Math.round(n) + ' B';
  };
  const fmtMB = (mb) => {
    const n = Number(mb) || 0;
    return n >= 1024 ? (n / 1024).toFixed(1) + ' GB' : Math.round(n) + ' MB';
  };
  function envData() {
    try {
      if (window.PlanApp && window.PlanApp.envInfo) return JSON.parse(window.PlanApp.envInfo());
    } catch (e) {}
    return { ok: false, model: '浏览器预览', sdk: 0, wvVer: navigator.userAgent };
  }
  function envRow(label, value, hint) {
    const r = document.createElement('div');
    r.className = 'erow';
    const l = document.createElement('span'); l.className = 'elab'; l.textContent = label;
    const box = document.createElement('span'); box.className = 'emain';
    const v = document.createElement('span'); v.className = 'eval'; v.textContent = value == null ? '—' : String(value);
    box.appendChild(v);
    if (hint) {
      const h = document.createElement('span'); h.className = 'ehint'; h.textContent = hint;
      box.appendChild(h);
    }
    r.append(l, box);
    return r;
  }
  function applyLite() {
    const on = !!set().lite;
    document.body.classList.toggle('lite', on);
    const sw = $('liteSwitch');
    if (sw) sw.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  function errList() {
    try {
      const a = JSON.parse(localStorage.getItem(ERR_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function deviceName() {
    try {
      if (window.PlanApp && window.PlanApp.deviceName) return String(window.PlanApp.deviceName() || '');
    } catch (e) {}
    return '';
  }
  function saveDeviceName() {
    const raw = String($('nameTxt').value || '').replace(/["`\\]/g, '').trim().slice(0, 16);
    db.settings = Object.assign({}, set(), { name: raw });
    save();
    try {
      if (window.PlanApp && window.PlanApp.setDeviceName) window.PlanApp.setDeviceName(raw);
    } catch (e) {}
    $('nameVeil').classList.remove('show');
    logEvent('action', '设备名改成「' + (raw || '机型名') + '」');
    renderSettings();
    renderPeers();
    toast(raw ? '设备名改成「' + raw + '」' : '已改回机型名');
  }
  // ── 夜间守卫：时段 + 只提醒/强制断网 + 熬夜统计 ──
  const hm = (m) => pad(Math.floor(Number(m) / 60) % 24) + ':' + pad(Number(m) % 60);
  const toMin = (s) => {
    const p = String(s || '').split(':');
    const h = Number(p[0]), mi = Number(p[1]);
    if (!isFinite(h) || !isFinite(mi)) return 0;
    return clampMin(h * 60 + mi, 0);
  };
  const guardCfg = () => set().guard || SET_DEF.guard;
  function inWin(s, e) {
    const d = new Date();
    const m = d.getHours() * 60 + d.getMinutes();
    if (s === e) return false;
    return s < e ? (m >= s && m < e) : (m >= s || m < e);
  }
  const guardApi = () => (window.PlanApp && window.PlanApp.guardInfo) ? window.PlanApp : null;
  function guardState() {
    const api = guardApi();
    if (!api) return null;
    try { return JSON.parse(api.guardInfo()); } catch (e) { return null; }
  }
  function guardLabel() {
    const g = guardCfg();
    if (!g.on) return '未开启';
    const st = guardState();
    const cut = g.scope === 'picked' && (g.apps || []).length ? ' · ' + g.apps.length + ' 个应用' : '';
    return hm(g.start) + '–' + hm(g.end) + ' · ' + (g.mode === 'remind' ? '只提醒' : '断网') + cut
      + (st && st.live ? ' · 断网中' : '');
  }
  /** 存规则并推给壳层：排闹钟，必要时立刻接管网络 */
  function guardSave(patch) {
    const g = Object.assign({}, guardCfg(), patch || {});
    db.settings = Object.assign({}, set(), { guard: g });
    save();
    let r = 'ok';
    const api = guardApi();
    if (api && api.guardSave) {
      try {
        r = String(api.guardSave(JSON.stringify({
          on: g.on, mode: g.mode, start: g.start, end: g.end,
          scope: g.scope, apps: JSON.stringify(g.apps || []),
        })) || 'ok');
      } catch (e) { r = 'err'; }
    }
    if (r === 'need_start') guardVpn();
    if (g.on && g.mode === 'block' && api && api.guardAsk) {
      try { api.guardAsk(); } catch (e) {}
    }
    logEvent('action', '夜间守卫：' + (g.on ? hm(g.start) + '–' + hm(g.end) + (g.mode === 'remind' ? ' 只提醒' : ' 断网') : '关掉'));
    renderGuard();
    renderSettings();
  }
  /** 现在就把网络接管掉（不在时段内也会断，用于「立即生效」） */
  function guardVpn() {
    const api = guardApi();
    if (!api || !api.guardStart) { toast('断网只在 App 里生效'); return; }
    try {
      const r = String(api.guardStart() || '');
      if (r === 'consent') toast('请在系统弹窗中选择「确定」以授权 VPN');
      else if (r === 'on') toast('守卫已接管网络');
      else if (r === 'err') toast('设备未授权 VPN，断网未生效');
    } catch (e) {}
  }
  function guardNowText() {
    const g = guardCfg(), st = guardState();
    if (!g.on) return '未开启';
    if (st && st.live) return '断网中 · ' + hm(g.end) + ' 自动解除';
    if (st && st.pause > 0) return '临时放行 · 还有 ' + Math.ceil(st.pause / 60000) + ' 分钟';
    if (st && st.inWin) return '在时段内 · ' + (g.mode === 'remind' ? '仅提醒' : '断网未生效');
    return '待生效 · 下次 ' + hm(g.start);
  }
  /** 收工时间：从时间线的记录倒推，凌晨 0–5 点算前一天熬夜 */
  function nightStats() {
    const days = {};
    (db.recs || []).forEach((r) => {
      if (!r || !r.day || !r.at) return;
      const d = new Date(r.at);
      if (isNaN(d.getTime())) return;
      let m = d.getHours() * 60 + d.getMinutes();
      if (m < 300) m += 1440;
      if (!(days[r.day] >= m)) days[r.day] = m;
    });
    const keys = Object.keys(days).sort().slice(-30);
    const vals = keys.map((k) => days[k]);
    const max = vals.length ? Math.max.apply(null, vals) : 0;
    const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
    const late = vals.filter((v) => v > 1410).length;
    return { n: vals.length, max, avg, late };
  }
  const lateHM = (m) => (m >= 1440 ? '次日 ' + hm(m - 1440) : hm(m));
  function renderGuard() {
    const g = guardCfg();
    const sw = $('guardSwitch');
    if (sw) sw.setAttribute('aria-checked', g.on ? 'true' : 'false');
    if ($('guardStart')) $('guardStart').value = hm(g.start);
    if ($('guardEnd')) $('guardEnd').value = hm(g.end);
    document.querySelectorAll('#guardMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === g.mode));
    const rowS = $('rowScope');
    if (rowS) rowS.style.display = g.mode === 'remind' ? 'none' : '';
    const sv = $('scopeVal');
    if (sv) sv.textContent = (g.scope === 'picked' && (g.apps || []).length) ? '已选 ' + g.apps.length + ' 个' : '全部应用';
    // 精准定时没批下来时，提示去开，否则到点可能晚一小时
    const rex = $('rowExact');
    if (rex) {
      let ok = true;
      try { ok = !(window.PlanApp && window.PlanApp.guardExactOk) || window.PlanApp.guardExactOk() !== false; } catch (e) { ok = true; }
      rex.style.display = (ok || g.mode === 'remind') ? 'none' : '';
    }
    const now = $('guardNow');
    if (now) now.textContent = guardNowText();
    const box = $('guardStat');
    if (!box) return;
    box.innerHTML = '';
    const s = nightStats();
    const best = s.n ? lateHM(s.max) : '暂无记录';
    box.append(
      envRow('最晚收工', best, s.n ? '近 ' + s.n + ' 天里最晚的一条记录' : '先在时间线记几条，这里就有数了'),
      envRow('平均收工', s.n ? lateHM(s.avg) : '—'),
      envRow('23:30 后', s.n ? s.late + ' / ' + s.n + ' 天' : '—',
        s.late ? '这几天晚上，网都该断着' : '还不错，都收得住')
    );
  }
  let guardTimer = 0;
  function guardPoll(on) {
    if (guardTimer) { clearInterval(guardTimer); guardTimer = 0; }
    if (!on) return;
    guardTimer = setInterval(() => {
      try { const n = $('guardNow'); if (n) n.textContent = guardNowText(); } catch (e) {}
    }, 2000);
  }

  // 断网范围：列出桌面上的应用，能搜、能多选
  let allApps = null;
  const appSel = new Set();
  function loadApps() {
    if (allApps) return allApps;
    let raw = '[]';
    try { if (window.PlanApp && window.PlanApp.appList) raw = window.PlanApp.appList(); } catch (e) {}
    try { allApps = JSON.parse(raw) || []; } catch (e) { allApps = []; }
    allApps = (Array.isArray(allApps) ? allApps : []).filter((a) => a && a.p);
    allApps.sort((a, b) => String(a.n || a.p).localeCompare(String(b.n || b.p), 'zh'));
    return allApps;
  }
  function updateAppCount() {
    const n = appSel.size;
    $('appCount').textContent = n ? '已选 ' + n + ' 个' : '未选择 · 全部应用';
  }
  function renderAppList() {
    const box = $('appList');
    if (!box) return;
    box.innerHTML = '';
    const list = loadApps();
    if (!list.length) {
      const em = document.createElement('div');
      em.className = 'appempty';
      em.textContent = (window.PlanApp && window.PlanApp.appList) ? '没读到可列的应用' : '应用列表只在 App 里能读，网页预览看不到';
      box.appendChild(em);
      updateAppCount();
      return;
    }
    const q = String($('appSearch').value || '').trim().toLowerCase();
    const hit = list.filter((a) => !q
      || String(a.n || '').toLowerCase().indexOf(q) >= 0
      || String(a.p || '').toLowerCase().indexOf(q) >= 0);
    if (!hit.length) {
      const em = document.createElement('div');
      em.className = 'appempty';
      em.textContent = '没有对得上「' + q + '」的应用';
      box.appendChild(em);
    }
    hit.forEach((a) => {
      const row = document.createElement('div');
      row.className = 'approw' + (appSel.has(a.p) ? ' on' : '');
      const tick = document.createElement('span'); tick.className = 'appbox'; tick.textContent = appSel.has(a.p) ? '✓' : '';
      const nm = document.createElement('span'); nm.className = 'appname'; nm.textContent = String(a.n || a.p);
      const pk = document.createElement('span'); pk.className = 'apppkg'; pk.textContent = String(a.p || '');
      row.append(tick, nm, pk);
      row.addEventListener('click', () => {
        if (appSel.has(a.p)) appSel.delete(a.p); else appSel.add(a.p);
        const on = appSel.has(a.p);
        row.classList.toggle('on', on);
        tick.textContent = on ? '✓' : '';
        updateAppCount();
      });
      box.appendChild(row);
    });
    updateAppCount();
  }
  function saveApps() {
    const apps = Array.from(appSel).slice(0, 60);
    guardSave({ scope: apps.length ? 'picked' : 'all', apps });
    closeApps();
    toast(apps.length ? '已限制 ' + apps.length + ' 个应用' : '未选择应用，按全部处理');
  }
  function closeApps() {
    $('appVeil').classList.remove('show');
    try { $('appSearch').blur(); } catch (e) {}
  }


  function renderEnv() {    const d = envData();
    const box = $('envList');
    if (!box) return;
    box.innerHTML = '';
    const wv = (d.wvVer ? String(d.wvVer).split(' ')[0] : '') || '未知';
    box.append(
      envRow('机型', (d.brand ? d.brand + ' ' : '') + (d.model || '—')),
      envRow('系统', 'Android ' + (d.release || '—') + ' · SDK ' + (d.sdk || '—')),
      envRow('WebView', window.PlanApp ? wv : '—'),
      envRow('屏幕', (d.w ? d.w + ' × ' + d.h + ' dp' : '—') + (d.dpr ? ' · ' + Number(d.dpr).toFixed(2) + 'x' : '')),
      envRow('内存', d.memAvail ? d.memAvail + ' / ' + d.memTotal + ' MB' : '—', d.lowMem ? '偏低' : ''),
      envRow('存储', d.storFree ? fmtMB(d.storFree) + ' / ' + fmtMB(d.storTotal) : '—'),
      envRow('渲染', d.hw === false ? '软件渲染' : '硬件加速'),
      envRow('页面重建', String(d.crashes || 0) + ' 次')
    );
    const tip = $('envTip');
    const errs = errList();
    if (errs.length) {
      const t = new Date(Number(errs[0].t) || Date.now());
      box.append(envRow('上次页面错误',
        String(errs[0].m || '').slice(0, 110),
        pad(t.getMonth() + 1) + '-' + pad(t.getDate()) + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes())));
    }
    if (tip) tip.textContent = errs.length ? '有报错记录' : (window.PlanApp ? '刚刚更新' : '预览模式');
    const sw = $('softSwitch');
    if (sw && window.PlanApp && window.PlanApp.softRender) {
      try { sw.setAttribute('aria-checked', window.PlanApp.softRender() ? 'true' : 'false'); } catch (e) {}
    }
    applyLite();
  }
  function renderStore() {
    const d = envData();
    const box = $('storeList');
    if (!box) return;
    box.innerHTML = '';
    const cache = Number(d.cacheSize) || 0;
    const data = Number(d.dataSize) || 0;
    const apk = Number(d.apkSize) || 0;
    box.append(
      envRow('缓存', fmtB(cache)),
      envRow('数据', fmtB(data)),
      envRow('安装包', fmtB(apk)),
      envRow('合计', fmtB(cache + data + apk)),
      envRow('可用空间', d.storFree ? fmtMB(d.storFree) + ' / ' + fmtMB(d.storTotal) : '—')
    );
    const tip = $('storeTip');
    if (tip) tip.textContent = '清缓存不影响计划和记录';
    const val = $('storeVal');
    if (val) val.textContent = fmtB(cache + data + apk);
  }
  function clearCacheNow(btn) {
    if (!window.PlanApp || !window.PlanApp.clearCache) { toast('清理只在 App 内可用'); return; }
    let freed = 0;
    try { freed = Number(JSON.parse(window.PlanApp.clearCache()).freed) || 0; } catch (e) {}
    logEvent('action', '清缓存，释放 ' + freed + ' 字节');
    renderStore(); renderEnv();
    toast(freed > 0 ? '清掉了 ' + fmtB(freed) : '没什么可清的');
    if (btn) { btn.disabled = true; setTimeout(() => { btn.disabled = false; }, 800); }
  }

  // ═══════════ 长按 / 复制 / 详情页 / 环境提示 ═══════════

  /** 长按 480ms 触发（触屏）；鼠标右键、桌面浏览器也能用，方便测试 */
  function onLongPress(node, fn, ms) {
    let timer = 0, sx = 0, sy = 0, fired = false;
    const stop = () => { if (timer) { clearTimeout(timer); timer = 0; } };
    node.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      if (document.body.classList.contains('dragging')) return;
      const t = e.touches[0];
      sx = t.clientX; sy = t.clientY; fired = false;
      stop();
      timer = setTimeout(() => {
        timer = 0;
        if (document.body.classList.contains('dragging')) return;
        fired = true;
        buzz(10);
        fn();
      }, ms || 480);
    }, { passive: true });
    node.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (Math.abs(t.clientX - sx) > 9 || Math.abs(t.clientY - sy) > 9) stop();
    }, { passive: true });
    node.addEventListener('touchend', stop, { passive: true });
    node.addEventListener('touchcancel', stop, { passive: true });
    // 长按后紧跟的那次 click 直接吃掉，别又跳进详情
    node.addEventListener('click', (e) => {
      if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); }
    }, true);
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); fired = true; fn(); });
  }

  /** 复制文字到剪贴板：WebView 里 execCommand 更稳，不行再退回 clipboard API */
  function copyText(txt, okMsg) {
    const t = String(txt == null ? '' : txt);
    if (!t.trim()) { toast('这里是空的，没东西可复制'); return false; }
    let ok = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, t.length); } catch (e) {}
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
      document.body.classList.remove('kb');
    } catch (e) { ok = false; }
    if (!ok && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(t).then(
          () => toast(okMsg || '已复制到剪贴板'),
          () => toast('这个环境不让自动复制，长按文字自己选一下')
        );
        return true;
      } catch (e) {}
    }
    toast(ok ? (okMsg || '已复制到剪贴板') : '这个环境不让自动复制，长按文字自己选一下');
    return ok;
  }

  const stamp = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  let detCtx = null;

  function detMeta(detCtx_) {
    const k = detCtx_.kind, o = detCtx_.obj;
    if (k === 'plan') {
      return '建于 ' + (stamp(o.createdAt) || cnDate(o.day))
        + ' · ' + (o.done ? '已完成' : '未完成')
        + (o.doneAt ? '（' + stamp(o.doneAt) + '）' : '');
    }
    if (k === 'count') {
      return (o.due ? '截止 ' + cnDate(o.due) + ' · ' + (cdDays(o) === 0 ? '今天到期' : (cdDays(o) > 0 ? '还剩 ' + cdDays(o) + ' 天' : '已过 ' + (-cdDays(o)) + ' 天')) : '未设置日期')
        + ' · ' + (o.done ? '已完成' : '待处理');
    }
    return '记于 ' + cnDate(o.day) + ' ' + hhmm(o.at)
      + (o.upd && o.upd !== o.at ? ' · 最后补到 ' + hhmm(o.upd) : '');
  }

  /** 新建时：标题有字才能点保存 */
  function syncDetSave() {
    const btn = $('detSave');
    if (!btn) return;
    const need = !!(detCtx && detCtx.isNew);
    btn.disabled = need && !$('detTitle').value.trim();
  }

  function openDetail(kind, obj, opts) {
    const isNew = !!(opts && opts.isNew);
    if (!isNew && !obj) return;
    // 详情和「记下这一刻」输入条不同时出现，免得两层叠在一起
    try { if (!$('recBar').hidden) closeRec(); } catch (e) {}
    detCtx = { kind: kind, obj: obj || null, isNew: isNew };
    const isCount = kind === 'count', isRec = kind === 'rec';
    $('detKind').textContent = isNew
      ? (isCount ? '新建倒计时' : (isRec ? '新建记录' : '新建计划'))
      : (isCount ? '倒计时详情' : (isRec ? '这条记录' : '计划详情'));
    $('detTitleRow').hidden = false;
    // 新建时标题栏就是唯一必填项，标签省掉，靠占位符说明
    $('detTitleLab').hidden = isNew;
    $('detTitleLab').textContent = isRec ? '内容' : '标题';
    $('detTitle').placeholder = isRec ? '这一条写什么' : (isCount ? '要倒数的什么事' : '要做的这件事');
    $('detDueRow').hidden = !isCount;
    $('detDueLab').hidden = isNew;
    $('detDoneRow').hidden = !isCount || isNew;
    $('detTitle').value = String(isNew ? ''
      : (isRec ? (obj.text || '') : (isCount ? (obj.title || '') : (obj.content || ''))));
    $('detDueInput').value = (!isNew && isCount) ? String(obj.due || '') : '';
    $('detDone').setAttribute('aria-checked', (!isNew && isCount && obj.done) ? 'true' : 'false');
    $('detNote').value = String(isNew ? '' : (isRec ? (obj.det || '') : (obj.note || '')));
    $('detNoteLab').hidden = isNew;
    $('detNoteLab').textContent = isRec ? '补充说明' : '详细内容';
    $('detNote').placeholder = '详细内容';
    // 倒计时新建时多一行日期，备注收两行，保证键盘弹起时一屏放得下
    $('detNote').rows = (isNew && isCount) ? 2 : 5;
    $('detMeta').hidden = isNew;
    $('detMeta').textContent = isNew ? '' : detMeta(detCtx);
    $('detCopy').hidden = isNew;
    $('detDel').hidden = isNew;
    syncDetSave();
    $('detVeil').classList.add('show');
    document.body.classList.remove('kb');
    // 新建：光标直接落在标题上，进来就能打字
    if (isNew) setTimeout(() => { try { $('detTitle').focus({ preventScroll: true }); } catch (e) {} }, 140);
  }

  function closeDetail() {
    $('detVeil').classList.remove('show');
    document.body.classList.remove('kb');
    detCtx = null;
  }

  /** 把详情页里的输入写回数据；close=false 时只写不关（复制前先用它同步一下） */
  function saveDetail(closeIt) {
    if (!detCtx) return false;
    const kind = detCtx.kind, isNew = detCtx.isNew;
    const title = $('detTitle').value.trim();
    const note = $('detNote').value.trim();
    let obj = detCtx.obj;

    // 新建：标题（记录是「内容」）必填，其余都可以空着
    if (isNew) {
      if (!title) {
        toast(kind === 'count' ? '事项不能留空' : (kind === 'rec' ? '内容不能留空' : '标题不能留空'));
        return false;
      }
      if (kind === 'plan') {
        obj = {
          id: db.nextId++, day: day, content: title.slice(0, 120), note: note.slice(0, 800),
          done: false, createdAt: new Date().toISOString(), ord: nextOrd(day)
        };
        db.items.push(obj);
        save(); renderToday();
        logEvent('action', '添加计划：' + obj.content.slice(0, 30));
      } else if (kind === 'count') {
        const raw = $('detDueInput').value.trim();
        const due = raw ? parseDay(raw) : '';
        if (raw && !due) { toast('日期写成 2026-12-15'); return false; }
        db.countdowns = db.countdowns || [];
        obj = {
          id: db.cdNextId++, title: title.slice(0, 120), due: due,
          remind: true, done: false, note: note.slice(0, 800), createdAt: new Date().toISOString()
        };
        db.countdowns.push(obj);
        save(); renderCount();
        try { syncReminders(); } catch (e) {}
        logEvent('action', '添加倒计时：' + obj.title.slice(0, 30));
      } else {
        obj = {
          id: db.recNextId++, day: day, at: new Date().toISOString(), upd: new Date().toISOString(),
          text: title.slice(0, 300), det: note.slice(0, 600)
        };
        db.recs.push(obj);
        save(); renderLine();
        logEvent('action', '记录一条：' + obj.text.slice(0, 30));
      }
      detCtx.obj = obj;
      detCtx.isNew = false;
      if (closeIt !== false) { closeDetail(); toast('已添加'); buzz(8); }
      return true;
    }

    if (kind === 'rec') {
      if (!title) { toast('内容不能留空'); return false; }
      const t = title.slice(0, 300);
      if (t !== obj.text) { obj.text = t; obj.upd = new Date().toISOString(); }
      obj.det = note.slice(0, 600);
      save();
      renderLine();
      logEvent('action', '补写记录详情：' + String(obj.text).slice(0, 30));
    } else if (kind === 'plan') {
      if (!title) { toast('标题不能留空'); return false; }
      obj.content = title.slice(0, 120);
      obj.note = note.slice(0, 800);
      save();
      renderToday();
      logEvent('action', '改计划详情：' + obj.content.slice(0, 30));
    } else {
      if (!title) { toast('事项不能留空'); return false; }
      const raw = $('detDueInput').value.trim();
      const due = raw ? parseDay(raw) : '';
      if (raw && !due) { toast('日期写成 2026-12-15'); return false; }
      obj.title = title.slice(0, 120);
      obj.due = due;
      obj.note = note.slice(0, 800);
      const doneNow = $('detDone').getAttribute('aria-checked') === 'true';
      if (doneNow !== !!obj.done) {
        obj.done = doneNow;
        obj.doneAt = doneNow ? new Date().toISOString() : null;
      }
      save();
      renderCount();
      try { syncReminders(); } catch (e) {}
      logEvent('action', '改倒计时详情：' + obj.title.slice(0, 30));
    }
    if (closeIt !== false) { closeDetail(); toast('已保存'); buzz(6); }
    return true;
  }

  function copyDetail() {
    if (!detCtx) return;
    saveDetail(false);
    const kind = detCtx.kind, obj = detCtx.obj;
    if (kind === 'plan') {
      const cp = Object.assign({}, obj, {
        id: db.nextId++, content: obj.content, note: obj.note || '',
        done: false, doneAt: null, createdAt: new Date().toISOString(), ord: nextOrd(obj.day)
      });
      db.items.push(cp);
      save(); renderToday();
      logEvent('action', '复制计划：' + obj.content.slice(0, 30));
    } else if (kind === 'count') {
      db.countdowns = db.countdowns || [];
      const cp = Object.assign({}, obj, { id: db.cdNextId++, done: false, doneAt: null, createdAt: new Date().toISOString() });
      db.countdowns.push(cp);
      save(); renderCount();
      logEvent('action', '复制倒计时：' + obj.title.slice(0, 30));
    } else {
      const cp = {
        id: db.recNextId++, day: obj.day, at: obj.at,
        upd: new Date().toISOString(), text: obj.text, det: obj.det || ''
      };
      db.recs.push(cp);
      save(); renderLine();
      logEvent('action', '复制记录：' + String(obj.text).slice(0, 30));
    }
    closeDetail(); toast('已复制一条'); buzz(8);
  }

  function delDetail() {
    if (!detCtx) return;
    const kind = detCtx.kind, obj = detCtx.obj;
    closeDetail();
    if (kind === 'plan') { removeItem(obj); return; }
    if (kind === 'count') {
      const idx = (db.countdowns || []).findIndex((x) => x.id === obj.id);
      if (idx < 0) return;
      const gone = db.countdowns[idx];
      db.countdowns.splice(idx, 1);
      save(); renderCount(); buzz(8);
      logEvent('action', '删除倒计时：' + String(gone.title).slice(0, 30));
      toast('已删除 · 点此撤销', () => {
        db.countdowns.splice(Math.min(idx, db.countdowns.length), 0, gone);
        save(); renderCount(); toast('已恢复');
      });
      return;
    }
    delRec(obj);
  }

  /** 时间线那条的「⋯」：复制 / 编辑 / 删除，一次点开就够 */
  function recMenu(r) {
    const items = [
      { v: 'copy', t: '复制这条' },
      { v: 'edit', t: '就地改文字' },
      { v: 'detail', t: '打开详情 / 补写' },
      { v: 'del', t: '删除这条' }
    ];
    openOpt('这条记录', hhmm(r.at) + ' · ' + (r.det ? '有详情' : '只有正文'), items, '', (v) => {
      if (v === 'copy') {
        const cp = { id: db.recNextId++, day: r.day, at: r.at, upd: new Date().toISOString(), text: r.text, det: r.det || '' };
        db.recs.push(cp); save(); renderLine(); toast('已复制一条'); buzz(8);
      } else if (v === 'edit') {
        openRec(r);
      } else if (v === 'detail') {
        openDetail('rec', r);
      } else if (v === 'del') {
        delRec(r);
      }
    });
  }

  /** 小结立刻落盘（清空/插入时间这类非键入改动用它） */
  function noteCommit() {
    const box = $('noteBox');
    if (!box) return;
    db.notes = db.notes || {};
    const v = box.value.trim();
    if (v) db.notes[day] = box.value; else delete db.notes[day];
    save();
    try { draftDrop(); } catch (e) {}
    $('noteCount').textContent = v ? v.length + ' 字' : '自动保存';
  }

  /** 小结右上角「⋯」 */
  function noteMenu() {
    const note = String($('noteBox').value || '');
    const items = [
      { v: 'copy', t: '复制这篇小结' },
      { v: 'clear', t: '清空（可撤销）' },
      { v: 'time', t: '插入当前时间' }
    ];
    openOpt('小结', note ? note.length + ' 字' : '还是空的', items, '', (v) => {
      if (v === 'copy') { copyText(note, '小结已复制'); }
      else if (v === 'clear') {
        if (!note) { toast('小结本来就空着'); return; }
        const old = note;
        $('noteBox').value = '';
        noteCommit();
        toast('已清空 · 点此撤销', () => { $('noteBox').value = old; noteCommit(); });
      } else if (v === 'time') {
        const www = new Date();
        const t = pad(www.getHours()) + ':' + pad(www.getMinutes()) + ' ';
        if ($('noteBox').value && !/\s$/.test($('noteBox').value)) $('noteBox').value += ' ';
        $('noteBox').value += t;
        noteCommit();
        $('noteBox').focus();
      }
    });
  }

  // ── 环境自检：内核太旧 / 系统太低 / 反复没起来，首页顶部给一条可点的提示
  const ENV_TIP_KEY = 'planbook.envtip';
  const WV_MIN = 90;     // 页面用到 flex gap 等特性，低于 Chromium 90 容易错位
  const SDK_MIN = 26;    // Android 8.0 以下 WebView 常年不更新

  function envWarnSig(d) { return String(d.wvVer || '') + '|' + String(d.sdk || ''); }

  function checkEnvWarn() {
    const bar = $('envWarn');
    if (!bar) return;
    let d = {};
    try { d = envData() || {}; } catch (e) {}
    if (d.ok === false) { bar.hidden = true; return; }   // 浏览器预览不提示
    const sig = envWarnSig(d);
    let skip = '';
    try { skip = localStorage.getItem(ENV_TIP_KEY) || ''; } catch (e) {}
    if (skip === sig) { bar.hidden = true; return; }

    const wv = parseInt(String(d.wvVer || ''), 10) || 0;
    const sdk = Number(d.sdk) || 0;
    let t = '', s = '', fix = '';
    if (sdk && sdk < SDK_MIN) {
      t = '系统版本偏低';
      s = '建议升级系统后再使用';
      fix = 'sys';
    } else if (wv && wv < WV_MIN) {
      t = 'WebView 内核版本偏低';
      s = '建议更新内核，减少显示异常';
      fix = 'wv';
    } else {
      // 渲染进程被系统回收会重建页面，但不影响数据，也不再当作异常来提示
      bar.hidden = true;
      return;
    }
    $('envWarnT').textContent = t;
    $('envWarnS').textContent = s;
    $('envWarnFix').textContent = fix === 'sys' ? '系统设置' : '更新内核';
    $('envWarnFix').dataset.fix = fix;
    bar.hidden = false;
  }

  function envWarnAct() {
    const fix = $('envWarnFix').dataset.fix || 'wv';
    if (fix === 'wv') {
      let ok = false;
      try { ok = !!(window.PlanApp && window.PlanApp.openWebViewUpdate && window.PlanApp.openWebViewUpdate()); } catch (e) { ok = false; }
      toast(ok ? '已打开内核的更新页' : '这个环境没法自动跳转，去应用商店搜「WebView」更新');
      return;
    }
    if (fix === 'sys') {
      let ok = false;
      try { ok = !!(window.PlanApp && window.PlanApp.openSystemUpdate && window.PlanApp.openSystemUpdate()); } catch (e) { ok = false; }
      toast(ok ? '已打开系统更新页' : '去「设置 → 系统更新」里看看');
      return;
    }
    try { if (window.PlanApp && window.PlanApp.clearCache) window.PlanApp.clearCache(); } catch (e) {}
    try { if (window.PlanApp && window.PlanApp.reloadPage) window.PlanApp.reloadPage(); } catch (e) { location.reload(); }
  }

  $('envWarnFix').addEventListener('click', envWarnAct);
  $('envWarnX').addEventListener('click', () => {
    let d = {};
    try { d = envData() || {}; } catch (e) {}
    try { localStorage.setItem(ENV_TIP_KEY, envWarnSig(d)); } catch (e) {}
    $('envWarn').hidden = true;
  });

  // ── 详情页的按钮
  $('detClose').addEventListener('click', closeDetail);
  $('detVeil').addEventListener('click', (e) => { if (e.target === $('detVeil')) closeDetail(); });
  $('detSave').addEventListener('click', () => saveDetail(true));
  $('detCopy').addEventListener('click', copyDetail);
  $('detDel').addEventListener('click', delDetail);
  $('detDone').addEventListener('click', () => {
    const on = $('detDone').getAttribute('aria-checked') === 'true';
    $('detDone').setAttribute('aria-checked', on ? 'false' : 'true');
    buzz(6);
  });
  $('detTitle').addEventListener('input', syncDetSave);
  // 截止日期：手输和点日历都行，离开输入框时顺手归一成 YYYY-MM-DD
  $('detDueBtn').addEventListener('click', () => {
    openPick(parseDay($('detDueInput').value) || '', {
      allowClear: true,
      onPick: (v) => { $('detDueInput').value = v || ''; }
    });
  });
  $('detDueInput').addEventListener('blur', () => {
    const raw = $('detDueInput').value.trim();
    if (!raw) return;
    const d = parseDay(raw);
    if (d) $('detDueInput').value = d;
  });
  $('noteMore').addEventListener('click', noteMenu);
  $('envKernel').addEventListener('click', () => {
    let ok = false;
    try { ok = !!(window.PlanApp && window.PlanApp.openWebViewUpdate && window.PlanApp.openWebViewUpdate()); } catch (e) { ok = false; }
    if (!ok) { try { ok = !!(window.PlanApp && window.PlanApp.openSystemUpdate && window.PlanApp.openSystemUpdate()); } catch (e) { ok = false; } }
    toast(ok ? '已打开更新页，跟着提示装一下' : '这个环境没法自动跳转，去应用商店搜「WebView」更新');
  });
  if (!window.PlanApp) $('envKernel').hidden = true;
  // 只在纯浏览器（开发/自测）里留一个环境自检入口，App 壳里不挂
  if (!window.PlanApp) window.__envCheck = checkEnvWarn;

  restoreDraft();
  applySkin(set().skin);
  applyLite();
  applyTabOrder();
  setView('today');
  // 常驻输入条：回车或点箭头就把这条加到今天
  (function bindQuickAdd() {
    const inp = $('qAdd'), form = $('qForm');
    if (!inp || !form) return;
    const submit = () => {
      const text = (inp.value || '').trim();
      if (!text) { inp.focus(); return; }
      const it = {
        id: db.nextId++, day, content: text.slice(0, 500), done: false,
        createdAt: new Date().toISOString(), ord: nextOrd(day),
      };
      db.items.push(it);
      save();
      inp.value = '';
      renderToday();
      buzz(8);
      const node = document.querySelector('#list li[data-id="' + it.id + '"]');
      if (node) { try { node.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    };
    // 用表单 submit：WebView 里回车走这条路最稳，不依赖 keydown 是否被输入法吃掉
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  })();
  // 首屏画完再查环境，别拖慢启动
  setTimeout(() => { try { checkEnvWarn(); } catch (e) {} }, 600);
  syncLanBoot();
  syncReminders();
  // 到点还在用：行吧，先嘴上劝一句（真管人靠断网那档）
  setTimeout(() => {
    try {
      const g = guardCfg();
      if (g.on && g.mode === 'remind' && inWin(g.start, g.end)) {
        toast('已过 ' + hm(g.start) + '，请记录今日小结');
      }
    } catch (e) {}
  }, 1500);
  window.addEventListener('resize', fitPad);
  window.addEventListener('orientationchange', () => setTimeout(fitPad, 260));
  if (window.ResizeObserver) new ResizeObserver(fitPad).observe(document.getElementById('bottom'));

  // 只在浏览器里注册 Service Worker；App 壳里页面读的是 APK 内 assets，
  // 注册 SW 反而会缓存住旧页面，导致更新后还是老界面
  if ('serviceWorker' in navigator && !window.PlanApp) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }

  // 通知原生壳撤掉「正在加载」遮罩；没及时撤会被壳超时接管
  } catch (err) {
    // 初始化中途抛错也不能让页面停在空白：记下来，再把兜底提示放出来
    recordErr('boot', err && (err.stack || err.message || String(err)));
    try {
      const w = document.getElementById('bootWarn');
      if (w) w.style.display = 'flex';
    } catch (e) {}
  }
  if (window.PlanApp && window.PlanApp.ready) {
    try { window.PlanApp.ready(); } catch (e) {}
    try { if (typeof bootReport === 'function') bootReport(); } catch (e) {}
  }
})();




