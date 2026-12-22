// Triage › Positions: each live item's position and blocker, worked out by Claude from the project's
// Notion records and the meeting notes since the last run, the way the 18 Dec 2026 list was made in a
// chat. Meeting notes in the Meetings DB are often not filed to a project or item, so Claude matches
// what was said to items, and what it can't match is listed for checking.
//
// What it finds that isn't in Notion yet comes back as suggestions (a note, an action, a blocker, or
// an unfiled action to file on an item). Nothing is written until the DM ticks one in Triage.
//
// A run takes a minute or two, so it happens in a background function (positions-background); the
// result is kept in the Hub's blob store under positions/<projectId> and read by the page.

import { createHash } from 'node:crypto';
import { getSnapshots } from './read.js';
import { getHubStore } from './store.js';
import { DONE_ITEM_STATUSES, OPEN_RFI_STATUSES, londonToday, addDays } from './derive.js';
import { meetingText } from './meeting-text.js';

export const KEY = projectId => `positions/${bare(projectId)}`;
const MEETING_KEY = id => `positions/meeting/${bare(id)}`;
const fail = (msg, status) => Object.assign(new Error(msg), { status });
const bare = id => String(id || '').replace(/-/g, '').toLowerCase();
const same = (a, b) => bare(a) === bare(b);
const BICS = ['DM', 'DT', 'Project Team', 'Production', 'Site', 'Supplier', 'Document Control', 'Contractor', 'Consultant', 'Architect', 'Client'];
const LOOKBACK_DAYS = 14;      // meetings read on a first run
const MAX_MEETING_DAYS = 21;   // never further back than this
const STALE_RUN_MS = 20 * 60_000;

// ── Gathering ────────────────────────────────────────────────────────────────
// Everything Claude needs about one project, from the snapshots, in a compact form.
export function gather(rows, projectId, { today = londonToday() } = {}) {
  const items = (rows.tasks || []).filter(t => !t.archived && same(t.projectId, projectId) && !DONE_ITEM_STATUSES.has(t.status));
  const ids = new Set(items.map(i => bare(i.id)));
  const on = r => (r.itemIds || []).some(i => ids.has(bare(i)));
  const byItem = (list, f) => { const m = new Map(); for (const r of list) for (const i of r.itemIds || []) if (ids.has(bare(i))) { const k = bare(i); if (!m.has(k)) m.set(k, []); m.get(k).push(f(r)); } return m; };

  const drawings = byItem((rows.drawings || []).filter(d => !d.archived && !d.withdrawn && on(d)), d => ({
    no: d.title, stage: d.stage, rev: d.rev, status: d.status, track: d.track || undefined,
    s4: d.s4?.status ? `${d.s4.status}${d.s4.statusDate ? ' ' + d.s4.statusDate : ''}` : undefined,
    s5: d.s5?.status ? `${d.s5.status}${d.s5.statusDate ? ' ' + d.s5.statusDate : ''}` : undefined,
    c01: d.c01?.signOff ? `signed off ${d.c01.signOff}` : undefined,
  }));
  // the latest submission of each stage/revision per item, with where it sits
  const subs = byItem((rows.submissions || []).filter(s => !s.archived && on(s)), s => ({
    stage: s.stage, rev: s.revision, qa: s.qaRound, status: s.status, bic: s.bic, grade: s.grade, dmAction: s.dmAction,
    submitted: s.submitted, issued: s.issued, blocked: s.blocked || undefined, drawings: (s.drawingIds || []).length,
  }));
  const rfis = byItem((rows.rfis || []).filter(r => !r.archived && OPEN_RFI_STATUSES.has(r.status) && on(r)), r => ({
    ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title, status: r.status, with: r.tbcBy || r.bic, stopsWork: r.stopsWork || undefined, raised: r.raised, due: r.due,
  }));
  const vcs = byItem((rows.variations || []).filter(v => !v.archived && !/instruction received|rejected|withdrawn|closed|omitted/i.test(v.status || '') && on(v)), v => ({
    ref: v.code, title: v.title, status: v.status, with: v.bic || (v.tbcBy || []).join('/'), requested: v.requested,
  }));
  const actions = byItem((rows.actions || []).filter(a => !a.archived && !a.done && on(a)), a => ({
    id: a.id, type: a.type, text: a.title, with: a.bic, due: a.due, blocks: a.blocks || undefined, received: a.received,
  }));
  // Open actions on no item (often copied from a meeting by Make): candidates for filing
  const since = addDays(today, -30);
  const unfiled = (rows.actions || []).filter(a => !a.archived && !a.done && !(a.itemIds || []).length && (a.received || a.createdAt || '').slice(0, 10) >= since)
    .map(a => ({ id: a.id, text: a.title, with: a.bic, received: a.received || (a.createdAt || '').slice(0, 10) }));

  return {
    items: items.map(i => ({
      id: i.id, name: i.title, status: i.status, with: i.bic,
      blocker: [...(i.blocker || []), i.blockerNote].filter(Boolean).join(' — ') || undefined,
      due: { s4: i.dates?.sub1, s5: i.dates?.sub2, construction: i.dates?.constrSub, production: i.dates?.production, install: i.dates?.install },
      drawings: drawings.get(bare(i.id)) || [], submissions: (subs.get(bare(i.id)) || []).sort((a, b) => String(b.submitted).localeCompare(String(a.submitted))).slice(0, 6),
      rfis: rfis.get(bare(i.id)) || [], variations: vcs.get(bare(i.id)) || [], actions: actions.get(bare(i.id)) || [],
    })),
    unfiled,
  };
}

// The meetings to read: since the last run (a day of overlap), at most three weeks back
export function meetingsToRead(meetings, { lastRunAt, today = londonToday() } = {}) {
  const floor = addDays(today, -MAX_MEETING_DAYS);
  const from = lastRunAt ? addDays(lastRunAt.slice(0, 10), -1) : addDays(today, -LOOKBACK_DAYS);
  const start = from < floor ? floor : from;
  return (meetings || []).filter(m => !m.archived && ((m.date || m.createdAt || '').slice(0, 10) >= start || (m.editedAt || '').slice(0, 10) >= start))
    .sort((a, b) => String(a.date || a.createdAt).localeCompare(String(b.date || b.createdAt)));
}

// ── Claude ───────────────────────────────────────────────────────────────────
const SYSTEM = `You keep the Design Manager's list of item positions and blockers for one construction fit-out project.
The DM ("DM", Greig) runs drawing design and approvals for the client company; DTs are his design technicians.
You get the project's live items from Notion (status, who holds it, programme dates, drawings, submissions, open RFIs, variations and actions) and the notes of recent meetings.
Meeting notes are mostly not filed to an item: match what was said to items yourself, by item number, name, element code (e.g. BAL-111, LIN-826, FX-564), drawing number or subject.

For every live item give:
- position: where it stands now, in at most 25 words. Lead with the latest fact, with its date when you have one.
- blocker: what stops it moving and who holds it ("F+P: hinge decision since 9 Dec"), or null when nothing does.
- sources: short labels of what you used ("Stand-up 18 Dec", "RFI-012", "Submission S5 P02").
- changed: true when a meeting since the last run says something new about it.
- suggestions: only facts from the meetings that Notion doesn't hold yet. kind "note" (a decision or fact for the item's history), "action" (someone has to do something; with: who holds it, due if a date was given) or "blocker" (an action that stops the item). Never suggest what an open action already says. Each names the meeting it came from (meetingId).
Also give:
- filing: open actions on no item that clearly belong to one of these items (actionId, itemId).
- checks: places where the notes and Notion disagree, or you had to guess (as on: "Flooring 010: notes say with the DM, Notion has it with F+P since 15 Dec"). Short, one per point.
- unmatched: points in the meetings that look like they're about this project but that you can't tie to an item.
- meetings: for each meeting, whether it's about this project (relevant) and which items it discussed.
Rules: state only what the records or notes say; never invent dates, people or numbers. "with" values must be one of: ${BICS.join(', ')} (never Axiom). Use UK English. Leave out meetings about other projects.`;

const SCHEMA = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: {
      itemId: { type: 'string' }, position: { type: 'string' }, blocker: { type: ['string', 'null'] },
      sources: { type: 'array', items: { type: 'string' } }, changed: { type: 'boolean' },
      suggestions: { type: 'array', items: { type: 'object', properties: {
        kind: { type: 'string', enum: ['note', 'action', 'blocker'] }, text: { type: 'string' },
        with: { type: ['string', 'null'] }, due: { type: ['string', 'null'], description: 'YYYY-MM-DD' }, meetingId: { type: ['string', 'null'] },
      }, required: ['kind', 'text'] } },
    }, required: ['itemId', 'position', 'blocker'] } },
    filing: { type: 'array', items: { type: 'object', properties: { actionId: { type: 'string' }, itemId: { type: 'string' }, why: { type: 'string' } }, required: ['actionId', 'itemId'] } },
    checks: { type: 'array', items: { type: 'object', properties: { itemId: { type: ['string', 'null'] }, text: { type: 'string' } }, required: ['text'] } },
    unmatched: { type: 'array', items: { type: 'object', properties: { meetingId: { type: ['string', 'null'] }, text: { type: 'string' } }, required: ['text'] } },
    meetings: { type: 'array', items: { type: 'object', properties: { meetingId: { type: 'string' }, relevant: { type: 'boolean' }, itemIds: { type: 'array', items: { type: 'string' } } }, required: ['meetingId', 'relevant'] } },
  },
  required: ['items', 'checks', 'unmatched', 'filing', 'meetings'],
};

// A streamed Messages response, put back together: { content: [{type:'text', text}], stop_reason, usage, model }
async function readStream(res) {
  const out = { content: [], stop_reason: null, usage: {}, model: null, error: null };
  const handle = ev => {
    if (ev.type === 'message_start') { out.model = ev.message?.model; Object.assign(out.usage, ev.message?.usage || {}); }
    else if (ev.type === 'content_block_start') out.content[ev.index] = { type: ev.content_block?.type, text: ev.content_block?.text || '' };
    else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { (out.content[ev.index] ||= { type: 'text', text: '' }).text += ev.delta.text; }
    else if (ev.type === 'message_delta') { out.stop_reason = ev.delta?.stop_reason ?? out.stop_reason; Object.assign(out.usage, ev.usage || {}); }
    else if (ev.type === 'error') out.error = ev.error || { message: 'stream error' };
  };
  const dec = new TextDecoder(); let buf = '';
  const lines = chunk => { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line.startsWith('data:')) { try { handle(JSON.parse(line.slice(5))); } catch { /* keep-alive */ } } } };
  if (res.body?.getReader) { const r = res.body.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; lines(dec.decode(value, { stream: true })); } }
  else lines(await res.text());
  lines('\n');
  out.content = out.content.filter(Boolean);
  return out;
}

// Structured outputs want every object closed: no properties beyond the ones listed
const strictSchema = node => {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (!node || typeof node !== 'object') return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strictSchema(v)]));
  if (out.type === 'object' && out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
};

export async function askClaude({ project, today, context, meetings, previous }, { fetchImpl = fetch, key = process.env.ANTHROPIC_API_KEY, model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' } = {}) {
  if (!key) throw Object.assign(new Error('ANTHROPIC_API_KEY is not set on Netlify'), { status: 503 });
  const user = [
    `Project: ${project}. Today: ${today}.`,
    previous ? `Last run ${previous.asOf}. Its positions, for what has changed:\n${JSON.stringify(previous.items.map(i => ({ itemId: i.itemId, position: i.position, blocker: i.blocker, ...(i.edited && { correctedByDM: true }) })))}` : 'This is the first run.',
    previous?.items?.some(i => i.edited) ? 'Lines marked correctedByDM were corrected by the DM (meeting transcripts mishear names, numbers and codes): treat them as right, keep their wording unless a later meeting or record changes the position, and use their spellings.' : '',
    `Live items and their records:\n${JSON.stringify(context.items)}`,
    `Open actions on no item:\n${JSON.stringify(context.unfiled)}`,
    `Meetings since the last run (${meetings.length}):`,
    ...meetings.map(m => `--- meetingId ${m.id} · ${m.title || 'Untitled'} · ${m.date}\n${m.text}`),
  ].join('\n\n');
  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      // Structured output: the answer is JSON in this shape. (Forcing a tool call isn't allowed with
      // models that think first, such as Sonnet 5.5; a structured output is, and thinking stays free.)
      // Thinking counts towards max_tokens on Sonnet 5.5, so leave plenty; medium effort is enough to
      // read notes and match them to items. Streamed, so a long answer doesn't outlast the wait for a reply.
      model, max_tokens: 64000, system: SYSTEM, stream: true,
      output_config: { effort: process.env.ANTHROPIC_EFFORT || 'medium', format: { type: 'json_schema', schema: strictSchema(SCHEMA) } },
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw Object.assign(new Error(`Claude: ${e.error?.message || res.status}`), { status: 502 }); }
  const j = await readStream(res);
  if (j.error) throw Object.assign(new Error(`Claude: ${j.error.message || 'stream error'}`), { status: 502 });
  if (j.stop_reason === 'max_tokens') throw Object.assign(new Error('Claude ran out of room for the answer; try again'), { status: 502 });
  let out = null;
  try { out = JSON.parse((j.content || []).filter(c => c.type === 'text').map(c => c.text).join('')); } catch { /* not JSON */ }
  if (!out) throw Object.assign(new Error('Claude returned no positions'), { status: 502 });
  return { out, usage: j.usage || null, model: j.model || model };
}

// ── Checking what came back ──────────────────────────────────────────────────
// Ids Claude gives must be ones it was shown; suggestions get a stable key for ticking.
const keyOf = (...parts) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);
export function settle(out, { context, meetings, rows }) {
  const itemIds = new Map(context.items.map(i => [bare(i.id), i]));
  const actionIds = new Map((rows.actions || []).map(a => [bare(a.id), a]));
  const meetingIds = new Map(meetings.map(m => [bare(m.id), m]));
  const okWith = w => (BICS.includes(w) ? w : null);
  const okDay = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null);
  const mtg = id => (id && meetingIds.has(bare(id)) ? meetingIds.get(bare(id)).id : null);
  const items = [];
  for (const x of out.items || []) {
    const it = itemIds.get(bare(x.itemId)); if (!it) continue;
    items.push({
      itemId: it.id, name: it.name, status: it.status,
      position: String(x.position || '').trim(), blocker: x.blocker ? String(x.blocker).trim() : null,
      sources: (x.sources || []).map(String).slice(0, 6), changed: !!x.changed,
      suggestions: (x.suggestions || []).filter(s => ['note', 'action', 'blocker'].includes(s.kind) && String(s.text || '').trim()).map(s => ({
        key: keyOf('s', it.id, s.kind, s.text), kind: s.kind, text: String(s.text).trim(),
        with: s.kind === 'note' ? null : okWith(s.with) || 'DM', due: okDay(s.due), meetingId: mtg(s.meetingId),
      })),
    });
  }
  // every live item gets a line, even one Claude skipped
  for (const it of context.items) if (!items.some(x => same(x.itemId, it.id))) items.push({ itemId: it.id, name: it.name, status: it.status, position: '', blocker: it.blocker || null, sources: [], changed: false, suggestions: [] });
  items.sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true }));
  const filing = (out.filing || []).filter(f => actionIds.has(bare(f.actionId)) && itemIds.has(bare(f.itemId)) && !(actionIds.get(bare(f.actionId)).itemIds || []).length)
    .map(f => ({ key: keyOf('f', f.actionId, f.itemId), actionId: actionIds.get(bare(f.actionId)).id, itemId: itemIds.get(bare(f.itemId)).id, action: actionIds.get(bare(f.actionId)).title, item: itemIds.get(bare(f.itemId)).name, why: f.why || '' }));
  return {
    items, filing,
    checks: (out.checks || []).map(c => ({ key: keyOf('c', c.text), itemId: c.itemId && itemIds.has(bare(c.itemId)) ? itemIds.get(bare(c.itemId)).id : null, text: String(c.text || '').trim() })).filter(c => c.text),
    unmatched: (out.unmatched || []).map(u => ({ key: keyOf('u', u.text), meetingId: mtg(u.meetingId), text: String(u.text || '').trim() })).filter(u => u.text),
    meetings: meetings.map(m => {
      const t = (out.meetings || []).find(x => same(x.meetingId, m.id));
      return { id: m.id, title: m.title, date: m.date, url: m.url, relevant: t ? !!t.relevant : null, itemIds: (t?.itemIds || []).filter(i => itemIds.has(bare(i))).map(i => itemIds.get(bare(i)).id), empty: !m.text };
    }),
  };
}

// ── Running ──────────────────────────────────────────────────────────────────
export async function getPositions(projectId) {
  if (!projectId) throw fail('Which project?', 400);
  const doc = await (await getHubStore()).getJSON(KEY(projectId));
  if (doc?.running && Date.now() - Date.parse(doc.running) > STALE_RUN_MS) doc.running = null; // a run that never finished
  return doc || { projectId, none: true };
}

// Marks the run as started and hands it to the background function (or runs it here, locally)
export async function startPositions(projectId, { fetchImpl = fetch } = {}) {
  if (!projectId) throw fail('Which project?', 400);
  if (!process.env.ANTHROPIC_API_KEY) throw fail('Add ANTHROPIC_API_KEY on Netlify first (Site configuration › Environment variables).', 503);
  const store = await getHubStore();
  const doc = (await store.getJSON(KEY(projectId))) || { projectId };
  if (doc.running && Date.now() - Date.parse(doc.running) < STALE_RUN_MS) return { ...doc, alreadyRunning: true };
  await store.setJSON(KEY(projectId), { ...doc, running: new Date().toISOString(), error: null });
  if (process.env.URL && !process.env.HUB_POSITIONS_INLINE) {
    const r = await fetchImpl(`${process.env.URL}/.netlify/functions/positions-background`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.HUB_SYNC_KEY && { 'x-hub-sync-key': process.env.HUB_SYNC_KEY }) },
      body: JSON.stringify({ projectId }),
    });
    if (r.status !== 202 && !r.ok) { await store.setJSON(KEY(projectId), { ...doc, running: null, error: `Could not start the run (${r.status})` }); throw fail(`Could not start the run (${r.status})`, 502); }
    return { ...doc, running: true };
  }
  return runPositions(projectId);
}

export async function runPositions(projectId, { fetchImpl = fetch, children } = {}) {
  const store = await getHubStore();
  const prev = (await store.getJSON(KEY(projectId))) || { projectId };
  try {
    const snaps = await getSnapshots(['tasks', 'drawings', 'submissions', 'rfis', 'variations', 'actions', 'meetings', 'projects']);
    const rows = Object.fromEntries(Object.entries(snaps).map(([k, v]) => [k, v.rows]));
    const today = londonToday();
    const project = (rows.projects || []).find(p => same(p.id, projectId));
    if (!project) throw Object.assign(new Error('Project not found in the Hub'), { status: 404 });
    const context = gather(rows, projectId, { today });
    // Meetings: those since the last run, read from Notion (cached by when they were last edited)
    const meetings = [];
    for (const m of meetingsToRead(rows.meetings, { lastRunAt: prev.generatedAt, today })) {
      if ((m.projectIds || []).length && !(m.projectIds || []).some(p => same(p, projectId))) continue; // filed to another project
      const cacheKey = MEETING_KEY(m.id);
      let cached = await store.getJSON(cacheKey);
      if (!cached || cached.editedAt !== m.editedAt) {
        const { text, status } = await meetingText(m.id, children ? { children } : undefined);
        cached = { editedAt: m.editedAt, text, status };
        await store.setJSON(cacheKey, cached);
      }
      if (!cached.text) continue;
      meetings.push({ id: m.id, title: m.title, date: (m.date || m.createdAt || '').slice(0, 10), url: m.url, text: cached.text });
    }
    const { out, usage, model } = await askClaude({ project: project.title, today, context, meetings, previous: prev.items ? prev : null }, { fetchImpl });
    const settled = settle(out, { context, meetings, rows });
    // a line the DM corrected stays as corrected unless Claude has something newer for that item
    for (const it of settled.items) {
      const was = prev.items?.find(x => same(x.itemId, it.itemId));
      if (was?.edited && !it.changed) Object.assign(it, { position: was.position, blocker: was.blocker, edited: was.edited });
    }
    const doc = {
      projectId, project: project.title, asOf: today, generatedAt: new Date().toISOString(), model, usage,
      ...settled, decided: prev.decided || {}, running: null, error: null,
    };
    await store.setJSON(KEY(projectId), doc);
    return doc;
  } catch (err) {
    console.error('[positions]', projectId, err);
    await store.setJSON(KEY(projectId), { ...prev, running: null, error: err.message });
    throw err;
  }
}

// ── Correcting a line ────────────────────────────────────────────────────────
// The DM's own wording for an item's position or blocker (transcripts mishear). Kept on this run's
// list and passed to the next run as right.
export async function editLine(body) {
  const { projectId, itemId } = body || {};
  if (!projectId || !itemId) throw fail('projectId and itemId are needed', 400);
  const store = await getHubStore();
  const doc = await store.getJSON(KEY(projectId));
  const it = doc?.items?.find(i => same(i.itemId, itemId));
  if (!it) throw fail('That item is not in the list', 404);
  if ('position' in body) it.position = String(body.position || '').trim();
  if ('blocker' in body) it.blocker = String(body.blocker || '').trim() || null;
  it.edited = new Date().toISOString();
  await store.setJSON(KEY(projectId), doc);
  return { ok: true, item: it };
}

// ── Ticking a suggestion ─────────────────────────────────────────────────────
// accept: write it to Notion (an A&I note or action on the item, or file an unfiled action), and tag
// the meeting it came from with the project and item, so it's filed from then on. dismiss: hide it.
export async function decide(body, { write } = {}) {
  const { projectId, key, decision, edit } = body || {};
  if (!projectId || !key || !['accept', 'dismiss', 'move'].includes(decision)) throw fail('projectId, key and decision (accept, dismiss or move) are needed', 400);
  const store = await getHubStore();
  const doc = await store.getJSON(KEY(projectId));
  if (!doc) throw fail('No positions for that project yet', 404);
  const sugg = doc.items?.flatMap(i => (i.suggestions || []).map(s => ({ ...s, itemId: i.itemId }))).find(s => s.key === key);
  const file = doc.filing?.find(f => f.key === key);
  const other = doc.checks?.find(c => c.key === key) || doc.unmatched?.find(u => u.key === key);
  if (!sugg && !file && !other) throw fail('That suggestion is no longer in the list', 404);
  let result = null;
  // move: a "Please check" or not-matched point becomes a note on the item you pick, to edit and tick there
  // move a suggestion that sits on the wrong item to the right one (keeping any edits), still to tick
  if (decision === 'move' && sugg) {
    const fresh = (await store.getJSON(KEY(projectId))) || doc;
    const from = fresh.items.find(i => same(i.itemId, sugg.itemId));
    const into = fresh.items.find(i => same(i.itemId, edit?.itemId));
    if (!into) throw fail('Pick an item on this list to move it to', 400);
    if (into === from) return { ok: true, decided: fresh.decided || {}, items: [into] };
    const moving = from.suggestions.find(x => x.key === key);
    const { itemId: _i, ...rest } = edit || {};
    from.suggestions = from.suggestions.filter(x => x.key !== key);
    into.suggestions = [...(into.suggestions || []), { ...moving, ...rest, movedFrom: from.itemId }];
    await store.setJSON(KEY(projectId), fresh);
    return { ok: true, decided: fresh.decided || {}, items: [from, into] };
  }
  if (decision === 'move') {
    const target = doc.items?.find(i => same(i.itemId, edit?.itemId));
    if (!other || !target) throw fail('Pick an item on this list to move it to', 400);
    const text = String(edit?.text || other.text).trim();
    const moved = { key: keyOf('m', key, target.itemId), kind: 'note', text, with: 'DM', due: null, meetingId: other.meetingId || null, from: key };
    const fresh = (await store.getJSON(KEY(projectId))) || doc;
    const into = fresh.items.find(i => same(i.itemId, target.itemId));
    into.suggestions = [...(into.suggestions || []).filter(x => x.key !== moved.key), moved];
    fresh.decided = { ...(fresh.decided || {}), [key]: { decision, at: new Date().toISOString(), itemId: target.itemId } };
    await store.setJSON(KEY(projectId), fresh);
    return { ok: true, decided: fresh.decided, items: [into] };
  }
  if (decision === 'accept') {
    const w = write || await import('./write.js');
    // The triage line as you left it: type, text, item (any project), who (Ball in Court + person), due
    const e = edit || {};
    if (sugg || other) {
      const base = sugg || { kind: 'note', text: other.text, itemId: other.itemId, meetingId: other.meetingId };
      const kind = e.kind || base.kind;
      const itemId = e.itemId || base.itemId;
      if (!itemId) throw fail('Pick an item first', 400);
      const bic = e.bic || (BICS.includes(e.with || base.with) ? (e.with || base.with) : 'DM');
      result = await w.createAction({
        itemId, type: kind === 'note' ? 'Note' : 'Action', text: e.text || base.text,
        ...(kind !== 'note' && { bic, personId: e.personId || undefined, companyId: e.companyId || undefined, due: e.due || base.due || undefined, blocks: kind === 'blocker' }),
        meetingId: base.meetingId || undefined,
      });
      if (base.meetingId) await tagMeeting(w, base.meetingId, projectId, itemId);
    } else if (file) {
      const set = { itemIds: [e.itemId || file.itemId] };
      if (e.text) set.title = e.text;
      if (e.kind) { set.type = e.kind === 'note' ? 'Note' : 'Action'; set.blocks = e.kind === 'blocker'; }
      if (e.kind !== 'note') { if (e.bic) set.bic = e.bic; if ('personId' in e) set.dtId = e.personId || null; if (e.due) set.due = e.due; }
      result = await w.updateRecord('actions', file.actionId, { set });
    }
  }
  const fresh = (await store.getJSON(KEY(projectId))) || doc;
  fresh.decided = { ...(fresh.decided || {}), [key]: { decision, at: new Date().toISOString() } };
  await store.setJSON(KEY(projectId), fresh);
  return { ok: true, decided: fresh.decided, result };
}

async function tagMeeting(w, meetingId, projectId, itemId) {
  try {
    const m = ((await getSnapshots(['meetings'])).meetings?.rows || []).find(x => same(x.id, meetingId));
    const items = [...new Set([...(m?.itemIds || []), itemId])];
    const set = { itemIds: items };
    if (!(m?.projectIds || []).length) set.projectIds = [projectId];
    await w.updateRecord('meetings', meetingId, { set });
  } catch (err) { console.warn('[positions] could not tag the meeting:', err.message); }
}
