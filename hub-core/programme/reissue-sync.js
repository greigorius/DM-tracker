// Reissue Stage housekeeping (Hub sync). An item marked to reissue a stage (Reissue Stage +
// Reissue Reason on the Tasks DB) is cleared once that stage has gone out again: its latest
// issue is after its latest return (awaiting the new return), or a later stage has been
// issued since. Without this the next return would plan yet another reissue.

import { readSnapshot } from '../sync.js';
import { getHubStore } from '../store.js';
import { notion, withRetry, sleep } from '../notion.js';
import { GAP_MS, snapKey } from '../config.js';
import { mapPage } from '../mappers.js';
import { drawingsByItem, engineRow } from './adapter.js';

const KEYS = { S4: ['sub1ActDate', 's4Date'], S5: ['sub2ActDate', 's5Date'], 'A4.5': ['subCActDate', 'c01SignOffActDate'], PRD: ['subCActDate', 'c01SignOffActDate'] };
const LATER = { S4: ['sub2ActDate', 'subCActDate'], S5: ['subCActDate'], 'A4.5': [], PRD: [] };

/** Pure: item ids whose Reissue Stage has been reissued (or overtaken by a later issue). */
export function planReissueClears({ tasks = [], drawings = [] }) {
  const dwg = drawingsByItem(drawings);
  const out = [];
  for (const t of tasks) {
    const stage = t.reissueStage ?? t.sched?.reissueStage;
    if (t.archived || !stage || !KEYS[stage]) continue;
    const row = engineRow(t, dwg.get(t.id) || [], []);
    const [subK, apprK] = KEYS[stage];
    const sub = row[subK], appr = row[apprK];
    const reissued = sub && (!appr || appr < sub);
    const overtaken = sub && LATER[stage].some(k => row[k] && row[k] > sub);
    if (reissued || overtaken) out.push({ id: t.id, title: t.title, stage, why: reissued ? 'reissued' : 'later stage issued' });
  }
  return out;
}

/** Sync pass: clear Reissue Stage and Reason on those items (up to `max`). */
export async function applyReissueClears({ deadline = Date.now() + 10_000, max = 20 } = {}) {
  const store = await getHubStore();
  const snap = await readSnapshot(store, 'tasks');
  const drawings = (await readSnapshot(store, 'drawings')).rows;
  const clears = planReissueClears({ tasks: snap.rows, drawings });
  const done = [], failed = [], updated = new Map();
  for (const c of clears.slice(0, max)) {
    if (Date.now() > deadline) break;
    try {
      const page = await withRetry(() => notion().pages.update({ page_id: c.id, properties: { 'Reissue Stage': { select: null }, 'Reissue Reason': { select: null } } }));
      updated.set(c.id, mapPage('tasks', page)); done.push(c);
    } catch (err) { failed.push({ id: c.id, error: err.message }); }
    await sleep(GAP_MS);
  }
  if (updated.size) await store.setJSON(snapKey('tasks'), { ...snap, rows: snap.rows.map(r => updated.get(r.id) || r) });
  return { done, failed, remaining: clears.length - done.length };
}
