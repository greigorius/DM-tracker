import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemThread, filterThread } from '../hub-core/item-thread.js';

const ITEM = '11111111-1111-1111-1111-111111111111';
const people = { p1: 'Colin Morrell' };
const name = id => people[id] || '';
const drawings = [{ id: 'd1', title: 'EIT-24217' }, { id: 'd2', title: 'EIT-24218' }, { id: 'd3', title: 'EIT-24219' }];
const sub = (id, drawing, o = {}) => ({ id, drawingIds: [drawing], itemIds: [ITEM], dtIds: ['p1'], stage: 'S4', revision: 'P02', createdAt: '2026-12-01T09:00:00Z', ...o });

test('drawings issued together make one entry; grades and bounces get their own', () => {
  const subs = [
    sub('a', 'd1', { submitted: '2026-12-01', issued: '2026-12-02', grade: 'B', reviewed: '2026-12-05' }),
    sub('b', 'd2', { submitted: '2026-12-01', issued: '2026-12-02', grade: 'B', reviewed: '2026-12-05' }),
    sub('c', 'd3', { submitted: '2026-12-01', issued: '2026-12-02', grade: 'B', reviewed: '2026-12-05' }),
    sub('x', 'd1', { revision: 'P01', submitted: '2026-11-20', grade: 'QA Rejected', reviewed: '2026-11-21' }),
  ];
  const t = itemThread(ITEM, { submissions: subs, drawings }, name);
  assert.deepEqual(t.map(e => e.text), [
    'S4 P01 submitted for QA',
    'S4 P01 bounced back to the DT',
    'S4 P02 submitted for QA',
    'S4 P02 issued to the client',
    'S4 P02 returned grade B',
  ]);
  assert.equal(t[2].meta, '3 drawings · by CM');
  assert.equal(t[1].tone, 'danger');
  assert.equal(t[4].tone, 'accent');
});

test('A4.5 and PRD read as sign-off', () => {
  const t = itemThread(ITEM, { submissions: [sub('a', 'd1', { stage: 'A4.5', revision: 'C01', submitted: '2026-12-01', issued: '2026-12-02', grade: 'Approved', reviewed: '2026-12-09' })], drawings }, name);
  assert.equal(t.at(-1).text, 'A4.5 C01 signed off');
  assert.equal(t.at(-1).meta, 'EIT-24217');
});

test('RFIs, variations, actions, notes, log and meetings all land, oldest first', () => {
  const t = itemThread(ITEM, {
    rfis: [{ id: 'r', number: 41, title: 'Fire rating at bulkhead', itemIds: [ITEM], raised: '2026-12-03', tbcBy: 'Architect', stopsWork: true, responded: '2026-12-08' }],
    variations: [{ id: 'v', code: 'VC-0007', title: 'Extra glazing bead', itemIds: [ITEM], requested: '2026-11-30', type: 'Scope Change', raisedBy: 'Client' }],
    actions: [
      { id: 'n', type: 'Note', title: 'Proceeding at risk on frame', itemIds: [ITEM], createdAt: '2026-12-04T10:00:00Z', source: 'Manual' },
      { id: 'a', type: 'Action', number: 12, title: 'Confirm head detail', itemIds: [ITEM], createdAt: '2026-12-04T11:00:00Z', bic: 'DT', due: '2026-12-10', done: true, closedOn: '2026-12-09' },
    ],
    activity: [{ id: 'l', title: 'Programme moved', tag: '#programme', itemIds: [ITEM], at: '2026-12-06T08:00:00Z' }],
    meetings: [{ id: 'm', title: 'Design meeting 14', itemIds: [ITEM], date: '2026-12-07' }],
  }, name);
  assert.deepEqual(t.map(e => e.kind), ['vc', 'rfi', 'note', 'action', 'log', 'meeting', 'rfi-answer', 'action-done']);
  assert.equal(t[1].text, 'RFI-041 raised: Fire rating at bulkhead');
  assert.equal(t[1].meta, 'with Architect · stops work');
  assert.equal(t[3].meta, 'ACT-12 · with DT · due 10 Dec');
  assert.equal(filterThread(t, 'rfis').length, 3);
  assert.equal(filterThread(t, 'all').length, 8);
});

test('other items, archived rows and undated rows are left out; ids match with or without dashes', () => {
  const t = itemThread(ITEM, {
    actions: [
      { id: 'a', type: 'Note', title: 'mine', itemIds: [ITEM.replace(/-/g, '')], createdAt: '2026-12-01' },
      { id: 'b', type: 'Note', title: 'other', itemIds: ['zzz'], createdAt: '2026-12-01' },
      { id: 'c', type: 'Note', title: 'gone', itemIds: [ITEM], createdAt: '2026-12-01', archived: true },
    ],
    rfis: [{ id: 'r', itemIds: [ITEM] }],
  }, name);
  assert.deepEqual(t.map(e => e.text), ['mine']);
});

test('an RFI raised on one of the item\'s drawings shows on the item', () => {
  const t = itemThread(ITEM, {
    drawings: [{ id: 'd9', title: 'EIT-24300', itemIds: [ITEM] }],
    rfis: [{ id: 'r', number: 7, title: 'Sill height', drawingIds: ['d9'], raised: '2026-12-01' }, { id: 'q', number: 8, title: 'Elsewhere', drawingIds: ['dx'], raised: '2026-12-01' }],
  }, name);
  assert.deepEqual(t.map(e => e.text), ['RFI-007 raised: Sill height']);
});
