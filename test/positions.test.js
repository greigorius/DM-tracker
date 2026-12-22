// Triage › Positions: gathering a project, reading meeting notes, checking Claude's answer,
// ticking suggestions — with a file store, fake Notion blocks and a fake Claude.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.HUB_STORE = 'file';
process.env.HUB_CACHE_DIR = mkdtempSync(join(tmpdir(), 'hub-pos-'));
process.env.ANTHROPIC_API_KEY = 'test-key';
delete process.env.URL;

const { getHubStore } = await import('../hub-core/store.js');
const { snapKey } = await import('../hub-core/config.js');
const P = await import('../hub-core/positions.js');
const { meetingText } = await import('../hub-core/meeting-text.js');

const PID = 'aaaaaaaa-0000-0000-0000-000000000367';
const I20 = 'bbbbbbbb-0000-0000-0000-000000000020', I51 = 'bbbbbbbb-0000-0000-0000-000000000051', IDONE = 'bbbbbbbb-0000-0000-0000-000000000099';
const M1 = 'cccccccc-0000-0000-0000-000000000001', MOTHER = 'cccccccc-0000-0000-0000-000000000002';
const ACT_UNFILED = 'dddddddd-0000-0000-0000-000000000001';
const rows = {
  projects: [{ id: PID, title: '24-367 - EIT Observatory Hall' }],
  tasks: [
    { id: I20, title: '020 BAL-111 Balustrade', status: 'In Design', bic: 'DT', projectId: PID, blocker: [], dates: { sub1: '2026-12-01' } },
    { id: I51, title: '051 LIN-825 Access door', status: 'Awaiting Approval', bic: 'Architect', projectId: PID, blocker: ['Design info'], blockerNote: 'hinge decision', dates: {} },
    { id: IDONE, title: '099 Done thing', status: 'Design Complete', projectId: PID, dates: {} },
  ],
  drawings: [{ id: 'dw1', title: 'EIT-TMJ-PP-XX-D-I-34010', stage: 'S5', rev: 'P02', itemIds: [I20], s5: { status: 'B', statusDate: '2026-12-12' } }],
  submissions: [{ id: 's1', stage: 'S5', revision: 'P02', status: 'Graded', grade: 'B', itemIds: [I20], drawingIds: ['dw1'], submitted: '2026-11-20' }],
  rfis: [{ id: 'r1', number: 12, title: 'Hinge type', status: 'Open', tbcBy: 'Architect', itemIds: [I51], raised: '2026-12-09' }],
  variations: [],
  actions: [
    { id: 'a1', title: 'Email F+P hinge screenshots', bic: 'DM', itemIds: [I51], done: false, received: '2026-12-09' },
    { id: ACT_UNFILED, title: 'Frank to update ledger detail', bic: 'DT', itemIds: [], done: false, received: '2026-12-18' },
  ],
  meetings: [
    { id: M1, title: 'EIT OH Team - Daily Stand Up', createdAt: '2026-12-18T10:00:00Z', editedAt: '2026-12-18T12:00:00Z', projectIds: [], itemIds: [], url: 'https://notion.so/m1' },
    { id: MOTHER, title: 'Haldane CNC', createdAt: '2026-12-17T14:00:00Z', editedAt: '2026-12-17T14:40:00Z', projectIds: ['eeeeeeee-0000-0000-0000-000000000001'], url: 'x' },
  ],
};

before(async () => {
  const store = await getHubStore();
  for (const [db, r] of Object.entries(rows)) await store.setJSON(snapKey(db), { syncedAt: '2026-12-21T08:00:00Z', rows: r });
});

// Notion blocks of the stand-up: a meeting_notes block whose summary holds the points
const blocks = {
  [M1]: [{ id: 'mn', type: 'meeting_notes', has_children: true, meeting_notes: { status: 'notes_ready', children: { summary_block_id: 'sum', notes_block_id: 'notes', transcript_block_id: 'tr' } } }],
  sum: [
    { id: 'h', type: 'heading_3', heading_3: { rich_text: [{ plain_text: 'BAL-111' }] } },
    { id: 'b1', type: 'bulleted_list_item', has_children: false, bulleted_list_item: { rich_text: [{ plain_text: 'Posts changing to 50×15 ' }, { plain_text: '[^https://app.notion.com/p/x#y]' }] } },
    { id: 't1', type: 'to_do', to_do: { checked: false, rich_text: [{ plain_text: 'Frank to update ledger detail' }] } },
  ],
  notes: [],
  tr: [{ id: 'never', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'TRANSCRIPT' }] } }],
};
const children = async id => blocks[id] || [];

test('meeting text: the summary and notes of an AI meeting note, not the transcript', async () => {
  const { text, status } = await meetingText(M1, { children });
  assert.equal(status, 'notes_ready');
  assert.match(text, /# Summary\n## BAL-111\n- Posts changing to 50×15\n\[ \] Frank to update ledger detail/);
  assert.doesNotMatch(text, /TRANSCRIPT|\[\^https/);
});

test("gather: the project's live items with their records; open actions on no item", () => {
  const c = P.gather(rows, PID, { today: '2026-12-21' });
  assert.deepEqual(c.items.map(i => i.name), ['020 BAL-111 Balustrade', '051 LIN-825 Access door'], 'finished items left out');
  const lin = c.items.find(i => i.id === I51);
  assert.equal(lin.blocker, 'Design info — hinge decision');
  assert.equal(lin.rfis[0].ref, 'RFI-012');
  assert.equal(c.items.find(i => i.id === I20).drawings[0].s5, 'B 2026-12-12');
  assert.deepEqual(c.unfiled.map(a => a.id), [ACT_UNFILED]);
});

test('meetings to read: since the last run with a day of overlap, never more than three weeks', () => {
  const ms = [{ id: 'a', createdAt: '2026-11-01' }, { id: 'b', createdAt: '2026-12-10' }, { id: 'c', createdAt: '2026-12-19' }];
  assert.deepEqual(P.meetingsToRead(ms, { lastRunAt: '2026-12-20T07:00:00Z', today: '2026-12-21' }).map(m => m.id), ['c']);
  assert.deepEqual(P.meetingsToRead(ms, { today: '2026-12-21' }).map(m => m.id), ['b', 'c'], 'first run: two weeks');
});

// Claude's answer, including things the server must drop (an unknown item, a made-up action, a bad "with")
const claude = {
  items: [
    { itemId: I20, position: 'Posts changing to 50×15; S5 P02 returned B on 12 Dec.', blocker: null, sources: ['Stand-up 18 Dec'], changed: true,
      suggestions: [{ kind: 'note', text: 'Posts changing to 50×15', meetingId: M1 }, { kind: 'action', text: 'Re-issue with new posts', with: 'Axiom', due: 'soon', meetingId: M1 }] },
    { itemId: 'ffffffff-0000-0000-0000-000000000000', position: 'not ours', blocker: null },
  ],
  filing: [{ actionId: ACT_UNFILED, itemId: I20, why: 'ledger detail is BAL-111' }, { actionId: 'nope', itemId: I20 }],
  checks: [{ itemId: I51, text: 'Notes say with the DM, Notion has it with the Architect' }],
  unmatched: [{ meetingId: M1, text: 'Balustrade desk mesh A4.5 issue due today' }],
  meetings: [{ meetingId: M1, relevant: true, itemIds: [I20] }],
};
let sent = null;
const fakeClaude = async (url, opts) => {
  sent = JSON.parse(opts.body);
  // a streamed answer, as the API sends it: thinking first, then the JSON in pieces
  const text = JSON.stringify(claude), half = Math.floor(text.length / 2);
  const ev = [
    { type: 'message_start', message: { model: 'claude-test', usage: { input_tokens: 1234 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(0, half) } },
    { type: 'ping' },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: text.slice(half) } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 321 } },
    { type: 'message_stop' },
  ];
  return new Response(ev.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

test('a run: meetings read (other projects skipped), Claude asked, answer checked and stored', async () => {
  const doc = await P.runPositions(PID, { fetchImpl: fakeClaude, children });
  assert.match(sent.messages[0].content, /meetingId cccccccc-0000-0000-0000-000000000001 · EIT OH Team - Daily Stand Up/);
  assert.doesNotMatch(sent.messages[0].content, /Haldane/, 'a meeting filed to another project is not read');
  assert.equal(sent.tool_choice, undefined, 'no forced tool (not allowed with thinking models)');
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(sent.output_config.effort, 'medium');
  assert.equal(sent.stream, true);
  assert.equal(sent.output_config.format.schema.properties.items.items.additionalProperties, false, 'every object closed');
  assert.deepEqual(doc.items.map(i => i.itemId), [I20, I51], 'unknown item dropped; a skipped item still listed');
  const bal = doc.items[0];
  assert.equal(bal.suggestions[1].with, 'DM', 'a "with" outside the list (Axiom) falls back to DM');
  assert.equal(bal.suggestions[1].due, null, 'a due that is not a date is dropped');
  assert.deepEqual(doc.filing.map(f => [f.actionId, f.itemId]), [[ACT_UNFILED, I20]], 'filing for an unknown action dropped');
  assert.equal(doc.meetings.find(m => m.id === M1).relevant, true);
  assert.deepEqual(doc.usage, { input_tokens: 1234, output_tokens: 321 });
  assert.deepEqual(await P.getPositions(PID), doc);
});

test('ticking: a note goes to A&I on the item, the meeting is filed; filing links the action; dismiss hides', async () => {
  const calls = [];
  const write = { createAction: async b => { calls.push(['create', b]); return { id: 'new' }; }, updateRecord: async (db, id, b) => { calls.push(['update', db, id, b]); return {}; } };
  const doc = await P.getPositions(PID);
  const note = doc.items[0].suggestions[0], file = doc.filing[0];
  await P.decide({ projectId: PID, key: note.key, decision: 'accept' }, { write });
  await P.decide({ projectId: PID, key: file.key, decision: 'accept' }, { write });
  const r = await P.decide({ projectId: PID, key: doc.checks[0].key, decision: 'dismiss' }, { write });
  assert.deepEqual(calls[0], ['create', { itemId: I20, type: 'Note', text: 'Posts changing to 50×15', meetingId: M1 }]);
  assert.deepEqual(calls[1], ['update', 'meetings', M1, { set: { itemIds: [I20], projectIds: [PID] } }]);
  assert.deepEqual(calls[2], ['update', 'actions', ACT_UNFILED, { set: { itemIds: [I20] } }]);
  assert.equal(calls.length, 3, 'dismiss writes nothing');
  assert.deepEqual(Object.values(r.decided).map(x => x.decision), ['accept', 'accept', 'dismiss']);
  // an action with an edited "with" and due
  const act = doc.items[0].suggestions[1];
  await P.decide({ projectId: PID, key: act.key, decision: 'accept', edit: { with: 'DT', due: '2026-12-23' } }, { write });
  assert.deepEqual(calls[3][1], { itemId: I20, type: 'Action', text: 'Re-issue with new posts', bic: 'DT', personId: undefined, companyId: undefined, due: '2026-12-23', blocks: false, meetingId: M1 });
});

test('a second run keeps what was ticked, and reads only newer meetings', async () => {
  const before = await P.getPositions(PID);
  sent = null;
  const doc = await P.runPositions(PID, { fetchImpl: fakeClaude, children });
  assert.match(sent.messages[0].content, /Last run/);
  assert.deepEqual(doc.decided, before.decided);
});

test("without an API key the run won't start", async () => {
  const k = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  await assert.rejects(P.startPositions(PID), /ANTHROPIC_API_KEY/);
  process.env.ANTHROPIC_API_KEY = k;
});

test('correcting a line: kept on the list, passed to the next run, and kept unless the item has news', async () => {
  const r = await P.editLine({ projectId: PID, itemId: I51, position: 'F+P want a concealed pivot on LIN-825', blocker: '' });
  assert.equal(r.item.position, 'F+P want a concealed pivot on LIN-825');
  assert.equal(r.item.blocker, null, 'an empty blocker means none');
  assert.ok(r.item.edited);
  sent = null;
  const doc = await P.runPositions(PID, { fetchImpl: fakeClaude, children });
  assert.match(sent.messages[0].content, /"correctedByDM":true/);
  assert.match(sent.messages[0].content, /corrected by the DM/);
  const lin = doc.items.find(i => i.itemId === I51);
  assert.equal(lin.position, 'F+P want a concealed pivot on LIN-825', 'no news for it this run: the correction stays');
  assert.ok(lin.edited);
  await assert.rejects(P.editLine({ projectId: PID, itemId: 'nope' }), /not in the list/);
});

test("a suggestion's corrected text is what goes to Notion", async () => {
  const calls = [];
  const write = { createAction: async b => { calls.push(b); return {}; }, updateRecord: async () => ({}) };
  const doc = await P.getPositions(PID);
  const note = doc.items.find(i => i.itemId === I20).suggestions[0];
  await P.decide({ projectId: PID, key: note.key, decision: 'accept', edit: { text: 'Posts changing to 50×15 (not 15×50)' } }, { write });
  assert.equal(calls[0].text, 'Posts changing to 50×15 (not 15×50)');
});

test('a check moves onto an item as an editable note; a filing can go on another item', async () => {
  let doc = await P.getPositions(PID);
  const c = (doc.unmatched[0] || doc.checks[0]);
  const r = await P.decide({ projectId: PID, key: c.key, decision: 'move', edit: { itemId: I20 } });
  const n = r.items[0].suggestions.find(s => s.from === c.key);
  assert.equal(n.kind, 'note'); assert.equal(n.text, c.text);
  assert.equal(r.decided[c.key].decision, 'move');
  await assert.rejects(P.decide({ projectId: PID, key: c.key, decision: 'move', edit: { itemId: 'nope' } }), /Pick an item/);
  doc = await P.getPositions(PID);
  if (doc.filing?.length) {
    const sets = []; const write = { updateRecord: async (_t, id, b) => { sets.push(b.set.itemIds[0]); return {}; } };
    await P.decide({ projectId: PID, key: doc.filing[0].key, decision: 'accept', edit: { itemId: I51 } }, { write });
    assert.equal(sets[0], I51);
  }
});

test('a suggestion on the wrong item moves to the right one, edits kept, still to tick', async () => {
  let doc = await P.getPositions(PID);
  const from = doc.items.find(i => (i.suggestions || []).some(s => !doc.decided?.[s.key]));
  const s = from.suggestions.find(x => !doc.decided?.[x.key]);
  const to = doc.items.find(i => i.itemId !== from.itemId);
  const r = await P.decide({ projectId: PID, key: s.key, decision: 'move', edit: { itemId: to.itemId, text: 'Fixed wording' } });
  assert.ok(!r.items[0].suggestions.some(x => x.key === s.key), 'gone from the old item');
  const moved = r.items[1].suggestions.find(x => x.key === s.key);
  assert.equal(moved.text, 'Fixed wording'); assert.ok(!moved.itemId);
  assert.ok(!r.decided[s.key], 'not decided: it still needs ticking');
  const calls = []; const write = { createAction: async b => { calls.push(b); return {}; }, updateRecord: async () => ({}) };
  await P.decide({ projectId: PID, key: s.key, decision: 'accept' }, { write });
  assert.equal(calls[0].itemId, to.itemId); assert.equal(calls[0].text, 'Fixed wording');
});

test('a triage line files with item, type, text, who and due as set', async () => {
  const doc = await P.getPositions(PID);
  const open = doc.items.flatMap(i => i.suggestions || []);
  const calls = [], sets = [];
  const write = { createAction: async b => { calls.push(b); return {}; }, updateRecord: async (_t, id, b) => { sets.push(b.set); return {}; } };
  await P.decide({ projectId: PID, key: open[0].key, decision: 'accept', edit: { kind: 'blocker', text: 'Typed', itemId: I51, bic: 'DT', personId: 'dt-1', due: '2027-01-15' } }, { write });
  assert.deepEqual([calls[0].itemId, calls[0].type, calls[0].text, calls[0].bic, calls[0].personId, calls[0].due, calls[0].blocks], [I51, 'Action', 'Typed', 'DT', 'dt-1', '2027-01-15', true]);
  const chk = [...doc.unmatched, ...doc.checks].find(c => !c.itemId);
  if (chk) {
    await assert.rejects(P.decide({ projectId: PID, key: chk.key, decision: 'accept', edit: { kind: 'note' } }, { write }), /Pick an item/);
    await P.decide({ projectId: PID, key: chk.key, decision: 'accept', edit: { kind: 'note', itemId: I20 } }, { write });
    assert.equal(calls.at(-1).type, 'Note'); assert.equal(calls.at(-1).itemId, I20);
  }
});
