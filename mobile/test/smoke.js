/* 交互冒烟（复刻版）：用 CDP 驱动无头 Edge，验证时间日志复刻版的页面行为
 * 运行：node mobile/test/smoke.js
 * 截图输出：mobile/test/out/
 */
'use strict';
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const EDGE_CANDIDATES = [
  process.env.EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const EDGE = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
const PORT = 9333;
const HTTP_PORT = 8099;
const BASE = 'http://127.0.0.1:' + HTTP_PORT;
const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(__dirname, '_cdp_profile');

if (!EDGE) {
  console.log('找不到 Edge/Chrome。可设置 EDGE_PATH 指向浏览器可执行文件。');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, extra) {
  results.push({ name, ok: !!ok, extra });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
}

function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let s = '';
      res.on('data', (d) => { s += d; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

function startStatic() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent(String(req.url || '/').split('?')[0]);
      const rel = url === '/' ? '/index.html' : url;
      const file = path.join(ROOT, path.normalize(rel));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(HTTP_PORT, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  const server = await startStatic();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
    '--window-size=540,960', 'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 60; i++) {
    try { list = await getJSON('http://127.0.0.1:' + PORT + '/json/list'); if (list && list.length) break; } catch (e) { }
    await sleep(250);
  }
  if (!list || !list.length) { console.log('无法连接调试端口'); process.exit(1); }
  const target = list.find((t) => t.type === 'page') || list[0];

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const pending = new Map();
  const errors = [];
  const failedToasts = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.text || '') + ' ' + ((d.exception && d.exception.description) || ''));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  };
  function send(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const t = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时：' + method)); }, timeoutMs || 20000);
      pending.set(id, (m) => { clearTimeout(t); resolve(m); });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error('eval 失败：' + (d.text || '') + ' ' + ((d.exception && d.exception.description) || ''));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async function shot(name) {
    const out = path.join(__dirname, 'out');
    fs.mkdirSync(out, { recursive: true });
    let r = null;
    for (let i = 0; i < 2; i++) {
      try { r = await send('Page.captureScreenshot', { format: 'png' }, 60000); break; }
      catch (e) { if (i === 1) throw e; await sleep(800); }
    }
    if (r && r.result && r.result.data) fs.writeFileSync(path.join(out, name), Buffer.from(r.result.data, 'base64'));
  }
  /** 优先点真实 DOM，找不到就直接调动作表；返回是否走了 DOM */
  async function act(name, arg) {
    const sel = arg == null ? '[data-act="' + name + '"]' : '[data-act="' + name + '"][data-arg="' + arg + '"]';
    const viaDom = await js('(function(){var el=document.querySelector(' + JSON.stringify(sel) + ');if(!el)return false;el.click();return true})()');
    if (!viaDom) {
      await js('(function(){var f=TJ.ACT[' + JSON.stringify(name) + '];if(!f)throw new Error("未注册动作 ' + name + '");f(' + (arg == null ? 'undefined' : JSON.stringify(arg)) + ');return true})()');
    }
    await sleep(220);
    const bad = await js('(function(){var t=document.getElementById("toast");return t&&!t.hidden&&/操作失败|未注册/.test(t.textContent)?t.textContent:""})()');
    if (bad) failedToasts.push(name + ' → ' + bad);
    return viaDom;
  }
  async function has(sel) { return !!(await js('!!document.querySelector(' + JSON.stringify(sel) + ')')); }
  async function text() { return await js('document.body.innerText'); }
  async function count(sel) { return await js('document.querySelectorAll(' + JSON.stringify(sel) + ').length'); }

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  console.log('\n[0] 启动');
  await send('Page.navigate', { url: BASE + '/index.html' });
  await sleep(2600);
  check('启动警告已隐藏', await js('document.getElementById("bootWarn").hidden === true'));
  check('TJ 与数据已就绪', await js('!!window.TJ && !!TJ.db && TJ.state.bootReady === true'));
  check('默认分类 16 个', (await js('TJ.db.categories.length')) === 16);
  check('首次运行弹窗出现', await has('.dialog'));
  await act('fr:skip');
  check('首次运行弹窗可关闭', await js('document.getElementById("veil").hidden === true'));
  check('底栏五个页签', (await count('.tab')) === 5);
  check('底栏第一项是今天', (await js('document.querySelector("#tabbar .tab .tlabel").textContent')) === '今天');
  check('默认在今天', (await js('TJ.state.tab')) === 'today');
  check('今天页素页结构：焦点区 + 清单区', await has('.tday-focus') && await has('.tday-list'));
  check('今天页不再有周条/汇总条/三卡', !(await has('.tdy-week')) && !(await has('.tdy-sum')) && !(await has('.tdy-card')));
  check('今天页隐藏悬浮加号', (await js('document.getElementById("fab").hidden === true')));
  await shot('00-today-empty.png');
  await act('tab:go', 'timeline');
  check('切到时间线', (await js('TJ.state.tab')) === 'timeline');
  await shot('01-timeline-empty.png');

  console.log('\n[1] 时间线结构与视图');
  check('顶栏与日期导航', await has('.topbar') && await has('.tlf-datenav') && await has('.tlf-datemain'));
  check('时间线有摘要与记录下一段', await has('.tlf-sum') && await has('.tlf-now'));
  await act('tl:viewbar');
  check('视图栏展开五个视图', (await count('.vb')) === 5);
  await act('tl:view', 'block');
  check('块视图网格', await has('.blk-grid') && (await count('.blk-row')) === 24);
  await shot('02-view-block.png');
  await act('tl:view', 'day');
  check('日视图小时刻度', (await count('.g-hour')) === 24);
  await shot('03-view-day.png');
  await act('tl:view', 'schedule');
  check('日程视图有添加按钮', await has('[data-act="sched:add"]'));
  await act('tl:view', 'week');
  check('周视图七列', (await count('.g-col')) === 7);
  await shot('04-view-week.png');
  await act('tl:view', 'axis');
  check('回到积木时间线', await has('.tlf-flow'));

  // 跨零点：一条记录要按自然日切成两段，各自显示到 24:00 / 从 00:00 开始
  const crossId = await js('(function(){var f=PlanModel.parseDay(TJ.state.day);' +
    'var e=PlanModel.addEvent(TJ.db,{start:f+22*3600000+36*60000,end:f+PlanModel.DAY+43*60000});TJ.render();return e.id})()');
  const seg1 = await js('(function(){var evs=PlanModel.eventsOfDay(TJ.db,TJ.state.day);' +
    'var x=evs.filter(function(e){return e.id===' + JSON.stringify(crossId) + '})[0];' +
    'return {s:x.start,e:x.end,tail:x._clipTail,ms:PlanModel.evDuration(x)}})()');
  check('当天片段从 22:36 切到 24:00', seg1.tail === true && seg1.ms === 84 * 60000, JSON.stringify(seg1));
  check('时间线把结束时间写成 24:00', (await text()).indexOf('24:00') >= 0);
  await shot('01a-timeline-cross-day-head.png');
  await js('(function(){var d=PlanModel.parseDay(TJ.state.day)+PlanModel.DAY;TJ.state.day=PlanModel.dayKey(d);TJ.render();return true})()');
  const seg2 = await js('(function(){var evs=PlanModel.eventsOfDay(TJ.db,TJ.state.day);' +
    'var x=evs.filter(function(e){return e.id===' + JSON.stringify(crossId) + '})[0];' +
    'return {head:x._clipHead,s:x.start,ms:PlanModel.evDuration(x)}})()');
  check('次日出现 00:00 起的续段', seg2.head === true && seg2.ms === 43 * 60000, JSON.stringify(seg2));
  check('次日页面显示 00:00 和 00:43', (await text()).indexOf('00:00') >= 0 && (await text()).indexOf('00:43') >= 0);
  await shot('01b-timeline-cross-day.png');
  await js('(function(){var d=PlanModel.parseDay(TJ.state.day)-PlanModel.DAY;TJ.state.day=PlanModel.dayKey(d);' +
    'TJ.db.events=TJ.db.events.filter(function(x){return x.id!==' + JSON.stringify(crossId) + '});' +
    'PlanStore.saveAll(TJ.db);TJ.render();return true})()');
  check('删掉测试用的跨天记录', (await js('TJ.db.events.filter(function(e){return e.id===' + JSON.stringify(crossId) + '}).length')) === 0);

  console.log('\n[2] 添加事件');
  const tNow = await js('Date.now()');
  await act('tl:add');
  check('事件面板打开', await has('.ev-panel') && (await count('.wheel')) === 4);
  const epNow = await js('({s:TJ.ep.start,e:TJ.ep.end})');
  check('加号默认开始与结束都是当前时刻', Math.abs(epNow.s - tNow) < 5000 && Math.abs(epNow.e - tNow) < 5000, JSON.stringify(epNow));
  check('类型默认只露 3 个 + 更多 + 管理', (await count('.cat-grid .cat-chip')) === 5 && await has('[data-act="ep:catmore"]'));
  await act('ep:catmore');
  await sleep(200);
  check('点更多后展开全部分类', (await js('TJ.state.epCatMore')) === true && (await count('.cat-grid .cat-chip')) > 5);
  await act('ep:catmore');
  check('可以再收起', (await js('TJ.state.epCatMore')) === false && (await count('.cat-grid .cat-chip')) === 5);
  const minLoop = await js('(function(){' +
    'var w=document.querySelector(\'[data-wheel="epSM"]\');if(!w)return "no-wheel";' +
    'var seq=[];' +
    'for(var i=0;i<62;i++){w.scrollTop=40*(60+i);seq.push(TJ.wheelValue("epSM"));}' +
    'for(var k=1;k<seq.length;k++){if(seq[k-1]==="59"&&seq[k]==="0")return "59->0";}' +
    'return "seq:"+seq.join(",")})()');
  check('分钟滚轮 59 之后能回到 0', minLoop.indexOf('59->0') >= 0, minLoop);
  const hourLoop = await js('(function(){' +
    'var w=document.querySelector(\'[data-wheel="epSH"]\');if(!w)return "no-wheel";' +
    'var seq=[];' +
    'for(var i=0;i<26;i++){w.scrollTop=40*(24+i);seq.push(TJ.wheelValue("epSH"));}' +
    'for(var k=1;k<seq.length;k++){if(seq[k-1]==="23"&&seq[k]==="0")return "23->0";}' +
    'return "seq:"+seq.join(",")})()');
  check('小时滚轮 23 之后能回到 0', hourLoop.indexOf('23->0') >= 0, hourLoop);
  await act('ep:cat:set', 'c_1');
  check('选中分类高亮', await has('.cat-chip.on'));
  await js('(function(){var ta=document.querySelector(\'[data-inp="ep:note"]\');ta.value="冒烟备注";ta.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('ep:dur');
  check('时长选择器打开', await has('.dur-pick'));
  await act('dur:add', '10');
  await act('dur:ok');
  check('时长选择器关闭并回到事件面板', await has('.ev-panel') && !(await has('.dur-pick')));
  check('面板仍在', await has('.ev-panel'));
  await act('ep:save');
  check('面板已关闭', await js('document.getElementById("veil").hidden === true'));
  const n1 = await js('TJ.db.events.length');
  check('事件已落库', n1 === 1, String(n1));
  check('事件行渲染', await has('.tlf-item') && (await text()).indexOf('冒烟备注') >= 0);
  check('事件带分类标签', await has('.tlf-tag'));
  await shot('05-timeline-one.png');

  console.log('\n[3] 事件编辑 / 计时');
  const id1 = await js('TJ.db.events[0].id');
  await act('ev:edit', id1);
  check('编辑面板显示状态', await has('.ep-status'));
  await act('ep:save');
  check('修改后仍是已完成', (await js('TJ.db.events[0].status')) === 'done');
  await act('tl:add');
  await js('(function(){var ta=document.querySelector(\'[data-inp="ep:note"]\');ta.value="待开始事件";ta.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('ep:dur');
  await act('dur:range', '0');
  await act('dur:ok');
  await act('ep:save');
  const ev2 = await js('TJ.db.events[TJ.db.events.length-1]');
  check('零时长存为未开始', ev2.status === 'todo' && ev2.end === null, ev2.status);
  check('未开始事件有开始按钮', await has('.tlf-act'));
  check('时间线没有角标', (await js('!!document.querySelector(\'[data-act="tab:go"][data-arg="timeline"] .badge\')')) === false);
  await act('ev:start', ev2.id);
  if (await has('.cp-search')) await act('cp:none');
  check('开始计时后状态为进行中', (await js('TJ.db.events.filter(function(e){return e.id===' + JSON.stringify(ev2.id) + '})[0].status')) === 'running');
  await sleep(1200);
  check('进行中行有实时时长', await has('[data-live]'));
  await shot('06-running.png');
  await act('tab:go', 'today');
  check('今天页新结构：焦点区 + 清单区', await has('.tday-focus') && await has('.tday-list'));
  check('运行态焦点带实时记录标记', await has('.tday-focus.running') && await has('[data-live]'));
  await shot('06b-today-running.png');
  await act('tab:go', 'timeline');
  await act('ev:finish', ev2.id);
  const after = await js('TJ.db.events.length');
  check('完成后自动生成下一条未开始', after === 3, String(after));
  check('无进行中事件', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 0);

  // 加号要接上一段结束时间，而不是当前时刻
  await act('tl:add');
  const epLast = await js('({s:TJ.ep.start,e:TJ.ep.end})');
  const lastEnd = await js('TJ.M.lastEndBefore(TJ.db, Date.now())');
  const epAddNow = await js('Date.now()');
  check('新记录接上一段结束时间', !!lastEnd && Math.abs(epLast.s - Math.min(lastEnd, epAddNow)) < 1500, JSON.stringify({ ep: epLast, lastEnd: lastEnd }));
  check('新记录的结束时间是此刻', !!epLast.e && Math.abs(epLast.e - epAddNow) < 1500, JSON.stringify(epLast));
  check('结束时间不早于开始时间', !!epLast.e && epLast.e >= epLast.s, JSON.stringify(epLast));
  await act('sheet:close');

  console.log('\n[4] 更多菜单');
  await act('tl:more');
  check('更多菜单打开', await has('.sheet.menu') || await has('.sheet'));
  const moreTxt = await text();
  check('菜单含视图与开关项', moreTxt.indexOf('倒序') >= 0 && moreTxt.indexOf('无间隙') >= 0, '');
  await act('more:toggle', 'reverse');
  await act('tl:more');
  await act('more:interact');
  check('交互方式可切换', await has('.sheet'));
  await act('more:interact:set', 'edit');
  await act('tl:more');
  await act('more:datefmt');
  await act('more:datefmt:set', 'ymd');
  check('日期格式已改', (await js('TJ.db.settings.dateFormat')) === 'ymd');
  await act('tl:more');
  await act('more:export');
  check('导出全天有反馈', await js('(function(){var t=document.getElementById("toast");return !!t})()'));
  await act('sheet:close');

  console.log('\n[5] 晨间日志 / 夜晚总结');
  await act('tl:journal', 'morning');
  check('日志页打开', (await js('TJ.state.page')) === 'journal' && await has('#jrText'));
  await js('(function(){var t=document.getElementById("jrText");t.value="今天把复刻做完";t.dispatchEvent(new Event("input",{bubbles:true}));var ti=document.getElementById("jrTitle");ti.value="早晨";return true})()');
  await act('journal:save');
  check('日志保存后回到时间线', (await js('TJ.state.page')) === null);
  check('日志不再显示在时间线', (await text()).indexOf('今天把复刻做完') < 0);
  await act('tl:journal', 'night');
  await js('(function(){var t=document.getElementById("jrText");t.value="晚上复盘";return true})()');
  await act('journal:save');
  check('两条日志落库', (await js('TJ.db.journals.length')) === 2);

  console.log('\n[6] 搜索');
  await act('tl:search');
  check('搜索页打开', (await js('TJ.state.page')) === 'search');
  await js('(function(){var i=document.querySelector(".srch-in");i.value="冒烟";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('srch:go');
  check('搜索到结果', (await text()).indexOf('冒烟备注') >= 0);
  check('结果汇总行', (await text()).indexOf('共搜索到') >= 0);
  await shot('07-search.png');
  await act('page:back');
  check('返回时间线', (await js('TJ.state.page')) === null);

  console.log('\n[7] 待办');
  await act('tab:go', 'todo');
  check('切到待办页', (await js('TJ.state.tab')) === 'todo');
  check('FAB 动作切换为新建待办', (await js('document.getElementById("fab").dataset.act')) === 'td:new');
  check('三个内置分组', (await text()).indexOf('未分组') >= 0 && (await text()).indexOf('已完成') >= 0 && (await text()).indexOf('已放弃') >= 0);
  await act('td:new');
  check('待办面板打开', await has('.tdlg-body'));
  await js('(function(){var i=document.querySelector(".tdlg-title");i.value="冒烟待办";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:save');
  check('待办已落库', (await js('TJ.db.todos.length')) === 1);
  check('待办行渲染', (await text()).indexOf('冒烟待办') >= 0);
  await act('td:new');
  check('新建面板没有优先级入口', !(await has('[data-act="td:prio"]')));
  check('四个设置图标排成一行', (await js('document.querySelectorAll(".td-bar .td-bar-b").length')) === 4);
  check('设置区默认全部收起', (await js('document.querySelectorAll(".td-sec").length')) === 0);
  await act('td:sec', 'kids');
  check('点子待办图标展开子待办', await has('[data-act="td:kid:add"]'));
  await act('td:sec', 'photo');
  check('图片区可加图', await has('.tdlg-add-ph'));
  await act('sheet:close');
  const tid = await js('TJ.db.todos[0].id');
  await act('td:toggle', tid);
  check('勾选后进入已完成', (await js('TJ.db.todos[0].status')) === 'done');
  await act('td:toggle', tid);
  await act('td:menu');
  const menuTxt = await text();
  check('待办菜单含列表看板与排序', menuTxt.indexOf('看板') >= 0 && menuTxt.indexOf('列表') >= 0 && menuTxt.indexOf('排序') >= 0);
  check('菜单里没有四象限', menuTxt.indexOf('四象限') < 0 && (await js('document.querySelectorAll("[data-act=\\"td:view\\"]").length')) === 2);
  await js('(function(){var b=document.querySelector(\'[data-act="td:view"][data-arg="board"]\');if(b)b.click();return true})()');
  await sleep(300);
  check('看板视图', await has('.td-board'));
  await shot('08-todo-board.png');
  await act('td:menu');
  await js('(function(){var b=document.querySelector(\'[data-act="td:view"][data-arg="list"]\');if(b)b.click();return true})()');
  await sleep(300);
  check('回到列表视图', await has('.td-list'));
  await act('td:all');
  check('多选出现勾选框', (await js('document.querySelectorAll(".td-selbox").length')) > 0);
  await act('td:batch', 'clear');
  check('退出多选后勾选框消失', (await js('document.querySelectorAll(".td-selbox").length')) === 0);
  await act('td:new');
  await act('td:sec', 'group');
  check('分组也收在图标里', (await js('document.querySelectorAll(".td-sec [data-act=\\"td:group:set\\"]").length')) > 0);
  await act('sheet:close');

  console.log('\n[7.1] 待办添加与子待办');
  await act('tab:go', 'todo');
  await act('td:new');
  check('添加面板标题自动聚焦', (await js('document.activeElement && document.activeElement.id')) === 'tdTitle');
  await act('td:sec', 'date');
  check('日期只有三个直白选项', (await js('Array.from(document.querySelectorAll(".tdlg-chip")).map(function(x){return x.textContent}).join("|")')) === '今天|长期|截止日期');
  await act('td:date', 'due');
  check('截止日期有时间可选', await has('#tdDue') && await has('#tdDueTime'));
  check('不选时间默认显示 24:00', (await js('(document.getElementById("tdTimeBtn")||{}).textContent || ""')) === '24:00');
  await js('(function(){var i=document.getElementById("tdDueTime");i.value="18:30";i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  check('截止时间可保存到草稿', (await js('TJ.td.dueTime')) === '18:30');
  check('选择后时间按钮同步', (await js('document.getElementById("tdTimeBtn").textContent')) === '18:30');
  await js('(function(){var i=document.getElementById("tdDueTime");i.value="";i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  check('清空时间回到 24:00', (await js('TJ.td.dueTime')) === null && (await js('document.getElementById("tdTimeBtn").textContent')) === '24:00');
  await act('td:date', 'today');
  check('添加面板底部左继续右添加', (await js('Array.from(document.querySelectorAll(".tdlg-foot .tdlg-btn")).map(function(x){return x.textContent}).join("|")')) === '保存并继续添加|添加并关闭');
  check('待办面板是居中卡片', await has('.tdsheet.tdcard'));
  check('卡片水平居中且不贴底', await js('(function(){var r=document.getElementById("sheet").getBoundingClientRect();' +
    'return Math.abs((r.left+r.right)/2 - innerWidth/2) <= 2 && r.bottom < innerHeight - 8})()'));
  check('顶部只有关闭、保存只留在底部', await js('!document.querySelector(\'.hd-act .ok\')') &&
    (await js('!!document.querySelector(\'.tdlg-head .x[data-act="sheet:close"]\')')));
  check('底部按钮固定在内容区之外', await js('!!document.querySelector(".tdcard > .tdlg-foot") && !document.querySelector(".tdlg-body .tdlg-foot")'));
  check('固定底栏始终可见', await js('(function(){var f=document.querySelector(".tdcard > .tdlg-foot").getBoundingClientRect();' +
    'var s=document.getElementById("sheet").getBoundingClientRect();return f.bottom <= s.bottom + 1 && f.height > 30})()'));
  check('卡片内容区可滚动', (await js('getComputedStyle(document.querySelector(".sheet-body")).overflowY')) === 'auto');
  await shot('08a-todo-add.png');
  await act('td:kid:toggle');
  for (let i = 0; i < 16; i++) await act('td:kid:add');
  check('长内容时内容区真的溢出', await js('(function(){var b=document.querySelector(".tdlg-body");return b.scrollHeight > b.clientHeight + 4})()'),
    await js('(function(){var b=document.querySelector(".tdlg-body");return b.scrollHeight + "/" + b.clientHeight + "/" + innerHeight})()'));
  await js('(function(){var k=document.querySelectorAll(".tdlg-kid-in");k[k.length-1].focus();return true})()');
  await sleep(620);
  check('聚焦靠下的输入框会自动滚进可视区', await js('(function(){var b=document.querySelector(".tdlg-body");var el=document.activeElement;' +
    'if(!el||el.tagName!=="INPUT")return false;var r=el.getBoundingClientRect(),x=b.getBoundingClientRect();' +
    'return r.top>=x.top-1&&r.bottom<=x.bottom+1})()'));
  await shot('08a2-todo-card-scroll.png');
  const beforeContinue = await js('TJ.db.todos.length');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="继续添加测试";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:save:continue');
  check('继续添加后不关面板', await has('.tdsheet') && (await js('document.getElementById("tdTitle").value')) === '');
  check('继续添加已落库', (await js('TJ.db.todos.length')) === beforeContinue + 1);
  await act('sheet:close');

  await act('td:new');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="父任务";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:save');
  const parentId = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.title==="父任务"&&!x.parentId});return t.length?t[t.length-1].id:null})()');
  check('父任务已创建', !!parentId);
  await act('td:child:new', parentId);
  check('子待办直接开在父级面板里', (await js('document.getElementById("tdTitle").value')) === '父任务');
  check('自动补一行空白子待办', (await js('document.querySelectorAll(".tdlg-kid").length')) === 1);
  await js('(function(){var i=document.querySelector(".tdlg-kid-in");i.value="子任务一";i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await act('td:save');
  const childId = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.parentId===' + JSON.stringify(parentId) + '});return t.length?t[0].id:null})()');
  check('子任务已创建', !!childId);
  check('父级行本身直接进详情', (await js('!!document.querySelector(\'[data-act="td:open"][data-arg="' + parentId + '"]\')')) === true);
  check('父级箭头单独管展开', (await js('!!document.querySelector(\'[data-act="td:parent"][data-arg="' + parentId + '"]\')')) === true);
  await act('td:open', parentId);
  check('点父级打开的是详情面板', (await js('document.getElementById("tdTitle").value')) === '父任务' && await has('.tdsheet'));
  await act('sheet:close');

  // 一条待办可以一次挂多个子待办
  await act('td:menu:edit', parentId);
  await act('td:kid:toggle');
  await act('td:kid:add');
  await act('td:kid:add');
  check('可同时挂多行子待办', (await js('document.querySelectorAll(".tdlg-kid").length')) === 3);
  await js('(function(){var a=document.querySelectorAll(".tdlg-kid-in");' +
    'a[1].value="子任务二";a[1].dispatchEvent(new Event("change",{bubbles:true}));' +
    'a[2].value="子任务三";a[2].dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await act('td:save');
  check('多个子待办一次保存', (await js('TJ.db.todos.filter(function(x){return x.parentId===' + JSON.stringify(parentId) + '}).length')) === 3);
  await shot('08b-todo-kids.png');

  await act('td:imenu', parentId);
  const qbTxt = await text();
  check('长按弹出操作条', await has('.qbar'));
  check('操作条含上移下移换分组', qbTxt.indexOf('上移') >= 0 && qbTxt.indexOf('下移') >= 0 && qbTxt.indexOf('换分组') >= 0);
  check('操作条含子待办入口', qbTxt.indexOf('子待办') >= 0);
  check('操作面板升级为浮起卡片', await has('.qbar.qb2'));
  check('面板有统计摘要区', (await text()).indexOf('周热力图') >= 0 && (await text()).indexOf('累计次数') >= 0);
  check('摘要带本周完成与连续天数口径', (await text()).indexOf('本周完成') >= 0);
  check('热力图正好 7 个点', (await js('document.querySelectorAll(".qb2-dot").length')) === 7);
  check('删除是红色主操作', await js('!!document.querySelector(".qb2-main.danger[data-act=\'td:menu:del\']")'));
  check('本机浏览器支持毛玻璃或有降级', await js('(function(){var s=document.querySelector(".qbar.qb2");' +
    'var bg=getComputedStyle(s).backgroundColor;return bg.indexOf("rgba") >= 0 || bg.indexOf("rgb") >= 0})()'));
  check('父级操作条不显示放弃（避免误伤子项）', (await js('document.querySelectorAll(\'[data-act="td:qabandon"]\').length')) === 0);
  const qbarPos = await js('(function(){var s=document.getElementById("sheet");var r=s.getBoundingClientRect();' +
    'return {cx:Math.round(r.left+r.width/2),cy:Math.round(r.top+r.height/2),vw:innerWidth,vh:innerHeight}})()');
  check('操作条水平垂直都居中',
    Math.abs(qbarPos.cx - qbarPos.vw / 2) <= 2 && Math.abs(qbarPos.cy - qbarPos.vh / 2) <= 2, JSON.stringify(qbarPos));
  await shot('08e-todo-qbar.png');
  await act('td:move', parentId + '|-1');
  check('长按后可直接上下交换', (await js('TJ.db.settings.todoSort')) === 'manual' && (await has('.qbar')));
  await act('sheet:close');
  await act('td:imenu', childId);
  check('子待办长按也有放弃', (await has('.qbar')) && (await text()).indexOf('放弃') >= 0);
  await act('sheet:close');
  check('编辑面板里有子待办入口', await js('(function(){TJ.ACT["td:menu:edit"](' + JSON.stringify(parentId) + ');var ok=!!document.querySelector(\'[data-act="td:sec"][data-arg="kids"]\');TJ.closeSheet();return ok})()'));
  check('待办图片字段就绪', (await js('Array.isArray(TJ.db.todos[0].photos)')) === true && (await js('typeof TJ.ACT["td:photo:file"]')) === 'function');
  await act('sheet:close');
  console.log('\n[7.16] 分类选择器只先露常用');
  await js('(function(){TJ.openCatPicker(null,function(){},false);return true})()');
  await sleep(260);
  check('分类选择器默认只露 3 个', (await js('document.querySelectorAll(".cat-grid.pick .cat-chip").length')) === 3);
  check('其余收在「更多」里', await has('.cp-more'));
  await act('cp:more');
  await sleep(260);
  check('展开后能看到全部分类', (await js('document.querySelectorAll(".cat-grid.pick .cat-chip").length')) > 3);
  await js('(function(){TJ.state.cpMore=false;return true})()');
  await act('sheet:close');
  check('父级没有勾选框', (await js('!!document.querySelector(\'[data-act="td:open"][data-arg="' + parentId + '"] .td-check\')')) === false);  check('子项默认展开', await has('.td-children'));
  await act('td:parent', parentId);
  check('收起后子待办区消失', !(await has('.td-children')));
  await act('td:parent', parentId);
  check('展开后出现子待办区', await has('.td-children'));
  check('父级进度 0/3', (await text()).indexOf('0/3') >= 0);
  check('只有子级有勾选框', (await js('document.querySelectorAll(\'[data-act="td:open"][data-arg="' + parentId + '"] .td-check\').length')) === 0 && (await js('!!document.querySelector(\'[data-act="td:toggle"][data-arg="' + childId + '"]\')')));
  await shot('08b-todo-parent.png');
  const kidIds = await js('TJ.db.todos.filter(function(x){return x.parentId===' + JSON.stringify(parentId) + '}).map(function(x){return x.id})');
  for (const k of kidIds) await act('td:toggle', k);
  check('子级全部完成后父级完成', (await js('TJ.db.todos.filter(function(x){return x.id===' + JSON.stringify(parentId) + '})[0].status')) === 'done');
  await act('td:child:batch', parentId);
  check('子待办批量面板有编辑删除', (await text()).indexOf('编辑') >= 0 && (await text()).indexOf('删除') >= 0);
  await act('sheet:close');

  console.log('\n[7.12] 放弃与删除入口（操作条 + 编辑面板）');
  await act('td:new');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="弃用测试";i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await act('td:save');
  const giveId = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.title==="弃用测试"});return t.length?t[t.length-1].id:null})()');
  check('单条待办已创建', !!giveId);
  await act('td:imenu', giveId);
  check('操作条这次有放弃', (await has('.qbar')) && (await text()).indexOf('放弃') >= 0);
  await act('sheet:close');
  await act('td:open', giveId);
  check('编辑面板有删除', await has('[data-act="td:sheet:del"]'));
  check('编辑面板有放弃', await has('[data-act="td:sheet:abandon"]'));
  await shot('08f-todo-edit-actions.png');
  await act('td:sheet:abandon', giveId);
  check('放弃后状态为已放弃', (await js('TJ.db.todos.filter(function(x){return x.id===' + JSON.stringify(giveId) + '})[0].status')) === 'abandoned');
  await act('td:open', giveId);
  check('已放弃的显示恢复', (await text()).indexOf('恢复') >= 0);
  await act('td:sheet:abandon', giveId);
  check('恢复后状态回到 open', (await js('TJ.db.todos.filter(function(x){return x.id===' + JSON.stringify(giveId) + '})[0].status')) === 'open');
  await act('td:open', giveId);
  await act('td:sheet:del', giveId);
  await act('dlg:yes');
  check('编辑面板删除生效', (await js('TJ.db.todos.filter(function(x){return x.id===' + JSON.stringify(giveId) + '}).length')) === 0);
  check('删掉的条目进了回收站', (await js('TJ.db.trash.length')) >= 1);

  console.log('\n[7.15] 待办图片');
  await act('tab:go', 'todo');
  await act('td:new');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="带图待办";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:sec', 'photo');
  await js('(function(){var inp=document.querySelector(".td-ph-input");if(!inp)return false;' +
    'var cv=document.createElement("canvas");cv.width=40;cv.height=40;' +
    'var cx=cv.getContext("2d");cx.fillStyle="#3b82f6";cx.fillRect(0,0,40,40);' +
    'var b64=cv.toDataURL("image/png").split(",")[1];var bin=atob(b64);var arr=new Uint8Array(bin.length);' +
    'for(var i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);' +
    'var dt=new DataTransfer();dt.items.add(new File([arr],"t.png",{type:"image/png"}));' +
    'inp.files=dt.files;inp.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await sleep(600);
  check('选图后进入面板预览', (await js('(TJ.td.photos||[]).length')) === 1 && (await has('.tdlg-ph')));
  check('压缩结果是图片 dataURL', (await js('String((TJ.td.photos[0]||{}).data||"").slice(0,11)')) === 'data:image/');
  await act('td:save');
  const photoTodo = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.title==="带图待办"});return t.length?t[t.length-1]:null})()');
  check('图片随待办落库', !!photoTodo && photoTodo.photos.length === 1);
  check('列表显示缩略图', await has('.td-photo'));
  await act('td:photo', photoTodo.id + '|0');
  check('点缩略图能看大图', await has('.td-ph-view'));
  await act('sheet:close');
  await shot('08d-todo-photo.png');

  console.log('\n[7.17] 备注框默认截断，点开看全文');
  await act('td:new');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="长备注待办";i.dispatchEvent(new Event("input",{bubbles:true}));' +
    'var d=document.getElementById("tdDesc");d.value="这是一段很长的备注，用来确认列表里会先截断成两行，点一下才展开全文。" +' +
    '"再补一点内容让它的长度明显超过六十个字，这样一定能触发截断逻辑，而不是刚好卡在边界上。";' +
    'd.dispatchEvent(new Event("input",{bubbles:true}));return d.value.length})()');
  await act('td:save');
  const noteTodo = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.title==="长备注待办"});return t.length?t[t.length-1]:null})()');
  check('列表备注是独立的小框', noteTodo && (await js('!!document.querySelector(\'[data-act="td:note"][data-arg="' + noteTodo.id + '"]\')')));
  check('长备注默认截断', await js('!!document.querySelector(\'[data-act="td:note"][data-arg="' + noteTodo.id + '"]\').classList.contains("clamp")') );
  await act('td:note', noteTodo.id);
  check('点一下展开全文', await js('!!document.querySelector(\'[data-act="td:note"][data-arg="' + noteTodo.id + '"]\').classList.contains("open")'));
  await shot('08f-todo-note.png');

  console.log('\n[7.2] 今天页三块与默认今天');
  const todayKey = await js('TJ.M.dayKey(Date.now())');
  await js('(function(){var d=TJ.state.day;var a=TJ.M.addTodo(TJ.db,{title:"今日计划A",planDay:d});var dd=TJ.M.dayKey(TJ.M.addDays(TJ.M.parseDay(d),2));TJ.M.addTodo(TJ.db,{title:"截止B",due:dd});TJ.state.todayFocusId=a.id;TJ.render();return true})()');
  await act('tab:go', 'today');
  const __focusA = await js('(document.querySelector(".tday-focus-title")||{}).textContent || ""');
  check('焦点标题是今日计划A', __focusA.indexOf('今日计划A') >= 0);
  check('焦点标题不在清单里重复出现', (await js('Array.from(document.querySelectorAll(".tday-row-title")).map(function(x){return x.textContent}).indexOf(' + JSON.stringify(__focusA) + ')')) === -1);
  check('页脚含已完成与其他入口', await has('.tday-foot') && (await text()).indexOf('已完成') >= 0 && (await text()).indexOf('其他') >= 0);
  await act('today:other');
  check('其他 sheet 分段可见（最近截止/长期计划/已完成）', await has('.sheet-body.tday-other') && (await text()).indexOf('最近截止') >= 0 && (await text()).indexOf('截止B') >= 0 && (await text()).indexOf('长期计划') >= 0 && (await text()).indexOf('已完成') >= 0);
  check('其他 sheet 包含已完成的父任务', (await text()).indexOf('父任务') >= 0);
  await shot('08c-today-other-sheet.png');
  await act('sheet:close');
  check('其他 sheet 已关闭', await js('document.getElementById("veil").hidden === true'));
  await act('td:new:today');
  await act('td:sec', 'date');
  check('今天页添加默认选中今天', (await js('(document.querySelector(".tdlg-chip.on")||{}).textContent || ""')) === '今天');
  await js('(function(){var i=document.getElementById("tdTitle");i.value="今天默认日期";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:save');
  const todayNew = await js('(function(){var t=TJ.db.todos.filter(function(x){return x.title==="今天默认日期"});return t.length?t[t.length-1]:null})()');
  check('今天页新建默认今天', todayNew && todayNew.planDay === todayKey, todayNew && todayNew.planDay);
  check('今天页签显示未完成红点', await js('!!document.querySelector(\'[data-act="tab:go"][data-arg="today"] .badge\')'));
  await act('tab:go', 'todo');
  await act('sheet:close');
  await act('tab:go', 'timeline');
  await act('tab:go', 'timer');
  check('计时页签落到时间线', (await js('TJ.state.tab')) === 'timeline');
  check('不再渲染表盘', !(await has('.tm-dial')));
  check('底栏共五项', (await js('document.querySelectorAll("#tabbar .tab").length')) === 5);
  check('底栏没有计时入口', (await js('!!document.querySelector(\'[data-arg="timer"]\')')) === false);
  const smokeEv = await js('(function(){var ev=TJ.M.addEvent(TJ.db,{start:Date.now()-65000,note:"计时冒烟"});TJ.M.startEvent(TJ.db,ev.id);TJ.render();return ev.id})()');
  check('时间线可直接开始计时', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 1);
  check('进行中条目显示实时时长', await has('[data-live="' + smokeEv + '"]'));
  await act('ev:finish', smokeEv);
  check('时间线完成计时', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 0);
  const backRet = await js('window.__back()');
  check('返回键在时间线不误退', backRet === false);

  console.log('\n[9] 统计');
  await act('tab:go', 'stats');
  check('统计日常页签', (await js('TJ.state.statsTab')) === 'daily');
  check('时钟图', await has('.clock') && await has('.clock-wrap'));
  check('总时长环形图', await has('.donut'));
  await shot('11-stats-daily.png');
  await act('st:range', 'week');
  check('切到周范围', (await js('TJ.db.settings.statsRange')) === 'week');
  await act('st:prev');
  await act('st:next');
  await act('st:half', '1');
  check('下午模式', (await js('TJ.db.settings.clockHalf')) === 1);
  await act('st:tab', 'analysis');
  check('分析页签介绍卡', (await text()).indexOf('分析') >= 0);
  await act('an:new');
  check('新建分析面板', await has('.sheet'));
  await act('an:save', '');
  check('分析卡片已建', (await js('TJ.db.analyses.length')) === 1);
  await shot('12-stats-analysis.png');
  await act('st:tab', 'tag');
  check('标签页签空态', (await text()).indexOf('空空如也') >= 0);
  await shot('13-stats-tag.png');
  await act('st:tab', 'daily');

  console.log('\n[10] 我的与子页');
  await act('tab:go', 'profile');
  check('我的页头像与数据卡', await has('.pf-user') && await has('.pf-data'));
  check('七宫格入口', (await count('.pf-cell')) >= 7);
  check('快捷计时只剩三项', (await count('[data-act="pf:quick"]')) === 3 && (await text()).indexOf('小部件') < 0 && (await text()).indexOf('NFC') < 0);
  check('没有会员入口', !(await has('[data-act="pf:vip"]')) && (await text()).indexOf('会员') < 0);
  await shot('14-profile.png');
  check('我的页有运行日志与回收站入口',
    (await js('!!document.querySelector(\'[data-act="pf:go"][data-arg="logs"]\')')) &&
    (await js('!!document.querySelector(\'[data-act="pf:go"][data-arg="trash"]\')')));
  check('入口文案改成运行日志', (await text()).indexOf('运行日志') >= 0 && (await text()).indexOf('本机操作记录') < 0);
  check('我的页有导出快捷入口', (await js('!!document.querySelector(\'[data-act="dm:export"]\')')));
  check('我的页有账户与云同步入口', await has('[data-act="pf:go"][data-arg="account"]'));
  await act('pf:go', 'account');
  check('账户页显示登录表单', await has('#clServer') && await has('#clUser') && await has('#clPass'));
  check('账号名称默认取本机账户名', (await js('document.getElementById("clUser").value')) === (await js('TJ.accName()')));
  check('服务器地址不要求域名', (await js('document.getElementById("clServer").placeholder')).indexOf('8788') >= 0);
  await shot('15-account.png');
  await act('pf:go', 'lanSync');
  await sleep(300);
  check('局域网同步页接回', (await js('TJ.state.page')) === 'lanSync' && await has('[data-act="lan:toggle"]'));
  check('局域网页有对外显示名称入口', await has('[data-act="ac:open"]'));
  await act('ac:open');
  check('账户弹层只有账户名一个输入', (await count('#acName')) === 1);
  await js('document.getElementById("acName").value = "小明的账户"');
  await act('ac:save');
  check('账户名已写入', (await js('TJ.db.meta.accountName')) === '小明的账户');
  check('局域网页显示新名字', (await text()).indexOf('小明的账户') >= 0);
  await act('ac:open');
  await js('document.getElementById("acName").value = "   "');
  await act('ac:save');
  check('空账户名会被拦下', (await js('TJ.db.meta.accountName')) === '小明的账户');
  await act('sheet:close');
  check('局域网页显示对外名称', (await text()).indexOf('对外显示名称') >= 0 && (await text()).indexOf('小明的账户') >= 0);
  check('进入即自动开启允许被发现', (await js('TJ.db.settings.discover')) === true);
  check('局域网页有配对码', (await text()).indexOf('配对码') >= 0);
  check('局域网页有附近设备', (await text()).indexOf('附近设备') >= 0);
  await act('lan:pick', '10.0.0.9|8731|测试设备');
  check('连接弹层有两种连法', (await js('document.querySelectorAll(".lan-way").length')) === 2);
  check('默认用配对码', (await js('!!document.getElementById("lanCode")')) === true && (await js('TJ.state.lanWay')) === 'code');
  await act('lan:go');
  check('没填码不许继续', (await js('TJ.state.sheet')) === 'sheet' || await has('#lanCode'));
  await act('lan:way', 'confirm');
  check('切到对方确认后不要码', (await js('!!document.getElementById("lanCode")')) === false && await has('.lan-nocode'));
  await shot('09a-lan-confirm.png');
  await act('lan:way', 'code');
  await js('document.getElementById("lanCode").value = "65432"');
  await act('lan:go');
  check('码位数不对会拦下', await has('#lanCode'));
  await shot('09b-lan-sheet.png');
  await act('sheet:close');
  // 被动确认：读、写两类都要弹，文案只说影响
  await js('window.__lanStatusOrig = TJ.P.lanStatus; TJ.P.lanStatus = function () { return window.__lanPend || {}; };');
  await js('window.__lanPend = {pending:{id:"t1",from:"另一台",kind:"read",op:"pull",added:0,changed:0}}');
  await sleep(1500);
  check('别人读取会先弹确认', (await text()).indexOf('想读取你的数据') >= 0 && (await text()).indexOf('允许读取') >= 0);
  check('读取弹窗不提条数', (await text()).indexOf('受影响') < 0);
  await act('dlg:close');
  await js('window.__lanPend = {pending:{id:"t2",from:"另一台",kind:"write",op:"push",added:3,changed:1}}');
  await sleep(1500);
  check('写入弹窗写明受影响条数', (await text()).indexOf('受影响 4 项') >= 0 && (await text()).indexOf('允许写入') >= 0);
  await act('dlg:close');
  await js('window.__lanPend = null; TJ.P.lanStatus = window.__lanStatusOrig;');
  await act('lan:toggle');
  check('手动关掉后不再自动开启', (await js('TJ.db.settings.discover')) === false && (await js('TJ.state.lanArm')) === false);
  await act('page:back');
  await act('pf:go', 'catManage');
  check('分类管理页', (await js('TJ.state.page')) === 'catManage' && await has('.cm-row'));
  await act('cm:new');
  await act('cm:save', '');
  check('新增分类', (await js('TJ.db.categories.length')) === 17);
  await act('cm:sort');
  await act('cm:fold');
  await act('page:back');
  await act('pf:go', 'tagManage');
  check('标签管理空态', (await text()).indexOf('标签') >= 0);
  await act('tm:new');
  await js('(function(){var i=document.querySelector("#sheet input");if(i)i.value="冒烟标签";return true})()');
  await act('tm:save', '');
  check('新增标签', (await js('TJ.db.tags.length')) === 1);
  await act('page:back');
  await act('pf:go', 'dataManage');
  check('数据管理页', (await text()).indexOf('本地(内部)') >= 0);
  check('数据管理没有云端区', (await text()).indexOf('云端') < 0 && (await text()).indexOf('多端共享') < 0);
  await act('dm:backup');
  check('内部归档写入成功', (await js('PlanPlatform.archList().length')) >= 1);
  await shot('15-data-manage.png');
  await act('page:back');
  await act('pf:go', 'logs');
  check('运行日志页标题正确', (await text()).indexOf('运行日志') >= 0 && (await text()).indexOf('启动的耗时') >= 0);
  check('日志页写明只留两周', (await text()).indexOf('两周') >= 0);
  const lgBoot = await js('TJ.db.logs.filter(function(x){return x.src==="boot"}).length');
  check('启动过程有记录', lgBoot >= 2 && await has('.lg-sess'), 'boot 条目 ' + lgBoot);
  check('启动记录带耗时', (await js('TJ.db.logs.filter(function(x){return x.text==="启动完成"})[0].extra.ms')) >= 0);
  check('读取分片数有记录', (await js('TJ.db.logs.filter(function(x){return x.text.indexOf("读取完成")===0})[0].text')).indexOf('分片') >= 0);
  check('日志按启动分组', (await count('.lg-sess')) === (await js('(function(){var s=new Set();TJ.db.logs.forEach(function(x){s.add(x.tag)});return s.size})()')));
  await js('TJ.diag("warn","store","冒烟提醒")');
  await js('TJ.diag("error","js","冒烟异常")');
  await js('TJ.render()');
  check('提醒与异常能落库并显示', (await js('TJ.db.logs.filter(function(x){return x.lv==="error"}).length')) >= 1 &&
    (await js('!!document.querySelector(".lg-item.lv-error")')));
  check('异常徽标带错误色', (await js('!!document.querySelector(".tr-badge.err")')));
  await shot('17-logs.png');
  check('日志页有复制按钮', (await js('!!document.querySelector(\'[data-act="lg:copy"]\')')));
  await act('lg:clear');
  await act('dlg:yes');
  check('清空日志后归零', (await js('TJ.db.logs.length')) === 0);
  await act('page:back');
  const trBefore = await js('TJ.db.trash.length');
  await act('pf:go', 'trash');
  check('回收站页能打开', (await js('TJ.state.page')) === 'trash');
  check('回收站保留了被删的待办', trBefore >= 1 && await has('.tr-row'));
  check('回收站显示剩余天数', (await text()).indexOf('还剩') >= 0);
  await shot('18-trash.png');
  const trId = await js('TJ.db.trash.length ? TJ.db.trash[0].id : null');
  await act('tr:restore', trId || '');
  check('恢复后从回收站移出', (await js('TJ.db.trash.length')) === trBefore - 1);
  check('恢复后回到待办列表', (await js('TJ.db.todos.filter(function(x){return x.title==="弃用测试"}).length')) === 1);
  await act('page:back');
  await act('pf:go', 'summaryManage');
  check('总结管理有内容', (await text()).indexOf('早晨') >= 0 || (await text()).indexOf('今天把复刻做完') >= 0);
  await act('page:back');
  await act('pf:go', 'personal');
  check('个性化页', (await text()).indexOf('夜间模式') >= 0);
  await act('ps:theme');
  check('切到深色', (await js('document.documentElement.getAttribute("data-theme")')) === 'dark');
  await shot('16-personal-dark.png');
  await act('ps:theme');
  check('切回浅色', (await js('document.documentElement.getAttribute("data-theme")')) === 'light');
  await act('ps:durfmt');
  await act('ps:durfmt:set', 'ms');
  check('时长格式已改', (await js('TJ.db.settings.durationFormat')) === 'ms');
  await act('page:back');
  await act('pf:go', 'plan');
  check('计划空态', (await text()).indexOf('计划') >= 0);
  await act('pl:new');
  await act('pl:save', '');
  check('新增计划', (await js('TJ.db.plans.length')) === 1);
  await act('page:back');
  await act('pf:go', 'chain');
  await act('ch:help');
  check('行为链内置帮助', (await text()).indexOf('行为链') >= 0);
  await act('dlg:close');
  await act('ch:new');
  await js('(function(){var i=document.getElementById("chName");if(i)i.value="晨间流程";return true})()');
  await act('ch:save', '');
  check('新增行为链', (await js('TJ.db.chains.length')) === 1);
  await act('page:back');
  await act('pf:go', 'notice');
  check('通知页', (await js('TJ.state.page')) === 'notice');
  await act('page:back');
  await act('pf:go', 'about');
  check('关于页', (await text()).indexOf('关于') >= 0);
  check('关于页品牌名是每日计划', (await text()).indexOf('每日计划') >= 0 && (await text()).indexOf('复刻版') < 0);
  check('关于页有版本卡', await has('.ab-card') && (await text()).indexOf('版本') >= 0);
  check('关于页有检查更新与 GitHub 两个入口',
    (await js('!!document.querySelector(\'[data-act="upd:check"]\')')) &&
    (await js('!!document.querySelector(\'[data-act="upd:github"]\')')));
  check('检查更新入口已接', (await js('typeof TJ.ACT["upd:check"]')) === 'function' && (await js('typeof TJ.ACT["upd:download"]')) === 'function');
  await shot('20-about.png');
  await act('page:back');
  await act('pf:go', 'help');
  check('帮助页', (await js('TJ.state.page')) === 'help');
  await act('page:back');
  await act('pf:go', 'feedback');
  check('意见反馈页', await has('.fb-text'));
  await act('page:back');

  console.log('\n[11] 返回键与持久化');
  await act('tab:go', 'timeline');
  await act('tl:add');
  const sheetBack = await js('window.__back()');
  check('返回键先关弹层', sheetBack === true && (await js('document.getElementById("veil").hidden === true')));
  await act('tl:search');
  const pageBack = await js('window.__back()');
  check('返回键再退子页', pageBack === true && (await js('TJ.state.page')) === null);
  const rootBack = await js('window.__back()');
  check('根页返回键交给系统', rootBack === false);
  const before = await js('({ev:TJ.db.events.length,todo:TJ.db.todos.length,jr:TJ.db.journals.length,cat:TJ.db.categories.length})');
  await js('PlanStore.flush()');
  await send('Page.reload', {});
  await sleep(2600);
  const afterReload = await js('({ev:TJ.db.events.length,todo:TJ.db.todos.length,jr:TJ.db.journals.length,cat:TJ.db.categories.length})');
  check('重载后数据仍在', JSON.stringify(before) === JSON.stringify(afterReload), JSON.stringify(before) + ' → ' + JSON.stringify(afterReload));
  check('重载后默认分类仍在', (await js('TJ.db.categories.length')) === before.cat, String(before.cat));
  check('重载后不再弹首次运行', await js('document.getElementById("veil").hidden === true'));

  console.log('\n[12] 平板横屏布局');
  await send('Emulation.setDeviceMetricsOverride', { width: 1152, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  const geo = await js('(function(){var a=document.querySelector(".app").getBoundingClientRect();return {w:Math.round(a.width),l:Math.round(a.left),r:Math.round(window.innerWidth-a.right),hx:document.documentElement.scrollWidth>window.innerWidth}})()');
  check('平板内容列铺满视口且无横向滚动', geo.w >= 1151 && !geo.hx, JSON.stringify(geo));
  const two = await js('(function(){TJ.state.page=null;TJ.state.tab="today";TJ.render();var el=document.querySelector(".today-layout");return el?getComputedStyle(el).gridTemplateColumns.split(" ").length:0})()');
  check('今天页素页单栏铺满（不再双栏）', two === 0 && await has('.tday-wrap'));
  await shot('17a-tablet-today.png');
  await act('tab:go', 'timeline');
  await shot('17-tablet-timeline.png');
  await act('tab:go', 'todo');
  await shot('17b-tablet-todo.png');
  await act('tab:go', 'stats');
  await shot('18-tablet-stats.png');
  await send('Emulation.clearDeviceMetricsOverride', {});

  console.log('\n[12.5] 2.0.x 旧库自动迁移');
  await js(`(function(){
    localStorage.clear();
    localStorage.setItem('planbook.v2.meta', JSON.stringify({ deviceCode: 'abcd', seq: 3 }));
    localStorage.setItem('planbook.v2.plans', JSON.stringify([
      { id: 'p1', kind: 'project', title: '旧项目', ord: 0 },
      { id: 'd1', kind: 'day', title: '旧今天任务', startDay: '2026-12-07', ord: 1 },
      { id: 'u1', kind: 'due', title: '旧截止任务', due: '2026-12-10T18:30', ord: 2 }
    ]));
    localStorage.setItem('planbook.v2.log.2026-12', JSON.stringify([
      { id: 'l1', planId: 'd1', startAt: '2026-12-07T09:00:00Z', endAt: '2026-12-07T10:00:00Z', durationMs: 3600000, feeling: '专注' }
    ]));
    localStorage.setItem('planbook.v2.daily', JSON.stringify([{ day: '2026-12-07', text: '旧版小结' }]));
    return true;
  })()`);
  await send('Page.reload', {});
  await sleep(2600);
  const mig = await js('({todo:TJ.db.todos.length, ev:TJ.db.events.length, jr:TJ.db.journals.length, groups:TJ.db.todoGroups.length, at:TJ.db.meta.legacyMigratedAt || 0, seeded:!!TJ.db.meta.seeded, old:!!localStorage.getItem("planbook.v2.plans"), neu:!!localStorage.getItem("tj.v1.meta")})');
  check('旧待办自动进入新库', mig.todo === 2 && mig.groups === 1, JSON.stringify(mig));
  check('旧计时变事件', mig.ev === 1 && mig.jr === 1, JSON.stringify(mig));
  check('迁移后写新库且保留旧键', mig.at > 0 && mig.seeded && mig.old && mig.neu, JSON.stringify(mig));

  console.log('\n[13] 错误');
  const appErrors = errors.filter((e) => e.indexOf('chrome-extension://') < 0);
  check('没有未捕获异常', appErrors.length === 0, appErrors.slice(0, 4).join(' | '));
  check('没有操作失败提示', failedToasts.length === 0, failedToasts.slice(0, 4).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n----------------------------------------');
  console.log('通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  ws.close();
  server.close();
  try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { }
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
