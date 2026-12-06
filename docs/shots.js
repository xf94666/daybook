// 五页固定截图：390×844 @2x，播种同一份数据，供改版前后对比
// 用法：
//   npm i playwright-core          # 只要库，不要它下载浏览器
//   $env:PW_CHROME="C:\...\chrome.exe"; node docs/shots.js
// 浏览器路径默认取 ms-playwright 下的 chromium，找不到就设环境变量 PW_CHROME。
// 需要先把 mobile/ 用 static server 跑起来：node mobile/serve.js（默认 8080）

const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright-core');

const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const OUT = path.join(__dirname, 'shots');

function findChrome() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME;
  const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(root)) {
    for (const d of fs.readdirSync(root)) {
      if (!d.startsWith('chromium-')) continue;
      const p = path.join(root, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('找不到 chromium，请设置 PW_CHROME 指向 chrome.exe');
}

// 与手机上看到的数据一致：今天 5 条、过去 40 天有记录、4 个倒计时、几条随手记
function seed() {
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const t = new Date();
  const today = ymd(t);
  const shift = (n) => { const x = new Date(t); x.setDate(x.getDate() + n); return ymd(x); };
  let id = 1;
  const items = [];
  const add = (day, content, done, ord) => items.push({ id: id++, day, content, done, createdAt: new Date().toISOString(), doneAt: done ? new Date().toISOString() : null, ord });
  add(today, '陪家人吃晚饭', true, 1);
  add(today, '整理本周需求，定下优先级', false, 2);
  add(today, '看一章《设计数据密集型应用》', true, 3);
  add(today, '给服务器加监控告警', false, 4);
  add(today, '把上周的复盘补完', false, 5);
  for (let i = 1; i <= 40; i++) {
    const n = 1 + (i % 4);
    for (let k = 0; k < n; k++) add(shift(-i), '例行事项 ' + k, (i + k) % 3 !== 0, k + 1);
  }
  const notes = {};
  for (let i = 1; i <= 12; i++) notes[shift(-i)] = '今天节奏还行，下午被打断两次。';
  notes[today] = '上午把需求理了一遍，下午在改界面。';
  const at = (h, m, dd) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + (dd || 0), h, m).toISOString();
  const db = {
    v: 1, nextId: id, items, notes,
    countdowns: [
      { id: 1, title: '交房租', due: shift(3), remind: false, done: false, createdAt: at(9, 0) },
      { id: 2, title: '项目上线', due: shift(9), remind: true, done: false, createdAt: at(9, 0) },
      { id: 3, title: '年度体检', due: shift(23), remind: true, done: false, createdAt: at(9, 0) },
      { id: 4, title: '读书会分享', due: shift(-2), remind: true, done: true, createdAt: at(9, 0) },
    ],
    cdNextId: 5, trash: [],
    recs: [
      { id: 1, day: today, at: at(9, 12), upd: at(9, 12), text: '把需求文档又看了一遍，发现第三个模块的边界没写清。' },
      { id: 2, day: today, at: at(14, 40), upd: at(14, 40), text: '下午跟产品对了半小时，砍掉两个功能。' },
      { id: 3, day: today, at: at(19, 5), upd: at(19, 5), text: '晚上开始调界面，先把手上的样式理一遍。' },
      { id: 4, day: shift(-1), at: at(10, 0, -1), upd: at(10, 0, -1), text: '昨天那条思路不太对，换个方向试试。' },
    ],
    recNextId: 5,
    settings: { statsWin: 'all', logLevel: 'info', logLimit: 1000, protectErr: true, bootLimit: 2000, reorder: false, discover: false, name: '我的手机', guard: { on: false, mode: 'block', start: 1410, end: 390, scope: 'all', apps: [] }, tabs: ['today', 'line', 'count', 'review', 'settings'] },
    pairCode: '418206', peers: [],
  };
  localStorage.setItem('planbook.v1', JSON.stringify(db));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: findChrome() });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36',
  });
  const page = await ctx.newPage();
  await page.addInitScript(seed);
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  const views = ['today', 'line', 'count', 'review', 'settings'];
  for (const v of views) {
    await page.click(`button.tab[data-view="${v}"]`);
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(OUT, v + '.png') });
  }

  // 方向示例（静态页）：同一套 390×844 尺寸，方便和真实页面并排看
  const demos = [['direction', 'ui-direction-demo.html'], ['count-v2', 'ui-count.html']];
  for (const [name, file] of demos) {
    await page.goto(pathToFileURL(path.join(__dirname, file)).href);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, name + '.png') });
  }

  console.log('截图已写入', OUT);
  await browser.close();
})();
