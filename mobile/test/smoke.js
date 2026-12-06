/* 交互冒烟：用 CDP 驱动无头 Edge，验证 v2.0.3 的页面行为
 * 运行：node test/smoke.js（自带静态服务，不用另起 python）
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
  results.push({ name, ok, extra });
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
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
    '--window-size=780,1700', 'about:blank',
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
  function send(method, params) {
    return new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async function shot(name) {
    const out = path.join(__dirname, 'out');
    fs.mkdirSync(out, { recursive: true });
    const r = await send('Page.captureScreenshot', { format: 'png' });
    if (r.result && r.result.data) fs.writeFileSync(path.join(out, name), Buffer.from(r.result.data, 'base64'));
  }
  /** 平板横屏视口：1152x720 */
  async function tablet(on) {
    if (!on) { await send('Emulation.clearDeviceMetricsOverride', {}); return; }
    await send('Emulation.setDeviceMetricsOverride', { width: 1152, height: 720, deviceScaleFactor: 1, mobile: false });
  }

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  console.log('\n[1] 打开种子数据');
  await send('Page.navigate', { url: BASE + '/test/seed.html?to=today' });
  await sleep(2500);
  check('今天页渲染', await js("!!document.querySelector('.hero-date')"));
  const n0 = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  check('种子计划 10 条', n0 === 10, String(n0));
  check('数据按分片存储', await js("!!localStorage.getItem('planbook.v2.meta') && localStorage.getItem('planbook.v2')===null"));
  check('今天页首屏没有逾期分组', await js("document.body.innerText.indexOf('逾期 ') < 0"));
  check('今天页有逾期轻入口', await js("!!document.querySelector('[data-act=\"go-due\"]')"));
  check('逾期入口和列表行同形', await js("!!document.querySelector('.tail-row[data-act=\"go-due\"]')"));
  check('列表行右侧不是计时三角', await js("document.querySelectorAll('.row-play').length === 0"));
  check('列表行右侧是箭头', await js("!!document.querySelector('.row > .chev')"));
  check('界面里不出现 2026-12-06 这类原值', await js("/\\d{4}-\\d{2}-\\d{2}/.test(document.body.innerText) === false"));

  console.log('\n[2] 任务页两段 + 逾期归属');
  await js("document.querySelector('.tab[data-view=\"tasks\"]').click(); true");
  await sleep(400);
  check('任务页只有两段', (await js("document.querySelectorAll('.seg button').length")) === 2);
  check('两段叫待办集和截止', (await js("Array.prototype.map.call(document.querySelectorAll('.seg button'),function(b){return b.textContent}).join('/')")) === '待办集/截止');
  check('待办集里有「还没定时间」', await js("document.body.innerText.indexOf('还没定时间')>=0"));
  check('待办集里有「已拆成组」', await js("document.body.innerText.indexOf('已拆成组')>=0"));
  check('任务页副标题不再写「N 条计划」', await js("document.body.innerText.indexOf('条计划') < 0"));
  await js("document.querySelector('.seg button[data-seg=\"due\"]').click(); true");
  await sleep(400);
  const overdueTxt = await js("document.body.innerText");
  check('截止段有逾期分组', overdueTxt.indexOf('逾期 2') >= 0);
  check('逾期行带「原定 … 已过」上下文', overdueTxt.indexOf('原定 ') >= 0 && overdueTxt.indexOf('已过 ') >= 0);
  check('逾期 day 计划被截止段接住', overdueTxt.indexOf('补上周的周报') >= 0);
  check('逾期 due 计划也在逾期分组', overdueTxt.indexOf('交季度总结') >= 0);

  console.log('\n[3] 新建：四个时间选项、没有待办集');
  await js("document.querySelector('[data-act=\"new\"]').click(); true");
  await sleep(400);
  check('详情浮层打开', await js("!document.getElementById('veil').hidden"));
  const chips = await js("Array.prototype.map.call(document.querySelectorAll('#sheet .chip'),function(c){return c.textContent}).join('/')");
  check('只有四个时间选项', chips === '今天/截止/长期/暂不安排', chips);
  check('没有「待办集」类型 chip', chips.indexOf('待办集') < 0);
  check('标题为空时保存是灰的', await js("document.querySelector('[data-act=\"detail-save\"]').classList.contains('is-off')"));
  await js("document.querySelector('[data-act=\"detail-save\"]').click(); true");
  await sleep(300);
  check('空标题点保存不会静默关闭', await js("!document.getElementById('veil').hidden"));
  check('空标题有错误提示', await js("!!document.querySelector('.ferr')"));
  await js("(function(){const el=document.querySelector('[data-field=\"title\"]');el.value='CDP 截止必填';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await sleep(250);
  const tops = {};
  const conds = {};
  for (const k of ['day', 'long', 'due', 'inbox']) {
    await js("document.querySelector('#sheet .chip[data-kind=\"" + k + "\"]').click(); true");
    await sleep(250);
    tops[k] = await js("Math.round(document.querySelector('#sheet .chips').getBoundingClientRect().top)");
    conds[k] = await js("Math.round(document.querySelector('#sheet .cond').getBoundingClientRect().height)");
  }
  const topVals = Object.keys(tops).map((k) => tops[k]);
  const condVals = Object.keys(conds).map((k) => conds[k]);
  check('切换类型时 chip 行不移动', Math.max.apply(null, topVals) - Math.min.apply(null, topVals) <= 1, JSON.stringify(tops));
  check('条件区高度固定', Math.max.apply(null, condVals) - Math.min.apply(null, condVals) <= 1, JSON.stringify(conds));
  await js("document.querySelector('#sheet .chip[data-kind=\"long\"]').click(); true");
  await sleep(300);
  check('长期默认不设结束', await js("document.body.innerText.indexOf('不设结束') >= 0"));
  await js("document.querySelector('#sheet .chip[data-kind=\"due\"]').click(); true");
  await sleep(300);
  await js("document.querySelector('[data-act=\"detail-save\"]').click(); true");
  await sleep(300);
  check('截止不选日期不能保存', await js("!document.getElementById('veil').hidden"));
  check('截止缺日期有提示', await js("document.querySelector('.ferr').textContent.indexOf('截止日') >= 0"));
  await js("document.querySelector('#sheet .chip[data-kind=\"day\"]').click(); true");
  await sleep(300);
  await js("document.querySelector('[data-act=\"detail-save\"]').click(); true");
  await sleep(700);
  const n1 = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  check('保存后多一条', n1 === n0 + 1, String(n1));
  const np = await js("(function(){var a=JSON.parse(localStorage.getItem('planbook.v2.plans'));var p=a.find(function(x){return x.title==='CDP 截止必填'});if(!p)return null;var n=new Date();var t=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');return {kind:p.kind,startDay:p.startDay,today:t,remind:p.remind,deletedAt:p.deletedAt}})()");
  check('新计划按今天形态落库', !!np && np.kind === 'day' && np.startDay === np.today && np.remind === true && !np.deletedAt, np ? np.kind + '/' + np.startDay : 'null');
  check('浮层已关闭', await js("document.getElementById('veil').hidden===true"));

  console.log('\n[3b] 常用日期一点就填 + 待办集随手记');
  await js("document.querySelector('[data-act=\"new\"]').click(); true");
  await sleep(350);
  await js("document.querySelector('#sheet .chip[data-kind=\"due\"]').click(); true");
  await sleep(300);
  const qn = await js("document.querySelectorAll('#sheet .qday').length");
  check('截止日下面有 4 个常用日期', qn === 4, String(qn));
  await js("document.querySelector('#sheet .qday[data-day=\"' + (function(){var n=new Date();n.setDate(n.getDate()+1);return n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0')})() + '\"]').click(); true");
  await sleep(300);
  check('点「明天」后截止日不再是必填红字', await js("!document.querySelector('#sheet .fvalue.is-empty')"));
  check('点「明天」后日历收起', await js("!document.querySelector('#sheet .cal')"));
  await js("(function(){const el=document.querySelector('[data-field=\"title\"]');el.value='CDP 取消不该保存';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await sleep(200);
  await js("document.querySelector('[data-act=\"detail-cancel\"]').click(); true");
  await sleep(350);
  check('点取消后浮层关闭', await js("document.getElementById('veil').hidden === true"));
  check('点取消不会把内容存进去', await js("(function(){var a=JSON.parse(localStorage.getItem('planbook.v2.plans'));return !a.some(function(x){return x.title==='CDP 取消不该保存'})})()"));
  await js("document.querySelector('.tab[data-view=\"tasks\"]').click(); true");
  await sleep(350);
  await js("document.querySelector('.seg button[data-seg=\"inbox\"]').click(); true");
  await sleep(350);
  check('待办集顶部有随手记输入框', await js("!!document.querySelector('[data-role=\"quick-add\"]')"));
  const nBefore = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  await js("(function(){const el=document.querySelector('[data-role=\"quick-add\"]');el.value='CDP 随手记一条';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await js("document.querySelector('[data-act=\"quick-add\"]').click(); true");
  await sleep(500);
  const nAfter = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  check('随手记直接落库', nAfter === nBefore + 1, nBefore + ' → ' + nAfter);
  const qp = await js("(function(){var a=JSON.parse(localStorage.getItem('planbook.v2.plans'));var p=a.find(function(x){return x.title==='CDP 随手记一条'});return p?{kind:p.kind,parentId:p.parentId}:null})()");
  check('随手记落在「还没定时间」', !!qp && qp.kind === 'inbox' && !qp.parentId, qp ? qp.kind : 'null');
  check('随手记出现在列表里', await js("document.body.innerText.indexOf('CDP 随手记一条') >= 0"));
  check('添加后输入框清空', await js("document.querySelector('[data-role=\"quick-add\"]').value === ''"));

  console.log('\n[4] 勾选完成');
  await js("document.querySelector('.tab[data-view=\"today\"]').click(); true");
  await sleep(400);
  await js("document.querySelector('.check[data-id=\"smok-000004\"]').click(); true");
  await sleep(700);
  const done = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).find(function(p){return p.id==='smok-000004'})");
  check('完成状态与完成时间写入', !!done && done.done === true && !!done.doneAt);
  await js("document.querySelector('.check[data-id=\"smok-000004\"]').click(); true");
  await sleep(700);

  console.log('\n[5] 详情里计时');
  await js("document.querySelector('.row[data-id=\"smok-000004\"]').click(); true");
  await sleep(400);
  check('详情首屏能看到执行区', await js("!!document.querySelector('.subsec.exec')"));
  await shot('detail.png');
  await js("document.querySelector('[data-act=\"detail-timer\"]').click(); true");
  await sleep(1700);
  check('计时条出现', await js("!document.getElementById('timerbar').hidden"));
  await js("document.querySelector('.tb-stop').click(); true");
  await sleep(500);
  const logs = await js("(function(){var n=new Date();var m=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0');return JSON.parse(localStorage.getItem('planbook.v2.log.'+m)||'[]')})()");
  const total = Array.isArray(logs) ? logs.length : 0;
  check('计时落日志', total >= 3, String(total));
  const rec = Array.isArray(logs) ? logs.find((r) => r.planId === 'smok-000004' && r.durationMs >= 1000) : null;
  check('计时日志关联到当前计划', !!rec, rec ? String(rec.durationMs) : 'none');
  check('停止后计时指针清空', await js("JSON.parse(localStorage.getItem('planbook.v2.settings')).activeTimerPlanId===null"));

  console.log('\n[6] 草稿：崩溃后恢复');
  await js("document.querySelector('.row[data-id=\"smok-000004\"]').click(); true");
  await sleep(350);
  await js("document.querySelector('[data-act=\"detail-more\"]').click(); true");
  await sleep(300);
  check('更多选项展开', await js("!!document.querySelector('.more-box')"));
  await js("(function(){const el=document.querySelector('[data-field=\"note\"]');el.value='崩溃前草稿';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await sleep(1200);
  const draft = await js("localStorage.getItem('planbook.v2.draft.smok-000004')");
  check('400ms 后草稿已写', !!draft && String(draft).indexOf('崩溃前草稿') >= 0);
  await send('Page.reload', {});
  await sleep(1800);
  await js("document.querySelector('.row[data-id=\"smok-000004\"]').click(); true");
  await sleep(400);
  check('重开后提示恢复', await js("!!document.querySelector('.banner')"));
  await js("document.querySelector('[data-act=\"draft-drop\"]').click(); true");
  await sleep(300);
  check('放弃草稿后提示消失', await js("!document.querySelector('.banner')"));
  await js("document.querySelector('[data-act=\"detail-cancel\"]').click(); true");
  await sleep(300);

  console.log('\n[7] 记录：时间线只显示今天，回顾看其他日子');
  await js("document.querySelector('.tab[data-view=\"record\"]').click(); true");
  await sleep(400);
  check('时间线只有一组（今天）', (await js("document.querySelectorAll('.sec .tl').length")) === 1);
  check('时间线标题带星期', await js("document.body.innerText.indexOf('周') >= 0"));
  await js("document.querySelector('.seg button[data-seg=\"review\"]').click(); true");
  await sleep(400);
  const rev = await js("document.body.innerText");
  check('回顾默认不是今天', rev.indexOf('昨天把资料理了一遍') >= 0);
  check('回顾里同样内容合并成一条', rev.indexOf('同样内容 2 次') >= 0);

  console.log('\n[8] 统计：空数据也有灰底占位');
  await js("document.querySelector('.tab[data-view=\"stats\"]').click(); true");
  await sleep(400);
  check('统计四张卡', (await js("document.querySelectorAll('.stat-grid .stat').length")) === 4);
  check('分布图每格都有灰底', (await js("document.querySelectorAll('.bar > .track').length")) > 0);

  console.log('\n[9] 设置：选择器代替循环点击和原生 prompt');
  await js("document.querySelector('.tab[data-view=\"settings\"]').click(); true");
  await sleep(400);
  check('设置页标题', (await js("document.querySelector('.page h1').textContent")) === '设置');
  check('版本行与 foot 一致', await js("document.body.innerText.indexOf('2.0.3') >= 0 && document.querySelector('.foot').textContent.indexOf('2.0.3') >= 0"));
  check('清空数据在危险分组', await js("!!document.querySelector('.srow.danger')"));
  const skinBefore = await js("document.documentElement.dataset.skin");
  await js("document.querySelector('[data-act=\"skin\"]').click(); true");
  await sleep(350);
  check('点皮肤先弹选择面板', await js("!!document.querySelector('.modal .opt-list')"));
  check('此时皮肤还没变', (await js("document.documentElement.dataset.skin")) === skinBefore);
  await js("document.querySelector('.modal .opt[data-r=\"" + (skinBefore === 'card' ? 'flat' : 'card') + "\"]').click(); true");
  await sleep(450);
  check('选完才换皮肤', (await js("document.documentElement.dataset.skin")) !== skinBefore);
  await js("document.querySelector('[data-act=\"skin\"]').click(); true");
  await sleep(350);
  await js("document.querySelector('.modal .opt[data-r=\"" + skinBefore + "\"]').click(); true");
  await sleep(450);
  check('能换回来', (await js("document.documentElement.dataset.skin")) === skinBefore);
  await js("document.querySelector('[data-act=\"capacity\"]').click(); true");
  await sleep(350);
  check('每日容量是应用内输入框', await js("!!document.querySelector('.modal [data-role=\"ask-input\"]')"));
  check('没有出现原生 prompt 标题', await js("document.body.innerText.indexOf('app.local') < 0"));
  await js("document.querySelector('.modal [data-r=\"0\"]').click(); true");
  await sleep(300);
  await js("document.querySelector('[data-act=\"weekstart\"]').click(); true");
  await sleep(350);
  check('一周开始是单选面板', (await js("document.querySelectorAll('.modal .opt').length")) === 3);
  await js("document.querySelector('.modal [data-r=\"\"]').click(); true");
  await sleep(300);
  await js("document.querySelector('[data-act=\"version\"]').click(); true");
  await sleep(350);
  check('关于面板打开', await js("document.body.innerText.indexOf('壳版本') >= 0"));
  await js("document.querySelector('[data-act=\"sheet-close\"]').click(); true");
  await sleep(400);
  check('关闭按钮能关掉面板', await js("document.getElementById('veil').hidden===true"));

  console.log('\n[10] 平板横屏 1152x720：导航在左栏，内容不被拉成手机列');
  await tablet(true);
  await js("document.querySelector('.tab[data-view=\"today\"]').click(); true");
  await sleep(500);
  const geo = await js("(function(){var t=document.getElementById('tabbar').getBoundingClientRect();var p=document.querySelector('.page').getBoundingClientRect();return {railW:Math.round(t.width),railH:Math.round(t.height),pageL:Math.round(p.left),pageW:Math.round(p.width),vw:window.innerWidth}})()");
  check('导航是左侧竖栏', geo.railH > geo.railW && geo.railW <= 260, JSON.stringify(geo));
  check('内容列从导航右侧开始', geo.pageL >= geo.railW - 1, JSON.stringify(geo));
  check('内容列比 640 宽', geo.pageW > 700, String(geo.pageW));
  await shot('_tablet_today.png');
  await js("document.querySelector('.tab[data-view=\"settings\"]').click(); true");
  await sleep(500);
  const lastRow = await js("(function(){var m=document.getElementById('main');var f=document.querySelector('.foot');m.scrollTop=m.scrollHeight;return Math.round(f.getBoundingClientRect().bottom) <= window.innerHeight})()");
  check('设置页最后一行能滚到可见区', lastRow === true);
  await shot('_tablet_settings.png');
  await tablet(false);

  console.log('\n[11] 卡片皮肤');
  await send('Page.navigate', { url: BASE + '/test/seed.html?to=today&skin=card' });
  await sleep(2200);
  check('皮肤属性为 card', await js("document.documentElement.dataset.skin") === 'card');
  await shot('_p_card.png');

  console.log('\n[12] hash 深链');
  await js("location.hash='#tasks'; true");
  await sleep(400);
  check('hash 深链切到任务', (await js("document.querySelector('.tab.on').dataset.view")) === 'tasks');

  console.log('\n[13] 控制台错误');
  check('没有未捕获异常', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n----------------------------------------');
  console.log('通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  ws.close();
  server.close();
  try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { }
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
