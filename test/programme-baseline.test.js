// Issue Baseline: the forecast shown becomes the baseline; issued stages keep theirs; repeat is a no-op.
import test from 'node:test';
import assert from 'node:assert/strict';
import { programmeContext, itemForecast } from '../hub-core/programme/item-forecast.js';
import { baselinePlan, BASELINE_SOURCE } from '../hub-core/programme/baseline.js';

const today = '2026-12-11';
const dwg = (id, track = '') => ({ id, itemIds: ['i1'], type: 'Drawing', track, stage: 'S5 - For Review and Acceptance', rev: 'P02',
  s4: { submitted: '2026-10-07', status: 'B', statusDate: '2026-11-02' }, s5: {}, c01: {}, prd: {} });
const row = (id, stage, track = '', extra = {}) => ({ id, stage, track, current: true, itemIds: ['i1'], baseline: { sub: '2026-06-01', source: 'Client programme', ref: 'Client prog rev C' }, ...extra });
const snapsWith = programme => ({
  tasks: [{ id: 'i1', title: 'Suffix 051', projectId: 'p1', status: 'In Progress', sched: { dtStart1PlanInput: '2026-09-01' }, dt: {} }],
  drawings: [dwg('d1'), dwg('d2', 'Zone 2')], variations: [], rfis: [], projects: [{ id: 'p1', status: 'In progress' }], programme,
});
const stages = ['S4', 'S5', 'A4.5', 'Production', 'Install'];
const programme = [...stages.map(s => row(`m-${s}`, s)), ...stages.map(s => row(`z-${s}`, s, 'Zone 2'))];

test('stages still to issue take the forecast as baseline; the issued S4 keeps its baseline', () => {
  const snaps = snapsWith(programme);
  const ctx = programmeContext(snaps);
  const plan = baselinePlan(ctx, snaps.tasks, { today, ref: 'Agreed 11/12/26' });
  const fc = itemForecast(ctx, snaps.tasks[0], { today, track: '' });
  const main = plan.writes.filter(w => w.track === '');
  assert.deepEqual(main.map(w => w.stage), ['S5', 'A4.5', 'Production', 'Install'], 'S4 is issued, so it keeps its baseline');
  for (const w of main) {
    const s = fc.find(x => x.stage === w.stage);
    assert.equal(w.to, (s.reissue || s).sub);
    assert.equal(w.props['Baseline Submission'].date.start, w.to);
    assert.equal(w.props['Baseline Source'].select.name, BASELINE_SOURCE);
    assert.equal(w.props['Baseline Issued'].date.start, today);
  }
  assert.equal(plan.tracks, 2);
  // Measured against itself: no variance on the stages re-baselined
  for (const w of plan.writes) if (w.props['Variance (days)']) assert.equal(w.props['Variance (days)'].number, 0, `${w.track}/${w.stage}`);
});

test('issuing again with the same ref changes nothing', () => {
  const snaps = snapsWith(programme);
  const plan = baselinePlan(programmeContext(snaps), snaps.tasks, { today, ref: 'Agreed 11/12/26' });
  const done = new Map(plan.writes.map(w => [w.rowId, w]));
  const after = snapsWith(programme.map(r => {
    const w = done.get(r.id);
    return w ? { ...r, baseline: { ...r.baseline, sub: w.props['Baseline Submission'].date.start, appr: w.props['Baseline Approval'].date?.start || null, ref: 'Agreed 11/12/26', source: BASELINE_SOURCE } } : r;
  }));
  assert.equal(baselinePlan(programmeContext(after), after.tasks, { today, ref: 'Agreed 11/12/26' }).writes.length, 0);
});

test('blank ref gets "Agreed dd/mm/yy"', () => {
  const snaps = snapsWith(programme);
  assert.equal(baselinePlan(programmeContext(snaps), snaps.tasks, { today, ref: '  ' }).ref, 'Agreed 11/12/26');
});
