// DT task / action due dates follow the item's next DT delivery (hub-core/due-dates.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { duePlan, nextDtDelivery } from '../hub-core/due-dates.js';
import { programmeContext } from '../hub-core/programme/item-forecast.js';
import { datesItemViews } from '../hub-core/programme/dates-view.js';

const dwg = (id, item, s4) => ({ id, itemIds: [item], type: 'Drawing', title: id, track: '', s4: { submitted: s4, status: s4 ? 'B' : null, statusDate: s4 ? '2026-11-02' : null }, s5: {}, c01: {}, prd: {} });
const STAGES = ['S4', 'S5', 'A4.5', 'Production', 'Install'];
const rows = item => STAGES.map(s => ({ id: `${item}-${s}`, stage: s, track: '', current: true, itemIds: [item], ...(s === 'S5' ? { pinSub: '2026-12-21' } : {}) }));
const TODAY = '2026-12-08';
const base = (over = {}) => ({
  tasks: [
    { id: 'i1', title: '001 Desk', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} },
    { id: 'c1', title: '000-24-367-Design Coordination', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} },
    { id: 'i3', title: '003 Done', projectId: 'p1', status: 'In Production', sched: {}, dt: {} },
  ],
  drawings: [dwg('d1', 'i1', '2026-10-19'), dwg('d3', 'i3', '2026-10-19')],
  programme: [...rows('i1'), ...rows('i3')],
  team: [{ id: 'dt1', title: 'Jordan', role: 'DT' }, { id: 'dm', title: 'Greig', role: 'DM' }],
  variations: [], rfis: [], activity: [], projects: [{ id: 'p1', title: '24-367' }],
  todo: [], actions: [],
  ...over,
});
const target = s => nextDtDelivery(datesItemViews(programmeContext(s), [s.tasks[0]], TODAY));

test('next DT delivery is the DT delivery for the next submission', () => {
  const t = target(base());
  assert.equal(t.stage, 'S5');
  assert.equal(t.sub, '2026-12-21');
  assert.ok(t.date && t.date < t.sub);
});

test('DT tasks and DT actions get the date; others, closed and coordination items are left', () => {
  const s = base({
    todo: [
      { id: 't1', title: 'Draw S5', itemIds: ['i1'], personIds: ['dt1'], end: null },
      { id: 't2', title: 'DM task', itemIds: ['i1'], personIds: ['dm'], end: null },
      { id: 't3', title: 'Coord', itemIds: ['c1'], personIds: ['dt1'], end: null },
      { id: 't4', title: 'Closed item', itemIds: ['i3'], personIds: ['dt1'], end: null },
      { id: 't5', title: 'Done', itemIds: ['i1'], personIds: ['dt1'], done: true },
    ],
    actions: [
      { id: 'a1', title: 'Update', itemIds: ['i1'], bic: 'DT', type: 'Action', due: null },
      { id: 'a2', title: 'Supplier', itemIds: ['i1'], bic: 'Supplier', type: 'Action', due: null },
    ],
  });
  const p = duePlan(s, TODAY);
  const t = target(s).date;
  assert.deepEqual(p.changes.map(c => [c.db, c.id, c.to, c.why]), [['todo', 't1', t, 'blank'], ['actions', 'a1', t, 'blank']]);
});

test('a date the Hub set follows the programme; a hand-set date is left alone', () => {
  const s = base();
  const t = target(s).date;
  s.todo = [
    { id: 'owned', itemIds: ['i1'], personIds: ['dt1'], end: '2026-12-01', programmeDue: '2026-12-01' },
    { id: 'hand', itemIds: ['i1'], personIds: ['dt1'], end: '2026-12-30', programmeDue: '2026-12-01' },
    { id: 'old', itemIds: ['i1'], personIds: ['dt1'], end: '2026-11-20' },
    { id: 'same', itemIds: ['i1'], personIds: ['dt1'], end: t },
    { id: 'ok', itemIds: ['i1'], personIds: ['dt1'], end: t, programmeDue: t },
  ];
  const p = duePlan(s, TODAY);
  assert.deepEqual(p.changes.map(c => [c.id, c.why]), [['owned', 'moved'], ['same', 'adopt']]);
  assert.deepEqual(p.manual.map(c => c.id).sort(), ['hand', 'old']);
});
