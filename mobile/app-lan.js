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
      analyses: db.analyses || [],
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
    take(addMissing(db.analyses = db.analyses || [], remote.analyses, 'id'));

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
    count(db.analyses, remote.analyses, 'id');
    return JSON.stringify({ added: added, changed: changed });
  };

  function localCount() {
    const db = TJ.db;
    return ['events', 'todos', 'journals', 'categories', 'tags', 'todoGroups', 'plans', 'chains']
      .reduce((s, k) => s + ((db[k] || []).length), 0);
  }

  /** 本机配对码：只在「用配对码连接」这种方式里用，没有码也能连 */
  function code() {
    let c = String((TJ.db.meta && TJ.db.meta.lanCode) || '');
    if (!/^\d{6}$/.test(c)) {
      c = String(Math.floor(100000 + Math.random() * 900000));
      TJ.db.meta.lanCode = c;
      M.commit(TJ.db, ['meta']);
    }
    return c;
  }

  /** 三个方向：默认「我向它传」，也就是单向发送 */
  const DIRS = [
    { key: 'push', name: '我向它传', icon: 'send', sub: '把本机的数据发给它，本机不改动。它要自己点允许才会写入。' },
    { key: 'pull', name: '它向我传', icon: 'down', sub: '只把它的数据合并到本机，本机数据不会发出去。它那边会先弹「允许读取」。' },
    { key: 'both', name: '双向同步', icon: 'sort', sub: '先请它允许读取，合并后再请它允许写入；两边各确认一次。' },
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
      try { ok = !!P.lanStart(code()); } catch (e) { ok = false; }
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
        TJ.rowHtml({ title: '配对码', sub: '只有对方选「用配对码连接」时才需要，也可以不用码直接连', value: code(), act: 'lan:newcode' }) +
        TJ.rowHtml({ title: '本机地址', value: (me.ip || '未连接 Wi-Fi') + (me.port ? ':' + me.port : '') }) +
        TJ.rowHtml({ title: '对外显示名称', sub: '点这里修改；登录云同步后跟随账号名称', value: TJ.accName(), act: 'ac:open' }) +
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
        '<div class="dim pad">两种连法：选「配对码」就核对本机显示的 6 位数字；选「对方确认」不需要码，对方会在自己设备上弹确认。读写都要确认：读走整份数据前、写入本机前，都会先问你。删除操作暂不同步。</div>' +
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

  /** 换一个配对码；正在被发现就重启服务，让 /info 公布新码 */
  TJ.ACT['lan:newcode'] = () => {
    TJ.db.meta.lanCode = String(Math.floor(100000 + Math.random() * 900000));
    M.commit(TJ.db, ['meta']);
    if (TJ.db.settings.discover) {
      try { P.lanStop(); P.lanStart(TJ.db.meta.lanCode); } catch (e) { }
    }
    TJ.toast('已换配对码');
    TJ.render();
  };

  function dirOf(key) { return DIRS.filter((d) => d.key === key)[0] || DIRS[0]; }

  /** 连上设备后：选方向 + 选连接方式（配对码 / 对方确认），默认单向发送、默认用码 */
  function openPickSheet() {
    const pick = TJ.state.lanPick || {};
    const dir = TJ.state.lanDir || 'push';
    const way = TJ.state.lanWay || 'code';
    const kept = TJ.state.lanCodeInput || '';
    const list = DIRS.map((d) =>
      '<button class="lan-dir' + (dir === d.key ? ' on' : '') + '" data-act="lan:dir" data-arg="' + d.key + '">' +
      '<span class="lan-dir-ic">' + TJ.icon(d.icon, 18) + '</span>' +
      '<span class="lan-dir-m"><b>' + d.name + '</b><i>' + d.sub + '</i></span>' +
      '<span class="lan-dir-ck">' + TJ.icon('check', 16) + '</span></button>').join('');
    const ways = '<div class="lan-ways">' +
      '<button class="lan-way' + (way === 'code' ? ' on' : '') + '" data-act="lan:way" data-arg="code">' +
      '<b>用配对码连接</b><i>核对对方设备上显示的 6 位数字</i></button>' +
      '<button class="lan-way' + (way === 'confirm' ? ' on' : '') + '" data-act="lan:way" data-arg="confirm">' +
      '<b>不用码，对方确认</b><i>直接连，对方在自己设备上点允许才写入</i></button></div>';
    const codeBox = way === 'code'
      ? '<div class="fm-row"><label>配对码</label><input id="lanCode" inputmode="numeric" maxlength="6" placeholder="对方设备上的 6 位数字" value="' + TJ.esc(kept) + '"></div>'
      : '<div class="lan-nocode">' + TJ.icon('info', 16) + '<span>不需要配对码。对方会在自己的设备上看到确认框，点了允许才写入。</span></div>';
    const hint = dir === 'push' ? '本机数据只发出去、不改动。' : '先读出对方数据、算清影响多少条，再让你确认。';
    TJ.openSheet('<div class="sheet-head"><span>连接到「' + TJ.esc(pick.name || '设备') + '」</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="lan-dirs">' + list + '</div>' +
      '<div class="lan-sec-h">连接方式</div>' + ways + codeBox +
      '<div class="dim pad">' + hint + '</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="lan:go">继续</button></div>', { cls: 'picker' });
  }

  /** 本机执行前的确认弹层：会写本机的一律红色危险按钮 */
  function confirmSheet(dir, added, changed) {
    const pick = TJ.state.lanPick || {};
    const total = localCount();
    let body, yes, danger;
    if (dir === 'push') {
      body = '把本机的 ' + total + ' 项数据发给「' + pick.name + '」。\n\n本机不改动；它要点允许才写入。';
      yes = '发送'; danger = false;
    } else if (dir === 'pull') {
      body = '从「' + pick.name + '」接收：新增 ' + added + ' 项、更新 ' + changed + ' 项，共 ' + (added + changed) + ' 项受影响。\n\n更新会覆盖本机同一条记录。本机数据不会发出去。';
      yes = '确认接收'; danger = true;
    } else {
      body = '双向同步：先接收（新增 ' + added + '，更新 ' + changed + '），再把本机 ' + total + ' 项发回去。\n\n发回去那一步它还会再确认一次。';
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
    TJ.state.lanWay = TJ.state.lanWay || 'code';
    openPickSheet();
  };

  TJ.ACT['lan:dir'] = (arg) => {
    TJ.state.lanDir = arg;
    openPickSheet();
  };

  TJ.ACT['lan:way'] = (arg) => {
    const inp = TJ.$('#lanCode');
    if (inp) TJ.state.lanCodeInput = String(inp.value || '');
    TJ.state.lanWay = arg;
    openPickSheet();
  };

  TJ.ACT['lan:go'] = () => {
    const pick = TJ.state.lanPick;
    if (!pick) { TJ.toast('请先选择设备'); return; }
    const dir = TJ.state.lanDir || 'push';
    const way = TJ.state.lanWay || 'code';
    const inp = TJ.$('#lanCode');
    if (inp) TJ.state.lanCodeInput = String(inp.value || '').trim();
    const c = way === 'code' ? String(TJ.state.lanCodeInput || '') : '';
    if (way === 'code' && !/^\d{6}$/.test(c)) { TJ.toast('请输入对方设备上的 6 位配对码'); return; }
    TJ.closeSheet();
    // 不管哪个方向都先预检：用码时顺便核对配对码；要读数据的两个方向会先请对方在它设备上点「允许读取」
    const readDir = dir !== 'push';
    TJ.toast(way === 'code' ? (readDir ? '正在核对配对码，对方设备上会弹「允许读取」' : '正在核对配对码…') : (readDir ? '已在对方设备上请求读取，等对方点允许…' : '正在连接对方设备…'));
    try { P.lanPreview(pick.host, pick.port, c, dir); } catch (e) { TJ.toast('无法发起连接'); return; }
    waitDone((st) => {
      if (st.state !== 'previewed') {
        const err = st.err || '';
        TJ.toast(err === 'code' ? '配对码不对，请核对对方设备上显示的数字'
          : (err === 'reject' ? '对方拒绝读取，或没有在它设备上点「允许读取」'
            : (err === 'net' ? '连不上对方设备，确认同一 Wi-Fi 且已开启同步' : ('连接失败：' + (err || '网络错误')))));
        return;
      }
      let cnt = { added: 0, changed: 0 };
      try { cnt = JSON.parse(window.__lanPreview(st.json || '{}')); } catch (e) { }
      confirmSheet(dir, cnt.added || 0, cnt.changed || 0);
    }, 100, ['previewed']);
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

  /* 被动接收：原生收到数据会先挂起；读和写都要本机点一下 */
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
    const isRead = pd.kind === 'read';
    if (isRead) {
      TJ.dialog({
        title: '「' + from + '」想读取你的数据',
        html: '<div class="lan-confirm">' +
          '它会把你这边的记录整份读走：事件、待办、分类、标签、计划。不改动内容。' +
          (pd.op === 'both' ? '<br>双向同步先读后写，写入前会再问你一次。' : '') +
          '</div>',
        buttons: [
          { text: '拒绝', act: 'lan:import:deny', arg: pd.id },
          { text: '允许读取', act: 'lan:import:allow', arg: pd.id, primary: true },
        ],
      });
      return;
    }
    TJ.dialog({
      title: '「' + from + '」请求写入',
      danger: true,
      html: '<div class="lan-confirm">' +
        '受影响 ' + affected + ' 项：新增 <b>' + added + '</b>、更新 <b>' + changed + '</b>。' +
        (changed ? '<br>更新是拿对方的数据覆盖同一条记录。' : '') +
        '</div>',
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
      try { P.lanStart(code()); } catch (e) { }
    }
  };
})();
