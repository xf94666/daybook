/* 规则边界测试：node test/rules.test.js
 * 只测「模型承诺过的规则」，不测实现细节；每条都能从文档或界面行为反推。
 */
'use strict';

const assert = require('assert');
const M = require('../model.js');

let pass = 0;
let fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

console.log('\n[1] 归一化：脏数据要收敛，不是原样放行');
t('未知形态回落到待办', () => {
  const db = M.normalizeDb({ plans: [{ id: 'a-000001', kind: 'weird', title: 'x' }] });
  assert.strictEqual(db.plans[0].kind, 'inbox');
});
t('今天形态的结束日强制等于开始日', () => {
  const db = M.normalizeDb({ plans: [{ id: 'a-000001', kind: 'day', title: 'x', startDay: '2026-12-06', endDay: '2026-12-09' }] });
  assert.strictEqual(db.plans[0].endDay, '2026-12-06');
});
t('截止形态清掉 todayAt 与日程', () => {
  const db = M.normalizeDb({ plans: [{ id: 'a-000001', kind: 'due', title: 'x', due: '2026-12-10T18:00', todayAt: '2026-12-06', startDay: '2026-12-01' }] });
  assert.strictEqual(db.plans[0].todayAt, null);
  assert.strictEqual(db.plans[0].startDay, null);
});
t('待办集不能带父级和日程', () => {
  const db = M.normalizeDb({
    plans: [
      { id: 'a-000001', kind: 'project', title: '集', parentId: 'a-000002', startDay: '2026-12-01' },
      { id: 'a-000002', kind: 'inbox', title: '父' },
    ],
  });
  assert.strictEqual(db.plans[0].parentId, null);
  assert.strictEqual(db.plans[0].startDay, null);
});
t('超过三层的第四层被抬到顶层', () => {
  const db = M.normalizeDb({
    plans: [
      { id: 'a-000001', kind: 'project', title: '一' },
      { id: 'a-000002', kind: 'inbox', title: '二', parentId: 'a-000001' },
      { id: 'a-000003', kind: 'inbox', title: '三', parentId: 'a-000002' },
      { id: 'a-000004', kind: 'inbox', title: '四', parentId: 'a-000003' },
    ],
  });
  const four = db.plans.find((p) => p.id === 'a-000004');
  assert.strictEqual(four.parentId, null);
  assert.strictEqual(M.depthOf(db, db.plans[2]), 2, '第三层保留');
});
t('多个计时指针只保留第一个', () => {
  const db = M.normalizeDb({
    plans: [
      { id: 'a-000001', kind: 'inbox', title: 'A', timer: { startedAt: '2026-12-06T09:00:00' } },
      { id: 'a-000002', kind: 'inbox', title: 'B', timer: { startedAt: '2026-12-06T09:05:00' } },
    ],
    settings: { activeTimerPlanId: 'a-000002' },
  });
  assert.strictEqual(db.plans[0].timer.startedAt, '2026-12-06T09:00:00');
  assert.strictEqual(db.plans[1].timer, null);
  assert.strictEqual(db.settings.activeTimerPlanId, 'a-000001');
});

console.log('\n[2] 迁移：旧数据可以少，但不能炸');
t('空对象迁出空库与合法元信息', () => {
  const db = M.migrateV1({});
  assert.deepStrictEqual(db.plans, []);
  assert.ok(/^[0-9a-f]{4}$/.test(db.meta.deviceCode));
  assert.ok(/^\d{6}$/.test(db.meta.pairCode));
});
t('skip 的旧条目进待办且不带日期', () => {
  const db = M.migrateV1({ items: [{ id: 1, day: '2026-12-01', content: '待排期', skip: true }] });
  assert.strictEqual(db.plans[0].kind, 'inbox');
  assert.strictEqual(db.plans[0].startDay, null);
});
t('空标题的旧条目被丢弃', () => {
  const db = M.migrateV1({ items: [{ id: 1, day: '2026-12-01', content: '   ' }] });
  assert.strictEqual(db.plans.length, 0);
});
t('空记录的旧回顾不建条目', () => {
  const db = M.migrateV1({ notes: { '2026-12-01': '   ', 'bad-key': 'x' } });
  assert.strictEqual(db.daily.length, 0);
});

console.log('\n[3] 日期工具：跨月、跨年、闰年');
t('addDays 跨年', () => {
  assert.strictEqual(M.addDays('2026-12-31', 1), '2027-01-01');
});
t('addDays 走进闰日', () => {
  assert.strictEqual(M.addDays('2028-02-28', 1), '2028-02-29');
  assert.strictEqual(M.addDays('2028-02-29', 1), '2028-03-01');
});
t('firstOfWeek 按周一/周日两种口径', () => {
  assert.strictEqual(M.firstOfWeek('2026-12-06', 1), '2026-11-30');
  assert.strictEqual(M.firstOfWeek('2026-12-06', 0), '2026-12-06');
});
t('rangeDays 的月按真实天数走', () => {
  const feb = M.rangeDays('month', '2028-02-15', 1);
  assert.strictEqual(feb.length, 29);
  assert.strictEqual(feb[0], '2028-02-01');
  assert.strictEqual(feb[28], '2028-02-29');
});
t('rangeDays 的年是 12 个月', () => {
  const y = M.rangeDays('year', '2026-12-06', 1);
  assert.strictEqual(y.length, 12);
  assert.strictEqual(y[0], '2026-01');
  assert.strictEqual(y[11], '2026-12');
});
t('diffDays 跨年方向正确', () => {
  assert.strictEqual(M.diffDays('2026-12-31', '2027-01-01'), -1);
  assert.strictEqual(M.diffDays('2027-01-01', '2026-12-31'), 1);
});

console.log('\n[4] 统计口径：只算活着的、只算有记录的');
t('今天没完成但昨天完成，连续天数仍算 1', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const mk = (day, done) => {
    const p = M.createPlan(db, { kind: 'day', title: day, startDay: day });
    if (done) M.setDone(db, p.id, true);
  };
  mk(M.addDays(today, -1), true);
  mk(M.addDays(today, -3), true);
  const s = M.streak(db, today);
  assert.strictEqual(s.cur, 1);
  assert.strictEqual(s.best, 1);
});
t('连续三天完成，cur 与 best 都是 3', () => {
  const db = M.newDb();
  const today = M.todayStr();
  for (let i = 0; i < 3; i++) {
    const p = M.createPlan(db, { kind: 'day', title: 'd' + i, startDay: M.addDays(today, -i) });
    M.setDone(db, p.id, true);
  }
  assert.strictEqual(M.streak(db, today).cur, 3);
  assert.strictEqual(M.streak(db, today).best, 3);
});
t('月度柱状按本地月份分桶', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'inbox', title: 'A' });
  db.timelogs.push(
    { id: 'x-000001', planId: a.id, startAt: '2026-11-30T23:00:00', endAt: '2026-11-30T23:10:00', durationMs: 10 * 60000, createdAt: '', deletedAt: null },
    { id: 'x-000002', planId: a.id, startAt: '2026-12-01T00:10:00', endAt: '2026-12-01T00:30:00', durationMs: 20 * 60000, createdAt: '', deletedAt: null },
  );
  const b = M.minutesByBucket(db, ['2026-11', '2026-12'], 'month');
  assert.strictEqual(b[0].ms, 10 * 60000);
  assert.strictEqual(b[1].ms, 20 * 60000);
});
t('热力固定 12 周 84 天，最后一天是本周周日', () => {
  const today = '2026-12-06';
  const h = M.heat(M.newDb(), today, 12);
  assert.strictEqual(h.length, 84);
  assert.strictEqual(h[83].day, '2026-12-06');
  assert.strictEqual(h[0].day, '2026-09-14');
});
t('删掉的计划不进完成率分母', () => {
  const db = M.newDb();
  const today = M.todayStr();
  const a = M.createPlan(db, { kind: 'day', title: 'A', startDay: today });
  M.createPlan(db, { kind: 'day', title: 'B', startDay: today });
  M.softDelete(db, a.id);
  assert.strictEqual(M.completion(db, [today]).total, 1);
});

console.log('\n[5] 变更规则：入口挡住比事后修便宜');
t('不能把自己设成自己的父级', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'inbox', title: 'A' });
  const q = M.updatePlan(db, p.id, { parentId: p.id });
  assert.strictEqual(q.parentId, null);
});
t('删计划会连带标记它的进度', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'inbox', title: 'A' });
  M.addProgress(db, p.id, '一半');
  assert.strictEqual(M.softDelete(db, p.id), 1);
  assert.ok(db.progress[0].deletedAt);
});
t('撤销父完成，叶子全部恢复', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'day', title: '父', startDay: M.todayStr() });
  const b = M.createPlan(db, { kind: 'inbox', title: '子一', parentId: a.id });
  const c = M.createPlan(db, { kind: 'inbox', title: '子二', parentId: a.id });
  M.setDone(db, a.id, true);
  M.setDone(db, a.id, false);
  assert.strictEqual(b.done, false);
  assert.strictEqual(c.done, false);
  assert.strictEqual(b.doneAt, null);
});
t('空白进度与空白随笔都不落库', () => {
  const db = M.newDb();
  const p = M.createPlan(db, { kind: 'inbox', title: 'A' });
  assert.strictEqual(M.addProgress(db, p.id, '   '), null);
  assert.strictEqual(M.addNote(db, '   '), null);
  assert.strictEqual(db.progress.length, 0);
  assert.strictEqual(db.notes.length, 0);
});
t('每日小结同一天只保留一条', () => {
  const db = M.newDb();
  const day = M.todayStr();
  M.setDaily(db, day, '第一版');
  M.setDaily(db, day, '第二版');
  assert.strictEqual(db.daily.length, 1);
  assert.strictEqual(M.getDaily(db, day), '第二版');
});
t('子任务再挂子任务会被校验拦住', () => {
  const db = M.newDb();
  const a = M.createPlan(db, { kind: 'project', title: '集' });
  const b = M.createPlan(db, { kind: 'inbox', title: '任务', parentId: a.id });
  const c = M.createPlan(db, { kind: 'inbox', title: '子任务', parentId: b.id });
  M.createPlan(db, { kind: 'inbox', title: '孙任务', parentId: c.id });
  assert.ok(M.validate(db, c).indexOf('子任务不能再拆') >= 0);
});

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
