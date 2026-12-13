/*! 每日计划 · 统计（日常 / 分析 / 标签） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;
  const RANGES = [['day', '日'], ['week', '周'], ['month', '月'], ['year', '年'], ['custom', '自']];

  function curRange() {
    const s = TJ.db.settings;
    const kind = s.statsRange || 'day';
    if (kind === 'custom') {
      const a = TJ.state.customFrom || TJ.state.statsDay;
      const b = TJ.state.customTo || TJ.state.statsDay;
      return [M.parseDay(a), M.parseDay(b) + M.DAY];
    }
    return M.rangeOf(TJ.db, kind, TJ.state.statsDay);
  }

  function rangeLabel() {
    const s = TJ.db.settings;
    const kind = s.statsRange || 'day';
    const d = new Date(M.parseDay(TJ.state.statsDay));
    const y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
    if (kind === 'week') {
      const w0 = M.weekStart(M.parseDay(TJ.state.statsDay));
      const w1 = new Date(w0 + 6 * M.DAY);
      return y + '.' + M.pad(new Date(w0).getMonth() + 1) + '.' + M.pad(new Date(w0).getDate()) + ' - ' + M.pad(w1.getMonth() + 1) + '.' + M.pad(w1.getDate());
    }
    if (kind === 'month') return y + '.' + M.pad(m);
    if (kind === 'year') return y + '';
    if (kind === 'custom') return (TJ.state.customFrom || TJ.state.statsDay) + ' ~ ' + (TJ.state.customTo || TJ.state.statsDay);
    return y + '.' + M.pad(m) + '.' + M.pad(dd);
  }

  function step(dir) {
    const kind = TJ.db.settings.statsRange || 'day';
    const ms = M.parseDay(TJ.state.statsDay);
    let next = ms;
    if (kind === 'day' || kind === 'custom') next = M.addDays(ms, dir);
    else if (kind === 'week') next = M.addDays(ms, dir * 7);
    else if (kind === 'month') { const d = new Date(ms); d.setMonth(d.getMonth() + dir); next = d.getTime(); }
    else if (kind === 'year') { const d = new Date(ms); d.setFullYear(d.getFullYear() + dir); next = d.getTime(); }
    TJ.state.statsDay = M.dayKey(next);
  }

  function segHtml() {
    return '<div class="st-tabs">' +
      '<button data-act="st:tab" data-arg="daily" class="' + (TJ.state.statsTab === 'daily' ? 'on' : '') + '">日常</button>' +
      '<button data-act="st:tab" data-arg="analysis" class="' + (TJ.state.statsTab === 'analysis' ? 'on' : '') + '">分析</button>' +
      '<button data-act="st:tab" data-arg="tag" class="' + (TJ.state.statsTab === 'tag' ? 'on' : '') + '">标签</button></div>';
  }

  function rangeBarHtml() {
    const kind = TJ.db.settings.statsRange || 'day';
    const seg = RANGES.map((r) => '<button class="' + (kind === r[0] ? 'on' : '') + '" data-act="st:range" data-arg="' + r[0] + '">' + r[1] + '</button>').join('');
    const custom = kind === 'custom'
      ? '<div class="st-custom"><input type="date" id="stFrom" value="' + (TJ.state.customFrom || TJ.state.statsDay) + '" data-chg="st:from">' +
        '<span>至</span><input type="date" id="stTo" value="' + (TJ.state.customTo || TJ.state.statsDay) + '" data-chg="st:to"></div>' : '';
    return '<div class="st-range"><div class="seg sm">' + seg + '</div>' +
      '<div class="st-step"><button class="tb-btn" data-act="st:prev">' + TJ.icon('left', 18) + '</button>' +
      '<span class="st-lab">' + rangeLabel() + '</span>' +
      '<button class="tb-btn" data-act="st:next">' + TJ.icon('right', 18) + '</button></div></div>' + custom;
  }

  // ── 图表 ──
  function donutSvg(segs, total, centerTop, centerBottom) {
    const r = 62, c = 2 * Math.PI * r;
    let acc = 0, out = '';
    segs.forEach((s) => {
      if (!s.value) return;
      const len = total ? (s.value / total) * c : 0;
      out += '<circle r="' + r + '" cx="80" cy="80" fill="none" stroke="' + s.color + '" stroke-width="20" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (c - len).toFixed(2) + '" transform="rotate(' + (-90 + (acc / c) * 360).toFixed(2) + ' 80 80)"/>';
      acc += len;
    });
    return '<svg class="donut" viewBox="0 0 160 160">' + out +
      '<text x="80" y="72" text-anchor="middle" class="dn-t">' + TJ.esc(centerTop) + '</text>' +
      '<text x="80" y="92" text-anchor="middle" class="dn-v">' + TJ.esc(centerBottom) + '</text></svg>';
  }

  /** 表盘式时钟图：浅色圆盘 = 未记录，彩色扇形 = 已记录（按分类上色） */
  function clockSvg(from, to, half) {
    const now = Date.now();
    const h0 = half ? 12 : 0;
    const R = 88;
    const pt = (a, r) => { const rad = a * Math.PI / 180; return [110 + r * Math.sin(rad), 110 - r * Math.cos(rad)]; };
    let wedges = '';
    M.eventsInRange(TJ.db, from, to, now).forEach((e) => {
      const c = M.clip(e, from, to, now); if (!c) return;
      const color = e.catId ? M.catColor(TJ.db, e.catId) : '#8E9BB0';
      let t = c.start;
      while (t < c.end) {
        const d = new Date(t);
        const hourStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()).getTime();
        const segEnd = Math.min(c.end, hourStart + 3600000);
        const h = d.getHours();
        if (h >= h0 && h < h0 + 12) {
          const a0 = ((h - h0) + (t - hourStart) / 3600000) * 30;
          const a1 = ((h - h0) + (segEnd - hourStart) / 3600000) * 30;
          const p0 = pt(a0, R), p1 = pt(a1, R);
          wedges += '<path d="M110 110 L' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + R + ' ' + R + ' 0 ' +
            ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2) + ' Z" fill="' + color + '"/>';
        }
        t = segEnd;
      }
    });
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const a = i * 6;
      const major = i % 5 === 0;
      const p0 = pt(a, major ? 56 : 62), p1 = pt(a, 68);
      ticks += '<line x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) + '" x2="' + p1[0].toFixed(1) + '" y2="' + p1[1].toFixed(1) +
        '" stroke-width="' + (major ? 2.2 : 1) + '" class="' + (major ? 'ck-tk' : 'ck-tk2') + '"/>';
    }
    let nums = '';
    for (let i = 0; i < 12; i++) {
      const p = pt(i * 30, 100);
      const lab = ((h0 + i) % 12) === 0 ? 12 : ((h0 + i) % 12);
      nums += '<text x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) + '" text-anchor="middle" dy=".35em" class="ck-h">' + lab + '</text>';
    }
    return '<svg class="clock" viewBox="0 0 220 220">' +
      '<circle cx="110" cy="110" r="' + R + '" fill="#DDE3EC"/>' + wedges + ticks + nums +
      '<circle cx="110" cy="110" r="22" fill="#8E99AB" opacity=".85"/>' +
      '<circle cx="110" cy="110" r="5" fill="#1B1D21"/></svg>';
  }

  function barsSvg(days, color, unit) {
    const max = Math.max(1, ...days.map((d) => d.value));
    const w = 300, h = 130, bw = 22, gap = (w - bw * days.length) / (days.length + 1);
    let out = '<line x1="0" y1="' + (h - 24) + '" x2="' + w + '" y2="' + (h - 24) + '" stroke="#E3E6EA"/>';
    days.forEach((d, i) => {
      const x = gap + i * (bw + gap);
      const bh = Math.round((d.value / max) * (h - 50));
      out += '<rect x="' + x.toFixed(1) + '" y="' + (h - 24 - bh) + '" width="' + bw + '" height="' + bh + '" rx="4" fill="' + color + '" opacity="' + (d.value ? 1 : 0.25) + '"/>';
      out += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 10) + '" text-anchor="middle" class="br-l">' + TJ.esc(d.label || '') + '</text>';
      out += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 28 - bh) + '" text-anchor="middle" class="br-v">' + (d.value ? TJ.esc(unit === 'count' ? String(d.value) : TJ.durShort(d.value)) : '') + '</text>';
    });
    return '<svg class="bars" viewBox="0 0 ' + w + ' ' + h + '">' + out + '</svg>';
  }

  function monthGridHtml(days, color) {
    const cells = days.map((d) => {
      const on = d.value > 0;
      return '<span class="mg-c' + (on ? ' on' : '') + '" style="' + (on ? 'background:' + color + ';opacity:' + Math.min(1, 0.35 + d.value * 0.15) : '') + '" title="' + d.day + '">' + new Date(M.parseDay(d.day)).getDate() + '</span>';
    }).join('');
    return '<div class="mg">' + cells + '</div>';
  }

  // ── 日常 ──
  function dailyHtml() {
    const s = TJ.db.settings;
    const r = curRange();
    const st = M.statsRange(TJ.db, r[0], r[1]);
    const half = s.clockHalf ? 1 : 0;
    const total = r[1] - r[0];
    const segs = st.items.map((it) => ({ color: it.color, value: it.ms }));
    segs.push({ color: '#D5D9E0', value: st.unrecorded });
    if (st.remaining > 0) segs.push({ color: '#F0F2F5', value: st.remaining });
    const clockCard = '<div class="card"><div class="cd-h"><span>时钟图</span>' +
      '<div class="seg sm"><button class="' + (half ? '' : 'on') + '" data-act="st:half" data-arg="0">上午</button>' +
      '<button class="' + (half ? 'on' : '') + '" data-act="st:half" data-arg="1">下午</button></div>' +
      '<button class="tb-btn sm" data-act="st:clockfold">' + TJ.icon(s.clockCollapsed ? 'down' : 'up', 16) + '</button></div>' +
      (s.clockCollapsed ? '' : '<div class="clock-wrap">' + clockSvg(r[0], r[1], half) + '</div>') + '</div>';
    const sumCard = '<div class="card"><div class="cd-h"><span>总时长汇总</span></div>' +
      '<div class="sum-wrap">' + donutSvg(segs, total, '总时长', TJ.durShort(st.recorded)) + '<div class="sum-leg">' +
      st.items.slice(0, 4).map((it) => '<div class="sl-row"><span class="dot" style="background:' + it.color + '"></span><span>' + TJ.esc(it.name) + '</span><b>' + (st.recorded ? (it.ms / st.recorded * 100).toFixed(2) : '0.00') + '%</b></div>').join('') +
      '<div class="sl-row"><span class="dot" style="background:#D5D9E0"></span><span>未记录</span><b>' + (total ? (st.unrecorded / total * 100).toFixed(2) : '0.00') + '%</b></div>' +
      (st.remaining ? '<div class="sl-row"><span class="dot" style="background:#F0F2F5"></span><span>剩余时间</span><b>' + (st.remaining / total * 100).toFixed(2) + '%</b></div>' : '') +
      '</div></div></div>';
    const rows = st.items.map((it) =>
      '<div class="dt-row" data-act="st:item" data-arg="' + (it.catId || '') + '"><span class="dot" style="background:' + it.color + '"></span>' +
      '<span class="dt-n">' + TJ.esc(it.name) + '</span><span class="dt-c">' + it.count + '次</span>' +
      '<span class="dt-p">' + (it.pct * 100).toFixed(1) + '%</span>' +
      '<span class="dt-bar"><i style="width:' + (it.pct * 100).toFixed(1) + '%;background:' + it.color + '"></i></span>' +
      '<span class="dt-v">' + TJ.durShort(it.ms) + '</span>' + TJ.icon('right', 16) + '</div>').join('');
    const yest = M.yesterdayUnrecorded(TJ.db, TJ.state.statsDay);
    const unRow = '<div class="dt-row"><span class="dot" style="background:#D5D9E0"></span><span class="dt-n">未记录</span>' +
      '<span class="dt-c"></span><span class="dt-p">0%</span><span class="dt-bar"><i style="width:0%"></i></span>' +
      '<span class="dt-v">' + TJ.durShort(st.unrecorded) + '</span>' +
      '<span class="dt-badge">昨日同期 ' + TJ.durShort(yest) + '</span></div>';
    const restRow = st.remaining ? '<div class="dt-row"><span class="dot" style="background:#F0F2F5"></span><span class="dt-n">剩余时间</span>' +
      '<span class="dt-c"></span><span class="dt-p"></span><span class="dt-bar"><i style="width:0%"></i></span>' +
      '<span class="dt-v">' + TJ.durShort(st.remaining) + '</span></div>' : '';
    const metricCard = '<div class="stats-metrics">' +
      '<div class="card st-metric"><b>' + TJ.durShort(st.recorded) + '</b><span>有效记录时长</span></div>' +
      '<div class="card st-metric"><b>' + TJ.durShort(st.unrecorded) + '</b><span>未记录时长</span></div>' +
      '<div class="card st-metric"><b>' + st.items.reduce((a, it) => a + it.count, 0) + '</b><span>记录次数</span></div></div>';
    return metricCard + '<div class="stats-charts">' + clockCard + sumCard + '</div>' +
      '<div class="card stats-detail"><div class="cd-h"><span>明细</span></div>' +
      (rows || '<div class="dim pad">范围内没有记录</div>') + unRow + restRow + '</div>';
  }

  // ── 分析 ──
  function analysisHtml() {
    const cards = TJ.db.analyses || [];
    const intro = '<div class="card intro"><div class="cd-h"><span>分析模块功能介绍</span></div>' +
      '<div class="intro-b"><b>作用：</b>通过设置一些参数对某分类进行单独细致的分析。<br>' +
      '<b>例子：</b>分析睡觉时长。习惯在凌晨 12 点前早睡的同学，统计时因为跨天，会将一段完整的睡觉拆成两段，'
      + '导致统计数据不符合实际。这时分析模块应运而生。只需创建一个分析，绑定上【睡觉】，设置【一天起始时间】为昨中午 12:00 即可。</div>' +
      '<div class="intro-t">快点击右上角的 + 号按钮添加一个分析试试吧！</div>' +
      (cards.length ? '' : '<div class="intro-d">↓ 以下为示例数据 ↓</div>') + '</div>';
    const demo = cards.length ? '' :
      '<div class="card an-card"><div class="an-h"><span class="dot" style="background:#6366F1"></span><b>睡觉时长</b>' +
      '<span class="an-nav"><button class="tb-btn sm" data-act="an:step" data-arg="demo|-1">' + TJ.icon('left', 16) + '</button>' +
      '<button class="tb-btn sm" data-act="an:step" data-arg="demo|1">' + TJ.icon('right', 16) + '</button></span></div>' +
      '<div class="an-b"><div class="an-st"><div>日均：0m</div><div>周总：0m</div><div class="an-lab">2026年第50周</div></div>' +
      '<div class="an-ch">' + barsSvg([{ label: '一', value: 0 }, { label: '二', value: 0 }, { label: '三', value: 0 }, { label: '四', value: 0 }, { label: '五', value: 0 }, { label: '六', value: 0 }, { label: '日', value: 0 }], '#6366F1', 'ms') + '</div></div></div>';
    const list = cards.map((a) => {
      const anchor = TJ.state.analysisAnchor || TJ.state.statsDay;
      const ser = M.analysisSeries(TJ.db, a, anchor);
      const unit = a.metric === 'count' ? 'count' : 'ms';
      const left = ser.kind === 'week'
        ? '<div>日均：' + (unit === 'count' ? ser.avg.toFixed(1) + '次' : TJ.durShort(ser.avg)) + '</div><div>周总：' + (unit === 'count' ? ser.total + '次' : TJ.durShort(ser.total)) + '</div>'
        : '<div>日均：' + ser.avg.toFixed(1) + '次</div><div>月总：' + ser.total + '次</div>';
      return '<div class="card an-card" data-act="an:edit" data-arg="' + a.id + '"><div class="an-h">' +
        '<span class="dot" style="background:' + a.color + '"></span><b>' + TJ.esc(a.name) + '</b>' +
        '<span class="an-nav"><button class="tb-btn sm" data-act="an:step" data-arg="' + a.id + '|-1">' + TJ.icon('left', 16) + '</button>' +
        '<button class="tb-btn sm" data-act="an:step" data-arg="' + a.id + '|1">' + TJ.icon('right', 16) + '</button></span></div>' +
        '<div class="an-b"><div class="an-st">' + left + '<div class="an-lab">' + ser.label + '</div></div>' +
        '<div class="an-ch">' + (ser.kind === 'week' ? barsSvg(ser.days, a.color, unit) : monthGridHtml(ser.days, a.color)) + '</div></div></div>';
    }).join('');
    return intro + demo + list;
  }

  // ── 标签 ──
  function tagHtml() {
    const r = curRange();
    const st = M.statsRange(TJ.db, r[0], r[1]);
    if (!st.tags.length) {
      return '<div class="empty"><div class="empty-ico">' + TJ.icon('gift', 56) + '</div><div class="empty-t">空空如也~</div></div>';
    }
    return '<div class="card">' + st.tags.map((t) =>
      '<div class="dt-row"><span class="dot" style="background:' + t.color + '"></span><span class="dt-n">' + TJ.esc(t.name) + '</span>' +
      '<span class="dt-c">' + t.count + '次</span><span class="dt-p">' + (t.pct * 100).toFixed(1) + '%</span>' +
      '<span class="dt-bar"><i style="width:' + (t.pct * 100).toFixed(1) + '%;background:' + t.color + '"></i></span>' +
      '<span class="dt-v">' + TJ.durShort(t.ms) + '</span></div>').join('') + '</div>';
  }

  TJ.views.stats = {
    render: function () {
      const tab = TJ.state.statsTab;
      const right = tab === 'analysis'
        ? '<button class="tb-btn" data-act="an:new">' + TJ.icon('plus') + '</button>'
        : '<button class="tb-btn" data-act="st:display">' + TJ.icon('slider') + '</button>' +
          '<button class="tb-btn" data-act="st:filter">' + TJ.icon('filter') + '</button>';
      const head = '<div class="topbar"><div class="tb-l">' + segHtml() + '</div><div class="tb-r">' + right + '</div></div>';
      const range = tab === 'analysis' ? '' : rangeBarHtml();
      const body = tab === 'analysis' ? analysisHtml() : (tab === 'tag' ? tagHtml() : dailyHtml());
      return head + range + '<div class="tl-body stats">' + body + '</div>';
    },
  };

  TJ.ACT['st:tab'] = (arg) => { TJ.state.statsTab = arg; TJ.render(); };
  TJ.ACT['st:range'] = (arg) => {
    TJ.db.settings.statsRange = arg;
    M.commit(TJ.db, ['settings']);
    if (arg === 'custom') { TJ.state.customFrom = TJ.state.statsDay; TJ.state.customTo = TJ.state.statsDay; }
    TJ.render();
  };
  TJ.ACT['st:prev'] = () => { step(-1); TJ.render(); };
  TJ.ACT['st:next'] = () => { step(1); TJ.render(); };
  TJ.ACT['st:from'] = (v) => { TJ.state.customFrom = v; TJ.render(); };
  TJ.ACT['st:to'] = (v) => { TJ.state.customTo = v; TJ.render(); };
  TJ.ACT['st:half'] = (arg) => { TJ.db.settings.clockHalf = +arg ? 1 : 0; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['st:clockfold'] = () => { TJ.db.settings.clockCollapsed = !TJ.db.settings.clockCollapsed; M.commit(TJ.db, ['settings']); TJ.render(); };
  TJ.ACT['st:display'] = () => {
    const s = TJ.db.settings;
    TJ.openSheet('<div class="sheet-head"><span>显示设置</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '折叠时钟图', right: TJ.switchHtml(!!s.clockCollapsed, 'st:clockfold2') }) +
      TJ.rowHtml({ title: '时钟图显示下午', right: TJ.switchHtml(!!s.clockHalf, 'st:half2') }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['st:clockfold2'] = () => { TJ.db.settings.clockCollapsed = !TJ.db.settings.clockCollapsed; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['st:half2'] = () => { TJ.db.settings.clockHalf = TJ.db.settings.clockHalf ? 0 : 1; M.commit(TJ.db, ['settings']); TJ.closeSheet(); TJ.render(); };
  TJ.ACT['st:filter'] = () => {
    const r = curRange();
    const st = M.statsRange(TJ.db, r[0], r[1]);
    TJ.openSheet('<div class="sheet-head"><span>范围信息</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      TJ.rowHtml({ title: '范围', value: rangeLabel() }) +
      TJ.rowHtml({ title: '事件数', value: st.events.length + ' 条' }) +
      TJ.rowHtml({ title: '已记录', value: TJ.durShort(st.recorded) }) +
      TJ.rowHtml({ title: '未记录', value: TJ.durShort(st.unrecorded) }) +
      TJ.rowHtml({ title: '剩余时间', value: TJ.durShort(st.remaining) }) +
      '</div>', { cls: 'menu' });
  };
  TJ.ACT['st:item'] = (arg) => {
    const r = curRange();
    const st = M.statsRange(TJ.db, r[0], r[1]);
    const it = st.items.find((x) => (x.catId || '') === (arg || ''));
    if (!it) return;
    const subs = it.subs && it.subs.length
      ? '<div class="cd-h"><span>子分类</span></div>' + it.subs.map((s) =>
        '<div class="dt-row"><span class="dot" style="background:' + s.color + '"></span><span class="dt-n">' + TJ.esc(s.name) + '</span>' +
        '<span class="dt-c">' + s.count + '次</span><span class="dt-v">' + TJ.durShort(s.ms) + '</span></div>').join('') : '';
    const evs = st.events.filter((c) => {
      const fam = it.catId ? M.catFamily(TJ.db, it.catId) : [null];
      return fam.indexOf(c.ev.catId) >= 0;
    });
    TJ.openSheet('<div class="sheet-head"><span>' + TJ.esc(it.name) + '</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + subs +
      '<div class="cd-h"><span>事件（' + evs.length + '）</span></div>' +
      (evs.map((c) => '<div class="dt-row"><span class="dt-n">' + M.fmtClock(c.start) + ' - ' + M.fmtClock(c.end) + '</span>' +
        '<span class="dt-v">' + TJ.durShort(c.ms) + '</span></div>').join('') || '<div class="dim pad">没有事件</div>') +
      '</div>', { cls: 'menu' });
  };

  // ── 分析卡片 ──
  function analysisSheet(a) {
    const db = TJ.db;
    const isNew = !a;
    const cur = a || { name: '', catId: null, dayStart: '00:00', metric: 'duration', color: '#2F7BF6' };
    const cats = M.catFlat(db);
    TJ.openSheet('<div class="sheet-head"><span>' + (isNew ? '添加分析' : '编辑分析') + '</span>' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' +
      '<div class="fm-row"><label>名称</label><input id="anName" value="' + TJ.esc(cur.name) + '" placeholder="例如：睡觉时长"></div>' +
      '<div class="fm-row"><label>分类</label><select id="anCat"><option value="">无分类</option>' +
      cats.map((c) => '<option value="' + c.id + '"' + (cur.catId === c.id ? ' selected' : '') + '>' + TJ.esc(c.name) + '</option>').join('') + '</select></div>' +
      '<div class="fm-row"><label>一天起始时间</label><input id="anStart" type="time" value="' + TJ.esc(cur.dayStart || '00:00') + '"></div>' +
      '<div class="fm-row"><label>指标</label><select id="anMetric">' +
      '<option value="duration"' + (cur.metric === 'duration' ? ' selected' : '') + '>时长</option>' +
      '<option value="count"' + (cur.metric === 'count' ? ' selected' : '') + '>次数</option></select></div>' +
      '<div class="fm-row"><label>颜色</label><input id="anColor" type="color" value="' + TJ.esc(cur.color || '#2F7BF6') + '"></div>' +
      '</div><div class="sheet-foot">' +
      (isNew ? '' : '<button class="btn ghost" data-act="an:del" data-arg="' + cur.id + '">删除</button>') +
      '<button class="btn primary" data-act="an:save" data-arg="' + (isNew ? '' : cur.id) + '">保存</button></div>', { cls: 'picker' });
  }
  TJ.ACT['an:new'] = () => analysisSheet(null);
  TJ.ACT['an:edit'] = (arg) => { const a = (TJ.db.analyses || []).find((x) => x.id === arg); if (a) analysisSheet(a); };
  TJ.ACT['an:save'] = (arg) => {
    const p = {
      name: (TJ.$('#anName') || {}).value || '新分析',
      catId: (TJ.$('#anCat') || {}).value || null,
      dayStart: (TJ.$('#anStart') || {}).value || '00:00',
      metric: (TJ.$('#anMetric') || {}).value || 'duration',
      color: (TJ.$('#anColor') || {}).value || '#2F7BF6',
    };
    if (arg) M.updateAnalysis(TJ.db, arg, p); else M.addAnalysis(TJ.db, p);
    TJ.closeSheet(); TJ.render();
  };
  TJ.ACT['an:del'] = (arg) => { TJ.closeSheet(); TJ.confirm('删除这个分析？', () => { M.removeAnalysis(TJ.db, arg); TJ.render(); }, '删除'); };
  TJ.ACT['an:step'] = (arg, el) => {
    const parts = String(arg).split('|');
    const dir = +parts[1] || 0;
    const base = TJ.state.analysisAnchor || TJ.state.statsDay;
    const ms = M.parseDay(base);
    const card = (TJ.db.analyses || []).find((x) => x.id === parts[0]);
    const unit = card && card.metric === 'count' ? 30 : 7;
    TJ.state.analysisAnchor = M.dayKey(M.addDays(ms, dir * unit));
    TJ.render();
  };
})();
