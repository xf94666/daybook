/* 规则边界 + 旧版迁移测试：node test/rules.test.js
 * 只测模型承诺过的规则、2.0.x → 当前库的自动导入，不测实现细节。
 */
'use strict';

const assert = require('assert');
const path = require('path');
const M = require(path.join(__dirname, '..', 'model.js'));
const S = require(path.join(__dirname, '..', 'store.js'));
const L = require(path.join(__dirname, '..', 'legacy.js'));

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
async function ta(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
function fresh() { return M.normalize(M.createDb()); }
const D = '2026-12-07';
const T = M.parseDay(D);

async function main() {
console.log('\n[1] 归一化与规则边界');
t('空库补默认分类、五页签和默认设置', () => {
  const db = M.normalize({ v: 1, events: [] });
  assert.strictEqual(db.categories.length, 16);
  assert.deepStrictEqual(db.settings.tabbar, ['today', 'timeline', 'todo', 'stats', 'profile']);
  assert.strictEqual(db.settings.longPressMs, 420);
  assert.strictEqual(db.settings.todoSort, 'manual');
});
t('底栏去重、补齐且今天永远存在', () => {
  const db = M.normalize({ settings: { tabbar: ['todo', 'todo', 'stats'] } });
  assert.deepStrictEqual(db.settings.tabbar, ['today', 'todo', 'stats', 'timeline', 'profile']);
});
t('非法 dueTime 被清空，合法值保留', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: 'x', dueTime: '99:99' });
  const b = M.addTodo(db, { title: 'y', dueTime: '18:30' });
  M.normalize(db);
  assert.strictEqual(a.dueTime, null);
  assert.strictEqual(b.dueTime, '18:30');
});
t('父子待办只允许一层，孙子会被拒绝', () => {
  const db = fresh();
  const p = M.addTodo(db, { title: '父' });
  const c = M.addTodo(db, { title: '子', parentId: p.id });
  const g = M.addTodo(db, { title: '孙', parentId: c.id });
  assert.strictEqual(g, null);
  assert.strictEqual(c.parentId, p.id);
});
t('父级不能直接完成，子项完成后父级自动完成', () => {
  const db = fresh();
  const p = M.addTodo(db, { title: '父' });
  const c = M.addTodo(db, { title: '子', parentId: p.id });
  M.toggleTodo(db, p.id);
  assert.strictEqual(p.status, 'open');
  M.toggleTodo(db, c.id);
  assert.strictEqual(c.status, 'done');
  assert.strictEqual(p.status, 'done');
});
t('手动排序上移会交换同级 ord', () => {
  const db = fresh();
  const g = M.addTodoGroup(db, '甲组');
  const a = M.addTodo(db, { title: 'a', groupId: g.id });
  const b = M.addTodo(db, { title: 'b', groupId: g.id });
  assert.strictEqual(M.moveTodo(db, b.id, -1, 'todo'), true);
  assert.deepStrictEqual(M.sortTodos(M.todosOfGroup(db, g.id), 'manual').map((x) => x.title), ['b', 'a']);
  assert.ok(a.ord > b.ord);
});
t('归档项不进入普通分组列表', () => {
  const db = fresh();
  const a = M.addTodo(db, { title: 'a' });
  M.updateTodo(db, a.id, { archived: true });
  assert.strictEqual(M.todosOfGroup(db, 'none').length, 0);
});
t('事件有结束时间才算完成，区间空档合并', () => {
  const db = fresh();
  const a = M.addEvent(db, { start: T + 8 * 3600000, end: T + 9 * 3600000 });
  const b = M.addEvent(db, { start: T + 11 * 3600000 });
  assert.strictEqual(a.status, 'done');
  assert.strictEqual(b.status, 'todo');
  const gaps = M.gapsOfRange(db, T, T + 12 * 3600000, T + 12 * 3600000);
  assert.strictEqual(gaps.length, 2, '0-8、9-12；未开始事件不占空档');
  assert.strictEqual(gaps[0].ms, 8 * 3600000);
  assert.strictEqual(gaps[1].ms, 3 * 3600000);
});

console.log('\n[2] 2.0.x 旧库迁移');
function seedOld() {
  S.clear();
  mem._map.clear();
  const oldPlans = [
    { id: 'p1', kind: 'project', title: '项目', ord: 0, createdAt: '2026-12-01T00:00:00Z' },
    { id: 'g1', kind: 'inbox', title: '项目里的任务', parentId: 'p1', ord: 0, createdAt: '2026-12-01T01:00:00Z' },
    { id: 'd1', kind: 'day', title: '今天任务', startDay: D, done: true, doneAt: '2026-12-07T10:00:00Z', ord: 1, createdAt: '2026-12-07T00:00:00Z' },
    { id: 'c1', kind: 'inbox', title: '今天的子任务', parentId: 'd1', ord: 0, createdAt: '2026-12-07T00:10:00Z' },
    { id: 'u1', kind: 'due', title: '截止任务', due: '2026-12-10T18:30', note: '带备注', ord: 2, createdAt: '2026-12-02T00:00:00Z' },
    { id: 'l1', kind: 'long', title: '长期任务', startDay: '2026-12-01', endDay: '2026-12-31', ord: 3, createdAt: '2026-12-03T00:00:00Z' },
    { id: 'i1', kind: 'inbox', title: '普通待办', ord: 4, createdAt: '2026-12-04T00:00:00Z' },
    { id: 'g2', kind: 'inbox', title: '分组里的任务', groupId: 'grp1', ord: 5, createdAt: '2026-12-05T00:00:00Z' },
    { id: 'x1', kind: 'inbox', title: '已删除', deletedAt: '2026-12-06T00:00:00Z', ord: 6 },
  ];
  mem.setItem('planbook.v2.meta', JSON.stringify({ deviceCode: 'abcd', seq: 9 }));
  mem.setItem('planbook.v2.settings', JSON.stringify({ skin: 'flat', capacity: 0 }));
  mem.setItem('planbook.v2.plans', JSON.stringify(oldPlans));
  mem.setItem('planbook.v2.groups', JSON.stringify([{ id: 'grp1', name: '分组A', projectId: 'p1', ord: 0 }]));
  mem.setItem('planbook.v2.progress', JSON.stringify([{ id: 'pr1', planId: 'd1', content: '做了一半', createdAt: '2026-12-07T12:00:00Z' }]));
  mem.setItem('planbook.v2.notes', JSON.stringify([{ id: 'n1', at: '2026-12-07T21:00:00Z', text: '随笔', detail: '细节' }]));
  mem.setItem('planbook.v2.daily', JSON.stringify([{ day: D, text: '今天不错' }]));
  mem.setItem('planbook.v2.log.2026-12', JSON.stringify([
    { id: 'tl1', planId: 'd1', startAt: '2026-12-07T09:00:00Z', endAt: '2026-12-07T10:00:00Z', durationMs: 3600000, feeling: '专注' },
  ]));
  mem.setItem('planbook.v2.log.2026-11', JSON.stringify([
    { id: 'tl2', planId: 'p1', startAt: '2026-11-30T23:00:00Z', endAt: '2026-12-01T00:00:00Z', durationMs: 3600000 },
  ]));
}

t('旧库存在时 hasData 为真，空库为假', () => {
  mem._map.clear();
  assert.strictEqual(L.hasData(mem), false);
  seedOld();
  assert.strictEqual(L.hasData(mem), true);
});
t('project 变分组，直属子项归组，旧分组保留', () => {
  seedOld();
  const db = L.migrate(L.read(mem), T);
  assert.strictEqual(db.todoGroups.length, 2);
  const pg = db.todoGroups.find((g) => g.name === '项目');
  const gg = db.todoGroups.find((g) => g.name === '分组A');
  assert.ok(pg && gg);
  assert.strictEqual(db.todos.find((x) => x.legacyId === 'g1').groupId, pg.id);
  assert.strictEqual(db.todos.find((x) => x.legacyId === 'g2').groupId, gg.id);
});
t('day / due / long / inbox 四种日期落到正确字段', () => {
  seedOld();
  const db = L.migrate(L.read(mem), T);
  const day = db.todos.find((x) => x.legacyId === 'd1');
  const due = db.todos.find((x) => x.legacyId === 'u1');
  const long = db.todos.find((x) => x.legacyId === 'l1');
  const inbox = db.todos.find((x) => x.legacyId === 'i1');
  assert.strictEqual(day.planDay, D);
  assert.strictEqual(due.planDay, null);
  assert.strictEqual(due.due, '2026-12-10');
  assert.strictEqual(due.dueTime, '18:30');
  assert.ok(long.desc.indexOf('长期：2026-12-01 ~ 2026-12-31') >= 0);
  assert.strictEqual(inbox.planDay, null);
  assert.strictEqual(inbox.due, null);
});
t('旧父子保留一层，父级按子项重算状态', () => {
  seedOld();
  const db = L.migrate(L.read(mem), T);
  const parent = db.todos.find((x) => x.legacyId === 'd1');
  const child = db.todos.find((x) => x.legacyId === 'c1');
  assert.strictEqual(child.parentId, parent.id);
  assert.strictEqual(parent.status, 'open', '子项未完成，父级不能是完成');
});
t('已删除项归档，不进入普通列表', () => {
  seedOld();
  const db = M.normalize(L.migrate(L.read(mem), T));
  const gone = db.todos.find((x) => x.legacyId === 'x1');
  assert.strictEqual(gone.archived, true);
  assert.strictEqual(M.todosOfGroup(db, 'none').some((x) => x.legacyId === 'x1'), false);
});
t('timelogs 变已完成事件，daily/notes/progress 变日志', () => {
  seedOld();
  const db = L.migrate(L.read(mem), T);
  assert.strictEqual(db.events.length, 2);
  const ev = db.events.find((x) => x.legacyId === 'tl1');
  assert.strictEqual(ev.status, 'done');
  assert.strictEqual(ev.note, '今天任务 · 专注');
  assert.strictEqual(db.journals.length, 3);
  assert.ok(db.journals.some((j) => j.body === '今天不错'));
  assert.ok(db.journals.some((j) => j.body.indexOf('随笔') >= 0));
  assert.ok(db.journals.some((j) => j.body === '做了一半'));
});

console.log('\n[3] 自动加载与落盘');
await ta('没有新库时 load 自动迁移，旧键保留', async () => {
  seedOld();
  const raw = await S.load();
  assert.ok(raw.meta.legacyMigratedAt > 0);
  assert.strictEqual(raw.todos.length, 8);
  assert.strictEqual(raw.events.length, 2);
  assert.ok(mem.getItem('planbook.v2.plans'), '旧键不能被吞掉');
});
await ta('迁移后 saveAll 写入新库，第二次 load 不再迁移', async () => {
  seedOld();
  const raw = await S.load();
  const db = M.normalize(raw);
  await S.saveAll(db);
  const again = await S.load();
  assert.strictEqual(again.meta.seeded, true);
  assert.strictEqual(again.meta.legacyMigratedAt > 0, true);
  assert.strictEqual(again.todos.length, 8);
  assert.strictEqual(again.events.length, 2);
  assert.ok(mem.getItem('tj.v1.meta'));
  assert.ok(mem.getItem('tj.v1.ev.2026-12'));
});
await ta('新库已存在时不再碰旧库', async () => {
  mem._map.clear();
  mem.setItem('tj.v1.meta', JSON.stringify({ seeded: true }));
  mem.setItem('planbook.v2.meta', JSON.stringify({ deviceCode: 'abcd' }));
  const raw = await S.load();
  assert.strictEqual(raw.meta.legacyMigratedAt, undefined);
  assert.strictEqual(raw.todos.length, 0);
});
await ta('清空会同时删掉新旧键，旧数据不会复活', async () => {
  seedOld();
  mem.setItem('tj.v1.meta', JSON.stringify({ seeded: true }));
  S.clear();
  assert.strictEqual(L.hasData(mem), false);
  assert.strictEqual(mem.getItem('tj.v1.meta'), null);
});
await ta('2.0.x 导出的 JSON 备份可直接导入', async () => {
  seedOld();
  const old = L.read(mem);
  const db = M.importJSON(JSON.stringify(old));
  assert.strictEqual(db.todos.length, 8);
  assert.strictEqual(db.events.length, 2);
  assert.strictEqual(db.meta.legacyMigratedAt > 0, true);
});

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e && e.stack || e);
  process.exit(1);
});
