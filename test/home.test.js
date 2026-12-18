// Home: release schedule lanes and delivery metrics for one project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { programmeContext } from '../hub-core/programme/item-forecast.js';
import { buildDrawingRevs } from '../hub-core/drawingRevs.js';
import { homeModel, filterLanes } from '../hub-core/home.js';

const TODAY = '2026-12-03';
const dwg = (id, item, track, s4, extra = {}) => ({ id, title: `DWG-${id}`, itemIds: [item], type: 'Drawing', track,
  s4: { submitted: s4, status: s4 ? 'B' : null, statusDate: s4 ? '2026-11-02' : null }, s5: {}, c01: {}, prd: {}, ...extra });
const row = (id, item, stage, track = '', baseline = null) => ({ id, stage, track, current: true, itemIds: [item], baseline: { sub: baseline } });
const lane = (item, track, bl = {}) => ['S4', 'S5', 'A4.5', 'Production', 'Install'].map(s => row(`${item}-${track}-${s}`, item, s, track, bl[s] || null));

function snaps() {
  return {
    tasks: [
      { id: 'i1', title: 'Suffix 001 - Panels', projectId: 'p1', status: 'In Progress', bic: 'Architect', blocker: ['Awaiting Instruction'], blockerNote: '', dtIds: ['t1'], sched: {}, dt: {} },
      { id: 'i2', title: 'Suffix 002 - Doors', projectId: 'p1', status: 'In Progress', bic: 'DT', blocker: [], blockerNote: '', dtIds: [], sched: {}, dt: {} },
      { id: 'i3', title: 'Suffix 003 - Other project', projectId: 'p2', status: 'In Progress', sched: {}, dt: {} },
      { id: 'c1', title: '000-24-367 - Design Coordination', projectId: 'p1', status: 'In Progress', sched: {}, dt: {} },
    ],
    drawings: [
      dwg('d1', 'i1', '', '2026-10-19'), dwg('d2', 'i1', '', '2026-10-19'),
      dwg('d3', 'i2', '', null),
      dwg('d4', 'i2', 'Gone', '2026-10-19', { withdrawn: '2026-11-30' }),
    ],
    submissions: [], variations: [], rfis: [], projects: [{ id: 'p1', status: 'In progress' }, { id: 'p2', status: 'In progress' }],
    // i1: baseline S5 early, so its next release (S5) is behind; i2: generous baseline
    programme: [...lane('i1', '', { S5: '2026-11-20', Production: '2027-01-04' }), ...lane('i2', '', { S4: '2027-03-01', Production: '2027-06-01' }), ...lane('i2', 'Gone'), ...lane('i3', '')],
    actions: [
      { id: 'a1', itemIds: ['i1'], due: '2026-12-01', done: false, type: 'Action' },
      { id: 'a2', itemIds: ['i2'], due: '2026-12-08', done: false, type: 'Action' },
      { id: 'a3', itemIds: ['i3'], due: '2026-12-01', done: false, type: 'Action' },
    ],
    team: [{ id: 't1', title: 'Xavi Querol' }],
  };
}

function model() {
  const s = snaps();
  const ctx = programmeContext(s);
  const revs = buildDrawingRevs({ drawings: s.drawings, submissions: s.submissions, programmeRows: s.programme, tasks: s.tasks, projects: s.projects, variations: s.variations, rfis: s.rfis, today: TODAY });
  return homeModel({ ctx, tasks: s.tasks, revs, actions: s.actions, team: s.team, projectId: 'p1', today: TODAY });
}

test('lanes: one project, coordination items and withdrawn lanes left out', () => {
  const m = model();
  assert.deepEqual(m.lanes.map(l => [l.item.slice(0, 10), l.track]), [['Suffix 001', ''], ['Suffix 002', '']]);
  const [a, b] = m.lanes;
  assert.equal(a.drawings.length, 2);
  assert.equal(b.drawings.length, 1, 'withdrawn drawing not on the main lane');
  assert.equal(a.blocker, 'Awaiting Instruction', 'multi-select blocker reads as text');
  assert.deepEqual(a.dts, ['Xavi Querol']);
});

test('next release, baseline and slip: behind when the next issue is after its baseline', () => {
  const [a, b] = model().lanes;
  assert.equal(a.next.stage, 'S5');
  assert.equal(a.next.baseline, '2026-11-20');
  assert.ok(a.next.slip > 0, 'S5 forecast after its baseline');
  assert.ok(a.overdue, 'baseline date passed and not issued');
  assert.ok(a.behind);
  assert.equal(b.next.stage, 'S4');
  assert.ok(b.next.slip < 0, 'ahead of a generous baseline');
  assert.ok(!b.behind && !b.overdue);
  assert.equal(a.awaiting, null, 'S4 came back B, so nothing is out with the client');
});

test('metrics filter the lanes; actions only count this project', () => {
  const m = model();
  const by = Object.fromEntries(m.metrics.map(x => [x.key, x]));
  assert.equal(by.behind.value, 1);
  assert.deepEqual(filterLanes(m, { metric: 'behind' }).map(l => l.itemId), ['i1']);
  assert.equal(by.blocked.value, 1);
  assert.match(by.blocked.sub, /Architect 1/);
  assert.equal(by.actions.value, 2, 'a3 is on another project');
  assert.equal(by.actions.sub, '1 overdue');
  assert.deepEqual(filterLanes(m, { q: 'doors' }).map(l => l.itemId), ['i2']);
  assert.deepEqual(filterLanes(m, { q: 'DWG-d3' }).map(l => l.itemId), ['i2'], 'search finds a drawing number');
});

import { agendaModel, agendaParties, agendaSections, agendaHtml, agendaText } from '../hub-core/agenda.js';

test('agenda: parties from this project only; a party sees only what sits with it', () => {
  const s = snaps();
  const m = model();
  assert.deepEqual(agendaParties(m, s), ['Architect', 'DT']);
  const arch = agendaModel({ model: m, party: 'Architect', actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks });
  assert.deepEqual(arch.blockers.map(b => b.text), ['Awaiting Instruction']);
  assert.deepEqual(arch.behind.map(b => b.item), ['Suffix 001 - Panels']);
  assert.equal(arch.actions.length, 0, 'actions have no BIC here, so none are the Architect\'s');
  const all = agendaModel({ model: m, party: '', actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks });
  assert.equal(all.actions.length, 2, 'the other project\'s action is left out');
  assert.equal(all.actions[0].overdue, true, 'overdue first');
});

test('agenda: empty sections left out; html escapes text; text lists each section', () => {
  const s = snaps();
  const a = agendaModel({ model: model(), party: 'DT', actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks });
  assert.ok(agendaSections(a).every(x => x.rows.length), 'no empty section');
  const html = agendaHtml({ ...a, blockers: [{ item: '<b>x</b>', text: 'a & b', with: 'DT' }] }, { project: 'P', meeting: 'Design team' });
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /a &amp; b/);
  assert.match(agendaText(a, { project: 'P' }), /^Meeting agenda · DT · P/);
});

import { weeklyModel, weeklyHtml, weeklyText } from '../hub-core/weekly.js';

function revsFor() {
  const s = snaps();
  return buildDrawingRevs({ drawings: s.drawings, submissions: s.submissions, programmeRows: s.programme, tasks: s.tasks, projects: s.projects, variations: s.variations, rfis: s.rfis, today: TODAY });
}

test('weekly: issues and returns in the week, grouped per set; other weeks left out', () => {
  const s = snaps(), m = model(), revs = revsFor();
  const issueWeek = weeklyModel({ model: m, revs, actions: s.actions, tasks: s.tasks, weekEnd: '2026-10-23' });
  assert.equal(issueWeek.from, '2026-10-17');
  assert.equal(issueWeek.issued.length, 1, 'd1 and d2 went together');
  assert.equal(issueWeek.issued[0].count, 2);
  assert.equal(issueWeek.returned.length, 0);
  const returnWeek = weeklyModel({ model: m, revs, actions: s.actions, tasks: s.tasks, weekEnd: '2026-11-06' });
  assert.equal(returnWeek.issued.length, 0);
  assert.deepEqual(returnWeek.summary.grades, { B: 2 });
  assert.deepEqual(returnWeek.behind.map(b => b.item), ['Suffix 001 - Panels']);
});

test('weekly: client audience shows DM/DT as the client and hides action detail', () => {
  const s = snaps(), m = model(), revs = revsFor();
  s.actions[1] = { ...s.actions[1], done: true, closedOn: '2026-12-02', title: 'Internal check' };
  const client = weeklyModel({ model: m, revs, actions: s.actions, tasks: s.tasks, weekEnd: TODAY, audience: 'client', client: 'TMJ Interiors' });
  assert.equal(client.actions.closed.length, 1);
  assert.ok(!weeklyHtml(client, { project: 'P' }).includes('Internal check'), 'client report gives counts only');
  const internal = weeklyModel({ model: m, revs, actions: s.actions, tasks: s.tasks, weekEnd: TODAY, audience: 'internal' });
  assert.ok(weeklyHtml(internal, { project: 'P' }).includes('Internal check'));
  assert.match(weeklyText(client, { project: 'P' }), /week ending 03\/12\/26/);
});
