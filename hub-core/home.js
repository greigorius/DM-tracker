// Home: the drawing release schedule for one project, with the metrics that say
// how delivery is going. Pure, so it's tested and shared with any export.
//
// One row per item lane (Programme Dates engine), each with its drawings (drawing
// register). "On track" means meeting the baseline: slip = working days the lane's
// next release (and its production start) is behind the Current baseline.

import { itemTracks, itemForecast, trackDrawings, laneWithdrawn } from './programme/item-forecast.js';
import { addWD, wdBetween, toISO } from './programme/schedule.js';
import { isOpenAction } from './derive.js';

const ISSUE = ['S4', 'S5', 'A4.5', 'PRD'];
const LABEL = { S4: 'S4', S5: 'S5', 'A4.5': 'A4.5', PRD: 'PRD' };
const REV_STAGE = { s4: 'S4', s5: 'S5', c01: 'A4.5' };
const COORD = /^0{2,}\d?-|^00[01]-/;               // Design Coordination / Document Control items
const CLOSED = /^(complete|omitted|close out|pc approved)$/i;
export const HORIZON_WD = 10;                         // "due soon" and DT load look this far ahead

const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

/** The lane's next release: the first issue stage still to go (a reissue counts). */
function nextRelease(fc) {
  for (const s of fc) {
    if (!ISSUE.includes(s.stage) || s.notRequired || s.noForecast || s.withdrawn) continue;
    if (s.subActual && !s.reissue) continue;
    const f = s.reissue || s;
    return {
      stage: s.stage, label: LABEL[s.stage], reissue: !!s.reissue, date: f.sub || null, ret: f.appr || null,
      pinned: !!(f.pinned || s.pinned), conflict: s.conflict || 0,
      // A reissue repeats an issue the baseline already counted, so it has no baseline of its own
      baseline: s.reissue ? null : s.baselineSub || null,
      slip: s.reissue ? null : s.variance ?? null,
    };
  }
  return null;
}

/** Issued and not yet back: the stage the lane is waiting on the client for. */
function awaiting(fc) {
  for (const s of fc) {
    if (!ISSUE.includes(s.stage) || s.notRequired || s.withdrawn) continue;
    if (s.subActual && !s.apprActual && !s.reissue) return { stage: s.stage, since: s.sub, due: s.appr || null };
  }
  return null;
}

/** Per drawing: where it has got to and what it issues next, from the drawing register. */
function drawingRow(d, rv, today) {
  let next = null, last = null, out = null;
  for (const [k, stage] of Object.entries(REV_STAGE)) {
    for (const e of rv?.[k] || []) {
      if (e.issued?.kind === 'fc' && e.issued.date && (!next || e.issued.date < next.date)) {
        next = { date: e.issued.date, stage: k === 'c01' && rv.prd?.length ? 'PRD' : stage, rev: e.rev || null, inFlight: !!e.inFlight, note: e.note || null };
      }
      if (e.issued?.kind === 'act' && e.issued.date && (!last || e.issued.date >= last.date)) {
        last = { date: e.issued.date, stage, rev: e.rev || null, grade: e.result?.kind === 'act' ? e.result.grade || null : null, returned: e.result?.kind === 'act' ? e.result.date : null };
        out = e.result?.kind === 'act' ? null : { stage, rev: e.rev || null, since: e.issued.date, due: e.result?.date || null };
      }
    }
  }
  return {
    id: d.id, no: d.title || '', name: d.name || '', rev: d.rev || null, type: d.type || null,
    next, last, awaiting: out, waitingDays: out ? Math.max(0, wdBetween(out.since, today)) : 0,
  };
}

/**
 * homeModel({ ctx, tasks, drawings, revs, actions, team, projectId, today })
 *   ctx: programmeContext(snaps); revs: buildDrawingRevs(...) Map
 * → { lanes, metrics, horizon }
 */
export function homeModel({ ctx, tasks = [], revs = new Map(), actions = [], team = [], projectId, today }) {
  const horizon = toISO(addWD(today, HORIZON_WD));
  const teamName = new Map(team.map(t => [t.id, t.title || '']));
  const items = tasks.filter(t => !t.archived && t.projectId === projectId && !COORD.test(t.title || '') && !CLOSED.test(t.status || ''))
    .sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true }));

  const lanes = [];
  for (const item of items) {
    const tracks = itemTracks(ctx, item.id).filter(t => t.hasRows);
    for (const t of tracks) {
      if (laneWithdrawn(ctx, item.id, t.track)) continue;
      const fc = itemForecast(ctx, item, { today, track: t.track });
      if (!fc) continue;
      const by = Object.fromEntries(fc.map(s => [s.stage, s]));
      const prod = by.Production && !by.Production.notRequired ? by.Production : null;
      const dwgs = trackDrawings(ctx, item.id, t.track).filter(d => d.type === 'Drawing')
        .map(d => drawingRow(d, revs.get(d.id), today))
        .sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
      const next = nextRelease(fc);
      if (!next && !dwgs.length) continue;   // nothing to release here (tests, templates, finished lanes with no drawings)
      const prodSlip = prod?.variance ?? null;
      // DT drawing work under way or starting within the horizon
      const dtWork = fc.filter(s => ISSUE.includes(s.stage) && !s.notRequired && (!s.subActual || s.reissue))
        .map(s => s.reissue || s).find(f => f.dtStart && f.dtDel && f.dtStart <= horizon && f.dtDel >= today) || null;
      lanes.push({
        key: `${item.id}::${t.track}`, itemId: item.id, item: item.title || 'Untitled', track: t.track,
        multi: tracks.length > 1, status: item.status || '', bic: item.bic || '',
        blocker: item.blockerNote || (Array.isArray(item.blocker) ? item.blocker.join(', ') : item.blocker || ''), reissueReason: item.reissueStage ? item.reissueReason || '' : '',
        dts: (item.dtIds || []).map(id => teamName.get(id)).filter(Boolean),
        next, awaiting: awaiting(fc),
        production: prod ? { date: prod.sub || null, actual: !!prod.subActual, pinned: !!prod.pinned, baseline: prod.baselineSub || null, slip: prodSlip } : null,
        overdue: !!(next?.baseline && next.baseline < today),
        behind: (prodSlip ?? 0) > 0 || (next?.slip ?? 0) > 0,
        noBaseline: !prod?.baselineSub,
        dtWork: dtWork ? { from: dtWork.dtStart, to: dtWork.dtDel } : null,
        drawings: dwgs,
      });
    }
  }

  // Open actions on this project's items
  const itemIds = new Set(items.map(i => i.id));
  const openActions = actions.filter(a => isOpenAction(a) && (a.itemIds || []).some(id => itemIds.has(id)));
  const dueActions = openActions.filter(a => a.due && a.due <= horizon);
  const overdueActions = openActions.filter(a => a.due && a.due < today);
  const actionItems = new Set(dueActions.flatMap(a => a.itemIds || []));

  // Metrics, each with the filter it applies to the schedule
  const dueSoon = lanes.filter(l => l.drawings.some(d => d.next && d.next.date <= horizon) || (l.next?.date && l.next.date <= horizon));
  const dueDrawings = lanes.reduce((n, l) => n + l.drawings.filter(d => d.next && d.next.date <= horizon).length, 0);
  const overdue = lanes.filter(l => l.overdue);
  const waiting = lanes.flatMap(l => l.drawings.filter(d => d.awaiting));
  const oldest = waiting.reduce((m, d) => Math.max(m, d.waitingDays), 0);
  const behind = lanes.filter(l => l.behind);
  const worst = behind.reduce((m, l) => Math.max(m, l.production?.slip ?? 0, l.next?.slip ?? 0), 0);
  const blocked = lanes.filter(l => l.blocker);
  const parties = {};
  for (const l of blocked) { const p = l.bic || 'Unassigned'; parties[p] = (parties[p] || 0) + 1; }
  const busy = lanes.filter(l => l.dtWork);
  const dtLoad = {};
  for (const l of busy) for (const n of l.dts.length ? l.dts : ['No DT']) dtLoad[n] = (dtLoad[n] || 0) + 1;

  const metrics = [
    { key: 'due', label: `Releases due in ${HORIZON_WD} WD`, value: dueDrawings, sub: `${dueSoon.length} lane${dueSoon.length === 1 ? '' : 's'} · to ${horizon.slice(8, 10)}/${horizon.slice(5, 7)}`, lanes: new Set(dueSoon.map(l => l.key)), tone: 'info' },
    { key: 'overdue', label: 'Overdue releases', value: overdue.length, sub: 'baseline date passed', lanes: new Set(overdue.map(l => l.key)), tone: overdue.length ? 'danger' : 'ok' },
    { key: 'awaiting', label: 'Awaiting client return', value: waiting.length, sub: waiting.length ? `oldest ${oldest} WD` : 'none out', lanes: new Set(lanes.filter(l => l.drawings.some(d => d.awaiting)).map(l => l.key)), tone: oldest > 15 ? 'danger' : 'muted' },
    { key: 'behind', label: 'Behind baseline', value: behind.length, sub: behind.length ? `worst +${worst} WD` : 'all on baseline', lanes: new Set(behind.map(l => l.key)), tone: behind.length ? 'danger' : 'ok' },
    { key: 'blocked', label: 'Open blockers', value: blocked.length, sub: Object.entries(parties).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([p, n]) => `${p} ${n}`).join(' · ') || 'none', lanes: new Set(blocked.map(l => l.key)), tone: blocked.length ? 'accent' : 'ok' },
    { key: 'actions', label: 'Actions due', value: dueActions.length, sub: overdueActions.length ? `${overdueActions.length} overdue` : 'none overdue', lanes: new Set(lanes.filter(l => actionItems.has(l.itemId)).map(l => l.key)), tone: overdueActions.length ? 'danger' : 'muted' },
    { key: 'dt', label: `DT load, next ${HORIZON_WD} WD`, value: Object.keys(dtLoad).length, sub: Object.entries(dtLoad).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([p, n]) => `${p.split(' ')[0]} ${n}`).join(' · ') || 'no DT work', lanes: new Set(busy.map(l => l.key)), tone: 'muted' },
  ];

  return { lanes, metrics, horizon, today, actions: { open: openActions, due: dueActions, overdue: overdueActions } };
}

/** Lanes that pass the Home filters: a metric key, a search string. */
export function filterLanes(model, { metric = '', q = '' } = {}) {
  const m = metric ? model.metrics.find(x => x.key === metric) : null;
  const needle = q.trim().toLowerCase();
  return model.lanes.filter(l => (!m || m.lanes.has(l.key))
    && (!needle || l.item.toLowerCase().includes(needle) || l.track.toLowerCase().includes(needle) || l.drawings.some(d => d.no.toLowerCase().includes(needle))));
}

export { later };
