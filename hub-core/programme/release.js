// ─────────────────────────────────────────────────────────────────────────────
// DRAWING RELEASE SCHEDULE — one row per item: first drawing number, number of
// drawings, and the ADJUSTED submission date for each stage.
//   done      every drawing (Dwg No. Assigned = Drawing) submitted → actual date
//   progress  some submitted → adjusted forecast for the rest, with n/N
//   forecast  none submitted yet → adjusted forecast
//   reissue   issued before, reissue pending (or superseded by an earlier stage's
//             reissue) → the reissue (Adj) date
//   na        stage skipped (No Client Approval items have no S4 / S5)
// releaseRow reads the old Tasks Adj engine; the Programme page uses releaseRowFromView
// and releaseEvents (Programme Dates engine).
// ─────────────────────────────────────────────────────────────────────────────
import { toDate, toISO, constrLabel } from './schedule.js';

export const RELEASE_STAGES = [
  { key: 's4',  label: 'S4 Submission',  mdsKey: 'sub1ActDate', adj: c => c.sub1A, ncaSkip: true },
  { key: 's5',  label: 'S5 Submission',  mdsKey: 'sub2ActDate', adj: c => c.sub2A, ncaSkip: true },
  { key: 'c01', label: 'A4.5 / PRD Submission', mdsKey: 'subCActDate', adj: c => c.subCA },
];

export function releaseStage(row, c, stage) {
  if (stage.ncaSkip && row.noClientApproval) return { state: 'na', date: null };
  const ss = c?.stages?.[stage.key];
  if (ss?.state === 'pending' || ss?.state === 'required' || ss?.state === 'superseded') return { state: 'reissue', date: toDate(ss.date), locked: ss.locked };
  const prog   = row.mdsProgress?.[stage.mdsKey] || null;
  const actual = toDate(row[stage.mdsKey]);
  if (actual) return { state: 'done', date: actual, done: prog?.done ?? null, n: prog?.n ?? null };
  const date = toDate(stage.adj(c)) || null;
  if (prog && prog.done > 0 && prog.done < prog.n) return { state: 'progress', date, done: prog.done, n: prog.n };
  return { state: date ? 'forecast' : 'none', date };
}

export function releaseRow(row, c) {
  return {
    name: row.name,
    constrType: constrLabel(row.noClientApproval),
    dwgFirst: row.mdsDwgFirst || null,
    dwgCount: row.mdsDwgCount ?? 0,
    stages: Object.fromEntries(RELEASE_STAGES.map(st => [st.key, releaseStage(row, c, st)])),
  };
}

// ── Release events ───────────────────────────────────────────────────────────
// One event per item track × stage submission, split around today, from the
// Programme page views (dates-view.js — the Programme Dates engine):
//   issued   every drawing submitted → the recorded (actual) date; a stage back C
//            keeps its earlier issue as an issued event as well as the reissue
//   overdue  date has passed and not (fully) recorded
//   due      today or later — forecast, pinned or reissue
// Sorted by date, then item name.
export function releaseEvents(items, today) {
  const out = [];
  for (const i of items) {
    for (const s of i.stages || []) {
      if (s.na) continue;
      const base = {
        itemId: i.itemId || i.id, viewId: i.id, name: i.name, projectId: i.projectId,
        stage: s.key, stageLabel: s.label, dwgFirst: i.dwgFirst || null, dwgCount: i.dwgCount || 0,
      };
      if (s.closedSub) out.push({ ...base, id: `${i.id}:${s.key}:prev`, date: s.closedSub, status: 'issued', kind: 'act', reissue: false, issued: null });
      if (!s.sub?.date) continue;
      const done = s.state === 'closed';
      out.push({
        ...base, id: `${i.id}:${s.key}`, date: s.sub.date,
        status: done ? 'issued' : s.sub.date < today ? 'overdue' : 'due',
        kind: s.sub.kind, reissue: s.state === 'pending', issued: s.issued || null,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
}

/** Release workbook row (exportReleaseWorkbook) from a Programme page view. */
export function releaseRowFromView(v) {
  const st = key => {
    const s = v.stages.find(x => x.key === key);
    if (!s || s.na) return { state: 'na', date: null };
    if (s.state === 'pending') return { state: 'reissue', date: s.sub.date };
    if (s.state === 'closed') return { state: 'done', date: s.sub.date };
    if (s.issued) return { state: 'progress', date: s.sub.date, done: s.issued.done, n: s.issued.n };
    return { state: s.sub.date ? 'forecast' : 'none', date: s.sub.date };
  };
  return { name: v.name, constrType: constrLabel(v.nca), dwgFirst: v.dwgFirst, dwgCount: v.dwgCount, stages: { s4: st('s4'), s5: st('s5'), c01: st('c01') } };
}

// Monday of the week an ISO date falls in (ISO yyyy-mm-dd)
export function weekOf(isoDate) {
  const d = toDate(isoDate);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toISO(d);
}
