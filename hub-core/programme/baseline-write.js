// Issue Baseline (Workspace › Items): write the plan from baseline.js to Programme Dates.
//   POST /api/programme/baseline   { itemIds, ref }
// The server stops after ~8 s and reports what's left; the browser calls again until
// nothing remains (rows already on the new baseline drop out of the plan, so a repeat
// call is safe). Each item gets one Activity entry (tag #baseline) once all its rows are in.

import { DATA_SOURCES, snapKey, GAP_MS } from '../config.js';
import { getHubStore } from '../store.js';
import { readSnapshot } from '../sync.js';
import { notion, withRetry, sleep } from '../notion.js';
import { mapPage } from '../mappers.js';
import { londonToday } from '../derive.js';
import { programmeContext } from './item-forecast.js';
import { baselinePlan } from './baseline.js';

export const BASELINE_TAG = '#baseline';
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const text = s => [{ type: 'text', text: { content: String(s).slice(0, 1990) } }];
const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');

export async function issueBaseline({ itemIds, ref = '', deadline = Date.now() + 8000 } = {}) {
  if (!Array.isArray(itemIds) || !itemIds.length) throw bad('itemIds is required');
  const store = await getHubStore();
  const snaps = {};
  for (const db of ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'programme', 'activity']) snaps[db] = (await readSnapshot(store, db)).rows;
  const wanted = new Set(itemIds);
  const tasks = snaps.tasks.filter(t => wanted.has(t.id) && !t.archived);
  const today = londonToday();
  const plan = baselinePlan(programmeContext(snaps), tasks, { today, ref });

  const written = new Map(), failed = [], doneByItem = new Map();
  for (const w of plan.writes) {
    if (Date.now() > deadline) break;
    try {
      const page = await withRetry(() => notion().pages.update({ page_id: w.rowId, properties: w.props }));
      written.set(w.rowId, mapPage('programme', page));
      if (!doneByItem.has(w.itemId)) doneByItem.set(w.itemId, []);
      doneByItem.get(w.itemId).push(w);
    } catch (err) { failed.push({ rowId: w.rowId, item: w.item, stage: w.stage, error: err.message }); }
    await sleep(GAP_MS);
  }
  if (written.size) {
    try {
      const snap = await readSnapshot(store, 'programme');
      await store.setJSON(snapKey('programme'), { ...snap, rows: snap.rows.map(r => written.get(r.id) || r) });
    } catch (err) { console.error('[hub-store] could not patch programme snapshot:', err.message); }
  }

  // One Activity entry per item whose rows are all in (none left for it, none failed)
  const activity = [];
  const left = new Set(plan.writes.filter(w => !written.has(w.rowId)).map(w => w.itemId));
  for (const [itemId, ws] of doneByItem) {
    if (left.has(itemId) || Date.now() > deadline + 4000) continue;
    const detail = ws.map(w => `${w.track ? `[${w.track}] ` : ''}${w.stage}: ${dm(w.from)} → ${dm(w.to)}`).join('\n');
    try {
      const page = await withRetry(() => notion().pages.create({
        parent: { type: 'data_source_id', data_source_id: DATA_SOURCES.activity },
        properties: {
          Entry: { title: text(`Baseline issued: ${plan.ref}`) },
          Detail: { rich_text: text(detail) },
          Tag: { select: { name: BASELINE_TAG } },
          Source: { select: { name: 'Manual' } },
          Author: { rich_text: text('DM') },
          Task: { relation: [{ id: itemId }] },
          'Event Date': { date: { start: today } },
        },
      }));
      activity.push(mapPage('activity', page));
    } catch (err) { console.error('[baseline] activity entry not written:', err.message); }
    await sleep(GAP_MS);
  }
  if (activity.length) {
    try {
      const snap = await readSnapshot(store, 'activity');
      const ids = new Set(activity.map(a => a.id));
      await store.setJSON(snapKey('activity'), { ...snap, rows: [...snap.rows.filter(r => !ids.has(r.id)), ...activity] });
    } catch (err) { console.error('[hub-store] could not patch activity snapshot:', err.message); }
  }
  return {
    ref: plan.ref, rows: [...written.values()], activity, failed,
    done: written.size, remaining: plan.writes.length - written.size - failed.length,
  };
}
