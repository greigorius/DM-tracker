import test from 'node:test';
import assert from 'node:assert/strict';
import { triageGroups, staleFlags, partyOf, bulkSet } from '../hub-core/triage.js';

const T = '2026-12-21';
const A = (id, x) => ({ id, type: 'Action', done: false, archived: false, itemIds: ['i1'], ...x });
const names = { companyName: id => ({ c1: 'Ceetech', c2: 'APEX' })[id] || '', personName: id => ({ p1: 'Xavi Querol' })[id] || '', itemTitle: id => `Suffix ${id}` };

test('stale flags: overdue in working days, stale past 20, gaps', () => {
  assert.deepEqual(staleFlags(A('a', { due: '2026-12-18', companyIds: ['c1'] }), T), { overdue: 1, stale: false, noDue: false, noPerson: false });
  assert.equal(staleFlags(A('a', { due: '2026-10-01' }), T).stale, true);
  const f = staleFlags(A('a', {}), T);
  assert.equal(f.noDue && f.noPerson, true);
});

test('groups by company or person, one action across items listed once, stale first', () => {
  const actions = [
    A('s1', { bic: 'Supplier', companyIds: ['c1'], itemIds: ['i1', 'i2'], due: '2026-12-30' }),
    A('s2', { bic: 'Supplier', companyIds: ['c1'], due: '2026-09-01' }),
    A('s3', { bic: 'Supplier', companyIds: ['c2'], itemIds: ['i3'] }),
    A('d1', { bic: 'DT', personIds: ['p1'], itemIds: ['i2'] }),
    A('n1', { type: 'Note' }), A('x1', { done: true, bic: 'DM' }),
  ];
  const g = triageGroups({ actions, today: T, ...names });
  assert.deepEqual(g.map(x => x.label), ['Ceetech', 'APEX', 'Xavi Querol'], 'suppliers before DTs; the one with stale actions first');
  const cee = g.find(x => x.label === 'Ceetech');
  assert.deepEqual(cee.rows.map(r => r.a.id), ['s2', 's1'], 'stale first');
  assert.deepEqual(cee.rows[1].items.map(i => i.id), ['i1', 'i2']);
  const one = triageGroups({ actions, today: T, itemIds: new Set(['i2']), ...names });
  assert.deepEqual(one.flatMap(x => x.rows.map(r => r.a.id)).sort(), ['d1', 's1'], 'item scope includes multi-item actions');
});

test('party falls back to ball in court; bulk sets', () => {
  assert.equal(partyOf(A('a', { bic: 'Supplier' }), names).label, 'Supplier (no company)');
  assert.equal(partyOf(A('a', { bic: 'Architect' }), names).label, 'Architect');
  assert.deepEqual(bulkSet('notRequired'), { chaseStatus: 'Not Required', done: true });
  assert.deepEqual(bulkSet('due', '2027-01-08'), { due: '2027-01-08' });
});
