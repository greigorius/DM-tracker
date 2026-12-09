// C grades that get reverted (after a discussion, a declined design change…).
// The programme follows the drawings' current S4/S5 Status, so a C → B silently removes
// the reissue and pulls later dates back. The sync spots it here, logs it on the item's
// Activity (tag #graded) with any DT time already booked since the C return, and the
// Items page flags the stage until the programme is applied again.

import { DATA_SOURCES, snapKey } from './config.js';
import { notion, withRetry, sleep } from './notion.js';
import { GAP_MS } from './config.js';
import { mapPage } from './mappers.js';
import { readSnapshot } from './sync.js';
import { makeEvent, londonToday } from './derive.js';

export const GRADED_TAG = '#graded';
const STAGES = [['s4', 'S4'], ['s5', 'S5']];
const isC = v => String(v || '').trim().toUpperCase().startsWith('C');
const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');
// Timesheet categories that are DT drawing time (DM time, travel and doc control left out)
const DT_CATEGORY = /^(drawing|modell|modeliing|coordination & research)/i;

/** Pure: drawings whose S4/S5 grade went from C to something else. */
export function gradeReverts(prevRows = [], nextRows = []) {
  const prev = new Map(prevRows.map(r => [r.id, r]));
  const out = [];
  for (const d of nextRows) {
    const p = prev.get(d.id);
    if (!p || d.archived) continue;
    for (const [k, stage] of STAGES) {
      if (isC(p[k]?.status) && !isC(d[k]?.status)) {
        out.push({ drawingId: d.id, no: d.title || d.no || 'Drawing', itemIds: d.itemIds || [], track: (d.track || '').trim(),
          stage, from: 'C', to: d[k]?.status || 'cleared', returnedOn: p[k]?.statusDate || null });
      }
    }
  }
  return out;
}

/** Pure: one entry per item × track × stage. */
export function groupReverts(reverts) {
  const m = new Map();
  for (const r of reverts) for (const itemId of r.itemIds) {
    const key = `${itemId}|${r.track}|${r.stage}`;
    if (!m.has(key)) m.set(key, { itemId, track: r.track, stage: r.stage, to: new Set(), returnedOn: r.returnedOn, drawings: [] });
    const g = m.get(key);
    g.to.add(r.to); g.drawings.push(r.no);
    if (r.returnedOn && (!g.returnedOn || r.returnedOn < g.returnedOn)) g.returnedOn = r.returnedOn;
  }
  return [...m.values()].map(g => ({ ...g, to: [...g.to].join('/') }));
}

/** Pure: entry text. `hours` = { total, entries, people } of DT time since the C return. */
export function revertText(g, { today, hours, reissueInputs, stillC = 0 }) {
  const pre = g.track ? `[${g.track}] ` : '';
  const title = `${pre}${g.stage} C reverted to ${g.to}: ${stillC ? `${stillC} drawing${stillC === 1 ? '' : 's'} still C, reissue stays` : 'reissue cancelled'}`;
  if (stillC) hours = null;   // the reissue still goes ahead: time booked isn't lost
  const lines = [
    `${g.drawings.length} drawing${g.drawings.length === 1 ? '' : 's'}: ${g.drawings.join(', ')}`,
    stillC ? `Graded C ${dm(g.returnedOn)}, reverted ${dm(today)}. The reissue still covers the drawings that stay C.`
      : `Graded C ${dm(g.returnedOn)}, reverted ${dm(today)}. Later stages now follow the ${g.stage} return.`,
  ];
  if (hours?.total > 0) lines.push(`DT time on a cancelled reissue: ${Math.round(hours.total * 10) / 10} h since ${dm(g.returnedOn)} (${hours.entries} timesheet entr${hours.entries === 1 ? 'y' : 'ies'}${hours.people ? `, ${hours.people}` : ''}). Allocate it to the item or a variation.`);
  if (reissueInputs) lines.push(`Reissue inputs set on the programme (${reissueInputs}) no longer apply.`);
  return { title, detail: lines.join('\n'), wasted: hours?.total > 0 };
}

// DT hours booked to the item on or after `from`
async function hoursSince(itemId, from) {
  if (!from) return null;
  const res = await withRetry(() => notion().dataSources.query({
    data_source_id: process.env.NOTION_DS_TIMESHEETS || '197210e4-582e-8087-81be-000b8525577a',
    page_size: 100,
    filter: { and: [{ property: 'Item', relation: { contains: itemId } }, { property: 'Date', date: { on_or_after: from } }] },
  }));
  let total = 0, entries = 0;
  const who = new Set();
  for (const p of res.results || []) {
    const cat = p.properties?.Category?.select?.name || '';
    const h = p.properties?.['Actual Hours Spent']?.number || 0;
    if (cat && !DT_CATEGORY.test(cat)) continue;
    total += h; entries++;
    for (const r of p.properties?.Person?.relation || []) who.add(r.id);
  }
  return { total, entries, people: who.size ? `${who.size} ${who.size === 1 ? 'person' : 'people'}` : '' };
}

// Reissue inputs the DM had set on that stage's Programme Dates row
function inputsOn(progRows, g) {
  const r = progRows.find(x => !x.archived && x.current && x.stage === g.stage && (x.track || '') === g.track && (x.itemIds || []).includes(g.itemId));
  if (!r) return null;
  const parts = [r.pinSub && `pinned ${dm(r.pinSub)}`, r.ovStart && `DT start ${dm(r.ovStart)}`, r.reDtDays != null && `${r.reDtDays} WD`, r.ovAppr && `return ${dm(r.ovAppr)}`].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** Sync step: log each reverted C on the item's Activity. Returns Just-logged events. */
export async function recordGradeReverts(store, reverts, itemsById) {
  if (!reverts.length) return [];
  const today = londonToday();
  const prog = (await readSnapshot(store, 'programme')).rows;
  const dwgNow = (await readSnapshot(store, 'drawings')).rows;
  // Drawings on the same item / track still graded C at that stage (counted drawings only)
  const stillCOf = g => dwgNow.filter(d => !d.archived && !d.withdrawn && (d.itemIds || []).includes(g.itemId) && (d.track || '').trim() === g.track
    && (!d.type || /^drawing$/i.test(d.type)) && isC(d[g.stage.toLowerCase()]?.status)).length;
  const created = [], events = [];
  for (const g of groupReverts(reverts)) {
    try {
      // Local dev and Netlify both sync: skip if the same entry was already logged today
      const stillC = stillCOf(g);
      const { title: t0 } = revertText(g, { today, stillC });
      const dup = await withRetry(() => notion().dataSources.query({
        data_source_id: DATA_SOURCES.activity, page_size: 5,
        filter: { and: [{ property: 'Entry', title: { equals: t0.slice(0, 1990) } }, { property: 'Task', relation: { contains: g.itemId } }, { property: 'Event Date', date: { equals: today } }] },
      })).catch(() => null);
      if (dup?.results?.length) continue;
      const hours = stillC ? null : await hoursSince(g.itemId, g.returnedOn).catch(err => { console.error('[grade revert] timesheets:', err.message); return null; });
      const { title, detail, wasted } = revertText(g, { today, hours, stillC, reissueInputs: stillC ? null : inputsOn(prog, g) });
      const page = await withRetry(() => notion().pages.create({
        parent: { type: 'data_source_id', data_source_id: DATA_SOURCES.activity },
        properties: {
          Entry: { title: [{ type: 'text', text: { content: title.slice(0, 1990) } }] },
          Detail: { rich_text: [{ type: 'text', text: { content: detail.slice(0, 1990) } }] },
          Tag: { select: { name: GRADED_TAG } },
          Source: { select: { name: 'System' } },
          Task: { relation: [{ id: g.itemId }] },
          'Event Date': { date: { start: today } },
        },
      }));
      created.push(mapPage('activity', page));
      const item = itemsById?.get(g.itemId);
      events.push(makeEvent({ kind: 'status', row: { id: `revert-${page.id}`, title }, summary: `${item?.title || 'Item'}: ${title}${wasted ? ' · DT time booked' : ''}`, source: 'Sync', itemId: g.itemId, projectId: item?.projectId, blocking: wasted, at: new Date().toISOString() }));
    } catch (err) { console.error('[grade revert] not logged:', err.message); }
    await sleep(GAP_MS);
  }
  if (created.length) {
    const snap = await readSnapshot(store, 'activity');
    await store.setJSON(snapKey('activity'), { ...snap, rows: [...snap.rows, ...created] });
  }
  return events;
}
