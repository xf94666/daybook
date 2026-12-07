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

  function status() { try { return P.lanStatus() || {}; } catch (e) { return {}; } }
  function self() { try { return P.lanSelf() || {}; } catch (e) { return {}; } }

  function waitDone(done, tries) {
    let n = 0;
    const tick = () => {
      const st = status();
      if (st.state === 'done' || st.state === 'fail') { done(st); return; }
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
        '<div class="dim pad">同步只合并数据，不覆盖本机设置；删除操作暂不同步。</div>' +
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

  TJ.ACT['lan:pick'] = (arg) => {
    const p = String(arg).split('|');
    TJ.state.lanPick = { host: p[0], port: +p[1] || 0, name: p[2] || p[0] };
    TJ.openSheet('<div class="sheet-head"><span>连接 ' + TJ.esc(TJ.state.lanPick.name) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>配对码</label><input id="lanCode" inputmode="numeric" maxlength="6" placeholder="对方设备上的 6 位数字"></div>' +
      '<div class="dim pad">会先拉取对方数据、合并到本机，再把合并结果推回对方。</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="lan:sync">开始同步</button></div>', { cls: 'picker' });
  };

  TJ.ACT['lan:sync'] = () => {
    const pick = TJ.state.lanPick;
    const c = String((TJ.$('#lanCode') || {}).value || '').trim();
    if (!pick || !/^\d{6}$/.test(c)) { TJ.toast('请输入 6 位配对码'); return; }
    P.lanSync(pick.host, pick.port, c);
    TJ.state.lanDevices = TJ.state.lanDevices || [];
    waitDone((st) => {
      TJ.closeSheet();
      if (st.state === 'done') {
        const p = (TJ.db.meta.peers || []).filter((x) => x.host !== pick.host);
        p.push({ name: pick.name, host: pick.host, port: pick.port, at: Date.now() });
        TJ.db.meta.peers = p;
        M.commit(TJ.db, ['meta']);
        TJ.toast('同步完成，合并 ' + (st.added || 0) + ' 项');
      } else {
        TJ.toast('同步失败：' + (st.err || '网络错误'));
      }
      TJ.render();
    });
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
