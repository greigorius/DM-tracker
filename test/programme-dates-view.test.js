// Programme page views (dates-view.js) read the same Programme Dates forecast as the
// Items page: every submission, return and production date must match itemForecast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { programmeContext, itemForecast } from '../hub-core/programme/item-forecast.js';
import { datesItemViews, timelineForecasts, nextDate } from '../hub-core/programme/dates-view.js';

const dwg = (id, track, s4, s4st = 'B') => ({ id, itemIds: ['i1'], type: 'Drawing', title: id.toUpperCase(), track, s4: { submitted: s4, status: s4 ? s4st : null, statusDate: s4 ? '2026-11-02' : null }, s5: {}, c01: {}, prd: {} });
const row = (id, stage, track = '', extra = {}) => ({ id, stage, track, current: true, itemIds: ['i1'], ...extra });
const STAGES = ['S4', 'S5', 'A4.5', 'Production', 'Install'];
const snaps = (over = {}) => ({
  tasks: [{ id: 'i1', title: '001 Desk', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} }, { id: 'i2', title: '002 No rows', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} }],
  drawings: [dwg('d1', '', '2026-10-19'), dwg('d2', '', '2026-10-19'), dwg('d3', 'Late add', null)],
  variations: [], rfis: [], activity: [], projects: [{ id: 'p1', status: 'In progress' }],
  programme: STAGES.map(s => row(`m-${s}`, s, '', s === 'S5' ? { pinSub: '2026-12-21' } : {})).concat(STAGES.map(s => row(`l-${s}`, s, 'Late add'))),
  ...over,
});
const TODAY = '2026-12-08';

test('one view per track with rows; an item with no rows is idle', () => {
  const s = snaps();
  const ctx = programmeContext(s);
  const v = datesItemViews(ctx, s.tasks, TODAY);
  assert.deepEqual(v.map(x => [x.id, x.track, x.group === 'idle']), [['i1', '', false], ['i1::Late add', 'Late add', false], ['i2', '', true]]);
  assert.equal(v[1].name, '001 Desk · Late add');
  assert.equal(v[2].reason, 'No Programme Dates rows');
});

test('dates match the Items page forecast stage by stage', () => {
  const s = snaps();
  const ctx = programmeContext(s);
  for (const v of datesItemViews(ctx, s.tasks, TODAY).filter(x => x.fc)) {
    const fc = itemForecast(ctx, s.tasks[0], { today: TODAY, track: v.track });
    const by = Object.fromEntries(fc.map(x => [x.stage, x]));
    for (const [k, st] of [['s4', 'S4'], ['s5', 'S5'], ['c01', 'A4.5']]) {
      const sv = v.stages.find(x => x.key === k), f = by[st].reissue || by[st];
      assert.equal(sv.sub.date, f.sub, `${v.track} ${st} sub`);
      assert.equal(sv.appr.date, f.appr, `${v.track} ${st} appr`);
      assert.equal(sv.start.date, f.dtStart, `${v.track} ${st} start`);
    }
    assert.equal(v.prod.date, by.Production.sub);
    assert.deepEqual(v.next, nextDate(fc, TODAY));
  }
  const main = datesItemViews(ctx, s.tasks, TODAY)[0];
  assert.equal(main.stages[0].state, 'closed');
  assert.equal(main.stages[0].sub.kind, 'act');
  assert.equal(main.stages[1].sub.kind, 'manual', 'pinned S5');
  assert.equal(main.stages[1].sub.date, '2026-12-21');
});

test('a C return shows the reissue, keeps the first issue, and feeds the timeline report', () => {
  const s = snaps({ drawings: [dwg('d1', '', '2026-10-19', 'C'), dwg('d2', '', '2026-10-19', 'C')] });
  const ctx = programmeContext(s);
  const v = datesItemViews(ctx, s.tasks, TODAY)[0];
  const s4 = v.stages[0];
  assert.equal(s4.state, 'pending');
  assert.equal(s4.closedSub, '2026-10-19');
  assert.equal(s4.sub.date, itemForecast(ctx, s.tasks[0], { today: TODAY })[0].reissue.sub);
  assert.ok(v.flags.some(f => /S4 reissue/.test(f.text)));
  const tf = timelineForecasts([v]).get('i1');
  assert.equal(tf.s4.reissue, true);
  assert.equal(tf.s4.sub, s4.sub.date);
});

test('a pin that can\'t be met goes to Challenge', () => {
  const s = snaps({ programme: STAGES.map(st => row(`m-${st}`, st, '', st === 'A4.5' ? { pinSub: '2026-12-09' } : {})) });
  const ctx = programmeContext(s);
  const v = datesItemViews(ctx, [s.tasks[0]], TODAY)[0];
  assert.equal(v.group, 'challenge');
  assert.ok(v.stages[2].conflict > 0 || v.stages.some(x => x.past));
});

import { timelineRowsFromViews } from '../hub-core/programme/dates-view.js';

test('report rows carry exactly the view dates, one per track', () => {
  const s = snaps();
  const ctx = programmeContext(s);
  const views = datesItemViews(ctx, s.tasks, TODAY);
  const rows = timelineRowsFromViews(views, new Map(s.tasks.map(t => [t.id, t])), TODAY);
  assert.equal(rows.length, views.length);
  for (const [i, r] of rows.entries()) {
    const v = views[i];
    if (!v.fc) continue;
    for (const [k, vk] of [['s4', 's4'], ['s5', 's5'], ['con', 'c01']]) {
      const sv = v.stages.find(x => x.key === vk);
      assert.equal(r.stages[k].sub.date, sv.sub.date);
      assert.equal(r.stages[k].ret.date, sv.appr.date);
    }
  }
  assert.equal(rows[0].stages.s4.sub.kind, 'act');
  assert.equal(rows[1].title, '001 Desk · Late add');
});

import { cleanTrackName } from '../hub-core/programme/item-forecast.js';

test('a track with rows but no drawings is flagged for Fix, not forecast; "Main" means the main track', () => {
  const s = snaps({ programme: STAGES.map(st => row(`m-${st}`, st)).concat(STAGES.map(st => row(`x-${st}`, st, 'Main'))) });
  const ctx = programmeContext(s);
  const v = datesItemViews(ctx, [s.tasks[0]], TODAY).find(x => x.track === 'Main');
  assert.equal(v.group, 'fix');
  assert.equal(v.fc, null);
  assert.equal(cleanTrackName(' main '), '');
  assert.equal(cleanTrackName('Access'), 'Access');
});

import { nextSubmission, DESIGN_CLOSED } from '../hub-core/programme/dates-view.js';

test('next submission: earliest unissued submission across tracks', () => {
  const s = snaps();
  const ctx = programmeContext(s);
  const views = datesItemViews(ctx, [s.tasks[0]], TODAY);
  const n = nextSubmission(views, TODAY);
  const all = views.flatMap(v => v.stages.filter(x => !x.na && x.state !== 'closed').map(x => x.sub.date)).sort();
  assert.equal(n.date, all[0]);
  assert.equal(nextSubmission([], TODAY), null);
  assert.ok(DESIGN_CLOSED.test('In Production') && DESIGN_CLOSED.test('Design Complete') && !DESIGN_CLOSED.test('In Progress'));
});

import { itemPosition } from '../hub-core/programme/dates-view.js';

test('itemPosition: furthest issued stage, else the furthest drawing', () => {
  const st = (key, label, state, sub, appr, apprKind, grade) => ({ key, label, state, na: false, sub: { date: sub }, appr: { date: appr, kind: apprKind }, grade });
  assert.equal(itemPosition([{ stages: [st('s4', 'S4', 'closed', '2026-10-01', '2026-10-15', 'act', 'B'), st('s5', 'S5', 'closed', '2026-11-01', '2026-11-15', 'act', 'A'), st('c01', 'A4.5', 'closed', '2026-12-01', '2026-12-08', 'act')] }]), 'A4.5 signed off 8 Dec');
  assert.equal(itemPosition([{ stages: [st('s4', 'S4', 'closed', '2026-10-01', '2026-10-15', 'act', 'B'), st('s5', 'S5', 'closed', '2026-12-03', '2026-12-17', 'fc')] }]), 'S5 issued 3 Dec · awaiting return');
  assert.equal(itemPosition([{ stages: [], drawings: { dwgs: [{ counted: true, pos: { step: 2, label: 'S4 status', status: 'B', date: '2026-11-12' } }] } }]), 'S4 returned B 12 Nov');
  assert.equal(itemPosition([{ stages: [], drawings: { dwgs: [{ counted: true, pos: { step: 0, label: 'Not issued' } }] } }]), 'Not issued yet');
  assert.equal(itemPosition([]), null);
});

test('withdrawn drawings drop out of the forecast and drawing counts', () => {
  const s = snaps();
  const before = datesItemViews(programmeContext(s), [s.tasks[0]], TODAY)[0];
  s.drawings = s.drawings.map(d => (d.id === 'd2' ? { ...d, withdrawn: '2026-12-09', withdrawnReason: 'Superseded' } : d));
  const after = datesItemViews(programmeContext(s), [s.tasks[0]], TODAY)[0];
  assert.equal(before.drawings.dwgs.length - after.drawings.dwgs.length, 1);
  assert.ok(!after.drawings.dwgs.some(d => d.id === 'd2'));
});

test('latestRev: C series follows P, suffix letters count, junk ignored', async () => {
  const { latestRev } = await import('../hub-core/programme/dates-view.js');
  assert.equal(latestRev([{ rev: 'P02' }, { rev: 'P04' }, { rev: 'P03A' }]), 'P04');
  assert.equal(latestRev([{ rev: 'P04' }, { rev: 'P04A' }]), 'P04A');
  assert.equal(latestRev([{ rev: 'P09' }, { rev: 'C01' }]), 'C01');
  assert.equal(latestRev([{ rev: null }, { rev: 'n/a' }]), null);
});

test('nextWithRev puts the lane\'s latest revision after the stage', async () => {
  const { nextWithRev } = await import('../hub-core/programme/dates-view.js');
  const lanes = [
    { track: '', drawings: [{ rev: 'P02' }], forecast: [{ stage: 'S5', sub: '2027-01-05', appr: '2027-01-19' }] },
    { track: 'B', drawings: [{ rev: 'P04' }], forecast: [{ stage: 'A4.5', sub: '2027-02-01' }] },
  ];
  const n = nextWithRev(lanes, '2026-12-09');
  assert.equal(n.label, 'S5 (P02) Sub');
  assert.equal(n.date, '2027-01-05');
  assert.equal(n.lane, '');
});
