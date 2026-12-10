// Writes DT task / action due dates from the programme (hub-core/due-dates.js).
// DT_DUE_AUTO=on: every sync writes them (up to 40 per run). "dry" (the default):
// only Triage → Due dates shows them, to apply by hand.

import { snapKey, GAP_MS } from './config.js';
import { getHubStore } from './store.js';
import { readSnapshot } from './sync.js';
import { notion, withRetry, sleep } from './notion.js';
import { mapPage } from './mappers.js';
import { londonToday } from './derive.js';
import { duePlan } from './due-dates.js';

export const dueMode = () => (process.env.DT_DUE_AUTO || 'dry').toLowerCase();
const DUE_PROP = { todo: 'End Date (Manual)', actions: 'Due' };
const DBS = ['tasks', 'todo', 'actions', 'team', 'drawings', 'programme', 'activity', 'variations', 'rfis', 'projects'];

async function loadSnaps(store) {
  const rows = await Promise.all(DBS.map(db => readSnapshot(store, db)));
  return Object.fromEntries(DBS.map((db, i) => [db, rows[i]?.rows || []]));
}

export async function getDuePlan() {
  const store = await getHubStore();
  return { mode: dueMode(), today: londonToday(), ...duePlan(await loadSnaps(store), londonToday()) };
}

/** keys = only these "db:id" records; deadline = stop starting writes after (ms epoch). */
export async function applyDue({ keys, deadline, max = Infinity } = {}) {
  const store = await getHubStore();
  const { changes } = await getDuePlan();
  const wanted = keys?.length ? new Set(keys) : null;
  const todo = changes.filter(c => !wanted || wanted.has(`${c.db}:${c.id}`)).slice(0, max);
  const done = [], failed = [];
  const written = { todo: new Map(), actions: new Map() };
  for (const c of todo) {
    if (deadline && Date.now() > deadline) break;
    try {
      const date = { date: { start: c.to } };
      const page = await withRetry(() => notion().pages.update({ page_id: c.id, properties: { [DUE_PROP[c.db]]: date, 'Programme Due': date } }));
      written[c.db].set(c.id, mapPage(c.db, page));
      done.push({ db: c.db, id: c.id, title: c.title, from: c.from, to: c.to });
    } catch (err) {
      failed.push({ db: c.db, id: c.id, title: c.title, error: err.message });
    }
    await sleep(GAP_MS);
  }
  for (const db of ['todo', 'actions']) {
    if (!written[db].size) continue;
    const snap = await readSnapshot(store, db);
    await store.setJSON(snapKey(db), { ...snap, rows: snap.rows.map(r => written[db].get(r.id) || r) });
  }
  return { done, failed, remaining: Math.max(0, changes.length - done.length - failed.length) };
}
