import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseEvents, releaseRowFromView, weekOf } from '../hub-core/programme/release.js';

const view = {
  id: 'i1', itemId: 'i1', name: '001 Reception desk', projectId: 'p1', dwgFirst: 'AX-001', dwgCount: 3, nca: false,
  stages: [
    { key: 's4', label: 'S4', state: 'pending', closedSub: '2026-10-01', sub: { date: '2026-11-10', kind: 'fc' } },
    { key: 's5', label: 'S5', state: 'open', sub: { date: '2026-11-30', kind: 'manual' }, issued: { done: 1, n: 3 } },
    { key: 'c01', label: 'A4.5', state: 'open', sub: { date: '2027-01-15', kind: 'fc' } },
  ],
};

test('splits submissions into issued, overdue and due around today; keeps a reissued stage\'s first issue', () => {
  const ev = releaseEvents([view], '2026-12-02');
  assert.deepEqual(ev.map(e => [e.stage, e.status, e.date, e.kind, e.reissue]), [
    ['s4', 'issued', '2026-10-01', 'act', false],
    ['s4', 'overdue', '2026-11-10', 'fc', true],
    ['s5', 'overdue', '2026-11-30', 'manual', false],
    ['c01', 'due', '2027-01-15', 'fc', false],
  ]);
  assert.deepEqual(ev[2].issued, { done: 1, n: 3 });
});

test('skipped stages give no events; workbook row states', () => {
  const v = { ...view, nca: true, stages: [{ key: 's4', na: true }, { key: 's5', na: true }, { key: 'c01', label: 'PRD', state: 'closed', sub: { date: '2026-11-01', kind: 'act' } }] };
  assert.deepEqual(releaseEvents([v], '2026-12-02').map(e => e.stage), ['c01']);
  const r = releaseRowFromView(v);
  assert.equal(r.stages.s4.state, 'na');
  assert.equal(r.stages.c01.state, 'done');
  assert.equal(releaseRowFromView(view).stages.s4.state, 'reissue');
  assert.deepEqual(releaseRowFromView(view).stages.s5, { state: 'progress', date: '2026-11-30', done: 1, n: 3 });
});

test('weekOf returns the Monday', () => {
  assert.equal(weekOf('2026-12-02'), '2026-11-30');
  assert.equal(weekOf('2026-12-06'), '2026-11-30');
  assert.equal(weekOf('2026-11-30'), '2026-11-30');
});
