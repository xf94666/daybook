/*! 每日计划 · 平台层
 *  把 Android 壳的 @JavascriptInterface 收在一处：有壳走壳，没壳走浏览器降级。
 *  页面只认 PlanPlatform，不再到处写 window.PlanApp。
 */
(function (root) {
  'use strict';

  const listeners = {
    back: null, update: null, updateProgress: null, updateFailed: null, updateSaved: null,
    log: null, camPerm: null, camHit: null, lanMerge: null, qrMatrix: null,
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
    lanStart: function () { return call('lanStart'); },
    lanStop: function () { return call('lanStop'); },
    lanScan: function () { return call('lanScan'); },
    lanDevices: function () { return json('lanDevices', []); },
    lanSync: function (id) { return call('lanSync', id); },
    lanPreview: function (id) { return json('lanPreview', null); },
    lanCommit: function (id) { return call('lanCommit', id); },
    lanSetSnapshot: function (text) { return call('lanSetSnapshot', text); },

    cameraState: function () { return json('cameraState', null); },
    cameraAsk: function () { return call('cameraAsk'); },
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

  root.PlanPlatform = P;
})(typeof window !== 'undefined' ? window : globalThis);
