// Items page programme editor helpers: draft merge, moved dates, Notion input props, activity text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withDraft, movedDates, inputProps, movedText } from '../hub-core/programme/item-forecast.js';

test('withDraft: absent keys unchanged, null clears, unknown keys ignored', () => {
  const rows = { S5: { id: 'r5', dtDays: 7, pinSub: '2027-01-10' }, Production: { id: 'rp' } };
  const out = withDraft(rows, { S5: { dtDays: 4, pinSub: null, junk: 1 }, Production: { pinSub: '2027-02-01' } });
  assert.deepEqual(out.S5, { id: 'r5', dtDays: 4, pinSub: null });
  assert.equal(out.Production.pinSub, '2027-02-01');
  assert.equal(rows.S5.dtDays, 7, 'rows not mutated');
});

test('movedDates: per-field changes, actuals skipped, production by submission', () => {
  const before = [
    { stage: 'S4', sub: '2027-01-04', subActual: true, appr: '2027-01-18', apprActual: true },
    { stage: 'S5', dtStart: '2027-01-21', dtDel: '2027-02-01', sub: '2027-02-04', appr: '2027-02-18' },
    { stage: 'A4.5', dtStart: '2027-02-23', dtDel: '2027-02-26', sub: '2027-03-03', appr: '2027-03-05' },
    { stage: 'Production', sub: '2027-04-05' },
  ];
  const after = structuredClone(before);
  after[2].sub = '2027-03-10'; after[2].appr = '2027-03-12';
  after[3].sub = '2027-04-12';
  const m = movedDates(before, after);
  assert.deepEqual(m.map(x => x.label), ['A4.5 Submission', 'A4.5 Sign-off', 'Production']);
  const t = movedText(m);
  assert.equal(t.title, 'Programme revised: A4.5 03/03/27 → 10/03/27; Production 05/04/27 → 12/04/27');
  assert.match(t.detail, /A4.5 Sign-off: 05\/03\/27 → 12\/03\/27/);
});

test('inputProps: DT Days number, dates, clears', () => {
  assert.deepEqual(inputProps({ dtDays: '5', pinSub: '2027-01-10', ovStart: null }), {
    'DT Days': { number: 5 }, 'Pinned Submission': { date: { start: '2027-01-10' } }, 'Override DT Start': { date: null },
  });
  assert.deepEqual(inputProps({ dtDays: null }), { 'DT Days': { number: null } });
});

import { suggestTracks, itemTracks, programmeContext, itemForecast } from '../hub-core/programme/item-forecast.js';

test('suggestTracks: biggest group stays main, others named by position, uncounted unchanged', () => {
  const pos = [
    { id: 'a', counted: true, pos: { step: 4, label: 'S5 status' }, track: '' },
    { id: 'b', counted: true, pos: { step: 4, label: 'S5 status' }, track: '' },
    { id: 'c', counted: true, pos: { step: 1, label: 'S4 issued' }, track: '' },
    { id: 'd', counted: false, pos: { step: 0, label: 'Not issued' }, track: 'Zone 9' },
  ];
  const m = suggestTracks(pos);
  assert.equal(m.get('a'), ''); assert.equal(m.get('b'), '');
  assert.equal(m.get('c'), 'S4 issued');
  assert.equal(m.get('d'), 'Zone 9');
});

test('suggestTracks: drawings not issued yet stay where they are (main unless set by hand)', () => {
  const pos = [
    { id: 'a', counted: true, pos: { step: 4, label: 'S5 status' }, track: '' },
    { id: 'b', counted: true, pos: { step: 1, label: 'S4 issued' }, track: '' },
    { id: 'n1', counted: true, pos: { step: 0, label: 'Not issued' }, track: '' },
    { id: 'n2', counted: true, pos: { step: 0, label: 'Not issued' }, track: '' },
    { id: 'n3', counted: true, pos: { step: 0, label: 'Not issued' }, track: 'Late add' },
  ];
  const m = suggestTracks(pos);
  assert.equal(m.get('n1'), ''); assert.equal(m.get('n2'), '');
  assert.equal(m.get('n3'), 'Late add', 'a hand-set track is kept');
  assert.equal(m.get('a'), ''); assert.equal(m.get('b'), 'S4 issued');
});

test('tracks: each track forecasts from its own drawings and rows; main excludes tracked drawings', () => {
  const dwg = (id, track, s4) => ({ id, itemIds: ['i1'], type: 'Drawing', track, s4: { submitted: s4, status: s4 ? 'B' : null, statusDate: s4 ? '2026-11-02' : null }, s5: {}, c01: {}, prd: {} });
  const row = (id, stage, track = '') => ({ id, stage, track, current: true, itemIds: ['i1'] });
  const snaps = {
    tasks: [{ id: 'i1', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} }],
    drawings: [dwg('d1', '', '2026-10-19'), dwg('d2', '', '2026-10-19'), dwg('d3', 'Late add', null)],
    variations: [], rfis: [], projects: [{ id: 'p1', status: 'In progress' }],
    programme: ['S4', 'S5', 'A4.5', 'Production', 'Install'].map(s => row(`m-${s}`, s)).concat(['S4', 'S5', 'A4.5', 'Production', 'Install'].map(s => row(`l-${s}`, s, 'Late add'))),
  };
  const ctx = programmeContext(snaps);
  assert.deepEqual(itemTracks(ctx, 'i1').map(t => [t.track, t.drawings.length, t.hasRows]), [['', 2, true], ['Late add', 1, true]]);
  const main = itemForecast(ctx, snaps.tasks[0], { today: '2026-12-03' });
  const late = itemForecast(ctx, snaps.tasks[0], { today: '2026-12-03', track: 'Late add' });
  assert.ok(main.find(s => s.stage === 'S4').subActual, 'main S4 is issued (its 2 drawings went)');
  assert.ok(!late.find(s => s.stage === 'S4').subActual, 'late-add S4 still to issue');
  assert.equal(main.find(s => s.stage === 'S4').rowId, 'm-S4');
  assert.equal(late.find(s => s.stage === 'S4').rowId, 'l-S4');
});
