import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseEvents, weekOf } from '../hub-core/programme/release.js';

const item = (over = {}) => ({
  id: 'i1', name: '001 Reception desk', projectId: 'p1', dwgFirst: 'AX-001', dwgCount: 3,
  stages: [{ key: 's4', label: 'S4', sub: { kind: 'fc' } }, { key: 's5', label: 'S5', sub: { kind: 'prog' } }, { key: 'c01', label: 'A4.5', sub: { kind: 'fc' } }],
  entry: {
    row: { name: '001 Reception desk', sub1ActDate: '2026-11-10', mdsProgress: { sub2ActDate: { done: 1, n: 3 } } },
    c: { sub1A: new Date(2026, 10, 10, 12), sub2A: new Date(2026, 10, 30, 12), subCA: new Date(2027, 0, 15, 12), stages: {} },
  },
  ...over,
});

test('splits submissions into issued, overdue and due around today', () => {
  const ev = releaseEvents([item()], '2026-12-02');
  assert.deepEqual(ev.map(e => [e.stage, e.status, e.date, e.kind]), [
    ['s4', 'issued', '2026-11-10', 'act'],
    ['s5', 'overdue', '2026-11-30', 'prog'],
    ['c01', 'due', '2027-01-15', 'fc'],
  ]);
  assert.deepEqual(ev[1].issued, { done: 1, n: 3 });
});

test('no client approval items skip S4 and S5', () => {
  const i = item();
  i.entry.row.noClientApproval = true;
  assert.deepEqual(releaseEvents([i], '2026-12-02').map(e => e.stage), ['c01']);
});

test('weekOf returns the Monday', () => {
  assert.equal(weekOf('2026-12-02'), '2026-11-30');
  assert.equal(weekOf('2026-12-06'), '2026-11-30');
  assert.equal(weekOf('2026-11-30'), '2026-11-30');
});
