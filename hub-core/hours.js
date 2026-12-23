// Reports › Time: a project's timesheet entries, kept in the Hub store under hours/<projectId>.
// There are thousands per project (EIT: ~3,400), too many to read from Notion on each visit,
// so a background run copies them once and then only picks up entries edited since the last
// run (a full re-read each week catches deletions). The page asks for a refresh when the copy
// is over an hour old. Rows are trimmed to what the report needs.

import { notion, withRetry } from './notion.js';
import { getHubStore } from './store.js';

export const KEY = projectId => `hours/${bare(projectId)}`;
const bare = id => String(id || '').replace(/-/g, '').toLowerCase();
const fail = (msg, status) => Object.assign(new Error(msg), { status });
const DS = () => process.env.NOTION_DS_TIMESHEETS || '197210e4-582e-8087-81be-000b8525577a';
const STALE_RUN_MS = 15 * 60_000;
const FULL_EVERY_MS = 7 * 864e5;
export const REFRESH_AFTER_MS = 60 * 60_000;

/** A timesheet page as the report needs it. */
export function trimEntry(p) {
  const pr = p.properties || {};
  return {
    id: p.id,
    date: pr.Date?.date?.start?.slice(0, 10) || null,
    hours: pr['Actual Hours Spent']?.number || 0,
    category: pr.Category?.select?.name || '',
    variation: pr['Variation? (Y/N)']?.select?.name === 'Y',
    itemIds: (pr.Item?.relation || []).map(r => r.id),
    personIds: (pr.Person?.relation || []).map(r => r.id),
    text: (pr['Short Description of Work Done']?.title || []).map(t => t.plain_text).join('').slice(0, 140),
  };
}

export async function getHours(projectId) {
  if (!projectId) throw fail('Which project?', 400);
  const doc = await (await getHubStore()).getJSON(KEY(projectId));
  if (doc?.running && Date.now() - Date.parse(doc.running) > STALE_RUN_MS) doc.running = null;
  return doc || { projectId, none: true, rows: [] };
}

export async function startHours(projectId, { fetchImpl = fetch, full = false } = {}) {
  if (!projectId) throw fail('Which project?', 400);
  const store = await getHubStore();
  const doc = (await store.getJSON(KEY(projectId))) || { projectId, rows: [] };
  if (doc.running && Date.now() - Date.parse(doc.running) < STALE_RUN_MS) return { running: true, alreadyRunning: true };
  await store.setJSON(KEY(projectId), { ...doc, running: new Date().toISOString(), error: null });
  if (process.env.URL && !process.env.HUB_POSITIONS_INLINE) {
    const r = await fetchImpl(`${process.env.URL}/.netlify/functions/hours-background`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.HUB_SYNC_KEY && { 'x-hub-sync-key': process.env.HUB_SYNC_KEY }) },
      body: JSON.stringify({ projectId, full }),
    });
    if (r.status !== 202 && !r.ok) { await store.setJSON(KEY(projectId), { ...doc, running: null, error: `Could not start the refresh (${r.status})` }); throw fail(`Could not start the refresh (${r.status})`, 502); }
    return { running: true };
  }
  await runHours(projectId, { full });
  return { running: false };
}

export async function runHours(projectId, { full = false } = {}) {
  const store = await getHubStore();
  const prev = (await store.getJSON(KEY(projectId))) || { projectId, rows: [] };
  const started = new Date().toISOString();
  const doFull = full || !prev.fullAt || Date.now() - Date.parse(prev.fullAt) > FULL_EVERY_MS;
  try {
    const filters = [{ property: 'Project', rollup: { any: { relation: { contains: projectId } } } }];
    // a day's overlap: edits made while the last run was reading
    if (!doFull && prev.fetchedAt) filters.push({ timestamp: 'last_edited_time', last_edited_time: { on_or_after: new Date(Date.parse(prev.fetchedAt) - 864e5).toISOString() } });
    const got = [];
    let cursor;
    do {
      const res = await withRetry(() => notion().dataSources.query({ data_source_id: DS(), page_size: 100, start_cursor: cursor, filter: { and: filters } }));
      for (const p of res.results || []) if (!p.archived && !p.in_trash) got.push(trimEntry(p));
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor);
    let rows;
    if (doFull) rows = got;
    else { const m = new Map((prev.rows || []).map(r => [r.id, r])); for (const r of got) m.set(r.id, r); rows = [...m.values()]; }
    const doc = { projectId, rows, fetchedAt: started, fullAt: doFull ? started : prev.fullAt, running: null, error: null };
    await store.setJSON(KEY(projectId), doc);
    return doc;
  } catch (err) {
    console.error('[hours]', projectId, err);
    await store.setJSON(KEY(projectId), { ...prev, running: null, error: err.message });
    throw err;
  }
}
