/* 交互冒烟：用 CDP 驱动无头 Edge，验证新建 / 勾选 / 计时 / 草稿恢复
 * 运行：先起静态服务（在 mobile/ 下 python -m http.server 8099），再 node test/smoke.js
 */
'use strict';
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const BASE = 'http://127.0.0.1:8099';
const PROFILE = path.join(__dirname, '_cdp_profile');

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

(async () => {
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

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  console.log('\n[1] 打开种子数据');
  await send('Page.navigate', { url: BASE + '/test/seed.html?to=today' });
  await sleep(2500);
  check('今天页渲染', await js("!!document.querySelector('.hero-date')"));
  const n0 = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  check('种子计划 8 条', n0 === 8, String(n0));
  check('数据按分片存储', await js("!!localStorage.getItem('planbook.v2.meta') && localStorage.getItem('planbook.v2')===null"));

  console.log('\n[2] 新建计划');
  await js("document.querySelector('[data-act=\"new\"]').click(); true");
  await sleep(350);
  check('详情浮层打开', await js("!document.getElementById('veil').hidden"));
  await js("(function(){const el=document.querySelector('[data-field=\"title\"]');el.value='CDP 新建测试';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await js("document.querySelector('[data-act=\"detail-save\"]').click(); true");
  await sleep(600);
  const n1 = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).length");
  check('保存后多一条', n1 === n0 + 1, String(n1));
  const np = await js("(function(){var a=JSON.parse(localStorage.getItem('planbook.v2.plans'));var p=a.find(function(x){return x.title==='CDP 新建测试'});if(!p)return null;var n=new Date();var t=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');return {kind:p.kind,startDay:p.startDay,today:t,remind:p.remind,deletedAt:p.deletedAt}})()");
  check('新计划按今天形态落库', !!np && np.kind === 'day' && np.startDay === np.today && np.remind === true && !np.deletedAt, np ? np.kind + '/' + np.startDay : 'null');
  check('列表出现新标题', await js("document.body.innerText.indexOf('CDP 新建测试')>=0"));
  check('浮层已关闭', await js("document.getElementById('veil').hidden===true"));

  console.log('\n[3] 勾选完成');
  await js("document.querySelector('.check[data-id=\"smok-000004\"]').click(); true");
  await sleep(300);
  const done = await js("JSON.parse(localStorage.getItem('planbook.v2.plans')).find(function(p){return p.id==='smok-000004'})");
  check('完成状态与完成时间写入', !!done && done.done === true && !!done.doneAt);
  await js("document.querySelector('.check[data-id=\"smok-000004\"]').click(); true");
  await sleep(300);

  console.log('\n[4] 计时');
  await js("document.querySelector('.row-play[data-id=\"smok-000004\"]').click(); true");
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
  check('计时条收起', await js("document.getElementById('timerbar').hidden===true"));

  console.log('\n[5] 草稿：崩溃后恢复');
  await js("document.querySelector('.row[data-id=\"smok-000004\"]').click(); true");
  await sleep(350);
  await shot('detail.png');
  await js("(function(){const el=document.querySelector('[data-field=\"note\"]');el.value='崩溃前草稿';el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
  await sleep(1200);
  const draft = await js("localStorage.getItem('planbook.v2.draft.smok-000004')");
  if (!draft) console.log('       草稿键：' + JSON.stringify(await js("Object.keys(localStorage).filter(function(k){return k.indexOf('draft')>=0})")) + ' 输入框值=' + await js("document.querySelector('[data-field=\"note\"]').value"));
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

  console.log('\n[6] 卡片皮肤');
  await send('Page.navigate', { url: BASE + '/test/seed.html?to=today&skin=card' });
  await sleep(2200);
  check('皮肤属性为 card', await js("document.documentElement.dataset.skin") === 'card');
  await shot('_p_card.png');

  console.log('\n[7] 五页导航与设置落库');
  const pages = [['today', '今天'], ['tasks', '任务'], ['record', '记录'], ['stats', '统计'], ['settings', '设置']];
  for (const [view, label] of pages) {
    await js("document.querySelector('.tab[data-view=\"" + view + "\"]').click(); true");
    await sleep(300);
    check('切到' + label, (await js("document.querySelector('.tab.on').dataset.view")) === view);
  }
  check('设置页标题', (await js("document.querySelector('.page h1').textContent")) === '设置');
  check('设置页显示版本 2.0.1', await js("document.body.innerText.indexOf('2.0.1')>=0"));

  await js("document.querySelector('.tab[data-view=\"stats\"]').click(); true");
  await sleep(300);
  check('统计页四张卡', (await js("document.querySelectorAll('.stat-grid .stat').length")) === 4);

  await js("document.querySelector('.tab[data-view=\"settings\"]').click(); true");
  await sleep(300);
  await js("document.querySelector('[data-act=\"skin\"]').click(); true");
  await sleep(400);
  const sk1 = await js("JSON.parse(localStorage.getItem('planbook.v2.settings')).skin");
  const attr1 = await js("document.documentElement.dataset.skin");
  check('切皮肤同时写库与写属性', sk1 === 'flat' && attr1 === 'flat', sk1 + '/' + attr1);
  await js("document.querySelector('[data-act=\"skin\"]').click(); true");
  await sleep(400);
  const sk2 = await js("JSON.parse(localStorage.getItem('planbook.v2.settings')).skin");
  check('再切回 card', sk2 === 'card' && (await js("document.documentElement.dataset.skin")) === 'card');

  await js("location.hash='#tasks'; true");
  await sleep(400);
  check('hash 深链切到任务', (await js("document.querySelector('.tab.on').dataset.view")) === 'tasks');
  await js("location.hash='#today'; true");
  await sleep(300);

  console.log('\n[8] 控制台错误');
  check('没有未捕获异常', errors.length === 0, errors.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log('\n----------------------------------------');
  console.log('通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  ws.close();
  try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { }
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

