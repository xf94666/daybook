/* 领域层测试（复刻版）：node mobile/test/model.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const M = require(path.join(__dirname, '..', 'model.js'));
const S = require(path.join(__dirname, '..', 'store.js'));

/* ── 内存版 localStorage ── */
function memStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] || null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}
const mem = memStorage();
S.use(mem);

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
// 异步用例串行排队：存储类断言共用一份 localStorage，并发会互相踩
let chain = Promise.resolve();
function ta(name, fn) {
  chain = chain.then(async () => {
    try { await fn(); pass++; console.log('  ok   ' + name); }
    catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
  });
  return chain;
}
function fresh() { return M.normalize(M.createDb()); }
const DAY = M.DAY;
const D = '2026-12-07';
const base = M.parseDay(D);

console.log('\n[1] 默认数据');
t('默认分类 16 个且父子挂好', () => {
  const db = fresh();
  assert.strictEqual(db.categories.length, 16);
  const study = db.categories.find((c) => c.name === '学习');
  const kids = M.catChildren(db, study.id);
  assert.deepStrictEqual(kids.map((c) => c.name), ['学编程', '学英语', '学剪辑']);
});
t('normalize 不重复播种', () => {
  const db = fresh();
  db.categories = db.categories.filter((c) => c.name !== '吃饭');
  M.normalize(db);
  assert.strictEqual(db.categories.length, 15);
});
t('缺失设置补默认值', () => {
  const db = M.normalize({ v: 1, events: [] });
  assert.strictEqual(db.settings.theme, 'light');
  assert.deepStrictEqual(db.settings.visibleViews, ['axis', 'block', 'day', 'schedule', 'week']);
});

console.log('\n[2] 事件生命周期');
t('添加未开始事件', () => {
  const db = fresh();
  const e = M.addEvent(db, { start: base + 8 * 3600000, catId: null });
  assert.strictEqual(e.status, 'todo');
  assert.strictEqual(e.end, null);
  assert.strictEqual(M.eventsOfDay(db, D).length, 1);
});
t('带结束时间直接是已完成', () => {
  const db = fresh();
  const e = M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000 });
  assert.strictEqual(e.status, 'done');
  assert.strictEqual(M.evDuration(e), 3600000);
});
t('完成计时后自动生成下一条未开始事件', () => {
  const db = fresh();
  const e = M.addEvent(db, { start: base + 8 * 3600000 });
  M.startEvent(db, e.id);
  const now = Date.now() + 60000;
  const done = M.finishEvent(db, e.id, now);
  assert.strictEqual(done.status, 'done');
  assert.strictEqual(done.end, now);
  const next = M.eventsOfDay(db, M.dayKey(now)).find((x) => x.id !== e.id);
  assert.ok(next, '应生成下一条');
  assert.strictEqual(next.status, 'todo');
  assert.strictEqual(next.start, now);
});
console.log('\n[3.5] 跨天切分');
t('跨零点的记录按自然日切成两段', () => {
  const db = fresh();
  const start = base + 22 * 3600000 + 36 * 60000;      // 12-07 22:36
  const end = base + DAY + 43 * 60000;                 // 12-08 00:43
  const e = M.addEvent(db, { start: start, end: end });
  const d1 = M.eventsOfDay(db, D);
  assert.strictEqual(d1.length, 1);
  assert.strictEqual(d1[0].id, e.id);
  assert.strictEqual(d1[0].start, start);
  assert.strictEqual(d1[0].end, base + DAY, '第一段切到 24:00');
  assert.strictEqual(d1[0]._clipTail, true);
  assert.strictEqual(M.evDuration(d1[0]), 84 * 60000, '当天只算 1 小时 24 分');
  const d2 = M.eventsOfDay(db, M.dayKey(base + DAY));
  assert.strictEqual(d2.length, 1);
  assert.strictEqual(d2[0].start, base + DAY, '第二段从 00:00 开始');
  assert.strictEqual(d2[0].end, end);
  assert.strictEqual(d2[0]._clipHead, true);
  assert.strictEqual(M.evDuration(d2[0]), 43 * 60000);
  assert.strictEqual(db.events.length, 1, '库里仍然只有一条原始记录');
  assert.strictEqual(db.events[0].start, start, '原始记录没有被改写');
});
t('进行中的记录跨天后出现在第二天', () => {
  const db = fresh();
  const e = M.addEvent(db, { start: base + 23 * 3600000 });
  e.status = 'running'; e.end = null;
  const now = base + DAY + 30 * 60000;
  const d1 = M.eventsOfDay(db, D, now);
  assert.strictEqual(d1[0].end, base + DAY, '第一天截止到 24:00');
  const d2 = M.eventsOfDay(db, M.dayKey(base + DAY), now);
  assert.strictEqual(d2.length, 1);
  assert.strictEqual(d2[0].start, base + DAY);
  assert.strictEqual(d2[0].end, now);
  assert.strictEqual(M.evDuration(d2[0]), 30 * 60000);
});
t('跨天切分后两天之和等于原始时长', () => {
  const db = fresh();
  const start = base + 21 * 3600000, end = base + DAY + 2 * 3600000;
  M.addEvent(db, { start: start, end: end });
  const a = M.eventsOfDay(db, D)[0];
  const b = M.eventsOfDay(db, M.dayKey(base + DAY))[0];
  assert.strictEqual(M.evDuration(a) + M.evDuration(b), end - start);
});

t('无间隙计时：下一条直接进入计时中', () => {
  const db = fresh();
  db.settings.gapless = true;
  const e = M.addEvent(db, { start: base + 8 * 3600000 });
  M.startEvent(db, e.id);
  const now = Date.now() + 60000;
  M.finishEvent(db, e.id, now);
  assert.ok(M.runningEvent(db), '应有计时中事件');
});
t('事件过滤：短于阈值直接丢弃', () => {
  const db = fresh();
  db.settings.filterMinSeconds = 30;
  const e = M.addEvent(db, { start: Date.now() });
  M.startEvent(db, e.id);
  const r = M.finishEvent(db, e.id, Date.now() + 5000);
  assert.strictEqual(r, null);
  assert.strictEqual(db.events.filter((x) => x.id === e.id).length, 0);
});
t('修改事件时间会重算状态', () => {
  const db = fresh();
  const e = M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000 });
  M.updateEvent(db, e.id, { end: null });
  assert.strictEqual(e.status, 'todo');
  M.updateEvent(db, e.id, { end: base + 10 * 3600000 });
  assert.strictEqual(e.status, 'done');
});
t('删除整日事件', () => {
  const db = fresh();
  M.addEvent(db, { start: base + 8 * 3600000 });
  M.addEvent(db, { start: base + 9 * 3600000 });
  M.addEvent(db, { start: base + DAY + 3600000 });
  assert.strictEqual(M.removeEventsOfDay(db, D), 2);
  assert.strictEqual(db.events.length, 1);
});

console.log('\n[3] 统计与未记录');
t('区间统计：按父分类汇总 + 占比 + 未记录', () => {
  const db = fresh();
  const study = db.categories.find((c) => c.name === '学习');
  const kid = M.catChildren(db, study.id)[0];
  M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000, catId: kid.id });
  M.addEvent(db, { start: base + 9 * 3600000, end: base + 10 * 3600000, catId: study.id });
  const now = base + 12 * 3600000;
  const st = M.statsRange(db, base, base + DAY, now);
  assert.strictEqual(st.recorded, 2 * 3600000);
  assert.strictEqual(st.unrecorded, 10 * 3600000, '0-8 点与 10-12 点未记录');
  assert.strictEqual(st.remaining, 12 * 3600000);
  assert.strictEqual(st.items.length, 1);
  assert.strictEqual(st.items[0].name, '学习');
  assert.strictEqual(st.items[0].ms, 2 * 3600000);
  assert.strictEqual(st.items[0].subs.length, 1);
  assert.strictEqual(st.items[0].pct, 1);
});
t('无分类事件单列一行', () => {
  const db = fresh();
  M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000, catId: null });
  const st = M.statsRange(db, base, base + DAY, base + 10 * 3600000);
  assert.strictEqual(st.items[0].name, '无分类');
});
t('跨天事件按区间裁剪', () => {
  const db = fresh();
  M.addEvent(db, { start: base + 23 * 3600000, end: base + DAY + 3600000 });
  const st = M.statsRange(db, base, base + DAY, base + DAY);
  assert.strictEqual(st.recorded, 3600000);
});
t('时钟图 12 个桶，跨小时拆分', () => {
  const db = fresh();
  M.addEvent(db, { start: base + 8 * 3600000 + 1800000, end: base + 10 * 3600000 });
  const b = M.clockStats(db, base, base + DAY, 0, base + 12 * 3600000);
  assert.strictEqual(b.length, 12);
  assert.strictEqual(b[8].ms, 1800000);
  assert.strictEqual(b[9].ms, 3600000);
  assert.strictEqual(b[8].unrecorded, 1800000, '8:00-8:30 未记录');
  assert.strictEqual(b[9].unrecorded, 0);
});
t('下午模式从 12 点起算', () => {
  const db = fresh();
  M.addEvent(db, { start: base + 13 * 3600000, end: base + 14 * 3600000 });
  const b = M.clockStats(db, base, base + DAY, 1, base + 18 * 3600000);
  assert.strictEqual(b[1].ms, 3600000);
});
t('昨日同期未记录', () => {
  const db = fresh();
  const now = base + 6 * 3600000;
  assert.strictEqual(M.yesterdayUnrecorded(db, D, now), 6 * 3600000);
});
t('区间范围：日/周/月/年', () => {
  const db = fresh();
  assert.deepStrictEqual(M.rangeOf(db, 'day', D), [base, base + DAY]);
  const w = M.rangeOf(db, 'week', D);
  assert.strictEqual(w[1] - w[0], 7 * DAY);
  assert.strictEqual(M.dayKey(w[0]), '2026-12-07', '周一为周起点');
  const m = M.rangeOf(db, 'month', D);
  assert.strictEqual(M.dayKey(m[0]), '2026-12-01');
  const y = M.rangeOf(db, 'year', D);
  assert.strictEqual(M.dayKey(y[0]), '2026-01-01');
});

console.log('\n[4] 待办');
t('内置分组 + 自定义分组', () => {
  const db = fresh();
  const g = M.addTodoGroup(db, '购物');
  assert.deepStrictEqual(M.todoGroupsAll(db).map((x) => x.name), ['未分组', '购物', '已完成', '已放弃']);
  assert.strictEqual(g.ord, 0);
});
t('完成 / 放弃 / 归档', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: '甲' });
  M.toggleTodo(db, a.id);
  assert.strictEqual(a.status, 'done');
  assert.ok(a.doneAt > 0);
  assert.strictEqual(M.todosOfGroup(db, 'done').length, 1);
  assert.strictEqual(M.todosOfGroup(db, 'none').length, 0);
  M.toggleTodo(db, a.id);
  assert.strictEqual(a.status, 'open');
  M.abandonTodo(db, a.id);
  assert.strictEqual(M.todosOfGroup(db, 'abandon').length, 1);
  M.updateTodo(db, a.id, { archived: true });
  assert.strictEqual(M.todosOfGroup(db, 'abandon').length, 0);
});
t('排序：截止 / 优先级 / 创建时间', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: 'a', due: '2026-12-20', priority: 1 });
  const b = M.addTodo(db, { title: 'b', due: '2026-12-10', priority: 3 });
  const c = M.addTodo(db, { title: 'c', priority: 2 });
  assert.deepStrictEqual(M.sortTodos([a, b, c], 'due').map((x) => x.title), ['b', 'a', 'c']);
  assert.deepStrictEqual(M.sortTodos([a, b, c], 'priority').map((x) => x.title), ['b', 'c', 'a']);
  assert.deepStrictEqual(M.sortTodos([a, b, c], 'created').map((x) => x.title), ['a', 'b', 'c']);
});
t('截止时间可空，可单独设置', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: 'x', due: '2026-12-20' });
  assert.strictEqual(a.dueTime, null);
  M.updateTodo(db, a.id, { dueTime: '18:30' });
  assert.strictEqual(a.dueTime, '18:30');
  M.updateTodo(db, a.id, { dueTime: null });
  assert.strictEqual(a.dueTime, null);
});
t('四象限：重要且紧急 / 重要 / 紧急 / 其他', () => {
  const today = M.dayKey(Date.now());
  assert.strictEqual(M.quadrantOf({ priority: 3, due: today }), 1);
  assert.strictEqual(M.quadrantOf({ priority: 2, due: '2099-01-01' }), 2);
  assert.strictEqual(M.quadrantOf({ priority: 0, due: today }), 3);
  assert.strictEqual(M.quadrantOf({ priority: 1, due: null }), 4);
});
t('删除分组后条目回到未分组', () => {
  const db = fresh();
  const g = M.addTodoGroup(db, '购物');
  const a = M.addTodo(db, { title: '牛奶', groupId: g.id });
  M.removeTodoGroup(db, g.id);
  assert.strictEqual(a.groupId, null);
  assert.strictEqual(M.todosOfGroup(db, 'none').length, 1);
});
t('父子待办：只允许一层，父级只汇总', () => {
  const db = fresh();
  const p = M.addTodo(db, { title: '父', planDay: D });
  const a = M.addTodo(db, { title: '子一', parentId: p.id });
  const b = M.addTodo(db, { title: '子二', parentId: p.id });
  const bad = M.addTodo(db, { title: '孙', parentId: a.id });
  assert.strictEqual(bad, null, '不能再嵌套一层');
  assert.deepStrictEqual(M.todoChildren(db, p.id).map((x) => x.title), ['子一', '子二']);
  assert.strictEqual(M.todosOfGroup(db, 'none').length, 1, '子项不单独进分组列表');
  assert.deepStrictEqual(M.todoProgress(db, p), { done: 0, total: 2, pct: 0 });
  M.toggleTodo(db, p.id);
  assert.strictEqual(p.status, 'open', '父级不能直接完成');
  M.toggleTodo(db, a.id);
  assert.deepStrictEqual(M.todoProgress(db, p), { done: 1, total: 2, pct: 0.5 });
  assert.strictEqual(p.status, 'open');
  M.toggleTodo(db, b.id);
  assert.strictEqual(p.status, 'done', '子项全部完成，父级完成');
  M.toggleTodo(db, b.id);
  assert.strictEqual(p.status, 'open', '子项撤回，父级回到未完成');
});
t('删除父级会连带子级', () => {
  const db = fresh();
  const p = M.addTodo(db, { title: '父' });
  M.addTodo(db, { title: '子一', parentId: p.id });
  M.addTodo(db, { title: '子二', parentId: p.id });
  assert.strictEqual(M.removeTodo(db, p.id), 3);
  assert.strictEqual(db.todos.length, 0);
});
t('待办日期字段：今天 / 无日期 / 截止日期', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: '今天', planDay: D });
  const b = M.addTodo(db, { title: '长期' });
  const c = M.addTodo(db, { title: '截止', due: '2026-12-20' });
  assert.strictEqual(a.planDay, D);
  assert.strictEqual(a.due, null);
  assert.strictEqual(b.planDay, null);
  assert.strictEqual(b.due, null);
  assert.strictEqual(c.planDay, null);
  assert.strictEqual(c.due, '2026-12-20');
});

console.log('\n[5] 计划 / 行为链 / 分析');
t('计划打卡按天累加', () => {
  const db = fresh();
  const p = M.addPlan(db, { title: '喝水', type: 'count', target: 8 });
  M.checkInPlan(db, p.id, 1, D);
  M.checkInPlan(db, p.id, 2, D);
  M.checkInPlan(db, p.id, 1, '2026-12-08');
  assert.strictEqual(p.records.length, 2);
  assert.strictEqual(M.planToday(db, D)[0].value, 3);
});
t('行为链按步骤开计时', () => {
  const db = fresh();
  const c = M.addChain(db, { name: '晨间', steps: [{ catId: null, note: '喝水' }, { catId: null, note: '拉伸' }] });
  const r = M.startChain(db, c.id, 1);
  assert.strictEqual(r.index, 1);
  assert.strictEqual(r.event.note, '拉伸');
  assert.strictEqual(db.events.length, 1);
});
t('分析卡片：一天起始时间会平移归属', () => {
  const db = fresh();
  const cat = db.categories[0];
  M.addEvent(db, { start: base + 2 * 3600000, end: base + 3 * 3600000, catId: cat.id });
  const card = M.addAnalysis(db, { name: '睡眠', catId: cat.id, dayStart: '12:00', metric: 'duration' });
  const s = M.analysisSeries(db, card, D);
  assert.strictEqual(s.kind, 'week');
  const pick = (ser, day) => (ser.days.find((d) => d.day === day) || { value: 0 }).value;
  assert.strictEqual(pick(s, '2026-12-06'), 3600000, '凌晨 2 点应归到前一天');
  assert.strictEqual(pick(s, '2026-12-07'), 0);
  const s2 = M.analysisSeries(db, M.updateAnalysis(db, card.id, { dayStart: '00:00' }), D);
  assert.strictEqual(pick(s2, '2026-12-07'), 3600000);
});
t('分析卡片：次数型按月网格', () => {
  const db = fresh();
  const cat = db.categories[0];
  M.addEvent(db, { start: base + 2 * 3600000, end: base + 3 * 3600000, catId: cat.id });
  M.addEvent(db, { start: base + 5 * 3600000, end: base + 5.5 * 3600000, catId: cat.id });
  const card = M.addAnalysis(db, { name: '运动', catId: cat.id, metric: 'count' });
  const s = M.analysisSeries(db, card, D);
  assert.strictEqual(s.kind, 'month');
  assert.strictEqual(s.days.length, 31);
  assert.strictEqual(s.total, 2);
});

console.log('\n[6] 文本导出与粘贴');
t('导出再解析能还原时间与分类', () => {
  const db = fresh();
  const cat = db.categories.find((c) => c.name === '吃饭');
  M.addEvent(db, { start: base + 8 * 3600000, end: base + 8.5 * 3600000, catId: cat.id, note: '早饭' });
  const txt = M.dayToText(db, D);
  assert.strictEqual(txt, '08:00-08:30 吃饭 早饭');
  const rows = M.parseDayText(db, txt, D);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].catId, cat.id);
  assert.strictEqual(rows[0].note, '早饭');
  assert.strictEqual(rows[0].end - rows[0].start, 1800000);
});
t('跨零点解析到次日', () => {
  const db = fresh();
  const rows = M.parseDayText(db, '23:00-01:00 睡觉', D);
  assert.strictEqual(rows[0].end, base + DAY + 3600000);
});

console.log('\n[7] 日志 / 备注历史');
t('晨间日志与夜晚总结各一条', () => {
  const db = fresh();
  M.saveJournal(db, D, 'morning', { title: '早', body: '今天要写代码' });
  M.saveJournal(db, D, 'night', { body: '还行' });
  M.saveJournal(db, D, 'morning', { title: '早', body: '改一下' });
  assert.strictEqual(db.journals.length, 2);
  assert.strictEqual(M.getJournal(db, D, 'morning').body, '改一下');
  assert.strictEqual(M.journalList(db).length, 2);
});
t('备注历史去重且限长', () => {
  const db = fresh();
  M.pushNote(db, 'a'); M.pushNote(db, 'b'); M.pushNote(db, 'a');
  assert.deepStrictEqual(db.noteHistory, ['a', 'b']);
});

console.log('\n[8] 回收站 / 运行日志');
t('删除待办连同子项进回收站', () => {
  const db = fresh();
  const p = M.addTodo(db, { title: '父' });
  M.addTodo(db, { title: '子一', parentId: p.id });
  M.addTodo(db, { title: '子二', parentId: p.id });
  M.removeTodo(db, p.id);
  assert.strictEqual(db.todos.length, 0);
  assert.strictEqual(db.trash.length, 3);
});
t('从回收站恢复待办', () => {
  const db = fresh();
  const t1 = M.addTodo(db, { title: '要删的' });
  M.removeTodo(db, t1.id);
  const item = db.trash[0];
  const back = M.restoreTrash(db, item.id);
  assert.ok(back && back.title === '要删的');
  assert.strictEqual(db.todos.length, 1);
  assert.strictEqual(db.trash.length, 0);
});
t('回收站不保存照片', () => {
  const db = fresh();
  const t1 = M.addTodo(db, { title: '带图', photos: [{ data: 'data:image/png;base64,' + 'x'.repeat(40) }] });
  assert.strictEqual(db.todos[0].photos.length, 1);
  M.removeTodo(db, t1.id);
  assert.strictEqual(db.trash[0].data.photos, undefined);
});
t('超过 30 天自动清理', () => {
  const db = fresh();
  const t1 = M.addTodo(db, { title: '过期' });
  M.removeTodo(db, t1.id);
  assert.strictEqual(db.trash.length, 1);
  db.trash[0].at = Date.now() - 31 * M.DAY;
  assert.strictEqual(M.pruneTrash(db, Date.now()), 1);
  assert.strictEqual(db.trash.length, 0);
});
t('删除事件进回收站并能恢复', () => {
  const db = fresh();
  const ev = M.addEvent(db, { start: base + 10 * 3600000, end: base + 11 * 3600000, note: '开会' });
  M.removeEvent(db, ev.id);
  assert.strictEqual(db.events.length, 0);
  assert.strictEqual(db.trash.length, 1);
  const back = M.restoreTrash(db, db.trash[0].id);
  assert.ok(back && back.note === '开会');
  assert.strictEqual(db.events.length, 1);
});
t('回收站可单条彻底删除与清空', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: 'A' });
  const b = M.addTodo(db, { title: 'B' });
  M.removeTodo(db, a.id); M.removeTodo(db, b.id);
  assert.strictEqual(db.trash.length, 2);
  M.dropTrash(db, db.trash[0].id);
  assert.strictEqual(db.trash.length, 1);
  M.clearTrash(db);
  assert.strictEqual(db.trash.length, 0);
});
t('运行日志：级别、上限与批量写入', () => {
  const db = fresh();
  M.resetDiag();
  for (let i = 0; i < M.LOG_LIMIT + 10; i++) M.diag(db, 'info', 'boot', '第' + i + '条');
  assert.strictEqual(db.logs.length, M.LOG_LIMIT);
  assert.strictEqual(db.logs[db.logs.length - 1].text, '第' + (M.LOG_LIMIT + 9) + '条');
  const n = M.diagMany(db, [
    { lv: 'warn', src: 'store', text: '读取慢', extra: { ms: 120 } },
    { lv: 'error', src: 'js', text: '页面报错' },
    { lv: 'bogus', src: '', text: '' },
  ]);
  assert.strictEqual(n, 2, '空文本与非法级别应被丢弃');
  const last = db.logs[db.logs.length - 1];
  assert.strictEqual(last.lv, 'error');
  assert.strictEqual(last.src, 'js');
  assert.ok(last.tag, '每条应带当次启动标记');
  assert.strictEqual(db.logs[db.logs.length - 2].extra.ms, 120);
  assert.deepStrictEqual(M.diagList(db).map((x) => x.text), db.logs.map((x) => x.text), '读出来是时间正序');
  M.diagClear(db);
  assert.strictEqual(db.logs.length, 0);
});
t('运行日志：只留最近两周', () => {
  const db = fresh();
  M.resetDiag();
  db.logs = [
    { id: 'old', at: Date.now() - 20 * DAY, lv: 'info', src: 'boot', text: '二十天前', tag: 'a' },
    { id: 'edge', at: Date.now() - 13 * DAY, lv: 'info', src: 'boot', text: '十三天前', tag: 'a' },
  ];
  assert.strictEqual(M.pruneLogs(db), 1, '超过两周的应被删掉');
  assert.strictEqual(db.logs.length, 1);
  assert.strictEqual(db.logs[0].text, '十三天前');
  M.diag(db, 'info', 'boot', '今天');
  assert.strictEqual(db.logs.length, 2);
  const raw = fresh();
  raw.logs = [{ id: 'x', at: Date.now() - 30 * DAY, lv: 'info', src: 'boot', text: '一个月前', tag: 'b' }];
  assert.strictEqual(M.normalize(raw).logs.length, 0, '归一化时也会按两周裁一次');
});
t('运行日志：异常条数有预算，防止写盘失败时刷屏', () => {
  const db = fresh();
  M.resetDiag();
  for (let i = 0; i < 30; i++) M.diag(db, 'error', 'store', '写入失败 ' + i);
  assert.strictEqual(db.logs.filter((x) => x.lv === 'error').length, 12);
  M.resetDiag();
  M.diag(db, 'error', 'store', '新一轮启动');
  assert.strictEqual(db.logs.filter((x) => x.lv === 'error').length, 13, '新会话重新计数');
});
t('运行日志：旧格式（无 lv）在归一化时被丢弃', () => {
  const raw = fresh();
  raw.logs = [{ id: 'x', at: 1, kind: 'action', text: '老的操作流水' }];
  const db = M.normalize(raw);
  assert.strictEqual(db.logs.length, 0);
});
ta('回收站与运行日志会落盘并读回', async () => {
  mem._map.clear();
  const db = fresh();
  const t1 = M.addTodo(db, { title: '落盘测试' });
  M.removeTodo(db, t1.id);
  M.resetDiag();
  M.diag(db, 'info', 'boot', '启动完成', { ms: 42 });
  await S.flush();
  const back = M.normalize(await S.load());
  assert.strictEqual(back.trash.length, 1);
  assert.strictEqual(back.logs.length, 1);
  assert.strictEqual(back.logs[0].extra.ms, 42);
});

console.log('\n[8.5] 长按面板摘要');
t('摘要算出次数、时长、本周完成、7 天强度与连续天数', () => {
  const db = fresh();
  const now = base + 20 * 3600000;
  M.addEvent(db, { start: now - 2 * 3600000, end: now - 3600000 });
  M.addEvent(db, { start: now - 3 * 3600000, end: now - 2 * 3600000 });
  M.addEvent(db, { start: now - 2 * DAY + 3600000, end: now - 2 * DAY + 3600000 + 90 * 60000 });
  const a = M.addTodo(db, { title: 'A' });
  a.status = 'done'; a.doneAt = now - 3600000;
  const b = M.addTodo(db, { title: 'B' });
  b.status = 'done'; b.doneAt = now - 10 * DAY;
  const st = M.dashStats(db, now);
  assert.strictEqual(st.totalCount, 3);
  assert.strictEqual(st.totalMs, 2 * 3600000 + 90 * 60000);
  assert.strictEqual(st.days.length, 7, '热力图固定 7 天');
  assert.strictEqual(st.days[6].ms, 2 * 3600000, '今天两段共 2 小时');
  assert.strictEqual(st.days[4].ms, 90 * 60000, '前天 1.5 小时');
  assert.strictEqual(st.doneThisWeek, 1, '本周只算今天完成的那条');
  assert.strictEqual(st.streak, 1, '昨天没记录，连续数从今天断开');
  M.addEvent(db, { start: now - DAY + 2 * 3600000, end: now - DAY + 3 * 3600000 });
  assert.strictEqual(M.dashStats(db, now).streak, 3, '补上昨天就连成今天、昨天、前天 3 天');
});
t('摘要对空库返回零值', () => {
  const st = M.dashStats(fresh(), base + 20 * 3600000);
  assert.strictEqual(st.totalCount, 0);
  assert.strictEqual(st.totalMs, 0);
  assert.strictEqual(st.doneThisWeek, 0);
  assert.strictEqual(st.streak, 0);
  assert.strictEqual(st.maxMs, 0);
});

console.log('\n[9] 存储分片');
ta('事件按月分片写入并能读回', async () => {
  mem._map.clear();
  const db = fresh();
  M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000 });
  M.addEvent(db, { start: base + 40 * DAY, end: base + 40 * DAY + 3600000 });
  await S.flush();
  assert.ok(mem._map.has('tj.v1.ev.2026-12'), '应有 12 月分片');
  assert.ok(mem._map.has('tj.v1.ev.2027-01'), '应有 1 月分片');
  const back = M.normalize(await S.load());
  assert.strictEqual(back.events.length, 2);
  assert.strictEqual(back.categories.length, 16);
});
ta('导入导出往返一致', async () => {
  mem._map.clear();
  const db = fresh();
  M.addEvent(db, { start: base + 8 * 3600000, end: base + 9 * 3600000, note: 'x' });
  M.addTodo(db, { title: '待办' });
  await S.flush();
  const text = M.exportJSON(db);
  const back = M.importJSON(text);
  assert.strictEqual(back.events.length, 1);
  assert.strictEqual(back.todos.length, 1);
  assert.strictEqual(back.events[0].note, 'x');
});
ta('清空后读回空库', async () => {
  S.clear();
  const back = await S.load();
  assert.strictEqual(back.events.length, 0);
  assert.strictEqual(S.count(), 0);
});

// 等所有异步用例跑完再汇总
chain.then(() => {
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
});
