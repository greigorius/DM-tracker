// Items page programme editor: apply a draft to one item's Programme Dates rows.
// Recalculates with the same pure code the browser used (item-forecast.js), writes the
// inputs (DT Days, pins, overrides) and the forecast columns that changed, patches the
// programme snapshot, and logs the moved dates on the item's Activity (tag #programme),
// which the DT copy-table email picks up.
//   POST /api/programme/dates/items/:id   { draft, note, track }
// A track with no rows yet gets them created first (stages copied from the main track).

import { DATA_SOURCES, snapKey } from '../config.js';
import { getHubStore } from '../store.js';
import { readSnapshot } from '../sync.js';
import { notion, withRetry, sleep } from '../notion.js';
import { GAP_MS } from '../config.js';
import { mapPage } from '../mappers.js';
import { londonToday } from '../derive.js';
import { programmeContext, applyPlan, movedText, stagesForNewTrack, INPUT_PROPS } from './item-forecast.js';

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const text = s => [{ type: 'text', text: { content: String(s).slice(0, 1990) } }];
export const PROGRAMME_TAG = '#programme';

function checkDraft(draft) {
  if (!draft || typeof draft !== 'object') throw bad('draft is required');
  for (const [stage, d] of Object.entries(draft)) {
    for (const [k, v] of Object.entries(d || {})) {
      if (!(k in INPUT_PROPS)) throw bad(`${stage}: ${k} can't be set here`);
      if (v === null || v === undefined) continue;
      if (k === 'dtDays' || k === 'reDtDays' ? !(Number(v) >= 0 && Number(v) <= 400) : !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad(`${stage}: ${k} "${v}" isn't valid`);
    }
  }
}

async function readSnaps(store) {
  const snaps = {};
  for (const db of ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'programme']) snaps[db] = (await readSnapshot(store, db)).rows;
  return snaps;
}

/** Preview without writing (same result the editor shows). */
export async function previewItemProgramme(itemId, { draft = {}, track = '' } = {}) {
  checkDraft(draft);
  const store = await getHubStore();
  const snaps = await readSnaps(store);
  const task = snaps.tasks.find(t => t.id === itemId);
  if (!task) throw bad('Item not found', 404);
  const plan = applyPlan(programmeContext(snaps), task, { draft, today: londonToday(), track: cleanTrack(track) });
  return { moved: plan.moved, writes: plan.writes.length, after: plan.after };
}

const cleanTrack = t => String(t || '').trim().slice(0, 60);

// Create the Programme Dates rows for a new track (stages as on the main track)
async function createTrackRows(store, ctx, task, track) {
  const created = [];
  for (const { stage, notRequired } of stagesForNewTrack(ctx, task.id)) {
    const page = await withRetry(() => notion().pages.create({
      parent: { type: 'data_source_id', data_source_id: DATA_SOURCES.programme },
      properties: {
        Name: { title: text(`${task.title} · ${stage} · ${track}`) },
        Stage: { select: { name: stage } },
        Item: { relation: [{ id: task.id }] },
        Track: { rich_text: text(track) },
        Current: { checkbox: true },
        'Not Required': { checkbox: notRequired },
        'Baseline Ref': { rich_text: text(`Track ${track}`) },
      },
    }));
    created.push(mapPage('programme', page));
    await sleep(GAP_MS);
  }
  const snap = await readSnapshot(store, 'programme');
  await store.setJSON(snapKey('programme'), { ...snap, rows: [...snap.rows, ...created] });
  return created;
}

export async function applyItemProgramme(itemId, { draft = {}, note = '', track = '', since = 'current' } = {}) {
  checkDraft(draft);
  track = cleanTrack(track);
  const store = await getHubStore();
  const snaps = await readSnaps(store);
  const task = snaps.tasks.find(t => t.id === itemId);
  if (!task) throw bad('Item not found', 404);
  let ctx = programmeContext(snaps);
  if (!ctx.byItem.has(itemId)) throw bad('This item has no Programme Dates rows yet, so its programme can’t be edited here', 409);
  let createdRows = [];
  if (!ctx.byItem.get(itemId).has(track)) {
    if (!track) throw bad('The main track has no rows', 409);
    createdRows = await createTrackRows(store, ctx, task, track);
    snaps.programme = [...snaps.programme, ...createdRows];
    ctx = programmeContext(snaps);
  }
  const today = londonToday();
  const plan = applyPlan(ctx, task, { draft, today, track, since: since === 'stored' ? 'stored' : 'current' });

  // Write each changed stage row
  const written = new Map(), failed = [];
  for (const w of plan.writes) {
    try {
      const page = await withRetry(() => notion().pages.update({ page_id: w.rowId, properties: w.props }));
      written.set(w.rowId, mapPage('programme', page));
    } catch (err) { failed.push({ stage: w.stage, error: err.message }); }
    await sleep(GAP_MS);
  }
  if (written.size) {
    try {
      const snap = await readSnapshot(store, 'programme');
      await store.setJSON(snapKey('programme'), { ...snap, rows: snap.rows.map(r => written.get(r.id) || r) });
      for (const r of createdRows) if (!written.has(r.id)) written.set(r.id, r);
    } catch (err) { console.error('[hub-store] could not patch programme snapshot:', err.message); }
  }

  // Activity entry for the moved dates (what the DTs are told about)
  let activity = null;
  const acknowledging = since === 'stored';               // applying after a reverted C grade: always log, clears the flag
  if ((plan.moved.length || acknowledging) && !failed.length) {
    const { title, detail } = plan.moved.length ? movedText(plan.moved, track)
      : { title: `Programme checked${track ? ` (${track})` : ''}: no dates moved`, detail: 'Applied after a reverted C grade.' };
    try {
      const page = await withRetry(() => notion().pages.create({
        parent: { type: 'data_source_id', data_source_id: DATA_SOURCES.activity },
        properties: {
          Entry: { title: text(title) },
          Detail: { rich_text: text([detail, note?.trim()].filter(Boolean).join('\n\n')) },
          Tag: { select: { name: PROGRAMME_TAG } },
          Source: { select: { name: 'Manual' } },
          Author: { rich_text: text('DM') },
          Task: { relation: [{ id: itemId }] },
          'Event Date': { date: { start: today } },
        },
      }));
      activity = mapPage('activity', page);
      const snap = await readSnapshot(store, 'activity');
      await store.setJSON(snapKey('activity'), { ...snap, rows: [...snap.rows.filter(r => r.id !== activity.id), activity] });
    } catch (err) { console.error('[programme] activity entry not written:', err.message); }
  }
  return { rows: [...written.values()], moved: plan.moved, failed, activity };
}
