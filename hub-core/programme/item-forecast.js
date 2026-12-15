// One item's Programme Dates forecast, with a DM draft on top (Items page editor).
// Pure and shared: the browser recalculates live as you edit, the server recalculates
// the same way when you Apply, so what you saw is what gets written.
//
// Draft = { [stage]: { dtDays, pinSub, ovStart, ovAppr } }. A key that's absent is
// unchanged; null clears it.
//
// Tracks: an item's drawings can be split into lanes (MDS `Track`, '' = main). Each
// track is forecast from its own drawings and has its own Programme Dates rows
// (same `Track`). Tasks inputs (instruction, holds) are shared by every track.

import { engineRow, drawingsByItem, holdsByItem, engineProject } from './adapter.js';
import { forecastItem, forecastPatch } from './forecast.js';
import { drawingBreakdown } from './schedule.js';

export const INPUT_PROPS = {
  dtDays: 'DT Days',
  reDtDays: 'Reissue DT Days',
  pinSub: 'Pinned Submission',
  ovStart: 'Override DT Start',
  ovAppr: 'Override Approval',
};
export const ISSUE = new Set(['S4', 'S5', 'A4.5', 'PRD']);

const REVERT_RE = /^(?:\[(.+?)\] )?(S4|S5) C reverted to (\S+?):/;

/** Reverted C grades on an item track that came after its last programme Apply. */
export function pendingReverts(ctx, itemId, track = '') {
  const since = ctx.lastApplied?.get(itemId) || '';
  return (ctx.reverts?.get(itemId) || []).filter(r => r.track === track && r.at > since);
}

/** The forecast as last written to Notion (what was last applied / issued), in forecast shape. */
export function storedForecast(rows = {}) {
  return Object.values(rows).map(r => ({ stage: r.stage, dtStart: r.forecast?.dtStart || null, dtDel: r.forecast?.dtDel || null, sub: r.forecast?.sub || null, appr: r.forecast?.appr || null }));
}

/** Lookups built once per snapshot set. byItem: itemId → Map(track → { stage: row }). */
export function programmeContext(snaps) {
  const byItem = new Map();
  for (const r of snaps.programme || []) {
    if (r.archived || !r.current) continue;
    const tr = r.track || '';
    for (const id of r.itemIds || []) {
      if (!byItem.has(id)) byItem.set(id, new Map());
      const m = byItem.get(id);
      if (!m.has(tr)) m.set(tr, {});
      m.get(tr)[r.stage] = r;
    }
  }
  // Reverted C grades (Activity tag #graded, logged by the sync) and the last programme
  // Apply per item: a revert after the last Apply is still to be dealt with
  const reverts = new Map(), lastApplied = new Map();
  for (const a of snaps.activity || []) {
    if (a.archived) continue;
    const when = a.createdAt || a.at || '';
    for (const id of a.itemIds || []) {
      if (a.tag === '#programme' && when > (lastApplied.get(id) || '')) lastApplied.set(id, when);
      const m = a.tag === '#graded' && REVERT_RE.exec(a.title || '');
      if (m) { if (!reverts.has(id)) reverts.set(id, []); reverts.get(id).push({ id: a.id, track: m[1] || '', stage: m[2], to: m[3], at: when, title: a.title, detail: a.detail || '' }); }
    }
  }
  return {
    byItem, reverts, lastApplied,
    dwg: drawingsByItem(snaps.drawings),
    withdrawnTracks: withdrawnTracks(snaps.drawings),
    holds: holdsByItem(snaps.variations, snaps.rfis),
    projects: new Map((snaps.projects || []).map(p => [p.id, p])),
  };
}

/** Stage rows with the draft merged in. */
export function withDraft(rows = {}, draft = {}) {
  const out = {};
  for (const [stage, r] of Object.entries(rows)) {
    const d = draft[stage];
    out[stage] = d ? { ...r, ...Object.fromEntries(Object.entries(d).filter(([k, v]) => k in INPUT_PROPS && v !== undefined)) } : r;
  }
  return out;
}

const trackOf = d => (d.track || '').trim();
/** A track name as typed: trimmed, and "Main" (the placeholder) means the main track (''). */
export const cleanTrackName = t => { const v = String(t || '').trim().slice(0, 60); return /^main$/i.test(v) ? '' : v; };
/** The item's drawings on one track. */
// Tracks whose drawings include withdrawn ones: Map(itemId → Set(track))
function withdrawnTracks(drawings = []) {
  const map = new Map();
  for (const d of drawings) {
    if (d.archived || !d.withdrawn) continue;
    for (const id of d.itemIds || []) {
      if (!map.has(id)) map.set(id, new Set());
      map.get(id).add(trackOf(d));
    }
  }
  return map;
}
const LANE_STAGES = ['S4', 'S5', 'A4.5', 'PRD', 'Production', 'Install'];

/** A lane (not the main one) that had drawings and every one has been withdrawn. */
export const laneWithdrawn = (ctx, itemId, track) => !!track
  && !!ctx.withdrawnTracks?.get(itemId)?.has(track)
  && !trackDrawings(ctx, itemId, track).length;

export const trackDrawings = (ctx, itemId, track = '') => (ctx.dwg.get(itemId) || []).filter(d => trackOf(d) === track);

/**
 * Tracks of an item, main first then A–Z: [{ track, rows, drawings, hasRows }].
 * A track exists when drawings carry it or Programme Dates rows do.
 */
export function itemTracks(ctx, itemId) {
  const names = new Set(['']);
  for (const d of ctx.dwg.get(itemId) || []) names.add(trackOf(d));
  for (const t of ctx.byItem.get(itemId)?.keys() || []) names.add(t);
  return [...names].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, undefined, { numeric: true })))
    .map(track => {
      const rows = ctx.byItem.get(itemId)?.get(track) || null;
      return { track, rows, hasRows: !!rows, drawings: trackDrawings(ctx, itemId, track) };
    });
}

/** Every drawing on the item with where it has got to and its track (for the Tracks panel). */
export function drawingPositions(ctx, task) {
  const all = ctx.dwg.get(task.id) || [];
  const trackById = new Map(all.map(d => [d.id, trackOf(d)]));
  return drawingBreakdown(engineRow(task, all, [])).dwgs.map(d => ({ ...d, track: trackById.get(d.id) || '' }));
}

/**
 * Suggested tracks from where the counted drawings have got to: the biggest group
 * (furthest on a tie) stays on the main track, every other group gets a track named
 * after its position. Drawings that aren't counted, and drawings not issued yet, keep
 * their track (the main track unless one was set by hand): an unissued drawing only
 * goes on a track when it's put there deliberately.
 * Returns Map(drawingId → track).
 */
export function suggestTracks(positions) {
  const groups = new Map();
  for (const d of positions) {
    if (!d.counted || d.pos.step === 0) continue;
    if (!groups.has(d.pos.step)) groups.set(d.pos.step, { step: d.pos.step, label: d.pos.label, ids: [] });
    groups.get(d.pos.step).ids.push(d.id);
  }
  const list = [...groups.values()].sort((a, b) => b.ids.length - a.ids.length || b.step - a.step);
  const out = new Map(positions.map(d => [d.id, d.track || '']));
  list.forEach((g, i) => { for (const id of g.ids) out.set(id, i === 0 ? '' : g.label); });
  return out;
}

/** Stage rows a new track needs, copied from the main track (what stages, Not Required). */
export function stagesForNewTrack(ctx, itemId) {
  const main = ctx.byItem.get(itemId)?.get('') || {};
  const order = ['S4', 'S5', 'A4.5', 'PRD', 'Production', 'Install'];
  const have = order.filter(s => main[s]);
  return (have.length ? have : ['S4', 'S5', 'A4.5', 'Production', 'Install']).map(stage => ({ stage, notRequired: !!main[stage]?.notRequired }));
}

/** Forecast for one item track. Returns null when that track has no Programme Dates rows. */
export function itemForecast(ctx, task, { draft = {}, today, track = '' } = {}) {
  const rows = ctx.byItem.get(task.id)?.get(track);
  if (!rows) return null;
  // A lane whose drawings have all been withdrawn: nothing left to programme
  if (laneWithdrawn(ctx, task.id, track)) {
    return LANE_STAGES.filter(st => rows[st]).map(stage => ({ stage, rowId: rows[stage].id || null, notRequired: true, withdrawn: true }));
  }
  const holds = ctx.holds[task.id] || [];
  const row = engineRow(task, trackDrawings(ctx, task.id, track), holds);
  return forecastItem({ row, task, stages: withDraft(rows, draft), project: engineProject(ctx.projects.get(task.projectId)), holds, today });
}

const FIELDS = [['dtStart', 'DT start'], ['dtDel', 'DT delivery'], ['sub', 'Submission'], ['appr', 'Return']];
const shown = s => s.reissue || s;
const apprLabel = stage => (stage === 'A4.5' || stage === 'PRD' ? 'Sign-off' : 'Return');

/** Dates that moved between two forecasts of the same item (skips recorded actuals). */
export function movedDates(before = [], after = []) {
  const prev = new Map(before.map(s => [s.stage, s]));
  const out = [];
  for (const a of after) {
    const b = prev.get(a.stage);
    if (!b || a.notRequired || a.noForecast) continue;
    if (!ISSUE.has(a.stage)) {
      if ((b.sub || null) !== (a.sub || null) && !a.subActual) out.push({ stage: a.stage, field: 'sub', label: a.stage, from: b.sub || null, to: a.sub || null });
      continue;
    }
    const fa = shown(a), fb = shown(b);
    for (const [k, label] of FIELDS) {
      if (k === 'sub' && a.subActual && !a.reissue) continue;
      if (k === 'appr' && a.apprActual && !a.reissue) continue;
      if ((fb[k] || null) !== (fa[k] || null)) out.push({ stage: a.stage, field: k, label: `${a.stage} ${k === 'appr' ? apprLabel(a.stage) : label}`, from: fb[k] || null, to: fa[k] || null });
    }
  }
  return out;
}

const dateProp = v => ({ date: v ? { start: v } : null });
/** Notion properties for the draft's inputs on one stage row. */
export function inputProps(d = {}) {
  const p = {};
  for (const [k, name] of Object.entries(INPUT_PROPS)) {
    if (d[k] === undefined) continue;
    p[name] = k === 'dtDays' || k === 'reDtDays' ? { number: d[k] === null || d[k] === '' ? null : Number(d[k]) } : dateProp(d[k]);
  }
  return p;
}

/** Everything to write for one item: input + forecast columns per stage row that changes. */
export function applyPlan(ctx, task, { draft = {}, today, track = '', since = 'current' } = {}) {
  const rows = ctx.byItem.get(task.id)?.get(track) || {};
  // since 'stored': report moves against what was last written (e.g. after a reverted C grade)
  const before = since === 'stored' ? storedForecast(rows) : itemForecast(ctx, task, { today, track }) || [];
  const after = itemForecast(ctx, task, { draft, today, track }) || [];
  const writes = [];
  for (const s of after) {
    const row = rows[s.stage];
    if (!row) continue;
    const props = { ...inputProps(draft[s.stage]), ...(forecastPatch(s) || {}) };
    // Only what differs from the row as stored
    const changed = Object.fromEntries(Object.entries(props).filter(([name, p]) => !same(row, name, p)));
    if (Object.keys(changed).length) writes.push({ rowId: row.id, stage: s.stage, props: changed });
  }
  return { before, after, moved: movedDates(before, after), writes };
}

const STORED = {
  'Forecast DT Start': r => r.forecast?.dtStart, 'Forecast DT Delivery': r => r.forecast?.dtDel,
  'Forecast Submission': r => r.forecast?.sub, 'Forecast Approval': r => r.forecast?.appr,
  'Variance (days)': r => r.variance, RAG: r => r.rag, 'DT Days Unverified': r => !!r.dtDaysUnverified, 'DT Days': r => r.dtDays, 'Reissue DT Days': r => r.reDtDays,
  'Pinned Submission': r => r.pinSub, 'Override DT Start': r => r.ovStart, 'Override Approval': r => r.ovAppr,
};
function same(row, name, p) {
  const get = STORED[name];
  if (!get) return false;
  const val = p.date !== undefined ? p.date?.start ?? null : p.number !== undefined ? p.number : p.select !== undefined ? p.select?.name ?? null : p.checkbox;
  return (get(row) ?? null) === (val ?? null);
}

const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');
/** One-line and detail text for the item's activity log. */
export function movedText(moved, track = '') {
  const key = moved.filter(m => m.field === 'sub' || !ISSUE.has(m.stage));
  const line = (key.length ? key : moved).map(m => `${m.label.replace(' Submission', '')} ${dm(m.from)} → ${dm(m.to)}`).join('; ');
  const pre = track ? `[${track}] ` : '';
  return { title: `Programme revised${track ? ` (${track})` : ''}: ${line}`, detail: moved.map(m => `${pre}${m.label}: ${dm(m.from)} → ${dm(m.to)}`).join('\n') };
}
