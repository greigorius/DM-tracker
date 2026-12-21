// Weekly report: what moved in the week and where the project stands now, for
// one project. Built on the Home model (lanes, drawings, slip vs baseline) and
// the drawing register (every issue and return with its date). Pure.
//
// Audience "client" is for the client's team: anything sitting with DM or DT is
// shown as the client company (we work as part of it), and internal action
// detail is reduced to counts. Audience "internal" shows everything.

import { isOpenAction, isOpenRfi, isOpenVc } from './derive.js';
import { addWD, toISO, wdBetween } from './programme/schedule.js';
import { reportEmail, uk, slipTxt } from './report.js';

export { uk };

const REV_STAGE = { s4: 'S4', s5: 'S5', c01: 'A4.5' };
const INTERNAL = /^(DM|DT)$/i;
const inWeek = (d, from, to) => !!d && d >= from && d <= to;
const laneName = l => `${l.item}${l.multi && l.track ? ` · ${l.track}` : ''}`;

function drawingRange(nos) {
  const list = [...nos].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (list.length === 1) return list[0];
  const first = list[0], last = list.at(-1), cut = first.lastIndexOf('-');
  return last.startsWith(first.slice(0, cut + 1)) ? `${first}–${last.slice(cut + 1)}` : `${first} … ${last}`;
}

/** Sets of drawings that moved together: one row per lane, stage, rev and date. */
function sets(lanes, revs, pick) {
  const out = new Map();
  for (const l of lanes) {
    for (const d of l.drawings) {
      const rv = revs.get(d.id);
      for (const [k, stage0] of Object.entries(REV_STAGE)) {
        for (const e of rv?.[k] || []) {
          const hit = pick(e);
          if (!hit) continue;
          const stage = k === 'c01' && rv.prd?.length ? 'PRD' : stage0;
          const key = `${l.key}|${stage}|${e.rev}|${hit.date}|${hit.grade || ''}`;
          if (!out.has(key)) out.set(key, { item: laneName(l), itemId: l.itemId, stage: `${stage}${e.rev ? ` ${e.rev}` : ''}`, date: hit.date, grade: hit.grade || null, issued: e.issued?.date || null, nos: [], ids: [] });
          out.get(key).nos.push(d.no);
          out.get(key).ids.push(d.id);
        }
      }
    }
  }
  return [...out.values()].map(r => ({ ...r, count: r.nos.length, drawings: drawingRange(r.nos) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.item.localeCompare(b.item, undefined, { numeric: true }));
}

/**
 * weeklyModel({ model, revs, actions, rfis, variations, tasks, weekEnd, audience, client })
 *   model: homeModel(...) for the project; weekEnd: last day of the week (ISO); client: client company name
 */
export function weeklyModel({ model, revs = new Map(), actions = [], rfis = [], variations = [], tasks = [], weekEnd, audience = 'client', client = '' }) {
  const to = weekEnd || model.today;
  const from = toISO(new Date(Date.parse(`${to}T12:00:00Z`) - 6 * 864e5));
  const nextTo = toISO(addWD(to, 5));
  const who = bic => (audience === 'client' && INTERNAL.test(bic || '') ? client || 'Design team' : bic || '');
  const itemName = new Map(tasks.map(t => [t.id, t.title || '']));
  const ids = new Set(model.lanes.map(l => l.itemId));
  const mine = r => (r.itemIds || []).some(id => ids.has(id));
  const lanes = model.lanes;
  const ofProject = r => (r.itemIds || []).filter(id => ids.has(id));
  const short = t => t.split(' - ').slice(0, 2).join(' - ');
  const names = r => ofProject(r).map(id => itemName.get(id)).filter(Boolean).map(short).join(', ');
  const link = r => ({ id: r.id, itemId: ofProject(r)[0] });

  const issued = sets(lanes, revs, e => (e.issued?.kind === 'act' && inWeek(e.issued.date, from, to) ? { date: e.issued.date } : null));
  const returned = sets(lanes, revs, e => (e.result?.kind === 'act' && inWeek(e.result.date, from, to) ? { date: e.result.date, grade: e.result.grade || '' } : null));
  const grades = {};
  for (const r of returned) { const g = r.grade || '—'; grades[g] = (grades[g] || 0) + r.count; }

  const behind = lanes.filter(l => l.behind).map(l => ({
    item: laneName(l), itemId: l.itemId, next: l.next ? `${l.next.label}${l.next.reissue ? ' reissue' : ''}` : '', nextDate: l.next?.date || null,
    nextSlip: l.next?.slip ?? null, production: l.production?.date || null, prodSlip: l.production?.slip ?? null, with: who(l.bic),
  })).sort((a, b) => Math.max(b.prodSlip ?? 0, b.nextSlip ?? 0) - Math.max(a.prodSlip ?? 0, a.nextSlip ?? 0));

  const comingUp = lanes.map(l => {
    const due = l.drawings.filter(d => d.next && d.next.date > to && d.next.date <= nextTo);
    if (!due.length) return null;
    const date = due.map(d => d.next.date).sort()[0];
    return { item: laneName(l), itemId: l.itemId, date, what: [...new Set(due.map(d => `${d.next.stage}${d.next.rev ? ` ${d.next.rev}` : ''}`))].join(', '), count: due.length };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));

  const blockers = lanes.filter(l => l.blocker).map(l => ({ item: laneName(l), itemId: l.itemId, text: l.blocker, with: who(l.bic) }));

  const outstanding = lanes.flatMap(l => l.drawings.filter(d => d.awaiting).map(d => ({ lane: l, d })));
  const oldest = outstanding.reduce((m, x) => Math.max(m, x.d.waitingDays), 0);

  const rf = rfis.filter(r => !r.archived && mine(r));
  const vc = variations.filter(v => !v.archived && mine(v));
  const queries = {
    raised: [
      ...rf.filter(r => inWeek(r.raised, from, to)).map(r => ({ ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title || '', item: names(r), ...link(r), with: who(r.bic) })),
      ...vc.filter(v => inWeek(v.requested || (v.createdAt || '').slice(0, 10), from, to)).map(v => ({ ref: v.code || `VC-${v.number ?? '?'}`, title: v.title || '', item: names(v), ...link(v), with: who(v.bic) })),
    ],
    closed: rf.filter(r => inWeek(r.closed || r.answered || r.responded, from, to) && !isOpenRfi(r)).map(r => ({ ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title || '', item: names(r), ...link(r) })),
    open: rf.filter(isOpenRfi).length + vc.filter(isOpenVc).length,
    overdue: rf.filter(r => isOpenRfi(r) && r.due && r.due < to).length,
  };

  const act = actions.filter(a => !a.archived && a.type !== 'Note' && mine(a));
  const actionsW = {
    raised: act.filter(a => inWeek((a.createdAt || '').slice(0, 10), from, to)).map(a => ({ title: a.title || '', item: names(a), ...link(a), with: who(a.bic), due: a.due || null })),
    closed: act.filter(a => a.done && inWeek(a.closedOn, from, to)).map(a => ({ title: a.title || '', item: names(a), ...link(a), with: who(a.bic) })),
    open: act.filter(isOpenAction).length,
    overdue: act.filter(a => isOpenAction(a) && a.due && a.due < to).length,
  };

  const count = list => list.reduce((n, r) => n + r.count, 0);
  const prodBehind = lanes.filter(l => (l.production?.slip ?? 0) > 0);
  const summary = {
    issued: count(issued), returned: count(returned), grades,
    lanes: lanes.length, behind: behind.length, prodBehind: prodBehind.length,
    worst: prodBehind.reduce((m, l) => Math.max(m, l.production.slip), 0),
    outstanding: outstanding.length, oldest, comingUp: count(comingUp),
  };

  return { audience, from, to, nextTo, summary, issued, returned, behind, comingUp, blockers, queries, actions: actionsW, oldestDays: oldest, workingDays: wdBetween(from, to) + 1 };
}

// ── Sections: shared by the page (clickable rows) and the email ─────────────
const red = (cond, text, bold = cond) => (cond ? { text, tone: 'red', bold } : text);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** One paragraph summary of the week, in words. */
export function weeklySummary(w) {
  const s = w.summary;
  const g = Object.entries(s.grades).sort().map(([k, n]) => `${n} ${k}`).join(', ');
  return [
    `${plural(s.issued, 'drawing')} issued and ${plural(s.returned, 'drawing')} returned${g ? ` (${g})` : ''} this week.`,
    s.prodBehind ? `${plural(s.prodBehind, 'item lane')} ${s.prodBehind === 1 ? 'is' : 'are'} behind the baseline production date, the furthest by ${s.worst} working days.` : 'All production dates are on or ahead of baseline.',
    s.outstanding ? `${plural(s.outstanding, 'drawing')} ${s.outstanding === 1 ? 'is' : 'are'} out for review, the oldest for ${s.oldest} working days.` : 'No drawings are out for review.',
    s.comingUp ? `${plural(s.comingUp, 'drawing')} ${s.comingUp === 1 ? 'is' : 'are'} due to issue next week.` : '',
    `Actions: ${w.actions.open} open${w.actions.overdue ? `, ${w.actions.overdue} overdue` : ''}; ${w.actions.raised.length} raised and ${w.actions.closed.length} closed this week.`,
  ].filter(Boolean).join(' ');
}

/** The report's sections in order (empty ones left out); actions are listed only for the internal audience. */
export function weeklySections(w) {
  const sets = (rows, grade) => rows.map(r => ({ itemId: r.itemId, focus: 'drawings', rowId: r.ids?.[0], cells: [uk(r.date), r.item, `${r.drawings}${r.count > 1 ? ` (${r.count})` : ''}`, r.stage, ...(grade ? [red(r.grade === 'C', r.grade || '—', true)] : [])] }));
  const setCols = grade => [{ label: 'Date', w: 76, nowrap: true }, { label: 'Item', w: 240 }, { label: 'Drawings' }, { label: 'Issue', w: 90, nowrap: true }, ...(grade ? [{ label: 'Grade', w: 60, nowrap: true }] : [])];
  const q = w.queries, a = w.actions;
  return [
    { key: 'issued', title: 'Issued this week', note: `${uk(w.from)} – ${uk(w.to)}`, columns: setCols(false), rows: sets(w.issued, false) },
    { key: 'returned', title: 'Returned this week', columns: setCols(true), rows: sets(w.returned, true) },
    { key: 'behind', title: 'Programme against baseline', note: `${w.behind.length} of ${w.summary.lanes} lanes behind`,
      columns: [{ label: 'Item', w: 260 }, { label: 'Next release' }, { label: 'Slip', w: 90, nowrap: true }, { label: 'Production', w: 90, nowrap: true }, { label: 'Slip', w: 90, nowrap: true }],
      rows: w.behind.map(r => ({ itemId: r.itemId, focus: 'programme', cells: [{ text: r.item, bold: true }, r.next ? `${r.next} ${uk(r.nextDate)}` : 'all issued', red((r.nextSlip ?? 0) > 0, slipTxt(r.nextSlip), false), uk(r.production) || '—', red((r.prodSlip ?? 0) > 0, slipTxt(r.prodSlip))] })) },
    { key: 'next', title: 'Next week', note: `to ${uk(w.nextTo)}`,
      columns: [{ label: 'Date', w: 76, nowrap: true }, { label: 'Item' }, { label: 'Issue', w: 160 }, { label: 'Drawings', w: 80 }],
      rows: w.comingUp.map(r => ({ itemId: r.itemId, focus: 'programme', cells: [{ text: uk(r.date), bold: true }, r.item, r.what, String(r.count)] })) },
    { key: 'blockers', title: 'Blockers',
      columns: [{ label: 'Item', w: 260 }, { label: 'Blocker' }, { label: 'With', w: 130, nowrap: true }],
      rows: w.blockers.map(r => ({ itemId: r.itemId, focus: 'blockers', cells: [{ text: r.item, bold: true }, r.text, r.with] })) },
    { key: 'queries', title: 'RFIs and variations raised or closed', note: `${q.open} open${q.overdue ? ` · ${q.overdue} past response date` : ''}`,
      columns: [{ label: 'Ref', w: 80, nowrap: true }, { label: 'Query' }, { label: 'Item', w: 200 }, { label: 'This week', w: 90, nowrap: true }],
      rows: [...q.raised.map(r => ({ ...r, what: 'Raised' })), ...q.closed.map(r => ({ ...r, what: 'Closed' }))].map(r => ({ itemId: r.itemId, focus: 'rfis', rowId: r.id, cells: [{ text: r.ref, bold: true }, r.title, r.item, r.what] })) },
    ...(w.audience === 'internal' ? [
      { key: 'actionsClosed', title: 'Actions closed this week', columns: [{ label: 'Action' }, { label: 'Item', w: 220 }, { label: 'With', w: 110, nowrap: true }],
        rows: a.closed.map(r => ({ itemId: r.itemId, focus: 'actions', rowId: r.id, cells: [r.title, r.item, r.with] })) },
      { key: 'actionsRaised', title: 'Actions raised this week', note: `${a.open} open · ${a.overdue} overdue`,
        columns: [{ label: 'Action' }, { label: 'Item', w: 220 }, { label: 'With', w: 110, nowrap: true }, { label: 'Due', w: 80, nowrap: true }],
        rows: a.raised.map(r => ({ itemId: r.itemId, focus: 'actions', rowId: r.id, cells: [r.title, r.item, r.with, red(!!(r.due && r.due < w.to), uk(r.due) || '—')] })) },
    ] : []),
  ].filter(s => s.rows.length);
}

/** The email: pick sections by key (default all), bar, summary, greeting and sign-off. */
export function weeklyEmail(w, { project = '', only, bar = true, summary = true, intro = '', outro = '' } = {}) {
  const sections = weeklySections(w).filter(s => !only || only.includes(s.key));
  return reportEmail({ title: 'Weekly design report', meta: [project, `week ending ${uk(w.to)}`].filter(Boolean).join(' · '), summary: summary ? weeklySummary(w) : '', sections, bar, intro, outro });
}
export const weeklyHtml = (w, o) => weeklyEmail(w, o).html;
export const weeklyText = (w, o) => weeklyEmail(w, o).text;
