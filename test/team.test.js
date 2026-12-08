import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDtEmail, programmeChangesFor, teamIssues, teamErrorCount, todoStatus, weekCommencing, groupByItem, isOpenTodo, isClosedTodoStatus } from '../hub-core/team.js';
import { actionStatusSet } from '../src/pages/actions/model.js';
import { mappers } from '../hub-core/mappers.js';

const today = '2026-11-02'; // Monday
const dt = { id: 'dt1', title: 'Jordan Salway', role: 'DT', email: 'j@example.com' };
const items = new Map([['i1', { id: 'i1', title: 'Suffix 200', projectId: 'p1' }], ['i2', { id: 'i2', title: 'Suffix 110', projectId: 'p1' }]]);
const projects = new Map([['p1', 'EIT Observatory']]);
const t = (id, o) => ({ id, title: id, personIds: ['dt1'], itemIds: ['i1'], status: 'Not Started', ...o });

test('status falls back to Task Done until backfilled', () => {
  assert.equal(todoStatus({ status: 'Blocked' }), 'Blocked');
  assert.equal(todoStatus({ done: true }), 'Done');
  assert.equal(todoStatus({ done: false }), 'Not Started');
});

test('mapper reads Status, falling back to Task Done', () => {
  const page = (status, done) => ({ id: 'x', properties: {
    'Status': { type: 'select', select: status ? { name: status } : null },
    'Task Done': { type: 'checkbox', checkbox: done },
  } });
  assert.deepEqual([mappers.todo(page(null, true)).status, mappers.todo(page(null, true)).done], ['Done', true]);
  assert.deepEqual([mappers.todo(page(null, false)).status, mappers.todo(page(null, false)).done], ['Not Started', false]);
  assert.deepEqual([mappers.todo(page('In Progress', true)).status, mappers.todo(page('In Progress', true)).done], ['In Progress', false]);
});

test('week commencing is the Monday', () => {
  assert.equal(weekCommencing('2026-11-02'), '2026-11-02');
  assert.equal(weekCommencing('2026-11-08'), '2026-11-02');
  assert.equal(weekCommencing('2026-11-05'), '2026-11-02');
});

test('email: all open to-dos and the DT\'s open actions, no date window', () => {
  const todos = [
    t('late', { end: '2026-10-20', hours: 2 }),
    t('soon', { end: '2026-11-10', status: 'In Progress', itemIds: ['i2'] }),
    t('later', { end: '2027-02-01', hours: 1.5 }),
    t('undated', {}),
    t('done', { end: '2026-11-03', status: 'Done' }),
    t('dropped', { end: '2026-11-03', status: 'Not Required' }),
    t('other', { end: '2026-11-03', personIds: ['dt2'] }),
  ];
  const a = (id, o) => ({ id, title: id, type: 'Action', bic: 'DT', personIds: ['dt1'], itemIds: ['i1'], chaseStatus: 'Open', ...o });
  const actions = [
    a('act-mine', { due: '2026-11-05', blocks: true, nextAction: 'Send to SL', number: 42 }),
    a('act-closed', { done: true }),
    a('act-nr', { done: true, chaseStatus: 'Not Required' }),
    a('act-moved', { taskIds: ['x'] }),
    a('act-note', { type: 'Note' }),
    a('act-dm', { bic: 'DM' }),
    a('act-theirs', { personIds: ['dt2'] }),
  ];
  const e = buildDtEmail({ dt, todos, actions, itemsById: items, projectsById: projects, today });
  assert.equal(e.meta.taskCount, 4);
  assert.equal(e.meta.actionCount, 1);
  assert.equal(e.meta.overdueCount, 1);
  assert.equal(e.meta.dueSoonCount, 2); // soon + act-mine
  assert.equal(e.meta.estHours, 3.5);
  assert.equal(e.subject, 'Your tasks & actions — w/c 2 Nov 2026');
  assert.match(e.html, /Hi Jordan/);
  assert.match(e.html, /later/);
  assert.match(e.html, /undated/);
  assert.match(e.html, /act-mine/);
  assert.match(e.html, /Next: Send to SL/);
  assert.match(e.html, /Needs attention/);
  assert.match(e.html, /contact DM – Greig/);
  assert.doesNotMatch(e.html, /notion\.so|notion\.com/);
  assert.doesNotMatch(e.html, />done<|dropped|act-closed|act-nr|act-moved|act-note|act-dm|act-theirs/);
  assert.ok(e.html.indexOf('Suffix 200') < e.html.lastIndexOf('Suffix 110'), 'item with the earliest date first');
  assert.match(e.text, /\[Action\] ACT-042 act-mine/);
  assert.match(e.html, /ACT-042/);
  // Copy table: the tables without the greeting
  assert.doesNotMatch(e.tableHtml, /Hi Jordan/);
  assert.match(e.tableHtml, /Needs attention/);
  assert.match(e.tableHtml, /act-mine/);
  assert.match(e.tableHtml, /contact DM – Greig/);
  assert.doesNotMatch(e.tableText, /Hi Jordan/);
});

test('no hours anywhere → no hours total', () => {
  const e = buildDtEmail({ dt, todos: [t('a', { end: '2026-11-04' })], itemsById: items, projectsById: projects, today });
  assert.equal(e.meta.estHours, null);
  assert.doesNotMatch(e.html, /est\. hrs/);
});

test('nothing open → empty; a far-off date still counts', () => {
  assert.equal(buildDtEmail({ dt, todos: [t('a', { status: 'Done' })], itemsById: items, projectsById: projects, today }).empty, true);
  assert.equal(buildDtEmail({ dt, todos: [t('a', { end: '2027-01-01' })], itemsById: items, projectsById: projects, today }).empty, undefined);
});

test('Not Required closes a to-do like Done', () => {
  assert.equal(isOpenTodo({ status: 'Not Required' }), false);
  assert.equal(isOpenTodo({ status: 'Blocked' }), true);
  assert.equal(isClosedTodoStatus('Not Required'), true);
  const page = { id: 'x', properties: { 'Status': { type: 'select', select: { name: 'Not Required' } }, 'Task Done': { type: 'checkbox', checkbox: false } } };
  assert.equal(mappers.todo(page).done, true);
});

test('actionStatusSet: Not Required closes, reopening goes back to Open', () => {
  assert.deepEqual(actionStatusSet('Not Required', false), { chaseStatus: 'Not Required', done: true });
  assert.deepEqual(actionStatusSet('Closed', false), { done: true });
  assert.deepEqual(actionStatusSet('Chasing', true), { chaseStatus: 'Chasing', done: false });
});

test('html escapes task text', () => {
  const e = buildDtEmail({ dt, todos: [t('<b>x</b>', { end: '2026-11-04' })], itemsById: items, projectsById: projects, today });
  assert.match(e.html, /&lt;b&gt;x&lt;\/b&gt;/);
});

test('groupByItem sorts tasks by end date inside each item', () => {
  const g = groupByItem([t('b', { end: '2026-11-09' }), t('a', { end: '2026-11-03' })], items);
  assert.deepEqual(g[0].rows.map(r => r.id), ['a', 'b']);
});

test('team issues and error count', () => {
  const todo = [
    { id: '1', status: 'Not Started', personIds: [], itemIds: ['i1'], end: '2026-11-03', hours: 1 },
    { id: '2', status: 'Blocked', personIds: ['dt1'], itemIds: [], end: null, rfiIds: [], vcIds: [], actionIds: [] },
    { id: '3', status: 'Done', personIds: [], itemIds: [], end: null },
  ];
  const team = [dt, { id: 'dt2', title: 'No Mail', role: 'DT', email: null }, { id: 'x', title: 'Nobody', role: null }];
  const actions = [
    { id: 'a1', type: 'Action', bic: 'DT', personIds: [] },
    { id: 'a2', type: 'Action', bic: 'DT', personIds: ['dt1'] },
    { id: 'a3', type: 'Action', bic: 'DT', personIds: [], done: true },
  ];
  const i = teamIssues({ todo, team, actions });
  assert.equal(i.noPerson.length, 1);
  assert.equal(i.noItem.length, 1);
  assert.equal(i.noEnd.length, 1);
  assert.equal(i.dtNoEmail.length, 1);
  assert.equal(i.noRole.length, 1);
  assert.equal(i.noHours.length, 1);
  assert.equal(i.blockedNoLink.length, 1);
  assert.equal(i.dtActionNoPerson.length, 1);
  assert.equal(teamErrorCount(i), 5);
});

test('programme changes: DT on the item or a drawing, last 14 days, shown first in the email', () => {
  const itemsDt = new Map([['i1', { id: 'i1', title: 'Suffix 200', projectId: 'p1', dtIds: ['dt1'] }], ['i2', { id: 'i2', title: 'Suffix 110', projectId: 'p1' }], ['i3', { id: 'i3', title: 'Suffix 300' }]]);
  const act = (id, itemId, at, o) => ({ id, tag: '#programme', itemIds: [itemId], at, title: 'Programme revised', detail: 'S5 Submission: 12/01/27 → 19/01/27\nProduction: 04/02/27 → 11/02/27\n\nclient programme 26/11', ...o });
  const activity = [
    act('a1', 'i1', '2026-11-01'),
    act('a2', 'i2', '2026-10-29T10:00:00Z'),          // drawing DT
    act('a3', 'i1', '2026-10-01'),                    // too old
    act('a4', 'i3', '2026-11-01'),                    // not this DT's item
    act('a5', 'i1', '2026-11-01', { tag: '#note' }),  // not a programme entry
  ];
  const drawings = [{ id: 'd1', itemIds: ['i2'], dtIds: ['dt1'] }];
  const p = programmeChangesFor(dt, { activity, itemsById: itemsDt, drawings, today });
  assert.deepEqual(p.map(x => x.itemId), ['i1', 'i2']);
  assert.deepEqual(p[0].lines, ['S5 Submission: 12/01/27 → 19/01/27', 'Production: 04/02/27 → 11/02/27'], 'note after the blank line left out');
  const e = buildDtEmail({ dt, todos: [], programme: p, itemsById: itemsDt, projectsById: projects, today });
  assert.ok(!e.empty, 'programme changes alone make an email');
  assert.match(e.tableHtml, /Programme changes/);
  assert.ok(e.tableHtml.indexOf('Programme changes') < e.tableHtml.indexOf('Needs attention'));
  assert.match(e.tableText, /PROGRAMME CHANGES\n  Suffix 200/);
});

import { dtItemsFor } from '../hub-core/team.js';

test('DT items: open items (item DT or drawing DT) with DT start / delivery of current and upcoming stages', () => {
  const dt = { id: 'dt1', title: 'Xavi Querol', role: 'DT' };
  const st = (key, label, state, start, del) => ({ key, label, state, na: false, start: { date: start }, del: { date: del }, sub: { date: del } });
  const tasks = [
    { id: 'a', title: 'A open', projectId: 'p', status: 'In Progress', dtIds: ['dt1'] },
    { id: 'b', title: 'B via drawing', projectId: 'p', status: 'In Progress', dtIds: [] },
    { id: 'c', title: 'C in production', projectId: 'p', status: 'In Production', dtIds: ['dt1'] },
    { id: 'd', title: 'D other DT', projectId: 'p', status: 'In Progress', dtIds: ['x'] },
  ];
  const drawings = [{ id: 'w', itemIds: ['b'], dtIds: ['dt1'] }];
  const views = [
    { itemId: 'a', track: '', stages: [st('s4', 'S4', 'closed', '2026-10-01', '2026-10-10'), st('s5', 'S5', 'open', '2026-12-01', '2026-12-10'), st('c01', 'A4.5', 'open', '2027-01-05', '2027-01-08')] },
  ];
  const items = dtItemsFor(dt, { tasks, drawings, views });
  assert.deepEqual(items.map(i => i.title), ['A open', 'B via drawing']);
  assert.deepEqual(items[0].stages.map(s => s.label), ['S5', 'A4.5'], 'issued S4 left out');
  assert.equal(items[1].noDates, true);
  const e = buildDtEmail({ dt, items, itemsById: new Map(tasks.map(t => [t.id, t])), projectsById: new Map([['p', '24-367']]), today: '2026-12-15' });
  assert.match(e.html, /Your items/);
  assert.match(e.html, /DT delivery/);
  assert.match(e.html, /5 d late/, 'S5 DT delivery 10 Dec passed');
  assert.match(e.tableText, /YOUR ITEMS/);
  assert.doesNotMatch(e.html, /Submission/);
  assert.equal(e.meta.itemCount, 2);
});

test('DT email leaves out tasks, actions and programme changes on closed items', () => {
  const dt = { id: 'dt1', title: 'Sam B', role: 'DT' };
  const itemsById = new Map([['o', { id: 'o', title: 'Open item', status: 'In Progress' }], ['p', { id: 'p', title: 'Prod item', status: 'In Production' }], ['x', { id: 'x', title: 'Gone', status: 'Omitted' }]]);
  const todo = (id, item) => ({ id, title: `todo ${id}`, personIds: ['dt1'], status: 'Not Started', itemIds: item ? [item] : [] });
  const e = buildDtEmail({ dt, todos: [todo('1', 'o'), todo('2', 'p'), todo('3', 'x'), todo('4', null)],
    programme: [{ itemId: 'p', title: 'Prod item', at: '2026-12-08', lines: ['x'] }], itemsById, projectsById: new Map(), today: '2026-12-08' });
  assert.equal(e.meta.taskCount, 2);
  assert.equal(e.meta.programmeCount, 0);
  assert.doesNotMatch(e.html, /Prod item|Gone/);
  assert.match(e.html, /todo 1/);
  assert.match(e.html, /todo 4/);
});
