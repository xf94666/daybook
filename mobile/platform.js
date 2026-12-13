/*! 每日计划 · 平台层
 *  把 Android 壳的 @JavascriptInterface 收在一处：有壳走壳，没壳走浏览器降级。
 *  页面只认 PlanPlatform，不再到处写 window.PlanApp。
 */
(function (root) {
  'use strict';

  const listeners = {
    back: null, update: null, updateProgress: null, updateFailed: null, updateSaved: null,
    log: null, camPerm: null, camHit: null, lanMerge: null, qrMatrix: null,
    route: null, overlayPerm: null,
  };

  function bridge() { return root.PlanApp || null; }
  function has(name) {
    const b = bridge();
    return !!(b && typeof b[name] === 'function');
  }
  function call(name) {
    const b = bridge();
    if (!b || typeof b[name] !== 'function') return undefined;
    const args = Array.prototype.slice.call(arguments, 1);
    try { return b[name].apply(b, args); }
    catch (e) {
      if (listeners.log) listeners.log('error', name + ' 调用失败：' + e);
      return undefined;
    }
  }
  function json(name, fallback) {
    const v = call(name);
    if (v == null || v === '') return fallback;
    if (typeof v === 'object') return v;
    try { return JSON.parse(v); } catch (e) { return fallback; }
  }

  function download(filename, text, mime) {
    try {
      const blob = new Blob([text], { type: mime || 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return true;
    } catch (e) { return false; }
  }

  const P = {
    isApp: function () { return !!bridge(); },
    has: has,
    call: call,
    json: json,
    on: function (name, fn) { if (name in listeners) listeners[name] = fn; },
    emit: function (name) {
      if (!listeners[name]) return;
      const args = Array.prototype.slice.call(arguments, 1);
      try { return listeners[name].apply(null, args); } catch (e) { }
      return undefined;
    },

    version: function () { return String(call('version') || ''); },
    ready: function () { call('ready'); },
    device: function () { return json('device', {}); },
    deviceName: function () { return String(call('deviceName') || ''); },
    setDeviceName: function (n) { return call('setDeviceName', n); },
    bootInfo: function () { return json('bootInfo', {}); },
    appList: function () { return json('appList', []); },
    envInfo: function () { return json('envInfo', {}); },
    clearCache: function () { return call('clearCache'); },
    reloadPage: function () { return call('reloadPage'); },

    check: function () { return call('check'); },
    update: function (url, tag) { return call('update', url, tag); },
    updateNow: function (url, tag) { return call('updateNow', url, tag); },
    updLocal: function () { return json('updLocal', null); },
    updInstall: function () { return call('updInstall'); },

    setReminders: function (list) {
      if (!has('setReminders')) return false;
      call('setReminders', JSON.stringify(list || []));
      return true;
    },
    canNotify: function () { return !!call('canNotify'); },
    askNotify: function () { return call('askNotify'); },

    copy: function (text) { return call('copy', text); },
    openExternal: function (url) { return call('openExternal', url); },

    logAppend: function (text) { return call('logAppend', text); },
    logFileInfo: function () { return json('logFileInfo', null); },
    logReadAll: function () { return String(call('logReadAll') || ''); },

    saveBackup: function (name, text) { return call('saveBackup', name, text); },
    saveBackupZip: function (name, entry, text) { return call('saveBackupZip', name, entry, text); },
    unzipText: function (text) { return call('unzipText', text); },
    download: download,

    lanSelf: function () { return json('lanSelf', null); },
    lanStatus: function () { return json('lanStatus', null); },
    lanStart: function (code) { return call('lanStart', code); },
    lanStop: function () { return call('lanStop'); },
    lanScan: function () { return call('lanScan'); },
    lanDevices: function () { return json('lanDevices', []); },
    lanSync: function (host, port, code) { return call('lanSync', host, port, code); },
    lanApply: function (mode) { return call('lanApply', String(mode || 'push')); },
    lanImportAllow: function (id, allow) { return call('lanImportAllow', String(id || ''), !!allow); },
    lanPreview: function (host, port, code, mode) { return call('lanPreview', host, port, code, mode || ''); },
    lanCommit: function () { return call('lanCommit'); },
    lanSetSnapshot: function (text) { return call('lanSetSnapshot', text); },

    cameraState: function () { return json('cameraState', null); },
    cameraAsk: function () { return call('cameraAsk'); },

    /* ── 快捷能力：外部路由 / 计时常驻通知 / 悬浮窗 ── */
    takeRoute: function () { return String(call('takeRoute') || ''); },
    noticeStart: function (o) { return call('noticeStart', JSON.stringify(o || {})); },
    noticeStop: function () { return call('noticeStop'); },
    noticeAllowed: function () { return !!call('noticeAllowed'); },
    floatCan: function () { return !!call('floatCan'); },
    floatAsk: function () { return call('floatAsk'); },
    floatShow: function (o) { return call('floatShow', JSON.stringify(o || {})); },
    floatHide: function () { return call('floatHide'); },
    floatActive: function () { return !!call('floatActive'); },

    /* ── 内部归档（应用私有目录 files/archive），浏览器下用 localStorage 降级 ── */
    archDir: function () {
      if (has('archDirPath')) return String(call('archDirPath') || '');
      return '浏览器本地存储（tj.arch.*）';
    },
    archWrite: function (name, text) {
      if (has('archWrite')) return !!call('archWrite', name, text);
      try {
        localStorage.setItem('tj.arch.' + name, String(text));
        localStorage.setItem('tj.arch.m.' + name, String(Date.now()));
        return true;
      } catch (e) { return false; }
    },
    archList: function () {
      if (has('archList')) return json('archList', []) || [];
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || k.indexOf('tj.arch.') !== 0 || k.indexOf('tj.arch.m.') === 0) continue;
          const name = k.slice(8);
          const v = localStorage.getItem(k) || '';
          out.push({ name: name, size: v.length, mtime: Number(localStorage.getItem('tj.arch.m.' + name) || 0) });
        }
      } catch (e) { }
      return out;
    },
    archRead: function (name) {
      if (has('archRead')) return String(call('archRead', name) || '');
      try { return String(localStorage.getItem('tj.arch.' + name) || ''); } catch (e) { return ''; }
    },
    archDelete: function (name) {
      if (has('archDelete')) return !!call('archDelete', name);
      try {
        localStorage.removeItem('tj.arch.' + name);
        localStorage.removeItem('tj.arch.m.' + name);
        return true;
      } catch (e) { return false; }
    },
  };

  // ── 壳层回调：名字必须与 Java 侧一致，缺一个原生就会报错 ──
  root.__back = function () { const r = P.emit('back'); return r === true; };
  root.__log = function (k, m) { P.emit('log', k, m); };
  root.__updateResult = function (r) { P.emit('update', r); };
  root.__updateProgress = function (pct) { P.emit('updateProgress', pct); };
  root.__updateFailed = function () { P.emit('updateFailed'); };
  root.__updateSaved = function (name, path) { P.emit('updateSaved', name, path); };
  root.__camPerm = function (r) { P.emit('camPerm', r); };
  root.__camHit = function (text) { P.emit('camHit', text); };
  root.__lanMerge = function (payload) { P.emit('lanMerge', payload); };
  root.__qrMatrix = function (m) { P.emit('qrMatrix', m); };
  root.__route = function (uri) { P.emit('route', String(uri || '')); };
  root.__overlayPerm = function (r) { P.emit('overlayPerm', r); };

  root.PlanPlatform = P;
})(typeof window !== 'undefined' ? window : globalThis);
