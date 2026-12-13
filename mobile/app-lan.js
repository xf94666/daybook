/*! 每日计划 · 局域网同步
 *  旧版设置页里的「附近设备 / 配对码」在 v2 重写时丢了页面层，这里接回。
 *  原生 LanSync 仍然负责广播、HTTP 传输和调用页面的 __lanMerge。
 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M, P = TJ.P;

  function code() {
    let c = String((TJ.db.meta && TJ.db.meta.lanCode) || '');
    if (!/^\d{6}$/.test(c)) {
      c = String(Math.floor(100000 + Math.random() * 900000));
      TJ.db.meta.lanCode = c;
      M.commit(TJ.db, ['meta']);
    }
    return c;
  }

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

  function dirName(d) {
    return d === 'pull' ? '从对方接收' : (d === 'both' ? '双向合并' : '发送给对端');
  }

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

  TJ.pages.lanSync = {
    render: function () {
      const s = TJ.db.settings;
      const me = self();
      const on = !!s.discover;
      const c = code();
      const devices = TJ.state.lanDevices || [];
      const peers = (TJ.db.meta.peers || []);
      const body = '<div class="tl-body">' +
        '<div class="card"><div class="cd-h"><span>本机</span></div>' +
        TJ.rowHtml({ title: '允许被发现', sub: '同一 Wi-Fi 下的另一台设备可以搜到你', right: TJ.switchHtml(on, 'lan:toggle') }) +
        TJ.rowHtml({ title: '配对码', value: c, act: 'lan:newcode' }) +
        TJ.rowHtml({ title: '本机地址', value: (me.ip || '未连接 Wi-Fi') + (me.port ? ':' + me.port : '') }) +
        '</div>' +
        '<div class="card"><div class="cd-h"><span>附近设备</span><button class="btn-mini" data-act="lan:scan">搜索</button></div>' +
        (devices.length ? devices.map((d) => '<div class="row tap" data-act="lan:pick" data-arg="' + TJ.esc(d.host + '|' + d.port + '|' + (d.name || '')) + '">' +
          '<div class="row-m"><div class="row-t">' + TJ.icon('link', 18) + ' ' + TJ.esc(d.name || d.host) + '</div>' +
          '<div class="row-s">' + TJ.esc(d.host) + ':' + d.port + '</div></div><div class="row-v">' + TJ.icon('right', 16) + '</div></div>').join('')
          : '<div class="dim pad">点「搜索」查找同一 Wi-Fi 下开启了局域网同步的设备。</div>') +
        '</div>' +
        (peers.length ? '<div class="card"><div class="cd-h"><span>已配对</span></div>' +
          peers.map((p) => '<div class="row"><div class="row-m"><div class="row-t">' + TJ.esc(p.name || p.host || '设备') + '</div>' +
            '<div class="row-s">' + TJ.esc((p.host || '') + (p.port ? ':' + p.port : '')) + '</div></div>' +
            '<button class="btn-mini" data-act="lan:peer:del" data-arg="' + TJ.esc(p.host || '') + '">移除</button></div>').join('') + '</div>' : '') +
        '<div class="dim pad">传输前会弹确认；写入本机或双向合并都要在本机再点一次允许，不会静默覆盖。删除操作暂不同步。</div>' +
        '</div>';
      return TJ.pageHead('局域网同步') + body;
    },
  };

  TJ.ACT['lan:toggle'] = () => {
    const s = TJ.db.settings;
    if (s.discover) {
      try { P.lanStop(); } catch (e) { }
      s.discover = false;
    } else {
      const ok = P.lanStart(code());
      if (!ok) { TJ.toast('局域网启动失败'); return; }
      s.discover = true;
    }
    M.commit(TJ.db, ['settings']);
    TJ.render();
  };

  TJ.ACT['lan:newcode'] = () => {
    TJ.db.meta.lanCode = String(Math.floor(100000 + Math.random() * 900000));
    M.commit(TJ.db, ['meta']);
    if (TJ.db.settings.discover) { try { P.lanStop(); P.lanStart(TJ.db.meta.lanCode); } catch (e) { } }
    TJ.toast('已换配对码');
    TJ.render();
  };

  TJ.ACT['lan:scan'] = () => {
    if (!TJ.db.settings.discover) { TJ.toast('先打开「允许被发现」'); return; }
    try { P.lanScan(); } catch (e) { }
    TJ.state.lanDevices = [];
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

  /** 连接弹窗：配对码 + 传输方向（默认单向发送） */
  function openPickSheet() {
    const pick = TJ.state.lanPick;
    const dir = TJ.state.lanDir || 'push';
    const kept = TJ.state.lanCodeInput || '';
    const seg = ['push', 'pull', 'both'].map((d) =>
      '<button class="seg' + (dir === d ? ' on' : '') + '" data-act="lan:dir" data-arg="' + d + '">' + dirName(d) + '</button>').join('');
    const hint = dir === 'push'
      ? '只把本机数据发给对方，不修改本机；对方会在自己的设备上看到确认框。'
      : (dir === 'pull'
        ? '只从对方读取并合并到本机；对方数据不会覆盖本机较新的记录之外的内容。'
        : '先合并对方数据，再把结果推回对方；两台设备都要各自确认一次。');
    TJ.openSheet('<div class="sheet-head"><span>连接 ' + TJ.esc(pick.name) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      '<div class="fm-row"><label>配对码</label><input id="lanCode" inputmode="numeric" maxlength="6" placeholder="对方设备上的 6 位数字" value="' + TJ.esc(kept) + '"></div>' +
      '<div class="fm-row col"><label>传输方向</label><div class="segbar">' + seg + '</div></div>' +
      '<div class="dim pad">' + hint + '</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="lan:go">下一步</button></div>', { cls: 'picker' });
  }

  /** 执行前的确认弹层：写入本机或双向都用红色危险按钮 */
  function confirmSheet(dir, added, changed) {
    const pick = TJ.state.lanPick || {};
    const total = localCount();
    let body, yes;
    if (dir === 'push') {
      body = '将把本机的 ' + total + ' 项数据发送给「' + pick.name + '」。\n\n对方设备上会弹出确认框，对方点了允许才会写入；本机数据不会被改动。';
      yes = '发送';
    } else if (dir === 'pull') {
      body = '将从「' + pick.name + '」读取数据并合并到本机：新增 ' + added + ' 项，更新 ' + changed + ' 项。\n\n更新是用对方的数据覆盖本机同一条记录，属于危险操作。本机数据不会发出去。';
      yes = '确认接收';
    } else {
      body = '双向合并：先接收对方数据（新增 ' + added + '，更新 ' + changed + '），再把合并结果推回对方（本机 ' + total + ' 项）。\n\n两边都会写入，对方设备上还要再确认一次。';
      yes = '确认双向合并';
    }
    TJ.dialog({
      title: dir === 'push' ? '确认发送' : '确认写入本机',
      html: '<div class="lan-confirm">' + TJ.esc(body).replace(/\n/g, '<br>') + '</div>',
      danger: dir !== 'push',
      buttons: [
        { text: '取消', act: 'dlg:close' },
        { text: yes, act: 'lan:apply', arg: dir, danger: dir !== 'push', primary: dir === 'push' },
      ],
    });
  }

  TJ.ACT['lan:pick'] = (arg) => {
    const p = String(arg).split('|');
    TJ.state.lanPick = { host: p[0], port: +p[1] || 0, name: p[2] || p[0] };
    if (!TJ.state.lanDir) TJ.state.lanDir = 'push';
    openPickSheet();
  };

  TJ.ACT['lan:dir'] = (arg) => {
    const inp = TJ.$('#lanCode');
    TJ.state.lanCodeInput = inp ? String(inp.value || '') : (TJ.state.lanCodeInput || '');
    TJ.state.lanDir = arg;
    openPickSheet();
  };

  TJ.ACT['lan:go'] = () => {
    const pick = TJ.state.lanPick;
    const c = String((TJ.$('#lanCode') || {}).value || '').trim();
    TJ.state.lanCodeInput = c;
    if (!pick || !/^\d{6}$/.test(c)) { TJ.toast('请输入 6 位配对码'); return; }
    const dir = TJ.state.lanDir || 'push';
    TJ.closeSheet();
    if (dir === 'push') { confirmSheet(dir, 0, 0); return; }
    // 要接收就先拉一份对方快照，算清楚新增/更新多少再让用户确认
    TJ.toast('正在读取对方数据…');
    try { P.lanPreview(pick.host, pick.port, c); } catch (e) { TJ.toast('无法发起预检'); return; }
    waitDone((st) => {
      if (st.state !== 'previewed' || !st.json) { TJ.toast('读取失败：' + (st.err || '网络错误')); return; }
      let cnt = { added: 0, changed: 0 };
      try { cnt = JSON.parse(window.__lanPreview(st.json)); } catch (e) { }
      confirmSheet(dir, cnt.added || 0, cnt.changed || 0);
    }, 60, ['previewed']);
  };

  TJ.ACT['lan:apply'] = (arg) => {
    const pick = TJ.state.lanPick;
    const c = TJ.state.lanCodeInput || '';
    const dir = arg || 'push';
    if (!pick || !/^\d{6}$/.test(c)) { TJ.closeSheet(); TJ.toast('配对码已失效，请重新输入'); return; }
    TJ.closeSheet();
    TJ.toast('正在同步…');
    try { P.lanApply(dir); } catch (e) { TJ.toast('无法发起同步'); return; }
    waitDone((st) => {
      if (st.state === 'done') {
        rememberPeer(pick);
        const added = st.added || 0;
        TJ.toast(dir === 'push' ? ('已发送，对方接受 ' + added + ' 项') : ('同步完成，合并 ' + added + ' 项'));
      } else {
        const err = st.err || '网络错误';
        TJ.toast(err === 'push' ? '对方拒绝或未确认' : ('同步失败：' + err));
      }
      TJ.render();
    }, 130);
  };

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
    TJ.dialog({
      title: '收到数据，是否写入',
      danger: true,
      html: '<div class="lan-confirm">「' + TJ.esc(from) + '」请求把数据写入本机：新增 ' + added + ' 项，更新 ' + changed + ' 项，共 ' + (added + changed) + ' 项。<br><br>更新会用对方数据覆盖本机同一条记录，确认前不会写入任何内容。</div>',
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
