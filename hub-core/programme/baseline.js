// Issue Baseline: the dates on Workspace › Items (the Programme Dates forecast, what the
// Items page shows) become the baseline every RAG and variance is measured against.
// Pure and shared: the browser previews with it, the server writes with it.
//
// Per item track, every stage still to issue (no actual, or a reissue pending) gets:
//   Baseline Submission / Approval / DT Start / DT Delivery / DT Days = the forecast now
//   Baseline Issued = today, Baseline Ref = the ref given (e.g. "Agreed 11/12/26"),
//   Baseline Source = Client programme (agreed with the client, so the revised programme
//   export keeps its client column)
// plus the forecast columns, Variance and RAG recalculated against the new baseline.
// Issued stages keep their baseline as history.

import { itemTracks, itemForecast, ISSUE } from './item-forecast.js';
import { forecastPatch } from './forecast.js';

export const BASELINE_SOURCE = 'Client programme';
const date = v => ({ date: v ? { start: v } : null });
const num = v => ({ number: v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v) });
const text = s => ({ rich_text: s ? [{ type: 'text', text: { content: String(s).slice(0, 1990) } }] : [] });

/** Default ref: "Agreed dd/mm/yy". */
export const defaultBaselineRef = today => `Agreed ${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(2, 4)}`;

// What one stage's baseline becomes, or null when it keeps the one it has
function target(s) {
  if (s.notRequired || s.noForecast) return null;
  if (s.subActual && !s.reissue) return null;          // issued: baseline stays as history
  const f = s.reissue || s;
  if (!f.sub) return null;
  const issue = ISSUE.has(s.stage);
  return {
    sub: f.sub,
    appr: issue ? f.appr || null : null,
    dtStart: issue ? f.dtStart || null : null,
    dtDel: issue ? f.dtDel || null : null,
    dtDays: issue ? (f.dtDays ?? s.dtDays ?? null) : null,
  };
}

// Programme context with some rows' baselines swapped in (to recalculate Variance / RAG)
function withBaselines(ctx, next) {
  const byItem = new Map();
  for (const [itemId, tracks] of ctx.byItem) {
    const m = new Map();
    for (const [track, rows] of tracks) {
      const out = {};
      for (const [stage, r] of Object.entries(rows)) {
        const b = next.get(r.id);
        out[stage] = b ? { ...r, baseline: { ...(r.baseline || {}), sub: b.sub, appr: b.appr, dtStart: b.dtStart, dtDel: b.dtDel, dtDays: b.dtDays } } : r;
      }
      m.set(track, out);
    }
    byItem.set(itemId, m);
  }
  return { ...ctx, byItem };
}

/**
 * Plan for the given items.
 * @returns {{ writes: [{ rowId, itemId, item, track, stage, from, to, props }], items: number, tracks: number }}
 */
export function baselinePlan(ctx, tasks, { today, ref }) {
  ref = (ref || '').trim() || defaultBaselineRef(today);
  const pending = [], next = new Map(), lanes = new Set();
  for (const task of tasks) {
    for (const t of itemTracks(ctx, task.id)) {
      if (!t.hasRows) continue;
      const fc = itemForecast(ctx, task, { today, track: t.track });
      for (const s of fc || []) {
        const row = t.rows[s.stage];
        const b = row && target(s);
        if (!b) continue;
        const cur = row.baseline || {};
        if (cur.sub === b.sub && (cur.appr || null) === b.appr && cur.ref === ref && cur.source === BASELINE_SOURCE) continue;   // already issued
        next.set(row.id, b);
        lanes.add(`${task.id}::${t.track}`);
        pending.push({ row, task, track: t.track, stage: s.stage, from: cur.sub || null, b });
      }
    }
  }
  // Variance / RAG against the new baseline, from the same engine
  const after = withBaselines(ctx, next);
  const fcAfter = new Map();
  const fcOf = (task, track) => {
    const k = `${task.id}::${track}`;
    if (!fcAfter.has(k)) fcAfter.set(k, itemForecast(after, task, { today, track }) || []);
    return fcAfter.get(k);
  };
  const writes = pending.map(({ row, task, track, stage, from, b }) => {
    const s = fcOf(task, track).find(x => x.stage === stage);
    return {
      rowId: row.id, itemId: task.id, item: task.title || 'Untitled', track, stage, from, to: b.sub,
      props: {
        ...((s && forecastPatch(s)) || {}),
        'Baseline Submission': date(b.sub), 'Baseline Approval': date(b.appr),
        'Baseline DT Start': date(b.dtStart), 'Baseline DT Delivery': date(b.dtDel), 'Baseline DT Days': num(b.dtDays),
        'Baseline Issued': date(today), 'Baseline Ref': text(ref), 'Baseline Source': { select: { name: BASELINE_SOURCE } },
      },
    };
  });
  return { ref, writes, items: new Set(writes.map(w => w.itemId)).size, tracks: lanes.size };
}
