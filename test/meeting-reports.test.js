import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectData, projectSummary, agenda, AGENDAS } from '../hub-core/meeting-reports.js';
import { timeReport, weekOf } from '../hub-core/time-report.js';
import { buildSectionsTable } from '../src/lib/emailTable.js';

const TODAY = '2026-12-23';
const P = 'proj-1';
const rows = {
  tasks: [
    { id: 'i1', title: '020 BAL-111 balustrade', projectId: P, status: 'In Progress', bic: 'DT', dtIds: ['dt1'], blocker: [], blockerNote: '', hrs: { allocation: 100 } },
    { id: 'i2', title: '003 Wall plenums', projectId: P, status: 'In Progress', bic: 'Consultant', dtIds: ['dt2'], blocker: ['Info'], blockerNote: 'WSP airflow calc', hrs: { allocation: 20 } },
    { id: 'i3', title: '011 Skirting', projectId: P, status: 'Complete', bic: null, dtIds: [], blocker: [], hrs: { allocation: 10 } },
    { id: 'x', title: 'Other project', projectId: 'p2', status: 'In Progress' },
  ],
  actions: [
    { id: 'a1', number: 12, title: 'Confirm duct penetrations through FR60 partition', bic: 'Contractor', blocks: true, itemIds: ['i2'], due: '2026-12-20', companyIds: [] },
    { id: 'a2', number: 13, title: 'Reissue setting out', bic: 'DT', personIds: ['dt1'], itemIds: ['i1'], due: '2027-01-05' },
    { id: 'a3', number: 14, title: 'F+P choose trim finish', bic: 'Architect', blocks: true, itemIds: ['i1'], due: '2027-01-08' },
    { id: 'a4', title: 'Closed', bic: 'DM', done: true, itemIds: ['i1'] },
  ],
  rfis: [{ id: 'r1', number: 79, title: 'Plenum airtightness', status: 'Open', tbcBy: 'Consultant', itemIds: ['i2'], raised: '2026-11-01', due: '2026-11-11', stopsWork: true }],
  variations: [{ id: 'v1', code: 'VC-0004', title: 'Extra post', status: 'Awaiting Instruction', itemIds: ['i1'], requested: '2026-12-01' }, { id: 'v2', code: 'VC-0001', status: 'Instruction Received', estHrs: 10, itemIds: ['i1'] }],
  todo: [{ id: 't1', title: 'Generate A4.5 drawings', personIds: ['dt1'], itemIds: ['i1'], end: '2027-01-10', status: 'Not Started' }],
  team: [{ id: 'dt1', title: 'Colin Morrell', role: 'DT' }, { id: 'dt2', title: 'Xavi Querol', role: 'DT' }, { id: 'dm', title: 'Greig Fensome', role: 'DM' }],
  suppliers: [], clients: [], drawings: [], submissions: [],
};
const positions = { items: [{ itemId: 'i1', position: 'S5 P02, status B; setting out being reissued.', blocker: 'Engineer review of posts' }] };

test('project summary: live items only, blocked first, position from the run', () => {
  const d = projectData(rows, P, { positions, today: TODAY, customer: 'TMJ Interiors' });
  const [s] = projectSummary(d);
  assert.deepEqual(s.groups.map(g => [g.name, g.rows.map(r => r.item)]), [['Blocked', ['003 Wall plenums', '020 BAL-111 balustrade']], ['Moving', []]]);
  const bal = s.groups[0].rows[1];
  assert.equal(bal.position, 'S5 P02, status B; setting out being reissued.');
  assert.equal(bal.blocker, 'Engineer review of posts');
  assert.equal(bal.with, 'TMJ Interiors'); // DT reads as the customer outside
  assert.equal(s.groups[0].rows[0].blocker, 'Info — WSP airflow calc'); // no run line: the item's own blocker
  assert.equal(projectSummary(d, { outside: false })[0].groups[0].rows[1].with, 'DT');
});

test('design team agenda: decisions from RFIs, VCs awaiting and blocking actions with others', () => {
  const d = projectData(rows, P, { positions, today: TODAY, customer: 'TMJ Interiors' });
  const secs = agenda('dtm', d);
  assert.deepEqual(secs.map(s => s.id), ['decisions', 'blockers', 'drawings', 'ours', 'others', 'aob']);
  const dec = secs[0].groups[0].rows;
  assert.deepEqual(dec.map(r => r.ref), ['RFI-079', 'ACT-12', 'ACT-14', 'VC-0004']);
  assert.equal(dec[0]._tone.ref, 'red'); // stops work
  assert.equal(dec[0]._tone.due, 'red'); // overdue
  const ours = secs[3].groups[0].rows;
  assert.deepEqual(ours.map(r => r.ref), ['ACT-13']);
  assert.equal(secs[3].heading, 'TMJ Interiors open actions');
});

test('M&E agenda keeps services only', () => {
  const d = projectData(rows, P, { positions, today: TODAY });
  const secs = agenda('mne', d);
  assert.deepEqual(secs[0].groups[0].rows.map(r => r.ref), ['RFI-079', 'ACT-12']);
  assert.deepEqual(secs[1].groups[0].rows.map(r => r.item), ['003 Wall plenums']); // airflow
});

test('customer agenda: who owes what, summed', () => {
  const d = projectData(rows, P, { positions, today: TODAY, customer: 'TMJ Interiors' });
  const secs = agenda('customer', d);
  const aw = secs.find(s => s.id === 'awaited').groups[0].rows;
  assert.deepEqual(aw.map(r => r.with).sort(), ['Architect', 'Consultant', 'Contractor']);
  assert.ok(aw.some(r => r.with === 'Consultant' && r.rfis === 1 && r.late === 1));
});

test('DT agenda: per DT, blockers and missing info, to-dos', () => {
  const d = projectData(rows, P, { positions, today: TODAY });
  const secs = agenda('dt', d);
  const bl = secs.find(s => s.id === 'blockers');
  assert.deepEqual(bl.groups.map(g => g.name), ['Colin Morrell', 'Xavi Querol']);
  assert.deepEqual(bl.groups[0].rows.map(r => r.kind), ['Blocker', 'Info · blocks']);
  assert.deepEqual(bl.groups[1].rows.map(r => r.kind), ['Blocker', 'RFI · stops work', 'Info · blocks']);
  assert.deepEqual(secs.find(s => s.id === 'todos').groups[0].rows.map(r => r.todo), ['Generate A4.5 drawings']);
  assert.equal(AGENDAS.length, 4);
});

test('time report: contract vs variation, remaining, weeks', () => {
  assert.equal(weekOf('2026-12-23'), '2026-12-21');
  assert.equal(weekOf('2026-12-21'), '2026-12-21');
  const entries = [
    { id: 'e1', date: '2026-12-21', hours: 7.5, itemIds: ['i1'], personIds: ['dt1'] },
    { id: 'e2', date: '2026-12-01', hours: 95, itemIds: ['i1'], personIds: ['dt1'] },
    { id: 'e3', date: '2026-12-22', hours: 4, variation: true, itemIds: ['i1'], personIds: ['dm'] },
    { id: 'e4', date: '2026-12-22', hours: 2, itemIds: [], personIds: ['dm'] },
  ];
  const secs = timeReport({ items: rows.tasks.filter(t => t.projectId === P), entries, variations: rows.variations, team: rows.team, today: TODAY });
  const item = secs[1].groups[0].rows.find(r => r.item.startsWith('020'));
  assert.equal(item.used, '102.5');
  assert.equal(item.remaining, '-2.5');
  assert.equal(item._tone.remaining, 'red');
  assert.equal(item.vUsed, '4');
  assert.equal(item.vInstr, '10');
  assert.match(secs[0].note, /2 h booked/);
  const wk = secs[2].groups[0].rows.at(-1);
  assert.deepEqual([wk.week, wk.con, wk.var, wk.dm, wk.dt], ['w/c 21 Dec', '7.5', '4', '4', '7.5']);
  const dmOnly = timeReport({ items: rows.tasks.filter(t => t.projectId === P), entries, variations: [], team: rows.team, today: TODAY, who: 'dm' });
  assert.equal(dmOnly[1].groups[0].rows.find(r => r.item.startsWith('020')).used, '');
});

test('sections table: html and plain text', () => {
  const d = projectData(rows, P, { positions, today: TODAY, customer: 'TMJ Interiors' });
  const { html, text } = buildSectionsTable({ sections: agenda('dtm', d), title: 'Design team agenda', subtitle: '23/12/26', show: ['from'] });
  assert.match(html, /Decisions needed/);
  assert.match(html, /RFI-079/);
  assert.doesNotMatch(html, />Due</); // column switched off
  assert.match(text, /DECISIONS NEEDED/);
  assert.match(text, /• RFI-079 — Item: 003 Wall plenums/);
});
