import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageOf, fixWording, stageDelivery, todoReview } from '../hub-core/todo-review.js';

test('the stage a to-do names: the furthest one wins', () => {
  assert.equal(stageOf('Generate A4.5 Draft 01 approval drawings incorporating MW S5 comments using info from Miro'), 'A4.5');
  assert.equal(stageOf('Update S5 drawings for client comments'), 'S5');
  assert.equal(stageOf('S4 general arrangement'), 'S4');
  assert.equal(stageOf('Issue supply drawings to Hawkins'), 'Production');
  assert.equal(stageOf('Production pack for door frames after A4.5'), 'Production');
  assert.equal(stageOf('Shop drawings for the balustrade'), 'Production');
  assert.equal(stageOf('Check ironmongery schedule'), null);
  assert.equal(stageOf('Reply to S50 query'), null, 'S50 is not S5');
});

test('Miro becomes Sheet Wall', () => {
  assert.equal(fixWording('using info from Miro'), 'using info from Sheet Wall');
  assert.equal(fixWording('Mark up on the miro board'), 'Mark up on the Sheet Wall');
  assert.equal(fixWording('Admiro panel'), 'Admiro panel');
});

const view = (track, { s5, a45, a45closed, prod }) => ({
  track,
  stages: [
    { key: 's4', label: 'S4', state: 'closed', del: { date: '2026-10-01' } },
    { key: 's5', label: 'S5 (P02)', state: 'open', del: { date: s5 } },
    { key: 'c01', label: 'A4.5', state: a45closed ? 'closed' : 'open', del: { date: a45 } },
  ],
  prod: { date: prod, kind: 'fc' },
});

test('DT delivery for a stage: open track first, then earliest', () => {
  const vs = [view('Track 1', { s5: '2027-01-08', a45: '2027-02-05', a45closed: true, prod: '2027-03-01' }), view('Track 2', { s5: '2027-01-15', a45: '2027-02-12', prod: '2027-03-10' })];
  assert.deepEqual(stageDelivery(vs, 'A4.5'), { date: '2027-02-12', track: 'Track 2', closed: false, label: 'A4.5' });
  assert.equal(stageDelivery(vs, 'S5').date, '2027-01-08');
  assert.equal(stageDelivery(vs, 'Production').label, 'Production pack');
  assert.equal(stageDelivery([], 'S5'), null);
});

test('review: date to the stage, Miro reworded, notes where it cannot follow', () => {
  const vs = { i1: [view('', { s5: '2027-01-08', a45: '2027-02-05', prod: '2027-03-01' })], i2: [view('', { s5: '2027-01-08', a45: '2027-02-05', a45closed: true, prod: '2027-03-01' })] };
  const todos = [
    { id: 't1', title: 'Generate A4.5 Draft 01 approval drawings incorporating MW S5 comments using info from Miro', end: '2026-12-23', itemIds: ['i1'] },
    { id: 't2', title: 'Issue supply drawings', end: '2027-03-01', itemIds: ['i1'] },
    { id: 't3', title: 'Check fixings', end: '2027-01-01', itemIds: ['i1'] },
    { id: 't4', title: 'A4.5 markups', end: '2027-01-01', itemIds: ['i2'] },
    { id: 't5', title: 'S5 tidy', end: null, itemIds: [] },
  ];
  const r = todoReview(todos, id => vs[id] || []);
  const by = Object.fromEntries(r.map(x => [x.id, x]));
  assert.equal(by.t1.toEnd, '2027-02-05');
  assert.equal(by.t1.toTitle, 'Generate A4.5 Draft 01 approval drawings incorporating MW S5 comments using info from Sheet Wall');
  assert.ok(by.t1.dateChange && by.t1.wordChange);
  assert.ok(!by.t2, 'already on the production date');
  assert.ok(!by.t3, 'no stage, no Miro: nothing to say');
  assert.match(by.t4.note, /already delivered/);
  assert.equal(by.t4.toEnd, '2027-01-01');
  assert.match(by.t5.note, /No item/);
});
