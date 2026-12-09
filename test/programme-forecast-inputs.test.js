// DM inputs on the forecast engine (Items page programme editor): DT Days, pinned
// submission / production, DT start and approval overrides, and the backward pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forecastItem } from '../hub-core/programme/forecast.js';
import { addWD, wdBetween, toISO } from '../hub-core/programme/schedule.js';

const TODAY = '2027-02-01';
const wd = (d, n) => toISO(addWD(d, n));
// S4 issued and returned B; S5, A4.5, Production still to come
const row = { sub1ActDate: '2027-01-04', s4Date: '2027-01-18', s4Status: ['B'], dateOfInstruction: '2026-12-01' };
const task = { status: 'In Progress', dt: {} };
const run = (stages = {}) => {
  const out = forecastItem({ row, task, stages: { S4: {}, S5: {}, 'A4.5': {}, Production: {}, Install: {}, ...stages }, project: {}, holds: [], today: TODAY });
  return Object.fromEntries(out.map(s => [s.stage, s]));
};

test('no inputs: forward chain, nothing pinned or flagged', () => {
  const r = run();
  assert.equal(r.S5.dtStart, wd('2027-01-18', 3));               // return + mobilisation
  assert.equal(r['A4.5'].dtStart, wd(r.S5.appr, 3));
  assert.equal(r.Production.sub, wd(r['A4.5'].appr, 21));
  for (const s of Object.values(r)) { assert.ok(!s.pinned); assert.ok(!s.conflict); assert.ok(!s.early); }
});

test('DT Days slider shortens the stage and pulls everything after it in', () => {
  // (S5's delivery is already floored at today, so test on A4.5: default 3 days → 1)
  const base = run(), short = run({ 'A4.5': { dtDays: 1 } });
  assert.equal(short['A4.5'].dtDays, 1);
  assert.equal(short['A4.5'].dtSource, 'entered');
  assert.equal(wdBetween(short['A4.5'].sub, base['A4.5'].sub), 2);
  assert.equal(wdBetween(short.Production.sub, base.Production.sub), 2);
});

test('pinned S5 submission holds; later stages follow it, S4-side unaffected (issued)', () => {
  const base = run();
  const pin = wd(base.S5.sub, 10);
  const r = run({ S5: { pinSub: pin } });
  assert.equal(r.S5.sub, pin);
  assert.ok(r.S5.pinned);
  assert.equal(r.S5.float, 10);
  assert.equal(r.S5.dtDel, wd(pin, -3));                          // delivery = pin − QA
  assert.equal(r.S5.dtStart, wd(r.S5.dtDel, -7));                 // late start = delivery − DT days
  assert.equal(r['A4.5'].dtStart, wd(r.S5.appr, 3));
  assert.equal(r.Production.sub, wd(r['A4.5'].appr, 21));
});

test('pinning production earlier drives A4.5 and S5 backwards and flags the conflict', () => {
  const base = run();
  const pin = wd(base.Production.sub, -15);
  const r = run({ Production: { pinSub: pin } });
  assert.equal(r.Production.sub, pin);
  assert.equal(r.Production.float, -15);
  assert.equal(r.Production.conflict, 15);
  assert.equal(r['A4.5'].appr, wd(pin, -21));                     // sign-off = production − pack
  assert.equal(r['A4.5'].sub, wd(r['A4.5'].appr, -2));
  assert.equal(r['A4.5'].drivenBy, 'Production');
  assert.equal(r['A4.5'].early.sub, base['A4.5'].sub);             // what it could do going forward
  assert.equal(r.S5.appr, wd(r['A4.5'].dtStart, -3));             // S5 back from A4.5's start
  assert.ok(r.S5.float < 0 && r.S5.conflict > 0);
  assert.ok(r.S5.startPast, 'S5 DT start now before today');
});

test('pinning production later gives float, no conflict', () => {
  const base = run();
  const r = run({ Production: { pinSub: wd(base.Production.sub, 5) } });
  assert.equal(r.Production.float, 5);
  assert.ok(!r.Production.conflict);
  assert.equal(r['A4.5'].float, 5);
});

test('a fixed DT start stops the backward pass', () => {
  const base = run();
  const start = base['A4.5'].dtStart;
  const r = run({ 'A4.5': { ovStart: start }, Production: { pinSub: wd(base.Production.sub, -5) } });
  assert.equal(r['A4.5'].dtStart, start);
  assert.ok(r['A4.5'].startOverride);
  assert.equal(r.S5.sub, base.S5.sub, 'S5 not moved: A4.5 start is fixed');
  assert.ok(!r.S5.early);
});

test('approval override sets the return date and the chain follows it', () => {
  const base = run();
  const ret = wd(base.S5.appr, 4);
  const r = run({ S5: { ovAppr: ret } });
  assert.equal(r.S5.appr, ret);
  assert.ok(r.S5.apprOverride);
  assert.equal(r['A4.5'].dtStart, wd(ret, 3));
});

test('install follows a pinned production date', () => {
  const base = run();
  const pin = wd(base.Production.sub, 5);
  const r = run({ Production: { pinSub: pin } });
  assert.equal(r.Install.sub, wd(pin, 30));
});

test('production drawing days (pack) slider moves production; with production pinned it moves A4.5 instead', () => {
  const base = run();
  const r = run({ Production: { dtDays: 15 } });
  assert.equal(r.Production.dtDays, 15);
  assert.equal(r.Production.sub, wd(r['A4.5'].appr, 15));
  const pin = base.Production.sub;
  const p = run({ Production: { pinSub: pin, dtDays: 25 } });
  assert.equal(p.Production.sub, pin);
  assert.equal(p['A4.5'].appr, wd(pin, -25));
});

import { isWorkday as wdDate } from '../hub-core/programme/schedule.js';
import { isWorkday as wdIso, addWD as addIso } from '../hub-core/workdays.js';

test('Christmas shutdown 23 Dec – 4 Jan is not worked; weekends and bank holidays still skipped', () => {
  for (const d of ['2026-12-23', '2026-12-24', '2026-12-29', '2026-12-31', '2027-01-04']) {
    assert.equal(wdDate(new Date(`${d}T12:00:00`)), false, d);
    assert.equal(wdIso(d), false, d);
  }
  assert.equal(wdIso('2026-12-22'), true);
  assert.equal(wdIso('2027-01-05'), true);
  assert.equal(wd('2026-12-22', 1), '2027-01-05', 'engine: next working day after 22 Dec is 5 Jan');
  assert.equal(addIso('2026-12-22', 1), '2027-01-05', 'Hub counter agrees');
  assert.equal(wd('2027-03-25', 1), '2027-03-30', 'Good Friday + Easter Monday skipped');
});

// S4 back C on 18 Jan: the reissue is the open cycle and takes the stage's inputs
const rowC = { ...row, s4Status: ['C'] };
const runC = (stages = {}, today = '2027-01-19') => Object.fromEntries(forecastItem({ row: rowC, task, stages: { S4: {}, S5: {}, 'A4.5': {}, Production: {}, Install: {}, ...stages }, project: {}, holds: [], today }).map(s => [s.stage, s]));

test('reissue: default revision days from the C return; S5 follows the reissue', () => {
  const r = runC();
  assert.equal(r.S4.reissue.dtStart, '2027-01-18');
  assert.equal(r.S4.reissue.dtDays, 7);
  assert.equal(r.S4.reissue.sub, wd(wd('2027-01-18', 7), 3));
  assert.equal(r.S5.dtStart, wd(r.S4.reissue.appr, 3));
});

test('reissue: Reissue DT Days, DT start, pin and return override drive it', () => {
  const base = runC();
  const short = runC({ S4: { reDtDays: 4 } });
  assert.equal(short.S4.reissue.dtDays, 4);
  assert.equal(wdBetween(short.S4.reissue.sub, base.S4.reissue.sub), 3);
  const start = runC({ S4: { ovStart: '2027-01-25' } });
  assert.equal(start.S4.reissue.dtStart, '2027-01-25');
  assert.ok(start.S4.reissue.startOverride);
  const pin = wd(base.S4.reissue.sub, 5);
  const pinned = runC({ S4: { pinSub: pin } });
  assert.equal(pinned.S4.reissue.sub, pin);
  assert.ok(pinned.S4.reissue.pinned && pinned.S4.pinned);
  assert.equal(pinned.S4.reissue.float, 5);
  assert.equal(pinned.S5.dtStart, wd(pinned.S4.reissue.appr, 3));
  const ret = runC({ S4: { ovAppr: '2027-02-26' } });
  assert.equal(ret.S4.reissue.appr, '2027-02-26');
  assert.equal(ret.S4.appr, '2027-01-18', 'the recorded C return is untouched');
});

test('reissue: a production pin works back into the reissue', () => {
  const base = runC();
  const r = runC({ Production: { pinSub: wd(base.Production.sub, -10) } });
  assert.ok(r.S4.reissue.early, 'reissue moved by the backward pass');
  assert.equal(r.S4.reissue.appr, wd(r.S5.dtStart, -3));
  assert.ok(r.S4.reissue.float < 0 && r.S4.conflict > 0);
});

test('Reissue Stage reissues that stage after a B return, from today; not once a later stage has gone', () => {
  const r2 = { sub1ActDate: '2026-01-26', s4Date: '2026-02-17', s4Status: ['B'], sub2ActDate: '2026-03-03', s5Date: '2026-03-24', s5Status: ['B'], dateOfInstruction: '2025-12-01' };
  const go = row => Object.fromEntries(forecastItem({ row, task, stages: { S4: {}, S5: {}, 'A4.5': {}, Production: {}, Install: {} }, project: {}, holds: [], today: TODAY }).map(s => [s.stage, s]));
  assert.ok(!go({ ...r2, reissueReason: 'Design Change' }).S5.reissue, 'a Reissue Reason alone does nothing');
  const r = go({ ...r2, reissueStage: 'S5', reissueReason: 'Design Change' });
  assert.ok(!r.S4.reissue);
  assert.ok(r.S5.reissue);
  assert.equal(r.S5.reissueReason, 'Design Change');
  assert.equal(r.S5.reissue.dtStart, TODAY, 'starts today, not at the March return');
  assert.ok(r['A4.5'].dtStart > r.S5.reissue.appr, 'A4.5 follows the reissue return');
  assert.ok(!go({ ...r2, reissueStage: 'S5', subCActDate: '2026-11-01' }).S5.reissue, 'A4.5 already issued');
});

import { planReissueClears } from '../hub-core/programme/reissue-sync.js';

test('Reissue Stage is cleared once the stage has gone out again', () => {
  const dw = (s5) => ({ id: 'd', itemIds: ['i'], type: 'Drawing', s4: { submitted: '2026-01-26', status: 'B', statusDate: '2026-02-17' }, s5, c01: {}, prd: {} });
  const t = { id: 'i', title: 'Item', reissueStage: 'S5', sched: {} };
  assert.deepEqual(planReissueClears({ tasks: [t], drawings: [dw({ submitted: '2026-03-03', status: 'B', statusDate: '2026-03-24' })] }), [], 'back B, not reissued yet');
  assert.equal(planReissueClears({ tasks: [t], drawings: [dw({ submitted: '2026-12-15', status: 'B', statusDate: '2026-03-24' })] })[0].why, 'reissued');
});
