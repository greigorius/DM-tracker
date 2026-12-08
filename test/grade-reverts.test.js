// Reverted C grades: detection, grouping, entry text, and the Items page pending flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeReverts, groupReverts, revertText } from '../hub-core/grade-reverts.js';
import { programmeContext, pendingReverts, applyPlan, storedForecast } from '../hub-core/programme/item-forecast.js';

const d = (id, s4, s5, extra = {}) => ({ id, title: `EIT-${id}`, itemIds: ['i1'], s4: { status: s4, statusDate: '2026-11-19' }, s5: { status: s5 }, ...extra });

test('gradeReverts: only C → something else, per stage', () => {
  const prev = [d('1', 'C', null), d('2', 'C', null), d('3', 'B', 'C'), d('4', 'C', null)];
  const next = [d('1', 'B', null), d('2', 'C', null), d('3', 'C', 'A'), d('4', null, null)];
  const r = gradeReverts(prev, next);
  assert.deepEqual(r.map(x => [x.drawingId, x.stage, x.to]), [['1', 'S4', 'B'], ['3', 'S5', 'A'], ['4', 'S4', 'cleared']]);
  assert.equal(r[0].returnedOn, '2026-11-19');
  assert.deepEqual(gradeReverts([], next), [], 'new drawings are not reverts');
});

test('groupReverts + revertText: one entry per item stage; hours and reissue inputs reported', () => {
  const g = groupReverts([
    { drawingId: '1', no: 'EIT-1', itemIds: ['i1'], track: '', stage: 'S4', to: 'B', returnedOn: '2026-11-19' },
    { drawingId: '2', no: 'EIT-2', itemIds: ['i1'], track: '', stage: 'S4', to: 'B', returnedOn: '2026-11-18' },
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].returnedOn, '2026-11-18');
  const t = revertText(g[0], { today: '2026-12-04', hours: { total: 12.5, entries: 3, people: '2 people' }, reissueInputs: 'pinned 08/12/26' });
  assert.equal(t.title, 'S4 C reverted to B: reissue cancelled');
  assert.match(t.detail, /EIT-1, EIT-2/);
  assert.match(t.detail, /12\.5 h since 18\/11\/26 \(3 timesheet entries, 2 people\)/);
  assert.match(t.detail, /pinned 08\/12\/26/);
  assert.ok(t.wasted);
  const z = revertText({ ...g[0], track: 'Zone 2' }, { today: '2026-12-04' });
  assert.equal(z.title, '[Zone 2] S4 C reverted to B: reissue cancelled');
  assert.ok(!z.wasted);
});

test('pending until the programme is applied again; stored forecast comparison', () => {
  const act = (id, tag, title, createdAt) => ({ id, tag, title, itemIds: ['i1'], createdAt, at: createdAt.slice(0, 10) });
  const base = {
    tasks: [{ id: 'i1', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} }],
    drawings: [d('1', 'B', null, { type: 'Drawing', s4: { submitted: '2026-11-05', status: 'B', statusDate: '2026-11-19' }, c01: {}, prd: {} })],
    variations: [], rfis: [], projects: [{ id: 'p1', status: 'In progress' }],
    programme: ['S4', 'S5', 'A4.5', 'Production', 'Install'].map(s => ({ id: `r-${s}`, stage: s, current: true, itemIds: ['i1'], forecast: { sub: s === 'S5' ? '2027-02-01' : null } })),
  };
  let ctx = programmeContext({ ...base, activity: [act('a1', '#programme', 'Programme revised: …', '2026-12-01T10:00:00Z'), act('a2', '#graded', 'S4 C reverted to B: reissue cancelled', '2026-12-04T07:00:00Z')] });
  assert.deepEqual(pendingReverts(ctx, 'i1').map(r => [r.stage, r.to]), [['S4', 'B']]);
  assert.deepEqual(pendingReverts(ctx, 'i1', 'Zone 2'), [], 'other tracks unaffected');
  ctx = programmeContext({ ...base, activity: [act('a2', '#graded', 'S4 C reverted to B: reissue cancelled', '2026-12-04T07:00:00Z'), act('a3', '#programme', 'Programme checked: no dates moved', '2026-12-04T08:00:00Z')] });
  assert.deepEqual(pendingReverts(ctx, 'i1'), [], 'cleared by a later Apply');
  // since 'stored': S5 moved from what was last written
  const plan = applyPlan(ctx, base.tasks[0], { today: '2026-12-04', since: 'stored' });
  assert.ok(plan.moved.some(m => m.label === 'S5 Submission' && m.from === '2027-02-01'));
  assert.equal(storedForecast(ctx.byItem.get('i1').get('')).find(s => s.stage === 'S5').sub, '2027-02-01');
});

test('partial revert: reissue stays, hours not counted as lost', () => {
  const g = { itemId: 'i1', track: '', stage: 'S4', to: 'B', returnedOn: '2026-11-19', drawings: ['EIT-1', 'EIT-2'] };
  const t = revertText(g, { today: '2026-12-04', stillC: 2, hours: { total: 9.5, entries: 2 } });
  assert.equal(t.title, 'S4 C reverted to B: 2 drawings still C, reissue stays');
  assert.doesNotMatch(t.detail, /DT time/);
  assert.ok(!t.wasted);
});
