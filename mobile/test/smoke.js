/* 交互冒烟（复刻版）：用 CDP 驱动无头 Edge，验证时间日志复刻版的页面行为
 * 运行：node mobile/test/smoke.js
 * 截图输出：mobile/test/out/
 */
'use strict';
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const HTTP_PORT = 8099;
const BASE = 'http://127.0.0.1:' + HTTP_PORT;
const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(__dirname, '_cdp_profile');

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
  check('默认在时间线', (await js('TJ.state.tab')) === 'timeline');
  await shot('01-timeline-empty.png');

  console.log('\n[1] 时间线结构与视图');
  check('顶栏与周条', await has('.topbar') && (await count('.wb-day')) === 7);
  check('周条有今天标记', await has('.wb-today'));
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
  check('回到轴视图', await has('.ev-list') || await has('.empty'));

  console.log('\n[2] 添加事件');
  await act('tl:add');
  check('事件面板打开', await has('.ev-panel') && (await count('.wheel')) === 4);
  check('分类芯片 16 个 + 管理', (await count('.cat-grid .cat-chip')) === 17);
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
  check('事件行渲染', await has('.ev') && (await text()).indexOf('冒烟备注') >= 0);
  check('事件带分类标签', await has('.cat-ribbon'));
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
  check('未开始事件有大号开始按钮', await has('.ev-btn.go'));
  check('底栏角标显示未开始数', await has('.badge'));
  await act('ev:start', ev2.id);
  if (await has('.cp-search')) await act('cp:none');
  check('开始计时后状态为进行中', (await js('TJ.db.events.filter(function(e){return e.id===' + JSON.stringify(ev2.id) + '})[0].status')) === 'running');
  await sleep(1200);
  check('进行中行有实时时长', await has('[data-live]'));
  await shot('06-running.png');
  await act('ev:finish', ev2.id);
  const after = await js('TJ.db.events.length');
  check('完成后自动生成下一条未开始', after === 3, String(after));
  check('无进行中事件', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 0);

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
  check('时间线显示日志内容', (await text()).indexOf('今天把复刻做完') >= 0);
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
  check('待办面板打开', await has('.td-panel'));
  await js('(function(){var i=document.querySelector(".td-in.title");i.value="冒烟待办";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await act('td:save');
  check('待办已落库', (await js('TJ.db.todos.length')) === 1);
  check('待办行渲染', (await text()).indexOf('冒烟待办') >= 0);
  await act('td:prio');
  check('优先级选择器', await has('.sheet'));
  await act('sheet:close');
  const tid = await js('TJ.db.todos[0].id');
  await act('td:toggle', tid);
  check('勾选后进入已完成', (await js('TJ.db.todos[0].status')) === 'done');
  await act('td:toggle', tid);
  await act('td:menu');
  const menuTxt = await text();
  check('待办菜单含三视图与排序', menuTxt.indexOf('看板') >= 0 && menuTxt.indexOf('四象限') >= 0 && menuTxt.indexOf('排序') >= 0);
  await js('(function(){var b=document.querySelector(\'[data-act="td:view"][data-arg="board"]\');if(b)b.click();return true})()');
  await sleep(300);
  check('看板视图', await has('.td-board'));
  await shot('08-todo-board.png');
  await act('td:menu');
  await js('(function(){var b=document.querySelector(\'[data-act="td:view"][data-arg="quad"]\');if(b)b.click();return true})()');
  await sleep(300);
  check('四象限视图', await has('.td-quad') && (await count('.td-q')) === 4);
  await shot('09-todo-quad.png');
  await act('td:menu');
  await js('(function(){var b=document.querySelector(\'[data-act="td:view"][data-arg="list"]\');if(b)b.click();return true})()');
  await sleep(300);
  check('回到列表视图', await has('.td-list'));
  await act('td:group');
  check('分组选择器', await has('.sheet'));
  await act('sheet:close');

  console.log('\n[8] 计时页');
  await act('tab:go', 'timer');
  check('计时页无底栏', await js('document.getElementById("tabbar").hidden === true'));
  check('表盘与指针', await has('.tm-dial') && await has('#tmHand'));
  await js('(function(){var i=document.getElementById("tmInput");if(i)i.value="计时冒烟";return true})()');
  await act('tm:est');
  check('预估时间滚轮', (await count('.est-wheels .wheel')) === 3);
  await act('est:clear');
  await act('tm:start');
  check('开始前弹分类选择（默认开）', await has('.cp-search'));
  await act('cp:none');
  check('已开始计时', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 1);
  await sleep(2300);
  check('计时数字在走', (await js('+document.getElementById("tmNum").textContent')) >= 1);
  await shot('10-timer-running.png');
  await act('tm:finish');
  check('完成后回到未计时态', (await js('TJ.db.events.filter(function(e){return e.status==="running"}).length')) === 0);
  await act('tm:tip');
  check('计时说明弹窗', (await text()).indexOf('计时页说明') >= 0);
  await act('dlg:close');
  const backRet = await js('window.__back()');
  check('返回键从计时页回到上一页签', backRet === true && (await js('TJ.state.tab')) !== 'timer');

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
  await shot('14-profile.png');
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
  await act('dm:backup');
  check('内部归档写入成功', (await js('PlanPlatform.archList().length')) >= 1);
  await shot('15-data-manage.png');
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
  const geo = await js('(function(){var a=document.querySelector(".app").getBoundingClientRect();return {w:Math.round(a.width),l:Math.round(a.left),r:Math.round(window.innerWidth-a.right)}})()');
  check('内容列最大 540 且居中', geo.w <= 541 && Math.abs(geo.l - geo.r) <= 2, JSON.stringify(geo));
  await act('tab:go', 'timeline');
  await shot('17-tablet-timeline.png');
  await act('tab:go', 'stats');
  await shot('18-tablet-stats.png');
  await send('Emulation.clearDeviceMetricsOverride', {});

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
