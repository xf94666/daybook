/* 领域层测试：node test/model.test.js */
'use strict';

const assert = require('assert');
const M = require('../model.js');

let pass = 0;
let fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

console.log('\n[1] 迁移 v1 → v2');
const old = {
  items: [
    { id: 1, day: '2026-12-01', content: '写报告', note: '先列提纲', done: false, createdAt: '2026-12-01T08:00:00.000Z' },
    { id: 2, day: '2026-11-30', content: '没做完的', done: true, skip: false },
  ],
  countdowns: [{ id: 3, title: '交稿', due: '2026-12-10T18:00', done: false, remind: true }],
  recs: [{ id: 4, day: '2026-12-01', at: '2026-12-01T10:00:00.000Z', text: '记一笔' }],
  notes: { '2026-12-01': '今天还行', 'bad-key': '忽略' },
  trash: [{ content: '删掉的', day: '2026-11-29', deletedAt: '2026-12-01T00:00:00.000Z' }],
  settings: { skin: 'card', name: '我' },
  pairCode: '123456',
};
const v2 = M.migrateV1(old);
t('计划 2 条 + 截止 1 条 + 回收站 1 条 = 4', () => assert.strictEqual(v2.plans.length, 4));
t('记录 1 条', () => assert.strictEqual(v2.notes.length, 1));
t('每日回顾只收合法日期', () => assert.strictEqual(v2.daily.length, 1));
t('皮肤保留 card', () => assert.strictEqual(v2.settings.skin, 'card'));
t('配对码保留', () => assert.strictEqual(v2.meta.pairCode, '123456'));
t('id 是设备码-序号', () => v2.plans.forEach((p) => assert.ok(/^[0-9a-f]{4}-\d{6}$/.test(p.id), p.id)));
t('截止形态正确', () => assert.strictEqual(v2.plans.filter((p) => p.kind === 'due').length, 1));
t('回收站进 deletedAt', () => assert.strictEqual(v2.plans.filter((p) => p.deletedAt).length, 1));
t('迁移结果通过校验', () => v2.plans.forEach((p) => assert.deepStrictEqual(M.validate(v2, p), [], p.title)));

console.log('\n[2] 归一化与层级');
t('project 不能挂父级', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  const b = M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  const c = M.updatePlan(db, a.id, { parentId: b.id });
  assert.strictEqual(c.parentId, null);
});
t('三层是上限', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  const b = M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  const c = M.createPlan(db, { kind: 'inbox', title: '子任务', parentId: b.id });
  assert.strictEqual(M.depthOf(db, c), 2);
  assert.strictEqual(M.canAddChild(db, c), false);
  const d = M.updatePlan(db, b.id, { parentId: c.id });
  assert.strictEqual(d.parentId, null, '不能挂到自己的后代下');
});
t('父删除级联', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  const b = M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  M.createPlan(db, { kind: 'inbox', title: '子任务', parentId: b.id });
  assert.strictEqual(M.softDelete(db, a.id), 3);
  assert.strictEqual(M.plansOf(db).length, 0);
});
t('父被删，子跟着标删', () => {
  const db = M.normalizeDb({
    plans: [
      { id: 'a-000001', kind: 'inbox', title: '父', deletedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'a-000002', kind: 'inbox', title: '子', parentId: 'a-000001' },
      { id: 'a-000003', kind: 'inbox', title: '孤儿', parentId: 'missing' },
    ],
  });
  assert.strictEqual(db.plans[1].deletedAt, '2026-01-01T00:00:00.000Z');
  assert.strictEqual(db.plans[2].parentId, null);
});

console.log('\n[3] 完成与进度');
t('父完成时叶子全完成', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  const b = M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  const c = M.createPlan(db, { kind: 'inbox', title: '子任务', parentId: b.id });
  M.setDone(db, a.id, true);
  assert.strictEqual(c.done, true);
  assert.strictEqual(M.progressOf(db, a).rate, 1);
});
t('有子项的计划不能写进度', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  assert.strictEqual(M.addProgress(db, a.id, '不该写进去'), null);
});
t('叶子可以写进度', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'inbox', title: '任务' });
  assert.ok(M.addProgress(db, a.id, '完成一半'));
  assert.strictEqual(db.progress.length, 1);
});

console.log('\n[4] 计时');
t('只有叶子能计时', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  assert.strictEqual(M.startTimer(db, a.id), false);
});
t('全局同时只有一个计时', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'inbox', title: 'A' });
  const b = M.createPlan(db, { kind: 'inbox', title: 'B' });
  M.startTimer(db, a.id);
  M.startTimer(db, b.id);
  const running = db.plans.filter((p) => p.timer);
  assert.strictEqual(running.length, 1);
  assert.strictEqual(running[0].id, b.id);
  assert.strictEqual(a.timer, null, '旧的计时被顶掉');
  assert.strictEqual(db.timelogs.length, 0, '不足 1 秒不落日志');
});
t('停止计时写入 durationMs', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'inbox', title: 'A' });
  M.startTimer(db, a.id);
  a.timer.startedAt = new Date(Date.now() - 5000).toISOString();
  const rec = M.stopTimer(db, a.id);
  assert.ok(rec && rec.durationMs >= 4000, '时长应 >= 4000');
  assert.strictEqual(db.settings.activeTimerPlanId, null);
  assert.strictEqual(M.activeTimer(db), null);
});
t('不足 1 秒不计', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'inbox', title: 'A' });
  M.startTimer(db, a.id);
  assert.strictEqual(M.stopTimer(db, a.id), null);
  assert.strictEqual(db.timelogs.length, 0);
});

console.log('\n[5] 时间与时区');
t('本地 00:30 的 ISO 仍算当天', () => {
  const d = new Date(2026, 11, 6, 0, 30, 0);
  assert.strictEqual(M.dayOf(d.toISOString()), M.ymd(d));
});
t('hhmm 按本地时区显示', () => {
  const d = new Date(2026, 11, 6, 23, 5, 0);
  assert.strictEqual(M.hhmm(d.toISOString()), '23:05');
});
t('本地无时区字符串直接切', () => {
  assert.strictEqual(M.dayOf('2026-12-06T23:30'), '2026-12-06');
  assert.strictEqual(M.hhmm('2026-12-06T23:30'), '23:30');
});
t('今日口径', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const p = M.createPlan(db, { kind: 'day', title: '今天', startDay: today });
  assert.strictEqual(M.dayPlans(db, today).length, 1);
  assert.strictEqual(M.dailyStats(db, today).total, 1);
  void p;
});
t('长期计划跨天', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'long', title: '长期', startDay: '2026-12-01', endDay: '2026-12-31' });
  assert.strictEqual(M.longPlans(db).length, 1);
  assert.strictEqual(p.startDay, '2026-12-01');
});
t('倒计时按截止日排序', () => {
  const db = M.newDb();
  M.createPlan(db, { kind: 'due', title: '晚', due: '2026-12-20T10:00' });
  M.createPlan(db, { kind: 'due', title: '早', due: '2026-12-08T10:00' });
  assert.strictEqual(M.duePlans(db)[0].title, '早');
  assert.strictEqual(M.nearestDue(db, 1)[0].plan.title, '早');
});

console.log('\n[6] 统计');
t('按天聚合时长', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const a = M.createPlan(db, { kind: 'inbox', title: 'A' });
  db.timelogs.push({ id: 'x-000001', planId: a.id, startAt: today + 'T09:00:00', endAt: today + 'T09:30:00', durationMs: 30 * 60000, createdAt: today + 'T09:30:00', deletedAt: null });
  assert.strictEqual(M.minutesOn(db, today), 30 * 60000);
  assert.strictEqual(M.dailyStats(db, today).ms, 30 * 60000);
});
t('按分类汇总', () => {
  const db = M.newDb();
  const g = { id: 'g-000001', name: '工作', projectId: null, ord: 0, createdAt: '', updatedAt: '', deletedAt: null };
  db.groups.push(g);
  const a = M.createPlan(db, { kind: 'inbox', title: 'A', groupId: g.id });
  const today = M.todayStr();
  db.timelogs.push({ id: 'x-000001', planId: a.id, startAt: today + 'T09:00:00', endAt: today + 'T10:00:00', durationMs: 60 * 60000, createdAt: '', deletedAt: null });
  const cats = M.categoryTotals(db, [today]);
  assert.strictEqual(cats[0].name, '工作');
  assert.strictEqual(cats[0].ms, 60 * 60000);
});
t('完成率与活跃天数', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const a = M.createPlan(db, { kind: 'day', title: 'A', startDay: today });
  M.createPlan(db, { kind: 'day', title: 'B', startDay: today });
  M.setDone(db, a.id, true);
  const c = M.completion(db, [today]);
  assert.strictEqual(c.total, 2);
  assert.strictEqual(c.done, 1);
  assert.strictEqual(M.activeDays(db, [today]), 1);
  assert.strictEqual(M.streak(db, today).cur, 1);
});

console.log('\n[7] 校验');
t('空标题被拒', () => {
  const db = M.newDb();
  assert.strictEqual(M.createPlan(db, { kind: 'inbox', title: '   ' }), null);
});
t('validate 报未知形态', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'inbox', title: 'A' });
  p.kind = 'xxx';
  assert.ok(M.validate(db, p).indexOf('未知形态') >= 0);
});
t('计时指针失效会被清理', () => {
  const db = M.normalizeDb({ settings: { activeTimerPlanId: 'nope' }, plans: [] });
  assert.strictEqual(db.settings.activeTimerPlanId, null);
});

console.log('\n[8] v2.0.3：逾期归属与长期模型');
t('长期可以不设结束', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'long', title: '长期', startDay: '2026-12-01' });
  assert.strictEqual(p.endDay, null);
  assert.strictEqual(M.longPlans(db).length, 1);
  assert.deepStrictEqual(M.validate(db, p), []);
});
t('长期结束早于开始会被收回到开始日', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'long', title: '长期', startDay: '2026-12-10', endDay: '2026-12-01' });
  assert.strictEqual(p.endDay, '2026-12-10');
});
t('截止没有日期算不合法', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'due', title: '交稿' });
  assert.ok(M.validate(db, p).indexOf('截止需要日期') >= 0);
  const q = M.updatePlan(db, p.id, { due: '2026-12-20T18:00' });
  assert.deepStrictEqual(M.validate(db, q), []);
});
t('逾期同时收 day 和 due', () => {
  const db = M.newDb();
  const today = M.todayStr();
  M.createPlan(db, { kind: 'day', title: '过期的一天', startDay: M.addDays(today, -2) });
  M.createPlan(db, { kind: 'due', title: '过期的截止', due: M.addDays(today, -1) + 'T18:00' });
  M.createPlan(db, { kind: 'day', title: '今天的', startDay: today });
  M.createPlan(db, { kind: 'due', title: '未来的截止', due: M.addDays(today, 3) + 'T18:00' });
  const od = M.overduePlans(db, today);
  assert.strictEqual(od.length, 2);
  assert.strictEqual(od[0].plan.title, '过期的一天');
  assert.strictEqual(od[0].days, 2);
  assert.strictEqual(od[1].plan.title, '过期的截止');
  assert.strictEqual(od[1].days, 1);
});
t('最近截止不再塞过期项', () => {
  const db = M.newDb();
  const today = M.todayStr();
  M.createPlan(db, { kind: 'due', title: '已过期', due: M.addDays(today, -1) + 'T18:00' });
  M.createPlan(db, { kind: 'due', title: '还没到', due: M.addDays(today, 2) + 'T18:00' });
  const near = M.nearestDue(db, 3, today);
  assert.strictEqual(near.length, 1);
  assert.strictEqual(near[0].plan.title, '还没到');
});
t('完成的逾期不再算逾期', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const p = M.createPlan(db, { kind: 'day', title: '补完了', startDay: M.addDays(today, -2) });
  M.setDone(db, p.id, true);
  assert.strictEqual(M.overduePlans(db, today).length, 0);
});
t('planDay 给出各形态的主日期', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const a = M.createPlan(db, { kind: 'day', title: 'A', startDay: today });
  const b = M.createPlan(db, { kind: 'due', title: 'B', due: '2026-12-20T18:00' });
  const c = M.createPlan(db, { kind: 'inbox', title: 'C' });
  assert.strictEqual(M.planDay(a), today);
  assert.strictEqual(M.planDay(b), '2026-12-20');
  assert.strictEqual(M.planDay(c), '');
});

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
