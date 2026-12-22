// The Ask box: a plain question about the live projects, answered by Claude from the Hub's own data
// (the cached Notion snapshots plus each project's latest Triage › Positions run). Read only: it
// never writes to Notion.
//
//   POST /api/ask          { q, projectId?, history?: [{ q, answer }] } → { id }   starts an answer
//   GET  /api/ask/:id      → { id, q, status: running|done|error, answer, itemIds, error }
//
// Answers can take longer than a normal Netlify function may run, so on Netlify the work happens in
// the ask-background function and the page polls; locally it runs inline. The data sent to Claude
// is the same for every question until the snapshots change, so it is marked for prompt caching:
// follow-ups cost a fraction of the first question.
import { randomUUID } from 'node:crypto';
import { getSnapshots } from './read.js';
import { getHubStore } from './store.js';
import { londonToday } from './derive.js';
import { gather, KEY as POSITIONS_KEY } from './positions.js';
import { claudeJSON } from './claude.js';

const DBS = ['projects', 'tasks', 'drawings', 'submissions', 'rfis', 'variations', 'actions', 'team', 'suppliers'];
const JOB = id => `ask/${id}`;
const MAX_CONTEXT = 350_000; // characters; past this, other projects are cut to one line per item
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const bare = id => String(id || '').replace(/-/g, '').toLowerCase();

const SYSTEM = `You answer the Design Manager's questions about his live joinery fit-out projects, from the Hub data below (Notion records and the latest Triage positions, which were worked out from records and meeting notes).
Rules:
- Answer only from the data. If it doesn't say, say so plainly and say what would tell him. Never guess dates, names or numbers.
- Be brief: a direct answer first, then the few facts behind it. Under about 120 words unless he asks for a list. Plain text; short "- " bullets for lists.
- Name things as the data does: item names (e.g. "051 LIN-825 Access door"), ACT/RFI/VC refs, drawing numbers, people's names.
- "with" is the Ball in Court. DM is him (Greig Fensome). Axiom is never a Ball in Court.
- Dates as "Mon 12 Jan". UK English.
- In itemIds list the ids of the items your answer is about (at most 8), so he can open them.`;

const SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    itemIds: { type: 'array', items: { type: 'string' } },
  },
  required: ['answer', 'itemIds'],
};

// The data Claude reads: every In Progress project, its live items with their records and latest
// position, plus open notes/actions on no item.
export async function askContext({ projectId, today = londonToday() } = {}) {
  const snaps = await getSnapshots(DBS);
  const rows = Object.fromEntries(Object.entries(snaps).map(([k, v]) => [k, v?.rows || []]));
  const store = await getHubStore();
  const people = new Map((rows.team || []).map(p => [bare(p.id), p.title]));
  const companies = new Map((rows.suppliers || []).map(c => [bare(c.id), c.title]));
  const actions = new Map((rows.actions || []).map(a => [bare(a.id), a]));
  const who = a => [a.bic, people.get(bare(a.personIds?.[0])), companies.get(bare(a.companyIds?.[0]))].filter(Boolean).join(' · ') || undefined;
  const live = (rows.projects || []).filter(p => !p.archived && /^in progress$/i.test(p.status || ''))
    .sort((a, b) => (bare(b.id) === bare(projectId)) - (bare(a.id) === bare(projectId)));

  const projects = [];
  for (const p of live) {
    const g = gather(rows, p.id, { today });
    const pos = await store.getJSON(POSITIONS_KEY(p.id)).catch(() => null);
    const line = new Map((pos?.items || []).map(i => [bare(i.itemId), i]));
    const tasks = new Map((rows.tasks || []).map(t => [bare(t.id), t]));
    projects.push({
      id: p.id, project: p.title, current: bare(p.id) === bare(projectId) || undefined, positionsAsOf: pos?.asOf,
      items: g.items.map(i => ({
        ...i,
        dt: (tasks.get(bare(i.id))?.dtIds || []).map(d => people.get(bare(d))).filter(Boolean).join(', ') || undefined,
        position: line.get(bare(i.id))?.position, positionBlocker: line.get(bare(i.id))?.blocker || undefined,
        actions: i.actions.map(a => { const r = actions.get(bare(a.id)); return { ref: r ? `ACT-${String(r.number ?? '?').padStart(3, '0')}` : undefined, ...a, id: undefined, with: r ? who(r) : a.with }; }),
      })),
    });
  }
  const unfiled = (rows.actions || []).filter(a => !a.archived && !a.done && !(a.itemIds || []).length)
    .map(a => ({ ref: `ACT-${String(a.number ?? '?').padStart(3, '0')}`, type: a.type, text: a.title, with: who(a), due: a.due, received: a.received }));

  let data = { today, projects, actionsOnNoItem: unfiled };
  if (JSON.stringify(data).length > MAX_CONTEXT) {
    data = { ...data, projects: projects.map(p => (p.current ? p : { ...p, items: p.items.map(i => ({ id: i.id, name: i.name, status: i.status, with: i.with, blocker: i.blocker, position: i.position })) })) };
  }
  return { text: JSON.stringify(data), itemIds: new Set(projects.flatMap(p => p.items.map(i => bare(i.id)))) };
}

export async function answer({ q, projectId, history = [] }, opts = {}) {
  const ctx = await askContext({ projectId });
  const turns = (history || []).slice(-3).flatMap(h => [{ role: 'user', content: String(h.q) }, { role: 'assistant', content: JSON.stringify({ answer: h.answer, itemIds: [] }) }]);
  const { out, usage } = await claudeJSON({
    system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: `Hub data:\n${ctx.text}`, cache_control: { type: 'ephemeral' } }],
    schema: SCHEMA, effort: process.env.ANTHROPIC_ASK_EFFORT || 'low', maxTokens: 16000,
    messages: [...turns, { role: 'user', content: String(q) }],
  }, opts);
  return { answer: String(out.answer || '').trim(), itemIds: [...new Set((out.itemIds || []).filter(i => ctx.itemIds.has(bare(i))))].slice(0, 8), usage };
}

export async function startAsk(body, { fetchImpl = fetch } = {}) {
  const q = String(body?.q || '').trim().slice(0, 1000);
  if (!q) throw fail('Ask a question');
  if (!process.env.ANTHROPIC_API_KEY) throw fail('Add ANTHROPIC_API_KEY on Netlify first (Site configuration › Environment variables).', 503);
  const id = randomUUID();
  const job = { id, q, projectId: body.projectId || null, history: (body.history || []).slice(-3).map(h => ({ q: String(h.q || '').slice(0, 1000), answer: String(h.answer || '').slice(0, 4000) })), status: 'running', at: new Date().toISOString() };
  const store = await getHubStore();
  await store.setJSON(JOB(id), job);
  if (process.env.URL && !process.env.HUB_POSITIONS_INLINE) {
    const r = await fetchImpl(`${process.env.URL}/.netlify/functions/ask-background`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.HUB_SYNC_KEY && { 'x-hub-sync-key': process.env.HUB_SYNC_KEY }) },
      body: JSON.stringify({ id }),
    });
    if (r.status !== 202 && !r.ok) throw fail(`Could not start the answer (${r.status})`, 502);
    return { id };
  }
  await runAsk(id, { fetchImpl });
  return { id };
}

export async function runAsk(id, opts = {}) {
  const store = await getHubStore();
  const job = await store.getJSON(JOB(id));
  if (!job) return null;
  try {
    const r = await answer(job, opts);
    const done = { ...job, status: 'done', answer: r.answer, itemIds: r.itemIds, usage: r.usage, doneAt: new Date().toISOString() };
    await store.setJSON(JOB(id), done);
    return done;
  } catch (e) {
    const bad = { ...job, status: 'error', error: e.message };
    await store.setJSON(JOB(id), bad);
    return bad;
  }
}

export async function getAsk(id) {
  if (!/^[0-9a-f-]{36}$/.test(String(id))) throw fail('No such question', 404);
  const job = await (await getHubStore()).getJSON(JOB(id));
  if (!job) throw fail('No such question', 404);
  const { history: _h, usage: _u, ...out } = job;
  return out;
}
