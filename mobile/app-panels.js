/*! 每日计划 · 面板与子页（事件面板、分类/时长/标签选择、日志编辑、搜索、首次运行） */
(function () {
  'use strict';
  const TJ = window.TJ, M = TJ.M;

  // ── 事件面板 ──
  function defaultStart() {
    const now = Date.now();
    const last = M.lastEndBefore(TJ.db, now);
    if (last && last <= now && now - last < 12 * 3600000) return last;
    return now;
  }

  function panelHtml(st) {
    const db = TJ.db;
    const isEdit = !!st.id;
    const cats = M.catFlat(db).filter((c) => {
      if (db.settings.hideParentCategory && M.catChildren(db, c.id).length) return false;
      return true;
    });
    const fc = db.settings.fontColor === 'black' ? '#1b1d21' : '#fff';
    // 类型只先露最常用的 3 个，其余收在「更多」里，点了才展开
    const use = catUsage(db);
    const order = cats.slice().sort((a, b) => {
      const ua = use[a.id], ub = use[b.id];
      const na = ua ? ua.n : 0, nb = ub ? ub.n : 0;
      if (nb !== na) return nb - na;
      return (ub ? ub.at : 0) - (ua ? ua.at : 0);
    });
    const moreOpen = !!TJ.state.epCatMore;
    const shown = moreOpen ? order : order.slice(0, 3);
    const chips = shown.map((c) => {
      const on = st.catId === c.id;
      return '<button class="cat-chip' + (on ? ' on' : '') + (c.parentId ? ' sub' : '') + '" data-act="ep:cat:set" data-arg="' + c.id + '" style="' + TJ.catStyle(c.color) + '">' + TJ.esc(c.name) + '</button>';
    }).join('') +
      (order.length > 3 ? '<button class="cat-chip more" data-act="ep:catmore">' + (moreOpen ? '收起' : '更多 ' + (order.length - 3)) + '</button>' : '') +
      '<button class="cat-chip gear" data-act="ep:cat:manage">' + TJ.icon('gear', 16) + '管理</button>';
    const dur = st.end ? Math.max(0, st.end - st.start) : 0;
    const statusText = st.status === 'running' ? '进行中' : (st.status === 'done' ? '已完成' : '未开始');
    const wheels = '<div class="ep-wheels">' +
      '<div class="ep-col"><div class="ep-lab">' + (isEdit ? '' : '上尾') + '</div>' + TJ.timeWheelHtml('epS', st.start) + '</div>' +
      '<div class="ep-col"><div class="ep-lab">' + (isEdit ? '' : '当前') + '</div>' +
      TJ.timeWheelHtml('epE', st.noEnd ? st.start : (st.end || (isEdit ? st.start : Date.now()))) + '</div>' +
      (isEdit ? '<div class="ep-status ' + st.status + '">' + statusText + '</div>' : '') + '</div>';
    const tags = st.tagIds.map((id) => {
      const t = M.tagById(db, id); if (!t) return '';
      return '<span class="cat-tag sm" style="' + TJ.catStyle(t.color) + '">' + TJ.esc(t.name) + '</span>';
    }).join('');
    const btns = isEdit
      ? '<button class="btn ghost danger" data-act="ep:del" aria-label="删除">' + TJ.icon('trash', 18) + '</button>' +
        '<button class="btn" data-act="ep:start">开始计时</button>' +
        '<button class="btn primary" data-act="ep:save">修改</button>'
      : '<button class="btn" data-act="ep:more">继续添加</button>' +
        '<button class="btn primary" data-act="ep:save">添加</button>';
    return '<div class="sheet-head ev-head">' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button>' +
      '<div class="ev-head-r">' +
      '<button class="pick" data-act="ep:cat">' + TJ.esc(st.catId ? M.catName(db, st.catId) : '无分类') + TJ.icon('right', 14) + '</button>' +
      '<button class="pick" data-act="ep:dur">' + TJ.durShort(dur) + TJ.icon('right', 14) + '</button>' +
      '</div></div>' +
      '<div class="sheet-body ev-panel">' + wheels +
      '<div class="cat-grid">' + chips + '</div>' +
      '<div class="ep-line"><button class="pick wide" data-act="ep:tags">标签' + (tags ? '<span class="pk-tags">' + tags + '</span>' : '') + TJ.icon('right', 14) + '</button></div>' +
      '<div class="ep-note"><textarea data-inp="ep:note" maxlength="5000" placeholder="备注">' + TJ.esc(st.note) + '</textarea>' +
      '<div class="ep-cnt"><span id="epCnt">' + st.note.length + '</span>/5000</div></div>' +
      '<div class="ep-hist"><button class="link-btn" data-act="ep:hist">' + TJ.icon('note', 16) + '历史备注</button>' +
      (st.planned ? '<span class="planned-flag">日程</span>' : '') + '</div>' +
      '<div class="ep-btns">' + btns + '</div></div>';
  }

  function renderPanel() {
    const st = TJ.ep;
    TJ.openSheet(panelHtml(st), {
      cls: 'evsheet',
      onMount: function (el) {
        TJ.mountWheels(el);
        // 用户一旦动了结束时间的滚轮，就不再按「无时长」处理
        TJ.$$('[data-wheel^="epE"]', el).forEach(function (w) {
          const base = w.scrollTop;
          w.addEventListener('scroll', function () {
            if (TJ.ep && Math.abs(w.scrollTop - base) > 4) TJ.ep.noEnd = false;
          }, { passive: true });
        });
      },
      onClose: function () { TJ.ep = null; },
    });
    const ta = TJ.$('[data-inp="ep:note"]');
    if (ta) ta.addEventListener('input', () => { const c = TJ.$('#epCnt'); if (c) c.textContent = ta.value.length; });
  }

  TJ.openEventPanel = function (id, preset) {
    preset = preset || {};
    const db = TJ.db;
    const ev = id ? M.evById(db, id) : null;
    const now = Date.now();
    TJ.ep = {
      id: ev ? ev.id : null,
      day: ev ? M.dayKey(ev.start) : (preset.day || TJ.state.day),
      start: ev ? ev.start : (preset.start || defaultStart()),
      end: ev ? ev.end : (preset.end || null),
      catId: ev ? ev.catId : (preset.catId || null),
      tagIds: ev ? (ev.tagIds || []).slice() : [],
      note: ev ? ev.note : '',
      planned: ev ? ev.planned : !!preset.planned,
      status: ev ? ev.status : 'todo',
      noEnd: ev ? !ev.end : !!preset.noEnd,
      durMode: 'start',
    };
    if (!ev && preset.start && preset.planned) TJ.ep.end = preset.start + 3600000;
    TJ.state.epCatMore = false;   // 每次打开都只露最常用的三个
    renderPanel();
  };

  function readPanel() {
    const st = TJ.ep;
    const s = TJ.readTime('epS', st.day);
    let e = TJ.readTime('epE', st.day);
    if (e < s) e += M.DAY;            // 结束早于开始 → 跨零点
    const ta = TJ.$('[data-inp="ep:note"]');
    if (ta) st.note = ta.value;
    st.start = s;
    st.end = (st.noEnd || e === s) ? null : e;    // 无时长 → 未开始
    return st;
  }

  function commitPanel(keepOpen) {
    const st = readPanel();
    const db = TJ.db;
    let end = st.end;
    if (!st.id && end != null && end - st.start < 60000) end = null;   // 无时长 → 未开始
    if (st.id) {
      M.updateEvent(db, st.id, { start: st.start, end: end, catId: st.catId, tagIds: st.tagIds, note: st.note, planned: st.planned });
      if (st.note) M.pushNote(db, st.note);
      TJ.closeSheet();
      TJ.toast('已修改');
      TJ.render();
      return;
    }
    const ev = M.addEvent(db ? db : TJ.db, { start: st.start, end: end, catId: st.catId, tagIds: st.tagIds, note: st.note, planned: st.planned });
    if (st.note) M.pushNote(db, st.note);
    TJ.vibrate(15);
    if (keepOpen) {
      TJ.state.day = M.dayKey(ev.start);
      TJ.openEventPanel(null, { start: end || Date.now(), catId: st.catId, tagIds: st.tagIds, planned: st.planned });
      TJ.render();
      return;
    }
    TJ.closeSheet();
    TJ.state.day = M.dayKey(ev.start);
    TJ.toast('已添加');
    TJ.render();
  }

  TJ.ACT['ep:save'] = () => commitPanel(false);
  TJ.ACT['ep:more'] = () => commitPanel(true);
  TJ.ACT['ep:del'] = () => {
    const id = TJ.ep.id;
    TJ.confirm('删除这条事件？进回收站保留 30 天', () => {
      M.removeEvent(TJ.db, id);
      TJ.toast('已放入回收站'); TJ.render();
    }, '删除');
  };
  TJ.ACT['ep:start'] = () => {
    const st = readPanel();
    if (st.id) {
      M.updateEvent(TJ.db, st.id, { catId: st.catId, tagIds: st.tagIds, note: st.note });
      M.startEvent(TJ.db, st.id);
    }
    TJ.closeSheet();
    TJ.render();
  };
  TJ.ACT['ep:note'] = (v) => { if (TJ.ep) TJ.ep.note = v; };
  TJ.ACT['ep:cat:set'] = (arg) => { TJ.ep.catId = arg; renderPanel(); };
  TJ.ACT['ep:catmore'] = () => { TJ.state.epCatMore = !TJ.state.epCatMore; renderPanel(); };
  TJ.ACT['ep:cat'] = () => TJ.openCatPicker(TJ.ep.catId, (id) => { TJ.ep.catId = id; renderPanel(); });
  TJ.ACT['ep:cat:manage'] = () => { TJ.closeSheet(); TJ.pushPage('catManage'); };
  TJ.ACT['ep:tags'] = () => TJ.openTagPicker(TJ.ep.tagIds, (ids) => { TJ.ep.tagIds = ids; renderPanel(); });
  TJ.ACT['ep:dur'] = () => TJ.openDurPicker(TJ.ep, () => renderPanel());
  TJ.ACT['ep:hist'] = () => {
    const list = TJ.db.noteHistory || [];
    if (!list.length) { TJ.toast('还没有历史备注'); return; }
    TJ.openSheet('<div class="sheet-head"><span>历史备注</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + list.map((n, i) => '<div class="row tap" data-act="ep:hist:pick" data-arg="' + i + '"><div class="row-m"><div class="row-t">' + TJ.esc(n) + '</div></div></div>').join('') + '</div>',
    { cls: 'menu' });
  };
  TJ.ACT['ep:hist:pick'] = (arg) => {
    const n = (TJ.db.noteHistory || [])[+arg];
    if (TJ.ep && n) TJ.ep.note = n;
    renderPanel();
  };

  // ── 分类选择器 ──
  /** 每个分类用了多少次、最近一次什么时候，用来决定先露哪几个 */
  function catUsage(db) {
    const st = {};
    (db.events || []).forEach((e) => {
      if (!e || !e.catId) return;
      const s = st[e.catId] || (st[e.catId] = { n: 0, at: 0 });
      s.n++;
      if ((e.start || 0) > s.at) s.at = e.start || 0;
    });
    return st;
  }

  TJ.openCatPicker = function (currentId, onPick, modal) {
    const db = TJ.db;
    TJ._catCurrent = currentId;
    const mode = TJ.state.catPickMode || 'grid';
    const kw = TJ.state.catPickKw || '';
    const roots = M.catRoots(db);
    let body = '';
    if (mode === 'grid') {
      const cats = M.catFlat(db).filter((c) => !(db.settings.hideParentCategory && M.catChildren(db, c.id).length));
      const use = catUsage(db);
      // 常用优先：次数多的在前，同样次数看最近一次使用
      const order = cats.slice().sort((a, b) => {
        const ua = use[a.id], ub = use[b.id];
        const na = ua ? ua.n : 0, nb = ub ? ub.n : 0;
        if (nb !== na) return nb - na;
        return (ub ? ub.at : 0) - (ua ? ua.at : 0);
      });
      const chipOf = (c) => '<button class="cat-chip' + (c.id === currentId ? ' on' : '') + (c.parentId ? ' sub' : '') + '" data-act="cp:pick" data-arg="' + c.id + '" style="' + TJ.catStyle(c.color) + '">' + TJ.esc(c.name) + '</button>';
      const top = order.slice(0, 3);
      const rest = order.slice(3);
      const more = !!TJ.state.cpMore;
      body = '<div class="cat-grid pick">' + top.map(chipOf).join('') +
        (more ? rest.map(chipOf).join('') : '') + '</div>' +
        (rest.length ? '<button class="cp-more" data-act="cp:more">' + (more ? '收起' : '更多 ' + rest.length + ' 个分类') + '</button>' : '');
    } else {
      const rows = [];
      roots.forEach((r) => {
        const kids = M.catChildren(db, r.id);
        if (kw && r.name.indexOf(kw) < 0 && !kids.some((k) => k.name.indexOf(kw) >= 0)) return;
        rows.push('<div class="cp-row" data-act="cp:pick" data-arg="' + r.id + '"><span class="dot" style="background:' + r.color + '"></span>' +
          '<span class="cp-n">' + TJ.esc(r.name) + '</span>' + (kids.length ? '<span class="cp-c">' + kids.length + '</span>' : '') + '</div>');
        kids.forEach((k) => {
          if (kw && k.name.indexOf(kw) < 0) return;
          rows.push('<div class="cp-row sub" data-act="cp:pick" data-arg="' + k.id + '"><span class="dot" style="background:' + k.color + '"></span>' +
            '<span class="cp-n">' + TJ.esc(k.name) + '</span></div>');
        });
      });
      body = '<div class="cp-list">' + (rows.join('') || '<div class="dim pad">没有匹配的分类</div>') + '</div>';
    }
    TJ.openSheet('<div class="sheet-head"><div class="seg">' +
      '<button class="' + (mode === 'grid' ? 'on' : '') + '" data-act="cp:mode" data-arg="grid">' + TJ.icon('grid', 16) + '</button>' +
      '<button class="' + (mode === 'list' ? 'on' : '') + '" data-act="cp:mode" data-arg="list">' + TJ.icon('list', 16) + '</button></div>' +
      '<input class="cp-search" data-inp="cp:kw" value="' + TJ.esc(kw) + '" placeholder="请输入分类">' +
      '<button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + body + '</div>' +
      '<div class="sheet-foot"><button class="btn ghost" data-act="cp:none">无分类</button>' +
      '<button class="btn ghost" data-act="cp:manage">' + TJ.icon('gear', 16) + '管理分类</button></div>',
    { cls: 'picker', onMount: function (el) { const i = TJ.$('.cp-search', el); if (i && TJ.state.cpFocus) i.focus(); } });
    TJ._catPick = onPick;
    TJ._catPickModal = !!modal;
  };
  TJ.ACT['cp:mode'] = (arg) => { TJ.state.catPickMode = arg; TJ.openCatPicker(TJ._catCurrent || null, TJ._catPick, TJ._catPickModal); };
  /** 展开/收起剩下的分类 */
  TJ.ACT['cp:more'] = () => {
    TJ.state.cpMore = !TJ.state.cpMore;
    TJ.openCatPicker(TJ._catCurrent || null, TJ._catPick, TJ._catPickModal);
  };
  TJ.ACT['cp:kw'] = (v) => {
    TJ.state.catPickKw = v;
    TJ.state.catPickMode = 'list';
    const keep = TJ.$('#sheet .sheet-body');
    const db = TJ.db;
    const rows = [];
    M.catRoots(db).forEach((r) => {
      const kids = M.catChildren(db, r.id);
      if (v && r.name.indexOf(v) < 0 && !kids.some((k) => k.name.indexOf(v) >= 0)) return;
      rows.push('<div class="cp-row" data-act="cp:pick" data-arg="' + r.id + '"><span class="dot" style="background:' + r.color + '"></span><span class="cp-n">' + TJ.esc(r.name) + '</span></div>');
      kids.forEach((k) => { if (v && k.name.indexOf(v) < 0) return; rows.push('<div class="cp-row sub" data-act="cp:pick" data-arg="' + k.id + '"><span class="dot" style="background:' + k.color + '"></span><span class="cp-n">' + TJ.esc(k.name) + '</span></div>'); });
    });
    if (keep) keep.innerHTML = '<div class="cp-list">' + (rows.join('') || '<div class="dim pad">没有匹配的分类</div>') + '</div>';
  };
  TJ.ACT['cp:pick'] = (arg) => {
    const fn = TJ._catPick;
    TJ.state.catPickKw = '';
    TJ.closeSheet();
    if (fn) fn(arg);
  };
  TJ.ACT['cp:none'] = () => { const fn = TJ._catPick; TJ.closeSheet(); if (fn) fn(null); };
  TJ.ACT['cp:manage'] = () => { TJ.closeSheet(); TJ.pushPage('catManage'); };

  // ── 时长选择器 ──
  TJ.openDurPicker = function (st, onDone) {
    const dur = st.end ? Math.max(0, st.end - st.start) : 0;
    const mins = Math.round(dur / 60000);
    TJ.state.durMins = mins;
    const end = st.end || st.start;
    TJ.openSheet('<div class="sheet-head"><span>时长</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body dur-pick">' +
      '<div class="dur-cap" id="durCap">' + TJ.durShort(mins * 60000) + '</div>' +
      '<div class="dur-btns">' + [-10, -5, -1, 1, 5, 10].map((d) =>
        '<button class="btn-mini" data-act="dur:add" data-arg="' + d + '">' + (d > 0 ? '+' : '') + d + '</button>').join('') + '</div>' +
      '<input type="range" min="0" max="720" step="1" value="' + Math.min(720, mins) + '" id="durRange" data-inp="dur:range">' +
      '<div class="dur-fix"><button class="btn-mini' + (st.durMode === 'start' ? ' on' : '') + '" data-act="dur:mode" data-arg="start">固定起始</button>' +
      '<button class="btn-mini' + (st.durMode === 'end' ? ' on' : '') + '" data-act="dur:mode" data-arg="end">固定结束</button></div>' +
      '<div class="dur-times"><span>起始 ' + M.fmtClock(st.start) + '</span><span>结束 ' + M.fmtClock(end) + '</span></div>' +
      '</div><div class="sheet-foot"><button class="btn ghost" data-act="sheet:close">取消</button>' +
      '<button class="btn primary" data-act="dur:ok">确定</button></div>', { cls: 'picker' });
    TJ._durDone = onDone;
  };
  function refreshDur() {
    const cap = TJ.$('#durCap');
    if (cap) cap.textContent = TJ.durShort(TJ.state.durMins * 60000);
    const r = TJ.$('#durRange');
    if (r) r.value = Math.min(720, TJ.state.durMins);
  }
  TJ.ACT['dur:add'] = (arg) => { TJ.state.durMins = Math.max(0, TJ.state.durMins + (+arg)); refreshDur(); };
  TJ.ACT['dur:range'] = (v) => { TJ.state.durMins = +v; refreshDur(); };
  TJ.ACT['dur:mode'] = (arg) => {
    TJ.ep.durMode = arg;
    TJ.$$('.dur-fix .btn-mini').forEach((b) => b.classList.toggle('on', b.dataset.arg === arg));
  };
  TJ.ACT['dur:ok'] = () => {
    const st = TJ.ep;
    const ms = TJ.state.durMins * 60000;
    if (st.durMode === 'end') {
      const end = st.end || st.start;
      st.end = end; st.start = end - ms;
    } else {
      st.end = st.start + ms;
    }
    st.noEnd = (ms === 0);
    if (ms === 0) st.end = null;
    TJ.closeSheet();
    if (TJ._durDone) TJ._durDone();
  };

  // ── 标签选择器 ──
  TJ.openTagPicker = function (current, onDone) {
    const db = TJ.db;
    const sel = (current || []).slice();
    const tags = (db.tags || []).filter((t) => !t.archived);
    const rows = tags.map((t) =>
      '<div class="row tap" data-act="tp:toggle" data-arg="' + t.id + '"><div class="row-m"><div class="row-t"><span class="dot" style="background:' + t.color + '"></span> ' + TJ.esc(t.name) + '</div></div>' +
      '<div class="row-v">' + (sel.indexOf(t.id) >= 0 ? TJ.icon('check', 18) : '') + '</div></div>').join('');
    TJ.openSheet('<div class="sheet-head"><span>标签</span><button class="x" data-act="sheet:close">' + TJ.icon('close', 20) + '</button></div>' +
      '<div class="sheet-body">' + (rows || '<div class="dim pad">标签是空的，可在下方添加</div>') +
      '<div class="tp-add"><input id="tpNew" placeholder="新标签名称"><button class="btn-mini" data-act="tp:new">添加</button></div></div>' +
      '<div class="sheet-foot"><button class="btn primary" data-act="tp:ok">确定</button></div>', { cls: 'picker' });
    TJ._tagSel = sel;
    TJ._tagDone = onDone;
  };
  TJ.ACT['tp:toggle'] = (arg) => {
    const i = TJ._tagSel.indexOf(arg);
    if (i >= 0) TJ._tagSel.splice(i, 1); else TJ._tagSel.push(arg);
    TJ.openTagPicker(TJ._tagSel, TJ._tagDone);
  };
  TJ.ACT['tp:new'] = () => {
    const inp = TJ.$('#tpNew');
    const name = inp ? inp.value.trim() : '';
    if (!name) { TJ.toast('请输入标签名称'); return; }
    const t = M.addTag(TJ.db, { name: name });
    TJ._tagSel.push(t.id);
    TJ.openTagPicker(TJ._tagSel, TJ._tagDone);
  };
  TJ.ACT['tp:ok'] = () => { const fn = TJ._tagDone; TJ.closeSheet(); if (fn) fn(TJ._tagSel.slice()); };

  // ── 日志编辑页 ──
  TJ.pages.journal = {
    render: function (p) {
      const j = M.getJournal(TJ.db, p.day, p.kind);
      const title = p.kind === 'morning' ? '晨间日志' : '夜晚总结';
      const body = j ? j.body : '';
      const tt = j ? j.title : '';
      return '<div class="topbar"><div class="tb-l"><button class="tb-btn" data-act="journal:save">' + TJ.icon('back') + '</button>' +
        '<span class="tb-title">' + title + '</span></div><div class="tb-r">' +
        '<button class="tb-btn" data-act="journal:save">' + TJ.icon('save') + '</button>' +
        '<button class="tb-btn" data-act="journal:save">' + TJ.icon('check') + '</button></div></div>' +
        '<div class="jr-date">' + TJ.icon(p.kind === 'morning' ? 'sun' : 'moon', 20) +
        '<span>' + M.fmtFullDate(M.parseDay(p.day)) + '</span><span class="jr-cnt"><span id="jrCnt">' + (tt.length + body.length) + '</span>/5000</span></div>' +
        '<div class="jr-body"><input id="jrTitle" class="jr-title" placeholder="标题（可选）" value="' + TJ.esc(tt) + '" maxlength="100">' +
        '<textarea id="jrText" class="jr-text" maxlength="5000" placeholder="可以记录：今日目标 / 重要事项 / 心情状态">' + TJ.esc(body) + '</textarea></div>';
    },
    after: function () {
      const t = TJ.$('#jrText'), ti = TJ.$('#jrTitle');
      const upd = () => { const c = TJ.$('#jrCnt'); if (c) c.textContent = (t ? t.value.length : 0) + (ti ? ti.value.length : 0); };
      if (t) t.addEventListener('input', upd);
      if (ti) ti.addEventListener('input', upd);
    },
  };
  TJ.ACT['journal:save'] = () => {
    const p = TJ.state.pageParams;
    const t = TJ.$('#jrText'), ti = TJ.$('#jrTitle');
    M.saveJournal(TJ.db, p.day, p.kind, { title: ti ? ti.value : '', body: t ? t.value : '' });
    TJ.toast('已保存');
    TJ.popPage();
  };

  // ── 搜索页 ──
  function runSearch() {
    const s = TJ.state.search;
    const kw = (s.kw || '').trim().toLowerCase();
    const cats = s.cats || [];
    const out = [];
    TJ.db.events.forEach((e) => {
      if (cats.length && cats.indexOf(e.catId) < 0) return;
      if (kw) {
        const note = (e.note || '').toLowerCase();
        const tags = (e.tagIds || []).map((id) => M.tagName(TJ.db, id).toLowerCase()).join(' ');
        if (note.indexOf(kw) < 0 && tags.indexOf(kw) < 0) return;
      }
      out.push(e);
    });
    out.sort((a, b) => b.start - a.start);
    s.results = out;
    s.done = true;
  }
  TJ.pages.search = {
    render: function () {
      const s = TJ.state.search;
      const cats = M.catFlat(TJ.db);
      const chips = cats.map((c) => '<button class="chip' + (s.cats.indexOf(c.id) >= 0 ? ' on' : '') + '" data-act="srch:cat" data-arg="' + c.id + '">' + TJ.esc(c.name) + '</button>').join('');
      let body = '<div class="empty"><div class="empty-s">输入关键字搜索备注与标签，可再按分类筛选</div></div>';
      if (s.done) {
        const res = s.results || [];
        const total = res.reduce((sum, e) => sum + M.evDuration(e), 0);
        const groups = {};
        res.forEach((e) => { const k = M.dayKey(e.start); (groups[k] || (groups[k] = [])).push(e); });
        const keys = Object.keys(groups).sort().reverse();
        body = '<div class="srch-sum">共搜索到（' + res.length + '）条结果，总时长' + TJ.durShort(total) + '</div>' +
          (keys.length ? keys.map((k) => '<div class="srch-day">' + M.fmtFullDate(M.parseDay(k)) + '</div>' +
            groups[k].map((e) => TJ.evRow(e)).join('')).join('') : '<div class="empty"><div class="empty-t">没有结果</div></div>');
      }
      return '<div class="topbar"><div class="tb-l"><button class="tb-btn" data-act="page:back">' + TJ.icon('close') + '</button>' +
        '<input class="srch-in" data-inp="srch:kw" value="' + TJ.esc(s.kw) + '" placeholder="输入关键字(搜备注、标签)"></div>' +
        '<div class="tb-r"><button class="tb-btn" data-act="srch:go">' + TJ.icon('search') + '</button></div></div>' +
        '<div class="chip-row">' + chips + '</div>' + '<div class="tl-body">' + body + '</div>';
    },
    after: function () {
      const i = TJ.$('.srch-in');
      if (i) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { runSearch(); TJ.render(); } });
    },
  };
  TJ.ACT['srch:kw'] = (v) => { TJ.state.search.kw = v; };
  TJ.ACT['srch:go'] = () => { runSearch(); TJ.render(); };
  TJ.ACT['srch:cat'] = (arg) => {
    const s = TJ.state.search;
    const i = s.cats.indexOf(arg);
    if (i >= 0) s.cats.splice(i, 1); else s.cats.push(arg);
    runSearch(); TJ.render();
  };

  // ── 首次运行 ──
  TJ.onBoot = function () {
    const db = TJ.db;
    if (!db.meta.firstRunDone) {
      setTimeout(() => {
        TJ.dialog({
          title: '指定时间日志备份目录',
          html: '<div class="fr-steps"><div class="fr-step"><b>步骤 1</b> 选择文件夹<div class="dim">本应用（每日计划）把自动备份写入应用内部归档目录（卸载会丢失）；'
            + '如需长期保存，可在「我的 → 数据管理」导出到系统下载目录（卸载不丢失）。</div></div>'
            + '<div class="fr-step"><b>步骤 2</b> 确定<div class="dim">已选目录：应用内部归档</div></div></div>',
          buttons: [
            { text: '暂不设置', act: 'fr:skip' },
            { text: '确定', act: 'fr:ok', primary: true },
          ],
        });
      }, 350);
    } else if (TJ.autoBackup) {
      TJ.autoBackup();
    }
  };
  TJ.ACT['fr:skip'] = () => { TJ.db.meta.firstRunDone = true; M.commit(TJ.db); TJ.closeSheet(); };
  TJ.ACT['fr:ok'] = () => {
    TJ.db.meta.firstRunDone = true; M.commit(TJ.db);
    TJ.closeSheet();
    if (TJ.autoBackup) TJ.autoBackup(true);
  };
})();
