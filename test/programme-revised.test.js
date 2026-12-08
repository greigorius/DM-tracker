// Revised programme export rows: one per item track; client date only from a client-programme baseline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { programmeContext } from '../hub-core/programme/item-forecast.js';
import { revisedRows } from '../hub-core/programme/revised.js';

const dwg = (id, track, s4) => ({ id, itemIds: ['i1'], type: 'Drawing', track, s4: { submitted: s4, status: s4 ? 'B' : null, statusDate: s4 ? '2026-11-02' : null }, s5: {}, c01: {}, prd: {} });
const row = (id, stage, track = '', baseline = {}) => ({ id, stage, track, current: true, itemIds: ['i1'], baseline });
const stages = ['S4', 'S5', 'A4.5', 'Production', 'Install'];

test('one row per track; client date only from a Client programme baseline; coordination items skipped', () => {
  const snaps = {
    tasks: [{ id: 'i1', title: 'Suffix 041', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} }, { id: 'c1', title: '000-24-367 - Design Coordination', projectId: 'p1' }],
    drawings: [dwg('d1', '', '2026-10-19'), dwg('d2', 'Zone 2', null)],
    variations: [], rfis: [], projects: [{ id: 'p1', status: 'In progress' }],
    programme: [
      ...stages.map(s => row(`m-${s}`, s, '', s === 'Production' ? { sub: '2027-02-01', source: 'Client programme' } : {})),
      ...stages.map(s => row(`z-${s}`, s, 'Zone 2', s === 'Production' ? { sub: '2026-04-07', source: 'Calculated' } : {})),
    ],
  };
  const rows = revisedRows(programmeContext(snaps), snaps.tasks, '2026-12-03');
  assert.deepEqual(rows.map(r => [r.item, r.track]), [['Suffix 041', ''], ['Suffix 041', 'Zone 2']]);
  assert.equal(rows[0].client, '2027-02-01');
  assert.equal(rows[1].client, null, 'calculated seed baseline is not a client date');
  assert.equal(rows[0].s4.sub.kind, 'act');
  assert.equal(rows[1].s4.sub.kind, 'fc');
});
