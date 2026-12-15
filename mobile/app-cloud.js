/*! 每日计划 · 账户与云同步
 *  服务端只做三件事：多用户登录、保存每个账号最新一份快照 + 它的哈希、记录设备。
 *  本页负责：登录 / 注册、用本机哈希向服务端比对、上传、拉取合并、查看设备列表。
 *  合并规则直接复用局域网同步的 window.__lanMerge（同一条以 updatedAt 较新的为准）。
 *  端到端加密开启后，上传的是密文（e2ee.js），服务器拿不到明文；密钥只存在本机。
 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M, P = TJ.P;
  const CFG_KEY = 'tj.cloud';
  const TIMEOUT = 15000;

  function readCfg() {
    try {
      const v = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }
  const C = readCfg();
  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(C)); } catch (e) { }
  }
  if (!C.deviceId) {
    C.deviceId = 'd_' + (M && M.uid ? M.uid() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    saveCfg();
  }

  function nativeModel() {
    try {
      const raw = String(P.call('device') || '');
      const first = raw.split('·')[0].replace(/\s+/g, ' ').trim();
      if (first) return first.slice(0, 24);
    } catch (e) { }
    try {
      const n = String(P.deviceName() || '').trim();
      if (n) return n.slice(0, 24);
    } catch (e) { }
    return '浏览器';
  }
  function deviceName() {
    return String(C.deviceName || nativeModel() || '浏览器').slice(0, 24);
  }

  function normalizeServer(s) {
    s = String(s || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s.replace(/\/+$/, '');
  }
  /** 页面本身就是服务器发的就用同一个地址；用 mobile/serve.js 调试时默认指到 8788 */
  function guessServer() {
    try {
      const l = window.location;
      if (!/^https?:$/.test(l.protocol)) return '';
      if (l.hostname === 'app.local') return '';
      if (String(l.port) === '8080') return l.protocol + '//' + l.hostname + ':8788';
      return l.origin;
    } catch (e) { return ''; }
  }

  function localHash() {
    if (!window.PlanSha256) throw new Error('哈希模块未加载');
    return window.PlanSha256(pack());
  }

  /* ── 端到端加密：密钥只在本地，服务器只看到密文 ── */

  let keyCache = null;
  /** 本机的加密密钥；没开启端到端加密时返回 null */
  function keyBytes() {
    if (!C.encKey || !window.PlanE2EE) return null;
    if (!keyCache || keyCache.code !== C.encKey) {
      keyCache = { code: C.encKey, bytes: window.PlanE2EE.decodeKey(C.encKey) };
    }
    return keyCache.bytes;
  }
  function encOn() { return !!keyBytes(); }

  /** 上传体：没开加密就是明文快照；开了加密是 { clientHash, blob }，哈希给服务器比对用 */
  function payload() {
    const text = pack();
    const key = keyBytes();
    if (!key) return text;
    return { clientHash: window.PlanSha256(text), blob: window.PlanE2EE.seal(text, key) };
  }

  /** 云端快照可能是密文，用本机密钥还原成明文 JSON 文本 */
  function openSnapshot(text) {
    if (!text) return '';
    if (!window.PlanE2EE || !window.PlanE2EE.isSealed(text)) return text;
    const key = keyBytes();
    if (!key) throw new Error('云端数据是加密的，先输入恢复码');
    return window.PlanE2EE.open(text, key);
  }

  /** 参与云同步的数据：和局域网同步同一套集合，另外多带自定义统计卡片 */
  function pack() {
    const db = TJ.db || {};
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

  async function api(method, path, body) {
    if (typeof fetch !== 'function') throw new Error('当前环境不支持联网');
    const base = normalizeServer(C.server);
    if (!base) throw new Error('先填写服务器地址');
    const url = base + path;
    const headers = {
      'X-Device-Id': C.deviceId,
      'X-Device-Name': encodeURIComponent(deviceName()),
    };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    if (C.token) headers['Authorization'] = 'Bearer ' + C.token;

    let ctrl = null, timer = 0;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(() => ctrl.abort(), TIMEOUT);
      }
    } catch (e) { }
    let res;
    try {
      res = await fetch(url, {
        method: method, headers: headers, body: payload, cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined,
      });
    } catch (e) {
      throw new Error('连不上服务器，请检查地址、电脑和手机是否在同一网络');
    } finally {
      if (timer) clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.error)) || ('服务器返回 ' + res.status));
      err.status = res.status;
      if (res.status === 401 && C.token) {
        err.expired = true;
        C.token = '';
        C.username = '';
        saveCfg();
      }
      throw err;
    }
    return data || {};
  }

  function applyState(data) {
    TJ.state.cloud = data;
    TJ.state.cloudError = '';
    TJ.state.cloudSkew = data && data.serverTime ? data.serverTime - Date.now() : 0;
  }

  function handleErr(e) {
    TJ.state.cloudError = e && e.message ? e.message : '操作失败';
    TJ.toast(TJ.state.cloudError);
    // 只有「登录态失效」才退回登录页；登录时密码输错不该把表单冲掉
    if (e && e.expired) {
      TJ.state.cloud = null;
      if (TJ.state.page === 'account') TJ.render();
    }
  }

  function shortHash(h) { return h ? h.slice(0, 12) + '…' : '—'; }

  function fmtWhen(ts) {
    if (!ts) return '—';
    const now = Date.now() + (TJ.state.cloudSkew || 0);
    const d = new Date(ts);
    const sameDay = M.dayKey(ts) === M.dayKey(now);
    const diff = Math.max(0, now - ts);
    let rel;
    if (diff < 60000) rel = '刚刚';
    else if (diff < 3600000) rel = Math.floor(diff / 60000) + ' 分钟前';
    else if (diff < 86400000) rel = Math.floor(diff / 3600000) + ' 小时前';
    else rel = Math.floor(diff / 86400000) + ' 天前';
    return (sameDay ? '' : (d.getMonth() + 1) + '月' + d.getDate() + '日 ') + M.fmtClock(ts) + ' · ' + rel;
  }

  function statusInfo() {
    const data = TJ.state.cloud;
    if (!data) {
      if (TJ.state.cloudError) return { cls: 'err', text: '检查失败：' + TJ.state.cloudError };
      return { cls: '', text: '还没有检查云端。点右上角「检查」向服务器比一下哈希。' };
    }
    if (!data.state) {
      return { cls: 'warn', text: '云端还没有这个账号的数据。点「上传本机」把当前数据存上去。' };
    }
    const cloudEnc = !!data.state.enc;
    if (cloudEnc !== encOn()) {
      return {
        cls: 'warn',
        text: cloudEnc
          ? '云端存的是密文，本机还没有恢复码。先输入恢复码，才能拉取并解密。'
          : '本机已开启端到端加密，但云端还是明文。点「上传本机」把云端换成密文。',
      };
    }
    if (data.same === true) {
      return { cls: 'ok', text: '已是最新：本机与云端完全一致。' + (cloudEnc ? '（云端为密文）' : '') };
    }
    return {
      cls: 'warn',
      text: '本机与云端不一致。云端最新来自「' + (data.state.deviceName || '未知设备') + '」，' +
        fmtWhen(data.state.updatedAt) + '。可以选择拉取合并，或用本机覆盖云端。',
    };
  }

  function loginView() {
    const server = C.server || guessServer();
    const accountName = C.lastUsername || TJ.accName();
    return '<div class="tl-body">' +
      '<div class="banner">登录后，同一账号可以在多台设备间同步。每个账号的数据相互独立，不登录也可以继续只用本机。</div>' +
      '<div class="card"><div class="cd-h"><span>连接服务器</span></div>' +
      '<div class="fm-row"><label>服务器</label><input id="clServer" autocomplete="off" spellcheck="false" value="' + TJ.esc(server) + '" placeholder="192.168.1.10:8788"></div>' +
      '<div class="fm-row"><label>账号名称</label><input id="clUser" maxlength="16" autocomplete="username" value="' + TJ.esc(accountName) + '" placeholder="2–16 个字"></div>' +
      '<div class="fm-row"><label>密码</label><input id="clPass" type="password" maxlength="72" autocomplete="current-password" placeholder="至少 6 位"></div>' +
      '<div class="dm-btns"><button class="btn primary" data-act="cl:login">登录</button>' +
      '<button class="btn" data-act="cl:register">注册</button></div>' +
      '<div class="dim pad">账号名称就是「我的」页里的账户名，注册后也成为服务器上的账号名。<br>' +
      '服务器地址填 IP:端口即可，没有域名也能用；公网请用 Tailscale 加密组网或 HTTPS，不要把端口直接暴露出去。<br>' +
      '服务器只保存密码的 scrypt 哈希。登录后可以开启「端到端加密」，让服务器只存密文；未开启时快照是明文。<br>' +
      '本机只有一份数据：换账号登录时，上传会把这份数据存到新账号名下。</div></div>' +
      '</div>';
  }

  function loggedInView() {
    const data = TJ.state.cloud;
    const st = statusInfo();
    const local = (function () { try { return localHash(); } catch (e) { return ''; } })();
    const remote = data && data.state ? data.state.hash : '';
    const devices = (data && data.devices) || [];
    const withKey = encOn();
    const cloudEnc = !!(data && data.state && data.state.enc);
    const fp = withKey ? window.PlanE2EE.fingerprint(keyBytes()) : '';
    const encCard = '<div class="card"><div class="cd-h"><span>端到端加密</span><span class="cd-x">' +
      (withKey ? '已开启' : '未开启') + '</span></div>' +
      '<div class="dim pad">' + (withKey
        ? '数据在本机加密后才上传，服务器只存密文，看不到内容。换设备时输入同一串恢复码即可读取。'
        : '开启后手机先把数据加密再上传，服务器只存密文。开启时会给出恢复码，请抄到纸上或密码管理器里。') +
      '</div>' +
      (withKey ? '<div class="cloud-kv"><span>密钥指纹</span><code class="cloud-hash">' + TJ.esc(fp) + '</code></div>' : '') +
      (cloudEnc && !withKey
        ? '<div class="cloud-state warn">云端已经是密文，本机没有恢复码。输入恢复码后才能拉取解密。</div>'
        : '') +
      '<div class="dm-btns">' +
      (cloudEnc && !withKey ? '<button class="btn primary" data-act="cl:key:set">输入恢复码</button>' : '') +
      (withKey ? '<button class="btn" data-act="cl:key:show">查看恢复码</button>' : '') +
      (!withKey ? '<button class="btn primary" data-act="cl:e2ee:on">开启端到端加密</button>' : '') +
      (withKey ? '<button class="btn ghost" data-act="cl:e2ee:off">关闭加密</button>' : '') +
      '</div></div>';

    const rows = devices.slice().sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0)).map((d) => {
      const mine = d.id === C.deviceId;
      const latest = data && data.state && data.state.deviceId === d.id;
      return '<div class="row"><div class="row-m"><div class="row-t">' + TJ.icon('profile', 18) + ' ' +
        TJ.esc(d.name || '未命名设备') +
        (mine ? ' <span class="cloud-me">本机</span>' : '') +
        (latest ? ' <span class="cloud-latest">最新版</span>' : '') +
        '</div><div class="row-s">' +
        (d.lastSyncAt ? '最近同步 ' + fmtWhen(d.lastSyncAt) : '还没有上传过') +
        ' · 最近在线 ' + fmtWhen(d.lastAt) +
        '</div></div></div>';
    }).join('') || '<div class="dim pad">服务器上还没有设备记录</div>';

    return '<div class="tl-body">' +
      '<div class="card"><div class="cd-h"><span>账号</span><span class="cd-x">' + TJ.esc(normalizeServer(C.server)) + '</span></div>' +
      TJ.rowHtml({ icon: TJ.icon('profile', 18), title: C.username || '', sub: '账号名称；同时用于「我的」页账户名和局域网显示名' }) +
      TJ.rowHtml({ icon: TJ.icon('timer', 18), title: '本机名称', sub: '云端设备列表里区分设备用，和账号名称不是一回事', value: deviceName(), act: 'cl:devname' }) +
      TJ.rowHtml({ icon: TJ.icon('timer', 18), title: '上次同步', sub: C.lastSyncAt ? fmtWhen(C.lastSyncAt) : '还没有手动同步过' }) +
      '<div class="dm-btns"><button class="btn ghost" data-act="cl:logout">退出登录</button></div></div>' +

      '<div class="card"><div class="cd-h"><span>同步状态</span><button class="btn-mini" data-act="cl:check">检查</button></div>' +
      '<div class="cloud-state ' + st.cls + '">' + TJ.esc(st.text) + '</div>' +
      '<div class="cloud-kv"><span>本机哈希</span><code class="cloud-hash" data-act="cl:copyhash" data-arg="local">' + shortHash(local) + '</code></div>' +
      '<div class="cloud-kv"><span>云端哈希</span><code class="cloud-hash" data-act="cl:copyhash" data-arg="remote">' + shortHash(remote) + '</code></div>' +
      '<div class="cloud-kv"><span>云端更新</span><span>' +
      (data && data.state ? fmtWhen(data.state.updatedAt) + ' · ' + TJ.esc(data.state.deviceName || '未知设备') : '—') +
      '</span></div>' +
      '<div class="dm-btns"><button class="btn primary" data-act="cl:pull">拉取并合并</button>' +
      '<button class="btn" data-act="cl:upload">上传本机</button></div></div>' +

      encCard +

      '<div class="card"><div class="cd-h"><span>登录过的设备</span><span class="cd-x">' + devices.length + ' 台</span></div>' + rows + '</div>' +

      '<div class="dim pad">账号名称由云端账号决定；退出登录后才能在「局域网同步」里改本机账户名。<br>' +
      '同步按 id 合并：同一条记录以更新时间较新的为准；删除暂时不同步。哈希只用来快速判断两边是否一致，上传时由服务器重新计算并保存。<br>' +
      '开启端到端加密后，服务器保存的是密文；恢复码丢了就打不开云端数据，请务必另存一份。</div>' +
      '</div>';
  }

  async function refresh(silent) {
    if (!C.token || TJ.state.cloudBusy) return;
    TJ.state.cloudBusy = 'check';
    try {
      const data = await api('GET', '/api/me?hash=' + encodeURIComponent(localHash()));
      applyState(data);
      if (!silent) TJ.toast(data.same === true ? '已是最新' : (data.state ? '云端与本机不一致' : '云端还没有数据'));
    } catch (e) {
      if (!silent || (e && e.status === 401)) handleErr(e);
      else TJ.state.cloudError = e && e.message ? e.message : '检查失败';
    }
    TJ.state.cloudBusy = '';
    if (TJ.state.page === 'account') TJ.render();
  }

  async function auth(kind) {
    if (TJ.state.cloudBusy) { TJ.toast('正在处理，请稍候'); return; }
    const $ = TJ.$;
    const server = normalizeServer(($('#clServer') || {}).value);
    const username = String(($('#clUser') || {}).value || '').trim();
    const password = String(($('#clPass') || {}).value || '');
    if (!server) { TJ.toast('先填写服务器地址'); return; }
    if (!/^https?:\/\/[^\s/]+/i.test(server)) { TJ.toast('服务器地址格式不对'); return; }
    if (username.length < 2) { TJ.toast('账号名称至少 2 个字'); return; }
    if (username.length > 16) { TJ.toast('账号名称最多 16 个字'); return; }
    if (password.length < 6) { TJ.toast('密码至少 6 位'); return; }

    C.server = server;
    C.lastUsername = username;
    saveCfg();
    TJ.state.cloudBusy = kind;
    let data = null;
    try {
      data = await api('POST', '/api/' + kind, {
        username: username, password: password,
        device: { id: C.deviceId, name: deviceName() },
      });
    } catch (e) {
      handleErr(e);
    }
    TJ.state.cloudBusy = '';
    if (!data) return;
    C.token = data.token;
    C.username = data.user.username;
    C.lastSyncAt = 0;
    saveCfg();
    // 账号名称统一：本机账户名跟着云端账号名走，局域网里显示的也是它
    if (TJ.db && TJ.db.meta && TJ.db.meta.accountName !== data.user.username) {
      TJ.db.meta.accountName = data.user.username;
      M.commit(TJ.db, ['meta']);
      try { if (P.has && P.has('setDeviceName')) P.setDeviceName(data.user.username); } catch (e) { }
    }
    applyState(data);
    TJ.toast(kind === 'register' ? '注册成功，已登录' : '登录成功');
    await refresh(true);
  }

  async function uploadNow() {
    if (!C.token || TJ.state.cloudBusy) return;
    TJ.state.cloudBusy = 'upload';
    try {
      const data = await api('PUT', '/api/snapshot', payload());
      applyState(data);
      C.lastSyncAt = Date.now();
      saveCfg();
      TJ.toast(data.changed ? '已上传，云端已更新' : '云端已经是这份数据');
    } catch (e) {
      handleErr(e);
    }
    TJ.state.cloudBusy = '';
    if (TJ.state.page === 'account') TJ.render();
  }

  async function pullApply() {
    const pulled = TJ.state.cloudPull;
    if (!pulled || !pulled.plain) return;
    if (typeof window.__lanMerge !== 'function') { TJ.toast('合并模块未加载'); return; }
    if (TJ.state.cloudBusy) return;
    TJ.state.cloudBusy = 'pull';
    let merged = { added: 0, changed: 0 };
    try {
      merged = JSON.parse(window.__lanMerge(pulled.plain)) || merged;
    } catch (e) {
      TJ.state.cloudBusy = '';
      TJ.toast('合并失败：' + (e && e.message ? e.message : '数据格式不对'));
      return;
    }
    try {
      const up = await api('PUT', '/api/snapshot', payload());
      applyState(up);
      C.lastSyncAt = Date.now();
      saveCfg();
      const n = (merged.added || 0) + (merged.changed || 0);
      TJ.toast(n ? ('已合并 ' + n + ' 项：新增 ' + (merged.added || 0) + '，更新 ' + (merged.changed || 0))
        : '已合并，本机没有新增内容');
    } catch (e) {
      handleErr(e);
    }
    TJ.state.cloudBusy = '';
    if (TJ.state.page === 'account') TJ.render();
  }

  TJ.cloud = {
    loggedIn: function () { return !!C.token; },
    username: function () { return C.username || ''; },
    server: function () { return normalizeServer(C.server); },
    deviceName: deviceName,
    localHash: localHash,
    pack: pack,
    refresh: refresh,
    encOn: encOn,
  };

  TJ.pages.account = {
    render: function () {
      return TJ.pageHead('账户与云同步') + (C.token ? loggedInView() : loginView());
    },
    after: function () {
      if (!C.token || !TJ.state.cloudAuto) return;
      TJ.state.cloudAuto = false;
      setTimeout(function () { refresh(true); }, 100);
    },
  };

  const _pushPage = TJ.pushPage;
  TJ.pushPage = function (name) {
    if (name === 'account') TJ.state.cloudAuto = true;
    return _pushPage.apply(TJ, arguments);
  };

  TJ.ACT['cl:login'] = () => auth('login');
  TJ.ACT['cl:register'] = () => auth('register');

  TJ.ACT['cl:logout'] = () => {
    TJ.confirm('退出登录后本机数据仍然保留，只是不再连接这个账号。', async () => {
      if (TJ.state.cloudBusy) return;
      TJ.state.cloudBusy = 'logout';
      try { await api('POST', '/api/logout'); } catch (e) { }
      C.token = '';
      C.username = '';
      C.lastSyncAt = 0;
      saveCfg();
      TJ.state.cloud = null;
      TJ.state.cloudPull = null;
      TJ.state.cloudBusy = '';
      TJ.toast('已退出登录');
      TJ.render();
    }, '退出登录', { danger: false });
  };

  TJ.ACT['cl:check'] = () => { refresh(false); };

  TJ.ACT['cl:devname'] = () => {
    TJ.openSheet('<div class="sheet-head"><span>本机名称</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>名称</label><input id="clDevName" maxlength="24" value="' + TJ.esc(deviceName()) + '" placeholder="例如：我的手机"></div>' +
      '<div class="dim pad">账号名称跟着账号走；这个名字只用来在云端设备列表里区分是哪台设备。最多 24 个字。</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="cl:devname:ok">保存</button></div>', { cls: 'picker' });
  };
  TJ.ACT['cl:devname:ok'] = () => {
    const v = String((TJ.$('#clDevName') || {}).value || '').replace(/\s+/g, ' ').trim();
    if (!v) { TJ.toast('名称不能为空'); return; }
    C.deviceName = v.slice(0, 24);
    saveCfg();
    TJ.closeSheet();
    TJ.render();
    refresh(true);
  };

  TJ.ACT['cl:upload'] = () => {
    if (!C.token) return;
    let h = '';
    try { h = localHash(); } catch (e) { }
    TJ.dialog({
      title: '上传到云端',
      html: '<div class="lan-confirm">把本机当前数据上传为云端最新版？<br><br>' +
        '云端原来的版本会被覆盖，其他设备下次同步会以这份为准。<br>' +
        (encOn() ? '这份数据会先在手机上加密，云端只保存密文。<br>' : '') +
        '本机哈希：<code class="cloud-hash">' + shortHash(h) + '</code></div>',
      buttons: [
        { text: '取消', act: 'dlg:close' },
        { text: '上传', act: 'cl:upload:yes', primary: true },
      ],
    });
  };
  TJ.ACT['cl:upload:yes'] = () => { TJ.closeSheet(); uploadNow(); };

  TJ.ACT['cl:pull'] = async () => {
    if (!C.token || TJ.state.cloudBusy) return;
    TJ.state.cloudBusy = 'pull-fetch';
    try {
      const data = await api('GET', '/api/snapshot');
      if (!data.snapshot) {
        TJ.toast('云端还没有数据，先上传本机');
      } else {
        let plain = '';
        try {
          plain = openSnapshot(data.snapshot);
        } catch (e) {
          TJ.state.cloudBusy = '';
          TJ.toast(e && e.message ? e.message : '无法解开云端数据');
          if (TJ.state.page === 'account') TJ.render();
          return;
        }
        TJ.state.cloudPull = { plain: plain };
        const st = data.state || {};
        TJ.dialog({
          title: '拉取并合并',
          html: '<div class="lan-confirm">云端最新版来自「<b>' + TJ.esc(st.deviceName || '未知设备') + '</b>」，更新于 ' +
            TJ.esc(fmtWhen(st.updatedAt)) + '。<br><br>' +
            '会按 id 合并进本机：同一条记录以更新时间较新的为准，删除暂时不同步。<br>' +
            '合并完成后会把结果回传云端，让其他设备下次拿到同一份。</div>',
          buttons: [
            { text: '取消', act: 'dlg:close' },
            { text: '合并', act: 'cl:pull:yes', primary: true },
          ],
        });
      }
    } catch (e) {
      handleErr(e);
    }
    TJ.state.cloudBusy = '';
  };
  TJ.ACT['cl:pull:yes'] = () => { TJ.closeSheet(); pullApply(); };

  /* ── 端到端加密相关操作 ── */

  TJ.ACT['cl:e2ee:on'] = () => {
    if (!window.PlanE2EE) { TJ.toast('加密模块未加载'); return; }
    const code = window.PlanE2EE.encodeKey(window.PlanE2EE.generateKey());
    C.encKey = code;
    keyCache = null;
    saveCfg();
    TJ.closeSheet();
    TJ.render();
    TJ.dialog({
      title: '已开启端到端加密',
      html: '<div class="lan-confirm">下面这串「恢复码」是唯一的钥匙，请抄到纸上或存进密码管理器：<br>' +
        '<code class="cloud-hash">' + TJ.esc(code) + '</code><br>' +
        '换设备时输入它才能读到云端数据；丢了恢复码，云端密文就再也解不开。<br><br>' +
        '现在点「上传本机」，把这台设备的数据以密文形式存到云端。如果云端还有别的设备的数据，先「拉取并合并」再上传。</div>',
      buttons: [
        { text: '复制恢复码', act: 'cl:key:copy' },
        { text: '知道了', act: 'dlg:close', primary: true },
      ],
    });
  };

  TJ.ACT['cl:e2ee:off'] = () => {
    TJ.confirm('关闭后，本机上传的数据会恢复成明文。云端已有的密文要等你上传一次才会变回明文；恢复码请自己留好。',
      () => {
        C.encKey = '';
        keyCache = null;
        saveCfg();
        TJ.render();
        TJ.toast('已关闭端到端加密');
      }, '关闭端到端加密');
  };

  TJ.ACT['cl:key:show'] = () => {
    const key = keyBytes();
    if (!key) { TJ.toast('还没有加密密钥'); return; }
    TJ.openSheet('<div class="sheet-head"><span>恢复码</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="dim pad">换设备时输入这串码。用横线分组的 52 个字符，大小写和空格都不影响。</div>' +
      '<div class="cloud-hash" style="user-select:all;word-break:break-all;line-height:1.6;padding:10px 0">' + TJ.esc(C.encKey) + '</div>' +
      '<div class="dim pad">密钥指纹：' + TJ.esc(window.PlanE2EE.fingerprint(key)) +
      '（两台设备的指纹一样，说明用的是同一把钥匙）</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="cl:key:copy">复制恢复码</button></div>', { cls: 'picker' });
  };

  TJ.ACT['cl:key:set'] = () => {
    if (!window.PlanE2EE) { TJ.toast('加密模块未加载'); return; }
    TJ.openSheet('<div class="sheet-head"><span>输入恢复码</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body"><div class="fm-row"><label>恢复码</label>' +
      '<input id="clKeyInput" autocomplete="off" spellcheck="false" maxlength="100" placeholder="DP1-XXXXX-XXXXX-…"></div>' +
      '<div class="dim pad">在另一台已开启加密的设备上点「查看恢复码」抄过来。恢复码不会上传，服务器也不知道它是什么。</div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="cl:key:set:ok">保存</button></div>', { cls: 'picker' });
  };

  TJ.ACT['cl:key:set:ok'] = () => {
    const raw = String((TJ.$('#clKeyInput') || {}).value || '');
    const key = window.PlanE2EE.decodeKey(raw);
    if (!key) { TJ.toast('恢复码不对：应该是 52 个字符'); return; }
    C.encKey = window.PlanE2EE.encodeKey(key);
    keyCache = null;
    saveCfg();
    TJ.closeSheet();
    TJ.render();
    TJ.toast('恢复码已保存，可以点「拉取并合并」');
  };

  TJ.ACT['cl:key:copy'] = () => {
    if (!C.encKey) { TJ.toast('还没有恢复码'); return; }
    TJ.copyText(C.encKey);
  };

  TJ.ACT['cl:copyhash'] = (arg) => {
    let h = '';
    try {
      h = arg === 'remote'
        ? ((TJ.state.cloud && TJ.state.cloud.state) || {}).hash || ''
        : localHash();
    } catch (e) { }
    if (!h) { TJ.toast('还没有哈希'); return; }
    TJ.copyText(h);
  };
})();
