import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.HUB_STORE = 'file';
process.env.HUB_CACHE_DIR = mkdtempSync(join(tmpdir(), 'ask-'));
process.env.ANTHROPIC_API_KEY = 'test';
delete process.env.URL;

const { getHubStore } = await import('../hub-core/store.js');
const { snapKey } = await import('../hub-core/config.js');
const A = await import('../hub-core/ask.js');
const { KEY } = await import('../hub-core/positions.js');

const PID = 'aaaaaaaa-0000-0000-0000-000000000367', I1 = 'bbbbbbbb-0000-0000-0000-000000000051';
const rows = {
  projects: [{ id: PID, title: '24-367 - EIT Observatory Hall', status: 'In Progress' }, { id: 'old', title: 'Old job', status: 'Complete' }],
  tasks: [{ id: I1, title: '051 LIN-825 Access door', status: 'Awaiting Approval', bic: 'Architect', projectId: PID, dtIds: ['p2'], blocker: ['Design info'], dates: {} }],
  actions: [{ id: 'a1', number: 41, title: 'F+P to confirm pivot', bic: 'Architect', itemIds: [I1], due: '2027-01-08' }, { id: 'a2', number: 42, title: 'Loose note', type: 'Note', itemIds: [] }],
  team: [{ id: 'p2', title: 'Xavi Querol', role: 'DT' }], suppliers: [], drawings: [], submissions: [], rfis: [], variations: [],
};
const store = await getHubStore();
for (const [db, r] of Object.entries(rows)) await store.setJSON(snapKey(db), { syncedAt: new Date().toISOString(), rows: r });
await store.setJSON(KEY(PID), { asOf: '2026-12-22', items: [{ itemId: I1, position: 'F+P want a concealed pivot', blocker: 'F+P decision' }] });

let sent = null;
const fake = async (_url, init) => {
  sent = JSON.parse(init.body);
  const ev = [{ type: 'message_start', message: { model: 'm', usage: {} } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify({ answer: 'With the Architect: F+P to confirm the pivot (ACT-041), due Fri 8 Jan.', itemIds: [I1, 'made-up'] }) } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } }];
  return new Response(ev.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));
};

test('context: live projects only, positions, people, refs, loose actions', async () => {
  const { text } = await A.askContext({ projectId: PID });
  const d = JSON.parse(text);
  assert.equal(d.projects.length, 1);
  const it = d.projects[0].items[0];
  assert.equal(it.position, 'F+P want a concealed pivot');
  assert.equal(it.dt, 'Xavi Querol');
  assert.equal(it.actions[0].ref, 'ACT-041');
  assert.equal(d.actionsOnNoItem[0].ref, 'ACT-042');
});

test('a question is answered from the data; made-up ids dropped; data cached; history passed', async () => {
  const { id } = await A.startAsk({ q: "What's blocking 051?", projectId: PID, history: [{ q: 'hi', answer: 'hello' }] });
  // locally it runs inline
  const r = await A.runAsk(id, { fetchImpl: fake });
  assert.equal(r.status, 'done');
  assert.match(r.answer, /ACT-041/);
  assert.deepEqual(r.itemIds, [I1]);
  assert.equal(sent.system[1].cache_control.type, 'ephemeral');
  assert.equal(sent.messages.length, 3);
  assert.equal(sent.output_config.effort, 'low');
  const got = await A.getAsk(id);
  assert.equal(got.status, 'done'); assert.ok(!got.history);
  await assert.rejects(A.startAsk({ q: '  ' }), /Ask a question/);
});
