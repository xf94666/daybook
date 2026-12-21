/* 今天主页「A 素页」行为测试：独立 CDP 驱动无头 Edge，自起静态服务，不访问外部网络。
 * 运行：node mobile/test/today-home.test.js
 * 端口 / profile 与 smoke.js 隔离：CDP 9344 · HTTP 8098 · _cdp_today_profile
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

const CDP_PORT = 9344;
const HTTP_PORT = 8098;
const BASE = 'http://127.0.0.1:' + HTTP_PORT;
const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(__dirname, '_cdp_today_profile');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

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
  if (!EDGE) {
    console.log('找不到 Edge/Chrome。可设置 EDGE_PATH 指向浏览器可执行文件。');
    process.exit(1);
  }

  const server = await startStatic();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + PROFILE,
    '--window-size=390,844', 'about:blank',
  ], { stdio: 'ignore' });

  function cleanup(code) {
    try { ws && ws.close(); } catch (e) { }
    try { server && server.close(); } catch (e) { }
    try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { }
    setTimeout(() => { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { } }, 200);
    process.exit(code);
  }

  let list = null;
  for (let i = 0; i < 60; i++) {
    try { list = await getJSON('http://127.0.0.1:' + CDP_PORT + '/json/list'); if (list && list.length) break; } catch (e) { }
    await sleep(250);
  }
  if (!list || !list.length) { console.log('无法连接调试端口'); cleanup(1); return; }
  const target = list.find((t) => t.type === 'page') || list[0];

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const pending = new Map();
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
  /** 优先点真实 DOM，找不到就直接调动作表；返回是否走了 DOM */
  async function act(name, arg) {
    const sel = arg == null ? '[data-act="' + name + '"]' : '[data-act="' + name + '"][data-arg="' + arg + '"]';
    const viaDom = await js('(function(){var el=document.querySelector(' + JSON.stringify(sel) + ');if(!el)return false;el.click();return true})()');
    if (!viaDom) {
      await js('(function(){var f=TJ.ACT[' + JSON.stringify(name) + '];if(!f)throw new Error("未注册动作 ' + name + '");f(' + (arg == null ? 'undefined' : JSON.stringify(arg)) + ');return true})()');
    }
    await sleep(220);
    return viaDom;
  }
  const has = (sel) => js('!!document.querySelector(' + JSON.stringify(sel) + ')');
  const count = (sel) => js('document.querySelectorAll(' + JSON.stringify(sel) + ').length');
  const txt = () => js('document.body.innerText');

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  await send('Page.navigate', { url: BASE + '/index.html' });
  let ready = false;
  for (let i = 0; i < 40; i++) {
    ready = await js('!!window.TJ && !!TJ.db && TJ.state.bootReady === true');
    if (ready) break;
    await sleep(250);
  }
  check('TJ 与数据已就绪', ready);
  await sleep(500);
  for (let i = 0; i < 10; i++) {
    if (await has('.dialog')) break;
    await sleep(200);
  }
  await act('fr:skip');
  check('首次运行弹窗已关闭', await js('document.getElementById("veil").hidden === true'));

  /* ── 浏览器内数据准备 ── */
  async function resetDb() {
    await js(`(function(){
      var db = PlanModel.normalize(PlanModel.createDb());
      db.settings.filterMinSeconds = 0;
      db.settings.gapless = false;
      TJ.db = db;
      TJ.state.tab = 'today';
      TJ.state.page = null;
      TJ.state.sheet = null;
      TJ.state.day = PlanModel.dayKey(Date.now());
      TJ.state.todayFocusId = null;
      PlanModel.commit(db, ['settings']);
      TJ.render();
    })()`);
  }
  async function addTodo(p) {
    return js(`(function(){var t=PlanModel.addTodo(TJ.db, ${JSON.stringify(p)});TJ.render();return {id:t.id,title:t.title,planDay:t.planDay,due:t.due,status:t.status}})()`);
  }
  async function addDoneTodo(p) {
    return js(`(function(){
      var t=PlanModel.addTodo(TJ.db, ${JSON.stringify(p)});
      PlanModel.updateTodo(TJ.db, t.id, {status:'done', doneAt:Date.now()});
      TJ.render();
      return {id:t.id,title:t.title};
    })()`);
  }
  const dayKeys = () => js('({today:PlanModel.dayKey(Date.now()),yesterday:PlanModel.dayKey(PlanModel.addDays(PlanModel.parseDay(PlanModel.dayKey(Date.now())),-1)),dayBefore:PlanModel.dayKey(PlanModel.addDays(PlanModel.parseDay(PlanModel.dayKey(Date.now())),-2))})');
  const focusTitle = () => js('(document.querySelector(".tday-focus-title")||{}).textContent || ""');
  const rowTitles = () => js('Array.from(document.querySelectorAll(".tday-row-title")).map(function(x){return x.textContent})');
  const runningEv = () => js('(function(){var e=PlanModel.runningEvent(TJ.db);return e?{id:e.id,status:e.status}:null})()');
  const toastText = () => js('(function(){var t=document.getElementById("toast");return t&&!t.hidden?t.textContent:""})()');
  const footText = () => js('(document.querySelector(".tday-foot")||{}).textContent || ""');
  async function setInput(v) {
    await js(`(function(){var i=document.getElementById("tdayQuickInput");i.value=${JSON.stringify(v)};i.dispatchEvent(new Event("input",{bubbles:true}));return true})()`);
  }
  async function pressEnter() {
    await js(`(function(){var i=document.getElementById("tdayQuickInput");i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",bubbles:true,cancelable:true}));return true})()`);
    await sleep(220);
  }

  /* ── 用例 1：空态 · 写一件 / 直接开始记录 ── */
  console.log('\n[1] 空态：写一件 / 直接开始记录');
  await resetDb();
  check('空态焦点标题「还没定，也没关系。」', (await focusTitle()).indexOf('还没定，也没关系。') >= 0);
  check('主按钮文案「写一件」', (await js('(document.querySelector(\'[data-act="today:primary"]\')||{}).textContent || ""')).indexOf('写一件') >= 0);
  check('次按钮文案「直接开始记录」', (await js('(document.querySelector(\'[data-act="today:blank"]\')||{}).textContent || ""')).indexOf('直接开始记录') >= 0);
  check('空态不渲染页脚「其他」', !(await has('.tday-foot')));

  /* ── 用例 2：积压 · 帮我挑一件 ── */
  console.log('\n[2] 积压：帮我挑一件 → 进入焦点');
  await resetDb();
  await addTodo({ title: '积压事项A', planDay: null, due: null });
  check('有积压时主按钮「帮我挑一件」', (await js('(document.querySelector(\'[data-act="today:primary"]\')||{}).textContent || ""')).indexOf('帮我挑一件') >= 0);
  await act('today:primary');
  const picked = await js('(function(){var t=TJ.db.todos.find(function(x){return x.title==="积压事项A"});return t?{planDay:t.planDay}:null})()');
  const todayKey = await js('PlanModel.dayKey(Date.now())');
  check('挑中的积压项 planDay=今天', !!picked && picked.planDay === todayKey, JSON.stringify(picked));
  check('挑中的积压项成为焦点标题', (await focusTitle()).indexOf('积压事项A') >= 0);
  check('焦点标题不在清单重复出现', (await rowTitles()).indexOf('积压事项A') === -1);

  /* ── 用例 3：昨日接续 ── */
  console.log('\n[3] 昨日接续：把昨天 2 件带过来');
  await resetDb();
  const dk = await dayKeys();
  await addTodo({ title: '昨日事项一', planDay: dk.yesterday, due: null });
  await addTodo({ title: '昨日事项二', planDay: dk.yesterday, due: null });
  check('主按钮「把昨天 2 件带过来」', (await js('(document.querySelector(\'[data-act="today:primary"]\')||{}).textContent || ""')).indexOf('把昨天 2 件带过来') >= 0);
  await act('today:primary');
  const moved = await js('TJ.db.todos.filter(function(t){return t.title==="昨日事项一"||t.title==="昨日事项二"}).map(function(t){return t.planDay})');
  check('两件昨日计划 planDay 都变今天', moved.length === 2 && moved.every((x) => x === todayKey), JSON.stringify(moved));
  const f3 = await focusTitle();
  check('焦点标题是昨日两件之一', f3 === '昨日事项一' || f3 === '昨日事项二', f3);
  check('焦点标题不在清单重复出现', (await rowTitles()).indexOf(f3) === -1);

  /* ── 用例 4：行内快加 ── */
  console.log('\n[4] 行内快加：输入回车新建今天计划');
  await resetDb();
  await setInput('快加事项一');
  check('输入非空时 #tdayAdd 带 has-val 类', await js('document.getElementById("tdayAdd").classList.contains("has-val")'));
  await pressEnter();
  const quick = await js('TJ.db.todos.filter(function(t){return t.title==="快加事项一"}).map(function(t){return t.planDay})');
  check('回车新建待办 planDay=今天', quick.length === 1 && quick[0] === todayKey, JSON.stringify(quick));
  check('新计划出现在页面（焦点或清单）', (await focusTitle()).indexOf('快加事项一') >= 0 || (await rowTitles()).indexOf('快加事项一') >= 0);
  await resetDb();
  await setInput('   ');
  check('清空后 has-val 类移除', !(await js('document.getElementById("tdayAdd").classList.contains("has-val")')));
  await pressEnter();
  check('空输入回车不新建', (await js('TJ.db.todos.length')) === 0);

  /* ── 用例 5：换一件 ── */
  console.log('\n[5] 换一件：两件轮换；一件仅提示');
  await resetDb();
  await addTodo({ title: '计划甲', planDay: todayKey, due: null });
  await addTodo({ title: '计划乙', planDay: todayKey, due: null });
  const f5Before = await focusTitle();
  await act('today:swap');
  const f5After = await focusTitle();
  check('换一件后焦点标题切换到另一件', f5After !== f5Before && (f5After === '计划甲' || f5After === '计划乙'), f5Before + ' → ' + f5After);
  check('焦点标题不在清单重复出现', (await rowTitles()).indexOf(f5After) === -1);
  await resetDb();
  await addTodo({ title: '计划丙', planDay: todayKey, due: null });
  await act('today:swap');
  check('只有一件时 toast「今天只有这一件」', (await toastText()).indexOf('今天只有这一件') >= 0, await toastText());
  check('只有一件时焦点不变', (await focusTitle()) === '计划丙');

  /* ── 用例 6：开始 / 完成 / 放下 ── */
  console.log('\n[6] 开始 / 完成 / 放下');
  await resetDb();
  await addTodo({ title: '计时事项', planDay: todayKey, due: null });
  await act('today:start');
  const evStart = await runningEv();
  check('开始后 DB 出现 running 事件', !!evStart && evStart.status === 'running', JSON.stringify(evStart));
  check('运行态焦点 .tday-focus.running', await has('.tday-focus.running'));
  const live = await js('(function(){var el=document.querySelector("[data-live]");return el?{id:el.dataset.live,text:el.textContent}:(null)})()');
  check('运行态出现 [data-live] 且绑定到 running 事件', !!live && live.id === evStart.id && live.text.length > 0, JSON.stringify(live));
  await act('today:finish');
  const evFinish = await runningEv();
  check('完成后无 running 事件', !evFinish, JSON.stringify(evFinish));
  check('焦点恢复普通态（不再 .running）', !(await has('.tday-focus.running')));
  await act('today:start');
  const evDropBefore = await runningEv();
  check('再次开始后出现 running 事件', !!evDropBefore && evDropBefore.status === 'running');
  await act('today:drop');
  const evDrop = await runningEv();
  check('放下后事件被移除且无 running', !evDrop, JSON.stringify(evDrop));
  check('放下后焦点恢复普通态', !(await has('.tday-focus.running')));
  await act('today:start');
  await act('today:start');
  check('已有一件在做时再开始 → toast 提示', (await toastText()).indexOf('已有一件在做，先去结束它') >= 0, await toastText());
  check('已有一件在做时切到时间线', (await js('TJ.state.tab')) === 'timeline');

  /* ── 用例 7：页脚「其他」sheet ── */
  console.log('\n[7] 页脚「其他」：最近截止 / 长期计划 / 已完成');
  await resetDb();
  const dueKey = await js('PlanModel.dayKey(PlanModel.addDays(PlanModel.parseDay(PlanModel.dayKey(Date.now())),3))');
  await addDoneTodo({ title: '已完成事项', planDay: todayKey, due: null });
  await addTodo({ title: '截止事项', planDay: null, due: dueKey });
  await addTodo({ title: '长期事项', planDay: null, due: null });
  const foot = await footText();
  const doneN = await js('TJ.db.todos.filter(function(t){return t.status==="done"&&t.doneAt&&PlanModel.dayKey(t.doneAt)===PlanModel.dayKey(Date.now())}).length');
  const otherN = await js('TJ.db.todos.filter(function(t){if(t.parentId||t.archived||t.status==="done"||t.status==="abandoned")return false;return (t.due&&t.planDay!==PlanModel.dayKey(Date.now()))||(!t.planDay&&!t.due)}).length');
  check('页脚文案按真实数量「已完成 N 件 · 其他 M 件」', foot.indexOf('已完成 ' + doneN + ' 件') >= 0 && foot.indexOf('其他 ' + otherN + ' 件') >= 0, foot + ' (done=' + doneN + ',other=' + otherN + ')');
  await act('today:other');
  const sheetOpen = await has('.sheet-body.tday-other');
  const sheetText = await txt();
  check('其他 sheet 分段标题可见', sheetOpen && sheetText.indexOf('最近截止') >= 0 && sheetText.indexOf('长期计划') >= 0 && sheetText.indexOf('已完成') >= 0);
  check('其他 sheet 含最近截止事项', sheetText.indexOf('截止事项') >= 0);
  check('其他 sheet 含长期计划事项', sheetText.indexOf('长期事项') >= 0);
  check('其他 sheet 含已完成事项', sheetText.indexOf('已完成事项') >= 0);
  await act('sheet:close');
  check('关闭 sheet 后 veil 隐藏', await js('document.getElementById("veil").hidden === true'));

  /* ── 用例 8：全局回归 ── */
  console.log('\n[8] 全局回归：FAB / 底栏 / badge / 横向滚动');
  await resetDb();
  check('今天页 #fab 隐藏', await js('document.getElementById("fab").hidden === true'));
  check('底栏 5 个 .tab', (await count('.tab')) === 5);
  const badgeDisp = await js('(function(){var b=document.querySelector(\'[data-act="tab:go"][data-arg="today"] .badge\');return b?getComputedStyle(b).display:"none"})()');
  check('今天页 badge 不可见（元素若存在也 display:none）', badgeDisp === 'none', badgeDisp);
  const geo = await js('(function(){return {sw:document.documentElement.scrollWidth,iw:window.innerWidth}})()');
  check('390 宽下今天页无横向滚动', geo.sw <= geo.iw, JSON.stringify(geo));
  await act('tab:go', 'timeline');
  check('切到时间线后 #fab 可见', !(await js('document.getElementById("fab").hidden === true')));
  await act('tab:go', 'today');
  check('回到今天页 #fab 再次隐藏', await js('document.getElementById("fab").hidden === true'));

  /* ── 用例 9：前后日切换 / 日期 sheet / 非今天 kicker ── */
  console.log('\n[9] 前后日切换与日期选择');
  await resetDb();
  check('今天页渲染 <em>今天</em> 胶囊', await has('.tday-date em'));
  await addTodo({ title: '昨日事项丙', planDay: dk.yesterday, due: null });
  await act('today:prev');
  check('切到前一天后不渲染 <em>今天</em> 胶囊', !(await has('.tday-date em')));
  check('非今天且有计划时 kicker「先做这一件」', (await js('(document.querySelector(".tday-kicker span")||{}).textContent || ""')).indexOf('先做这一件') >= 0);
  await act('tl:date');
  check('日期按钮可打开日期 sheet', await js('document.getElementById("veil").hidden === false'));
  await act('sheet:close');
  await act('today:next');
  check('回到今天后恢复 <em>今天</em> 胶囊', await has('.tday-date em'));

  // 非今天空态：主按钮「把前一天 N 件带过来」
  await resetDb();
  await addTodo({ title: '前日事项', planDay: dk.dayBefore, due: null });
  await act('today:prev'); // 前一天：空态，其前一天即前天
  check('非今天空态主按钮「把前一天 1 件带过来」', (await js('(document.querySelector(\'[data-act="today:primary"]\')||{}).textContent || ""')).indexOf('把前一天 1 件带过来') >= 0);
  await act('today:next');
  check('回到今天并恢复 <em>今天</em> 胶囊', await has('.tday-date em'));

  /* ── 汇总 ── */
  const appErrors = errors.filter((e) => e.indexOf('chrome-extension://') < 0);
  check('全程无 console error / 未捕获异常', appErrors.length === 0, appErrors.slice(0, 4).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n----------------------------------------');
  console.log('通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  cleanup(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
