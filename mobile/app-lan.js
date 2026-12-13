/*! 每日计划 · 局域网同步
 *  v2：删掉配对码，进入页面即自动开启「允许被发现」，连上设备后先选方向，
 *      任何写入本机的动作都要在本机确认，并说明对方在做什么、会影响多少条。
 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M, P = TJ.P;

  function pack(db) {
    return JSON.stringify({
      v: 2,
      events: db.events || [],
      todos: db.todos || [],
      journals: db.journals || [],
      categories: db.categories || [],
      tags: db.tags || [],
      todoGroups: db.todoGroups || [],
      plans: db.plans || [],
      chains: db.chains || [],
      noteHistory: db.noteHistory || [],
    });
  }

  function push(db) {
    if (!P || !P.has || !P.has('lanSetSnapshot')) return;
    try { P.lanSetSnapshot(pack(db || TJ.db)); } catch (e) { }
  }
  window.PlanLanPush = push;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function addMissing(local, remote, key, onChange) {
    let added = 0, changed = 0;
    (remote || []).forEach((r) => {
      if (!r || !r[key]) return;
      const hit = local.find((x) => x && x[key] === r[key]);
      if (!hit) {
        const item = clone(r);
        if (onChange) onChange(item);
        local.push(item); added++;
      } else if (r.updatedAt && hit.updatedAt && r.updatedAt > hit.updatedAt) {
        Object.assign(hit, clone(r)); changed++;
      }
    });
    return { added: added, changed: changed };
  }

  window.__lanMerge = function (payload) {
    let remote;
    try { remote = JSON.parse(payload || '{}'); } catch (e) { return JSON.stringify({ json: '', added: 0, changed: 0 }); }
    const db = TJ.db;
    let added = 0, changed = 0;
    const take = (r) => { added += r.added; changed += r.changed; };

    // 先父后子，避免子待办的 parentId 暂时找不到父级
    const remoteTodos = (remote.todos || []).slice().sort((a, b) => (a.parentId ? 1 : 0) - (b.parentId ? 1 : 0));
    take(addMissing(db.events = db.events || [], remote.events, 'id'));
    take(addMissing(db.todos = db.todos || [], remoteTodos, 'id'));
    take(addMissing(db.journals = db.journals || [], remote.journals, 'id'));
    take(addMissing(db.categories = db.categories || [], remote.categories, 'id'));
    take(addMissing(db.tags = db.tags || [], remote.tags, 'id'));
    take(addMissing(db.todoGroups = db.todoGroups || [], remote.todoGroups, 'id'));
    take(addMissing(db.plans = db.plans || [], remote.plans, 'id'));
    take(addMissing(db.chains = db.chains || [], remote.chains, 'id'));

    const nh = db.noteHistory = db.noteHistory || [];
    (remote.noteHistory || []).forEach((x) => {
      const s = typeof x === 'string' ? x : JSON.stringify(x);
      if (!nh.some((y) => (typeof y === 'string' ? y : JSON.stringify(y)) === s)) { nh.push(clone(x)); added++; }
    });

    M.normalize(db);
    M.commit(db);
    if (TJ.state && TJ.state.bootReady) TJ.render();
    return JSON.stringify({ json: pack(db), added: added, changed: changed });
  };

  /** 只算「会新增 / 更新多少」，不写库，给接收方确认弹窗用 */
  window.__lanPreview = function (payload) {
    let remote;
    try { remote = JSON.parse(payload || '{}'); } catch (e) { return JSON.stringify({ added: 0, changed: 0 }); }
    const db = TJ.db;
    let added = 0, changed = 0;
    const count = (local, arr, key) => {
      const r = addMissing((local || []).slice(), arr, key);
      added += r.added; changed += r.changed;
    };
    count(db.events, remote.events, 'id');
    count(db.todos, remote.todos, 'id');
    count(db.journals, remote.journals, 'id');
    count(db.categories, remote.categories, 'id');
    count(db.tags, remote.tags, 'id');
    count(db.todoGroups, remote.todoGroups, 'id');
    count(db.plans, remote.plans, 'id');
    count(db.chains, remote.chains, 'id');
    return JSON.stringify({ added: added, changed: changed });
  };

  function localCount() {
    const db = TJ.db;
    return ['events', 'todos', 'journals', 'categories', 'tags', 'todoGroups', 'plans', 'chains']
      .reduce((s, k) => s + ((db[k] || []).length), 0);
  }

  /** 三个方向：默认「我向它传」，也就是单向发送 */
  const DIRS = [
    { key: 'push', name: '我向它传', icon: 'send', sub: '把本机的数据发给它，本机不改动。它要自己点允许才会写入。' },
    { key: 'pull', name: '它向我传', icon: 'down', sub: '只把它的数据合并到本机，本机数据不会发出去。' },
    { key: 'both', name: '双向同步', icon: 'sort', sub: '先接收它的数据，再把合并结果发回去；两边各确认一次。' },
  ];

  function status() { try { return P.lanStatus() || {}; } catch (e) { return {}; } }
  function self() { try { return P.lanSelf() || {}; } catch (e) { return {}; } }

  function waitDone(done, tries, accept) {
    const ok = accept || [];
    let n = 0;
    const tick = () => {
      const st = status();
      if (st.state === 'done' || st.state === 'fail' || ok.indexOf(st.state) >= 0) { done(st); return; }
      if (++n > (tries || 40)) { done({ state: 'fail', err: 'timeout' }); return; }
      setTimeout(tick, 350);
    };
    setTimeout(tick, 250);
  }

  /** 真正把「允许被发现」打开；失败返回 false */
  function arm() {
    const s = TJ.db.settings;
    if (s.discover) return true;
    let ok = true;
    // 浏览器预览里没有原生桥，就只把开关记下来
    if (P && P.has && P.has('lanStart')) {
      try { ok = !!P.lanStart(''); } catch (e) { ok = false; }
    }
    if (!ok) return false;
    s.discover = true;
    M.commit(TJ.db, ['settings']);
    return true;
  }

  TJ.pages.lanSync = {
    render: function () {
      const s = TJ.db.settings;
      const me = self();
      const on = !!s.discover;
      const devices = TJ.state.lanDevices || [];
      const peers = (TJ.db.meta.peers || []);
      const devRow = (d) => '<div class="row tap" data-act="lan:pick" data-arg="' + TJ.esc(d.host + '|' + d.port + '|' + (d.name || '')) + '">' +
        '<div class="row-m"><div class="row-t">' + TJ.icon('link', 18) + ' ' + TJ.esc(d.name || d.host) + '</div>' +
        '<div class="row-s">' + TJ.esc(d.host) + (d.port ? ':' + d.port : '') + '</div></div><div class="row-v">' + TJ.icon('right', 16) + '</div></div>';
      const body = '<div class="tl-body">' +
        '<div class="card"><div class="cd-h"><span>本机</span></div>' +
        TJ.rowHtml({ title: '允许被发现', sub: on ? '同一 Wi-Fi 下的设备现在可以搜到本机' : '关掉后其他设备搜不到本机', right: TJ.switchHtml(on, 'lan:toggle') }) +
        TJ.rowHtml({ title: '本机地址', value: (me.ip || '未连接 Wi-Fi') + (me.port ? ':' + me.port : '') }) +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>附近设备</span><button class="btn-mini" data-act="lan:scan">搜索</button></div>' +
        (devices.length ? devices.map(devRow).join('')
          : '<div class="dim pad">点「搜索」查找同一 Wi-Fi 下开着局域网同步的设备。</div>') +
        '</div>' +
        (peers.length ? '<div class="card"><div class="cd-h"><span>已配对</span></div>' +
          peers.map((p) => '<div class="row"><div class="row-m tap" data-act="lan:pick" data-arg="' + TJ.esc((p.host || '') + '|' + (p.port || '') + '|' + (p.name || '')) + '">' +
            '<div class="row-t">' + TJ.esc(p.name || p.host || '设备') + '</div>' +
            '<div class="row-s">' + TJ.esc((p.host || '') + (p.port ? ':' + p.port : '')) + '</div></div>' +
            '<button class="btn-mini" data-act="lan:peer:del" data-arg="' + TJ.esc(p.host || '') + '">移除</button></div>').join('') + '</div>' : '') +
        '<div class="dim pad">默认是单向发送；不管哪个方向，只要会写进本机，本机都会先弹出确认，并告诉你有多少条会受影响。删除操作暂不同步。</div>' +
        '</div>';
      return TJ.pageHead('局域网同步') + body;
    },
    /** 进入这个页面就自动开启「允许被发现」，手动关掉后不再自动拉起 */
    after: function () {
      if (!TJ.state.lanArm || TJ.db.settings.discover) return;
      TJ.state.lanArm = false;
      if (arm()) TJ.render();
      else TJ.toast('局域网启动失败，请检查 Wi-Fi');
    },
  };

  // 每次进入局域网页面时重新武装一次「自动开启」
  const _pushPage = TJ.pushPage;
  TJ.pushPage = function (name, params) {
    if (name === 'lanSync') TJ.state.lanArm = true;
    return _pushPage.apply(TJ, arguments);
  };

  TJ.ACT['lan:toggle'] = () => {
    const s = TJ.db.settings;
    if (s.discover) {
      try { P.lanStop(); } catch (e) { }
      s.discover = false;
      TJ.state.lanArm = false;   // 手动关掉就别再自动打开
    } else {
      if (!arm()) { TJ.toast('局域网启动失败'); return; }
    }
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };

  TJ.ACT['lan:scan'] = () => {
    if (!arm()) { TJ.toast('局域网启动失败，请检查 Wi-Fi'); return; }
    try { P.lanScan(); } catch (e) { }
    TJ.state.lanDevices = [];
    TJ.render();
    let n = 0;
    const tick = () => {
      try { TJ.state.lanDevices = P.lanDevices() || []; } catch (e) { }
      TJ.render();
      if (++n < 8) setTimeout(tick, 500);
    };
    setTimeout(tick, 500);
  };

  function rememberPeer(pick) {
    if (!pick) return;
    const p = (TJ.db.meta.peers || []).filter((x) => x.host !== pick.host);
    p.push({ name: pick.name, host: pick.host, port: pick.port, at: Date.now() });
    TJ.db.meta.peers = p;
    M.commit(TJ.db, ['meta']);
  }

  function dirOf(key) { return DIRS.filter((d) => d.key === key)[0] || DIRS[0]; }

  /** 连上设备后选方向：默认单向发送，不填任何码 */
  function openPickSheet() {
    const pick = TJ.state.lanPick || {};
    const dir = TJ.state.lanDir || 'push';
    const list = DIRS.map((d) =>
      '<button class="lan-dir' + (dir === d.key ? ' on' : '') + '" data-act="lan:dir" data-arg="' + d.key + '">' +
      '<span class="lan-dir-ic">' + TJ.icon(d.icon, 18) + '</span>' +
      '<span class="lan-dir-m"><b>' + d.name + '</b><i>' + d.sub + '</i></span>' +
      '<span class="lan-dir-ck">' + TJ.icon('check', 16) + '</span></button>').join('');
    TJ.openSheet('<div class="sheet-head"><span>连接到「' + TJ.esc(pick.name || '设备') + '」</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="lan-dirs">' + list + '</div>' +
      '<div class="dim pad">' + (dir === 'push' ? '本机数据只发出去、不改动；对方会自己确认。' : '接下来会先读出对方数据、算清影响多少条，再让你确认。') + '</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="lan:go">继续</button></div>', { cls: 'picker' });
  }

  /** 本机执行前的确认弹层：会写本机的一律红色危险按钮 */
  function confirmSheet(dir, added, changed) {
    const pick = TJ.state.lanPick || {};
    const total = localCount();
    let body, yes, danger;
    if (dir === 'push') {
      body = '把本机的 ' + total + ' 项数据单向发给「' + pick.name + '」。\n\n本机不会被改动；对方要在它自己的设备上点「允许写入」才会生效。';
      yes = '发送'; danger = false;
    } else if (dir === 'pull') {
      body = '从「' + pick.name + '」接收数据并合并：新增 ' + added + ' 项，更新 ' + changed + ' 项，共 ' + (added + changed) + ' 项会受到影响。\n\n更新是用对方的数据覆盖本机同一条记录，属于危险操作。本机数据不会发出去。';
      yes = '确认接收'; danger = true;
    } else {
      body = '双向同步：先接收对方数据（新增 ' + added + '，更新 ' + changed + '），再把合并结果（本机 ' + total + ' 项）发回去。\n\n本机这里会写入，对方那边也要再确认一次。';
      yes = '确认双向同步'; danger = true;
    }
    TJ.dialog({
      title: dir === 'push' ? '确认发送' : '确认写入本机',
      html: '<div class="lan-confirm">' + TJ.esc(body).replace(/\n/g, '<br>') + '</div>',
      danger: danger,
      buttons: [
        { text: '取消', act: 'dlg:close' },
        { text: yes, act: 'lan:apply', arg: dir, danger: danger, primary: !danger },
      ],
    });
  }

  TJ.ACT['lan:pick'] = (arg) => {
    const p = String(arg).split('|');
    TJ.state.lanPick = { host: p[0], port: +p[1] || 0, name: p[2] || p[0] };
    TJ.state.lanDir = TJ.state.lanDir || 'push';
    openPickSheet();
  };

  TJ.ACT['lan:dir'] = (arg) => {
    TJ.state.lanDir = arg;
    openPickSheet();
  };

  TJ.ACT['lan:go'] = () => {
    const pick = TJ.state.lanPick;
    if (!pick) { TJ.toast('请先选择设备'); return; }
    const dir = TJ.state.lanDir || 'push';
    TJ.closeSheet();
    if (dir === 'push') { confirmSheet(dir, 0, 0); return; }
    // 要接收就先拉一份对方快照，算清楚新增/更新多少再让用户确认
    TJ.toast('正在读取对方数据…');
    try { P.lanPreview(pick.host, pick.port, ''); } catch (e) { TJ.toast('无法发起预检'); return; }
    waitDone((st) => {
      if (st.state !== 'previewed' || !st.json) { TJ.toast('读取失败：' + (st.err || '网络错误')); return; }
      let cnt = { added: 0, changed: 0 };
      try { cnt = JSON.parse(window.__lanPreview(st.json)); } catch (e) { }
      confirmSheet(dir, cnt.added || 0, cnt.changed || 0);
    }, 60, ['previewed']);
  };

  TJ.ACT['lan:apply'] = (arg) => {
    const pick = TJ.state.lanPick;
    const dir = arg || 'push';
    if (!pick) { TJ.closeSheet(); TJ.toast('设备已失联，请重新搜索'); return; }
    TJ.closeSheet();
    TJ.toast('正在同步…');
    try { P.lanApply(dir); } catch (e) { TJ.toast('无法发起同步'); return; }
    waitDone((st) => {
      if (st.state === 'done') {
        if (dir !== 'pull') rememberPeer(pick);
        const added = st.added || 0;
        TJ.toast(dir === 'push' ? ('已发送，对方接受 ' + added + ' 项') : ('同步完成，合并 ' + added + ' 项'));
      } else {
        const err = st.err || '网络错误';
        TJ.toast(err === 'push' ? '对方拒绝或未确认' : ('同步失败：' + err));
      }
      TJ.render();
    }, 130);
  };

  /** 对方在做什么 */
  function opText(op) {
    if (op === 'both') return '想和你双向同步，会先拉取你的数据，再把合并结果发过来';
    if (op === 'pull') return '想读取你的数据';
    return '想把数据单向发送给你';
  }

  /* 被动接收：原生收到数据会先挂起，这里轮询到 pending 就弹确认 */
  let lanPendingSeen = '';
  function pollPending() {
    if (!TJ.state || !TJ.state.bootReady) return;
    if (TJ.state.sheet) return;
    const st = status();
    const pd = st && st.pending;
    if (!pd || !pd.id || pd.id === lanPendingSeen) return;
    lanPendingSeen = pd.id;
    const from = pd.from || '另一台设备';
    const added = pd.added || 0, changed = pd.changed || 0;
    const affected = added + changed;
    TJ.dialog({
      title: '「' + from + '」请求同步',
      danger: true,
      html: '<div class="lan-confirm">' +
        '对方正在做的事：' + TJ.esc(opText(pd.op)) + '。<br><br>' +
        '如果允许，本机会新增 <b>' + added + '</b> 项、更新 <b>' + changed + '</b> 项，共 ' + affected + ' 项受影响。' +
        (changed ? '<br>更新是用对方的数据覆盖本机同一条记录。' : '') +
        '<br><br>在你点允许之前，不会写入任何内容。</div>',
      buttons: [
        { text: '拒绝', act: 'lan:import:deny', arg: pd.id },
        { text: '允许写入', act: 'lan:import:allow', arg: pd.id, danger: true },
      ],
    });
  }
  setInterval(pollPending, 1200);

  TJ.ACT['lan:import:allow'] = (arg) => {
    TJ.closeSheet();
    try { P.lanImportAllow(arg, true); } catch (e) { }
    TJ.toast('已允许写入');
  };

  TJ.ACT['lan:import:deny'] = (arg) => {
    TJ.closeSheet();
    try { P.lanImportAllow(arg, false); } catch (e) { }
    TJ.toast('已拒绝写入');
  };

  TJ.ACT['lan:peer:del'] = (arg) => {
    TJ.db.meta.peers = (TJ.db.meta.peers || []).filter((p) => p.host !== arg);
    M.commit(TJ.db, ['meta']);
    TJ.render();
  };

  TJ.lanBoot = function () {
    push(TJ.db);
    if (TJ.db.settings.discover) {
      try { P.lanStart(''); } catch (e) { }
    }
  };
})();
