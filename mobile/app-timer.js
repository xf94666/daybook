/*! 时间日志复刻版 · 全屏计时页 */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;

  function dialSvg() {
    const R = 96, RT1 = 78, RT2 = 86;
    let ticks = '';
    for (let i = 0; i < 180; i++) {
      const a = i * 2 * Math.PI / 180;
      const x1 = 110 + RT1 * Math.sin(a), y1 = 110 - RT1 * Math.cos(a);
      const x2 = 110 + RT2 * Math.sin(a), y2 = 110 - RT2 * Math.cos(a);
      ticks += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke-width="0.7"/>';
    }
    let arcs = '';
    for (let q = 0; q < 4; q++) {
      const a0 = (q * 90 + 9) * Math.PI / 180, a1 = (q * 90 + 81) * Math.PI / 180;
      const x0 = 110 + R * Math.sin(a0), y0 = 110 - R * Math.cos(a0);
      const x1 = 110 + R * Math.sin(a1), y1 = 110 - R * Math.cos(a1);
      arcs += '<path d="M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' A' + R + ' ' + R + ' 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + '" fill="none" stroke-width="1"/>';
    }
    const num = (t, deg) => {
      const a = deg * Math.PI / 180;
      return '<text x="' + (110 + R * Math.sin(a)).toFixed(1) + '" y="' + (110 - R * Math.cos(a)).toFixed(1) +
        '" text-anchor="middle" dy=".35em" class="tm-n">' + t + '</text>';
    };
    return '<svg class="tm-svg" viewBox="0 0 220 220">' + arcs + ticks +
      num('12', 0) + num('3', 90) + num('6', 180) + num('9', 270) +
      '<path d="M110 35 l6 10 h-12 z" class="tm-tri"/>' +
      '<line id="tmHand" x1="110" y1="110" x2="110" y2="38" class="tm-hand"/>' +
      '<circle cx="110" cy="110" r="3.4" class="tm-hub"/></svg>';
  }

  function currentRun() { return M.runningEvent(TJ.db); }

  function timerHtml() {
    const run = currentRun();
    const s = TJ.db.settings;
    const wp = s.timerWallpaper || 'dusk';
    const name = run ? (run.note || (run.catId ? M.catName(TJ.db, run.catId) : '未命名')) : '';
    const now = Date.now();
    const el = run ? Math.max(0, M.evEnd(run, now) - run.start) : 0;
    const est = TJ.state.estMs || 0;
    const estTxt = est ? '预估 ' + TJ.durShort(est) : '';
    const btns = run
      ? '<button class="tm-btn primary stop" data-act="tm:finish">完成</button>' +
        '<button class="tm-btn ghost" data-act="tm:est">预估时间</button>'
      : '<button class="tm-btn primary" data-act="tm:start">开始</button>' +
        '<button class="tm-btn ghost" data-act="tm:est">预估时间</button>';
    return '<div class="tm-page wp-' + wp + '">' +
      '<div class="tm-top"><button class="tm-ib" data-act="tm:close">' + TJ.icon('close') + '</button>' +
      '<div class="tm-num" id="tmNum">' + M.pad(Math.floor(el / 1000) % 100) + '</div>' +
      '<div class="tm-tr"><button class="tm-ib" data-act="tm:setting">' + TJ.icon('gear') + '</button>' +
      '<button class="tm-ib" data-act="tm:tip">' + TJ.icon('bulb') + '</button></div></div>' +
      '<div class="tm-dial">' + dialSvg() +
      '<div class="tm-center"><div class="tm-name" id="tmName">' + TJ.esc(name) + '</div>' +
      '<div class="tm-gap"></div>' +
      '<div class="tm-now" data-live-clock>' + M.fmtClockSec(now) + '</div></div></div>' +
      '<div class="tm-hint">' + (run ? '正在计时' + (estTxt ? ' · ' + estTxt : '') : estTxt) + '</div>' +
      (run ? '' : '<input id="tmInput" class="tm-input" placeholder="请输入你将要做的事情" maxlength="100">') +
      '<div class="tm-btns">' + btns + '</div></div>';
  }

  TJ.views.timer = {
    render: timerHtml,
    after: function () {
      TJ.timerTick(Date.now());
      const i = TJ.$('#tmInput');
      if (i) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') TJ.ACT['tm:start'](); });
    },
  };

  TJ.timerTick = function (now) {
    const run = currentRun();
    const num = TJ.$('#tmNum');
    const hand = TJ.$('#tmHand');
    const el = run ? Math.max(0, M.evEnd(run, now) - run.start) : 0;
    if (num) num.textContent = M.pad(Math.floor(el / 1000) % 100);
    if (hand) {
      const deg = (el / 1000 % 60) * 6;
      hand.setAttribute('transform', 'rotate(' + deg.toFixed(1) + ' 110 110)');
    }
    const est = TJ.state.estMs || 0;
    if (run && est && el >= est && !TJ.state.estFired) {
      TJ.state.estFired = true;
      TJ.beep(); TJ.vibrate(120);
      TJ.toast('已到达预估时间');
    }
    if (run && el < est) TJ.state.estFired = false;
  };

  TJ.ACT['tm:close'] = () => { TJ.ACT['tab:go'](TJ.state.prevTab || 'timeline'); };
  TJ.ACT['tm:setting'] = () => TJ.pushPage('personal');
  TJ.ACT['tm:tip'] = () => {
    TJ.dialog({
      title: '计时页说明',
      html: '<div class="tip-list">1. 输入要做的事，点「开始」即创建一条进行中的事件。<br>2. 点「完成」结束计时，并按设置自动开始下一条。<br>'
        + '3. 「预估时间」可设定提醒，到点会提示（音效或震动）。<br>4. 计时结果与时间线同步，可在时间线里补充分类、标签与备注。</div>',
      buttons: [{ text: '知道了', act: 'dlg:close', primary: true }],
    });
  };
  TJ.ACT['tm:start'] = () => {
    const i = TJ.$('#tmInput');
    const text = i ? i.value.trim() : '';
    const create = (catId) => {
      const ev = M.addEvent(TJ.db, { start: Date.now(), catId: catId || null, note: text });
      M.startEvent(TJ.db, ev.id);
      TJ.state.estFired = false;
      TJ.vibrate(20);
      TJ.render();
    };
    if (TJ.db.settings.popupOnStart) TJ.openCatPicker(null, create, true);
    else create(null);
  };
  TJ.ACT['tm:finish'] = () => {
    const run = currentRun();
    if (!run) return;
    M.finishEvent(TJ.db, run.id);
    TJ.vibrate(30);
    TJ.render();
  };
  TJ.ACT['tm:est'] = () => {
    const est = TJ.state.estMs || 0;
    const h = Math.floor(est / 3600000), mi = Math.floor((est % 3600000) / 60000), se = Math.floor((est % 60000) / 1000);
    const hItems = [], mItems = [], sItems = [];
    for (let i = 0; i < 24; i++) hItems.push({ v: i, label: i + '时' });
    for (let i = 0; i < 60; i++) { mItems.push({ v: i, label: i + '分' }); sItems.push({ v: i, label: i + '秒' }); }
    TJ.openSheet('<div class="sheet-head"><span>预估时间</span>' +
      '<div class="seg"><button data-act="est:edit">' + TJ.icon('edit', 16) + '编辑</button>' +
      '<button data-act="est:plus">' + TJ.icon('plus', 16) + '</button></div></div>' +
      '<div class="sheet-body est"><div class="est-wheels">' +
      TJ.wheelHtml('estH', hItems, h) + TJ.wheelHtml('estM', mItems, mi) + TJ.wheelHtml('estS', sItems, se) +
      '</div><div class="est-edit" id="estEdit" hidden><input id="estMin" type="number" min="0" max="1440" placeholder="直接输入分钟"></div></div>' +
      '<div class="sheet-foot"><button class="btn ghost" data-act="sheet:close">取消</button>' +
      '<button class="btn ghost" data-act="est:clear">清除</button>' +
      '<button class="btn primary" data-act="est:ok">确认</button></div>',
    { cls: 'picker', onMount: function (el) { TJ.mountWheels(el); } });
  };
  TJ.ACT['est:edit'] = () => { const e = TJ.$('#estEdit'); if (e) e.hidden = !e.hidden; };
  TJ.ACT['est:plus'] = () => {
    const cur = (+TJ.wheelValue('estH') || 0) * 60 + (+TJ.wheelValue('estM') || 0) + 5;
    const hh = Math.min(23, Math.floor(cur / 60)), mm = cur % 60;
    const wh = TJ.$('[data-wheel="estH"]'), wm = TJ.$('[data-wheel="estM"]');
    if (wh) wh.scrollTop = hh * (+wh.dataset.h || 40);
    if (wm) wm.scrollTop = mm * (+wm.dataset.h || 40);
  };
  TJ.ACT['est:clear'] = () => { TJ.state.estMs = 0; TJ.state.estFired = false; TJ.closeSheet(); TJ.render(); };
  TJ.ACT['est:ok'] = () => {
    const inp = TJ.$('#estMin');
    let ms = 0;
    if (inp && inp.value) ms = (+inp.value || 0) * 60000;
    else ms = (+TJ.wheelValue('estH') || 0) * 3600000 + (+TJ.wheelValue('estM') || 0) * 60000 + (+TJ.wheelValue('estS') || 0) * 1000;
    TJ.state.estMs = ms;
    TJ.state.estFired = false;
    TJ.closeSheet();
    TJ.toast(ms ? '预估时间 ' + TJ.durShort(ms) : '已清除预估');
    TJ.render();
  };
})();
