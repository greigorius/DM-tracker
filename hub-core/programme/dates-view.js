// What the Programme page shows for one item track, from the Programme Dates engine
// (forecast.js via item-forecast.js) — the same dates the Items page shows and edits.
// Same shape as view.js itemView (the old Tasks Adj engine), so the Programme tabs,
// Projects lens and exports read one source.
//
// One view per item track with Programme Dates rows; an item with no rows gets one
// idle view ("set it up on the Items page"). Main track id = item id; other tracks
// `${itemId}::${track}`.

import { itemTracks, itemForecast, pendingReverts, trackDrawings } from './item-forecast.js';
import { engineRow } from './adapter.js';
import { drawingBreakdown, wdBetween } from './schedule.js';

const CLOSED_STATUS = /^(complete|omitted|design complete|close out|pc approved)$/i;
const NAME = { s4: 'Approval issue', s5: 'Revision issue', c01: 'Construction issue' };
const SUB_ACT = { s4: 'sub1ActDate', s5: 'sub2ActDate', c01: 'subCActDate' };
const STATUS = { s4: 's4Status', s5: 's5Status' };
const RANK = { C: 4, Rejected: 4, B: 3, A: 2, Approved: 2, NA: 1 };
const worst = gs => (gs || []).reduce((w, g) => (!w || (RANK[g] || 0) > (RANK[w] || 0) ? g : w), null);

export const trackViewId = (itemId, track = '') => (track ? `${itemId}::${track}` : itemId);

/** The next date still to happen on a forecast (Items page rule): { label, date } */
export function nextDate(stages, today) {
  let best = null;
  for (const s of stages || []) {
    if (s.notRequired || s.noForecast || s.stage === 'Install') continue;
    const f = s.reissue || s;
    const signOff = s.stage === 'A4.5' || s.stage === 'PRD';
    const cands = s.stage === 'Production'
      ? [!s.subActual && ['Production', f.sub]]
      : [!s.subActual || s.reissue ? [`${s.stage} Sub`, f.sub] : null, !s.apprActual || s.reissue ? [`${s.stage} ${signOff ? 'Sign-off' : 'Return'}`, f.appr] : null];
    for (const c of cands) if (c && c[1] && c[1] >= today && (!best || c[1] < best.date)) best = { label: c[0], date: c[1] };
  }
  return best;
}

// Latest revision across drawings: P01 < P02 < P02A < C01 (construction issue follows the
// preliminary series); revisions that don't parse are ignored.
const REV = /^([A-Z]{1,2})(\d{1,3})([A-Z]?)$/;
const SERIES = { P: 1, C: 2 };
const revKey = r => { const m = REV.exec(String(r || '').trim().toUpperCase()); return m && [SERIES[m[1]] ?? 0, Number(m[2]), m[3]]; };
const revAfter = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] > b[2]) - (a[2] < b[2]);
export function latestRev(drawings) {
  let best = null, bk = null;
  for (const d of drawings || []) {
    const k = revKey(d?.rev);
    if (k && (!bk || revAfter(k, bk) > 0)) { best = String(d.rev).trim().toUpperCase(); bk = k; }
  }
  return best;
}

/** Next date across an item's lanes (from trackForecasts), with that lane's latest revision: "S5 (P02) Sub". */
export function nextWithRev(lanes, today) {
  let best = null;
  for (const l of lanes || []) {
    const n = nextDate(l.forecast, today);
    if (n && (!best || n.date < best.date)) best = { ...n, lane: l.track || '', drawings: l.drawings };
  }
  if (!best) return null;
  const { drawings, ...n } = best;
  const rev = latestRev(drawings);
  return { ...n, rev, label: rev ? n.label.replace(/^(\S+)/, `$1 (${rev})`) : n.label };
}

function stageView(key, s, row, today) {
  const label = key === 'c01' ? (s?.stage === 'PRD' ? 'PRD' : 'A4.5') : key.toUpperCase();
  if (!s || s.notRequired) return { key, label, name: NAME[key], na: true, notRequired: !!s?.notRequired, state: 'na' };
  const re = s.reissue || null;
  const f = re || s;
  const closed = !!s.subActual && !re;
  const pinned = re ? !!re.pinned : !!s.pinned;
  const sub = { date: f.sub || null, kind: closed ? 'act' : pinned ? 'manual' : 'fc' };
  const appr = { date: f.appr || null, kind: s.apprActual && !re ? 'act' : (f.apprOverride || s.apprOverride) ? 'manual' : 'fc' };
  const start = { date: f.dtStart || null, kind: (f.startOverride || s.startOverride) ? 'manual' : closed && !s.dtStartAssumed ? 'act' : 'fc' };
  const del = { date: f.dtDel || null, kind: closed ? 'act' : 'fc' };
  const grade = STATUS[key] ? worst(row[STATUS[key]]) : s.grade || null;
  const prog = row.mdsProgress?.[SUB_ACT[key]];
  const issued = prog && !prog.unassigned && prog.done > 0 && prog.done < prog.n ? { done: prog.done, n: prog.n } : null;
  const conflict = s.conflict || 0;
  const passed = !closed && !s.noForecast && !!sub.date && sub.date < today;

  let tag = 'Forecast', tone = 'muted';
  if (s.noForecast) tag = 'Past drawing · no issue recorded';
  else if (closed) { tag = s.apprActual ? `Issued · ${grade === 'Approved' || s.grade === 'Signed off' ? 'approved' : grade || 'returned'}` : 'Issued · awaiting'; tone = 'ok'; }
  else if (re) { tag = `Reissue (${s.reissueReason || `back ${s.grade || 'C'}`})${pinned ? ' · pinned' : ''}`; tone = 'accent'; }
  else if (pinned) { tag = 'Pinned'; tone = 'accent'; }
  else if (f.early) { tag = `Latest for ${f.drivenBy}`; tone = 'accent'; }
  if (!closed) {
    if (conflict > 0) { tag = `Conflict · ${conflict}d short`; tone = 'danger'; }
    else if (s.startPast) { tag = 'DT start passed'; tone = 'danger'; }
    else if (passed) { tag = 'Date passed'; tone = 'danger'; }
    else if (s.unverified) { tag = 'DT days unverified'; tone = 'accent'; }
  }

  return {
    key, label, name: NAME[key], na: false, stage: s.stage,
    state: closed ? 'closed' : re ? 'pending' : s.noForecast ? 'noForecast' : 'open',
    tag, tone, grade, issued, start, del, sub, appr, passed, pinned,
    conflict, achievable: conflict > 0 ? (f.earlySub || f.early?.sub || null) : null,
    float: f.float ?? null, unverified: !!s.unverified, noForecast: !!s.noForecast,
    baseline: s.baselineSub || null, variance: s.variance ?? null, rag: s.rag || null,
    dtDays: f.dtDays ?? s.dtDays ?? null, dtSource: f.dtSource || s.dtSource || null,
    notes: s.notes || [],
    closedSub: re ? s.sub : null, closedAppr: re ? s.appr : null, statusC: !!re,
    canStart: false, startManual: start.kind === 'manual',
    past: !closed && s.startPast && start.date ? { key: 'start', date: start.date, days: wdBetween(start.date, today) } : null,
  };
}

const short = s => s.label;

/** One item track's view. `fc` = itemForecast result (null: no Programme Dates rows). */
export function datesItemView({ task, track = '', fc, row, reverts = [], holds = [], today }) {
  const keyOf = st => (st === 'S4' ? 's4' : st === 'S5' ? 's5' : st === 'A4.5' || st === 'PRD' ? 'c01' : null);
  const by = {};
  for (const s of fc || []) { const k = keyOf(s.stage); if (k) by[k] = s; }
  const nca = !!row.noClientApproval;
  const stages = fc ? ['s4', 's5', 'c01'].map(k => (nca && k !== 'c01' ? { key: k, label: k.toUpperCase(), name: NAME[k], na: true, state: 'na' } : stageView(k, by[k], row, today))) : [];
  const live = stages.filter(s => !s.na);
  const P = (fc || []).find(s => s.stage === 'Production') || null;
  const I = (fc || []).find(s => s.stage === 'Install') || null;
  const prod = {
    date: P?.sub || null, kind: P ? (P.subActual ? 'act' : P.pinned ? 'manual' : 'fc') : null,
    target: P?.baselineSub || null, float: P?.float ?? null, pinned: !!P?.pinned, conflict: P?.conflict || 0,
    variance: P?.variance ?? null, rag: P?.rag || null,
  };
  const install = I?.sub || null;
  const closed = CLOSED_STATUS.test(task.status || '');
  const bd = drawingBreakdown(row);

  // Flags (chips)
  const flags = [];
  for (const r of reverts) flags.push({ text: `${r.stage} C reverted to ${r.to}`, tone: 'danger' });
  for (const s of live) {
    if (s.conflict > 0) flags.push({ text: `${short(s)} ${s.conflict}d short`, tone: 'danger' });
    else if (s.past) flags.push({ text: `${short(s)} DT start passed`, tone: 'danger' });
    else if (s.passed) flags.push({ text: `${short(s)} date passed`, tone: 'danger' });
    if (s.state === 'pending') flags.push({ text: `${short(s)} reissue`, tone: 'accent' });
    if (s.unverified && s.state === 'open') flags.push({ text: `${short(s)} DT days unverified`, tone: 'accent' });
    if (s.rag === 'Red' && s.state !== 'closed') flags.push({ text: `${short(s)} +${s.variance}d vs baseline`, tone: 'danger' });
  }
  if (prod.conflict > 0) flags.push({ text: `Production ${prod.conflict}d short`, tone: 'danger' });
  else if (prod.rag === 'Red') flags.push({ text: `Production +${prod.variance}d vs baseline`, tone: 'danger' });
  if (holds.length) flags.push({ text: `${holds.length} hold${holds.length === 1 ? '' : 's'}`, tone: 'info' });
  if (bd.split) flags.push({ text: 'Split', tone: 'info' });

  // Review group, reason and what to do (the fix is always on Workspace → Items)
  const where = 'Adjust it on Workspace → Items (Programme).';
  const dataNotes = live.flatMap(s => s.notes.filter(n => /ignored/i.test(n)).map(n => `${s.label}: ${n}`));
  const conflictStage = live.find(s => s.conflict > 0) || (prod.conflict > 0 ? { label: 'Production', conflict: prod.conflict, achievable: null, sub: { date: prod.date } } : null);
  const startPast = live.find(s => s.past);
  const passed = live.find(s => s.passed);
  const unverified = live.find(s => s.unverified && s.state === 'open');
  const red = live.find(s => s.rag === 'Red' && s.state !== 'closed') || (prod.rag === 'Red' ? { label: 'Production', variance: prod.variance } : null);
  let group = 'ok', reason = 'On track', todo = 'Nothing to do. Dates are forecast from the drawing schedule and the Programme Dates inputs.';
  if (closed || !fc) {
    group = 'idle';
    reason = closed ? task.status : 'No Programme Dates rows';
    todo = closed ? 'Nothing to programme.' : 'This item has no Programme Dates rows yet, so it has no forecast. Set it up from Workspace → Items.';
  } else if (reverts.length) {
    group = 'fix';
    reason = `${reverts[0].stage} C grade reverted`;
    todo = `${reverts[0].title}. The programme follows the drawings' current status, so the reissue has dropped out. Check the moved dates and Apply on Workspace → Items.`;
  } else if (dataNotes.length) {
    group = 'fix';
    reason = 'Recorded dates out of order';
    todo = `${dataNotes[0]}. Correct the date on the Master Drawing Schedule or the Programme Dates row.`;
  } else if (conflictStage || startPast) {
    group = 'challenge';
    if (conflictStage) {
      reason = `${conflictStage.label} ${conflictStage.conflict}d short`;
      todo = `The ${conflictStage.label} date (${conflictStage.sub?.date || '—'}) needs ${conflictStage.conflict} more working day${conflictStage.conflict === 1 ? '' : 's'} than it allows${conflictStage.achievable ? `; the earliest it can go is ${conflictStage.achievable}` : ''}. Ask for a new date, or shorten DT days. ${where}`;
    } else {
      reason = `${startPast.label} DT start already passed`;
      todo = `To make the ${startPast.label} date the DT needed to start on ${startPast.past.date}. Check the DT has started, set the DT start, or move the date. ${where}`;
    }
  } else if (passed || red) {
    group = 'check';
    if (passed) { reason = `${passed.label} date passed`; todo = `${passed.label} was due ${passed.sub.date} and hasn't been recorded. Record the issue on the drawing schedule if it has gone; otherwise move the pin. ${where}`; }
    else { reason = `${red.label} +${red.variance}d vs baseline`; todo = `${red.label} is forecast ${red.variance} working day${red.variance === 1 ? '' : 's'} after the baseline. Accelerate, or issue a new baseline. ${where}`; }
  } else if (unverified) {
    // Provisional DT days are common (most items before S4): a flag, not a Check
    reason = `On track · ${unverified.label} DT days provisional`;
    todo = `${unverified.label} uses the provisional ${unverified.dtDays} DT days. Enter the real DT days when known. ${where}`;
  }

  return {
    id: trackViewId(task.id, track), itemId: task.id, track,
    name: track ? `${task.title || ''} · ${track}` : (task.title || ''), url: task.url, projectId: task.projectId, status: task.status,
    prog: false, nca, reissueReason: null,
    dwgFirst: row.mdsDwgFirst || null, dwgCount: row.mdsDwgCount || 0,
    stages, prod, install, flags, group, reason, todo,
    next: fc ? nextDate(fc, today) : null, closed,
    drawings: bd, holds: holds.map(h => h.label), violations: [], dataIssues: dataNotes,
    fc: fc || null, row,
  };
}

/** Every track view for the given tasks. */
export function datesItemViews(ctx, tasks, today) {
  const out = [];
  for (const task of tasks) {
    const holds = ctx.holds[task.id] || [];
    const tracks = itemTracks(ctx, task.id).filter(t => t.hasRows);
    if (!tracks.length) {
      out.push(datesItemView({ task, fc: null, row: engineRow(task, ctx.dwg.get(task.id) || [], holds), holds, today }));
      continue;
    }
    for (const t of tracks) {
      if (t.track && !t.drawings.length) {
        // Rows but no drawings (e.g. a track named "Main" by mistake): nothing to forecast from
        const v = datesItemView({ task, track: t.track, fc: null, row: engineRow(task, [], holds), holds, today });
        out.push({ ...v, group: 'fix', reason: `Track "${t.track}" has no drawings`,
          todo: `Track "${t.track}" has Programme Dates rows but no drawings on it, so it can't be forecast. If it was set up by mistake, archive its rows in Programme Dates; otherwise move its drawings onto it (Workspace → Items → Tracks).`,
          flags: [{ text: 'Track has no drawings', tone: 'danger' }] });
        continue;
      }
      const fc = itemForecast(ctx, task, { today, track: t.track });
      const row = engineRow(task, trackDrawings(ctx, task.id, t.track), holds);
      out.push(datesItemView({ task, track: t.track, fc, row, reverts: pendingReverts(ctx, task.id, t.track), holds, today }));
    }
  }
  return out;
}

/** Timeline report forecasts (hub-core/timeline.js `forecasts`): itemId → { s4, s5, con }, main track. */
export function timelineForecasts(views) {
  const out = new Map();
  for (const v of views) {
    if (v.track || !v.fc) continue;
    const cell = s => (!s || s.na ? null : { sub: s.state === 'closed' ? null : s.sub.date, appr: s.appr.date, reissue: s.state === 'pending' });
    const by = Object.fromEntries(v.stages.map(s => [s.key, s]));
    out.set(v.itemId, { s4: cell(by.s4), s5: cell(by.s5), con: cell(by.c01) });
  }
  return out;
}

// ── Programme PDF / Item rows (TimelineReport, timelineXlsx) ─────────────────
const dayDiff = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
const late = (d, today) => (d && d < today ? dayDiff(d, today) : 0);

function reportStage(s, today) {
  if (!s || s.na) return { na: true, sub: null, ret: null };
  const closed = s.state === 'closed';
  const sub = closed
    ? { kind: 'act', date: s.sub.date }
    : { kind: 'plan', date: s.sub.date, late: late(s.sub.date, today), reissue: s.state === 'pending', ...(s.issued ? { issued: s.issued.done, total: s.issued.n } : {}) };
  const ret = s.appr.kind === 'act'
    ? { kind: 'act', date: s.appr.date, grade: s.key === 'c01' ? 'Approved' : s.grade }
    : { kind: 'plan', date: s.appr.date, late: late(s.appr.date, today), awaiting: closed };
  return { sub, ret, reissue: s.state === 'pending' };
}

/**
 * Report rows (same shape as timeline.js buildTimeline) from the Programme page views:
 * one row per item track, every date exactly as the Programme tabs and Items page show it.
 */
export function timelineRowsFromViews(views, tasksById, today) {
  return views.map(v => {
    const t = tasksById.get(v.itemId) || {};
    const by = Object.fromEntries((v.stages || []).map(s => [s.key, s]));
    const blank = { sub: { kind: 'plan', date: null, late: 0 }, ret: { kind: 'plan', date: null, late: 0 } };
    const stages = v.fc
      ? { s4: reportStage(by.s4, today), s5: reportStage(by.s5, today), con: reportStage(by.c01, today) }
      : { s4: v.nca ? { na: true } : blank, s5: v.nca ? { na: true } : blank, con: blank };
    const cells = Object.values(stages).flatMap(s => [s.sub, s.ret]).filter(Boolean);
    return {
      id: v.id, itemId: v.itemId, url: v.url, title: v.name, projectId: v.projectId,
      bic: t.bic, dtIds: t.dtIds || [], status: v.status, prd: v.nca, programmeDriven: false,
      first: v.dwgFirst, count: v.dwgCount, drawings: [], stages,
      overdue: cells.some(c => c.late > 0), awaiting: cells.some(c => c.awaiting),
    };
  });
}

// ── Next submission (Team page) ──────────────────────────────────────────────
// Statuses from production on: design is complete, so the item counts as closed for the team.
export const DESIGN_CLOSED = /^(design complete|in production|in manufacture|on site|close out|pc approved|complete)$/i;

/**
 * The next submission still to go for an item, across its tracks: the earliest unissued
 * (or reissue) submission. A date already passed is returned too (late: true) — it's the
 * one still owed. { label, date, late, pinned, track } or null.
 */
export function nextSubmission(views, today) {
  let best = null;
  for (const v of views) {
    for (const s of v.stages || []) {
      if (s.na || s.state === 'closed' || s.noForecast || !s.sub?.date) continue;
      const c = { label: `${s.label}${s.state === 'pending' ? ' reissue' : ''}`, date: s.sub.date, late: s.sub.date < today, pinned: s.sub.kind === 'manual', track: v.track || '', issued: s.issued || null };
      if (!best || c.date < best.date) best = c;
    }
  }
  return best;
}

// ── Where an item has got to (when there's no date still to come) ─────────────
const dm = iso => { const [, m, d] = iso.split('-'); return `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}`; };

/**
 * A short status for an item with no current / upcoming stage dates, e.g.
 * "A4.5 signed off 8 Dec", "S5 issued 3 Dec · awaiting return", "S4 returned B 12 Nov".
 * From the furthest issued stage of its forecast, else the furthest drawing position.
 */
export function itemPosition(views) {
  let best = null;
  for (const v of views || []) {
    const done = (v.stages || []).filter(s => !s.na && s.state === 'closed');
    const s = done[done.length - 1];
    if (s) {
      const signOff = s.key === 'c01';
      const text = s.appr?.kind === 'act'
        ? `${s.label} ${signOff ? 'signed off' : `returned${s.grade ? ` ${s.grade}` : ''}`}${s.appr.date ? ` ${dm(s.appr.date)}` : ''}`
        : `${s.label} issued${s.sub?.date ? ` ${dm(s.sub.date)}` : ''} · awaiting ${signOff ? 'sign-off' : 'return'}`;
      const rank = ['s4', 's5', 'c01'].indexOf(s.key) * 2 + (s.appr?.kind === 'act' ? 1 : 0);
      if (!best || rank > best.rank) best = { rank, text: `${text}${v.track ? ` (${v.track})` : ''}` };
    }
  }
  if (best) return best.text;
  // No forecast: the furthest counted drawing on the drawing schedule
  const dwgs = (views || []).flatMap(v => v.drawings?.dwgs || []).filter(d => d.counted);
  const top = dwgs.reduce((m, d) => (!m || d.pos.step > m.pos.step ? d : m), null);
  if (!top) return null;
  if (!top.pos.step) return 'Not issued yet';
  return `${top.pos.label.replace(' status', ' returned')}${top.pos.status ? ` ${top.pos.status}` : ''}${top.pos.date ? ` ${dm(top.pos.date)}` : ''}`;
}
