// Meeting agenda: generated from the Home model for one project and one party
// (who it's with: Architect, Client, Contractor, a supplier, DT...). Pure, so
// the page preview and the copied email are the same thing.
//
// Sections, each left out when empty:
//   1. Blockers sitting with them           (item lanes with a blocker, BIC = party)
//   2. Returns they owe                     (drawings out for review on their items)
//   3. Programme: behind baseline           (lanes behind, slip in WD)
//   4. Releases coming up                   (next releases within the look-ahead)
//   5. Open RFIs and variations with them
//   6. Open actions with them               (overdue first)
// "All parties" gives the whole project for a design team meeting.

import { isOpenAction, isOpenRfi, isOpenVc } from './derive.js';
import { reportEmail, uk, slipTxt } from './report.js';

export { uk };

export const ALL = '';
const by = (party, bic) => !party || (bic || '') === party;
const num = (prefix, n) => (n == null || n === '' ? prefix : `${prefix}-${String(n).padStart(3, '0')}`);

/** The parties anything on this project sits with, for the picker. */
export function agendaParties(model, { actions = [], rfis = [], variations = [] } = {}) {
  const ids = new Set(model.lanes.map(l => l.itemId));
  const mine = r => (r.itemIds || []).some(id => ids.has(id));
  const set = new Set();
  for (const l of model.lanes) if (l.bic) set.add(l.bic);
  for (const a of actions) if (isOpenAction(a) && mine(a) && a.bic) set.add(a.bic);
  for (const r of rfis) if (isOpenRfi(r) && mine(r) && r.bic) set.add(r.bic);
  for (const v of variations) if (isOpenVc(v) && mine(v) && v.bic) set.add(v.bic);
  return [...set].sort((a, b) => a.localeCompare(b));
}

// "EIT-…-34510" for one; "EIT-…-34510–34518" for a run sharing a prefix
function drawingRange(nos) {
  const list = [...nos].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (list.length === 1) return list[0];
  const first = list[0], last = list.at(-1);
  const cut = first.lastIndexOf('-');
  return last.startsWith(first.slice(0, cut + 1)) ? `${first}–${last.slice(cut + 1)}` : `${first} … ${last}`;
}

const laneName = l => `${l.item}${l.multi && l.track ? ` · ${l.track}` : ''}`;
// "Suffix 041 - LIN-826 - Internal Wall Panelling" → "Suffix 041 - LIN-826" when listing several
const short = t => t.split(' - ').slice(0, 2).join(' - ');

/**
 * agendaModel({ model, party, actions, rfis, variations, tasks, horizon, title, date })
 *   model: homeModel(...) for the project; horizon: ISO date the look-ahead runs to
 */
export function agendaModel({ model, party = ALL, actions = [], rfis = [], variations = [], tasks = [], horizon, date }) {
  const today = model.today;
  const until = horizon || model.horizon;
  const itemName = new Map(tasks.map(t => [t.id, t.title || '']));
  const ids = new Set(model.lanes.map(l => l.itemId));
  const mine = r => (r.itemIds || []).some(id => ids.has(id));
  const lanes = model.lanes;
  // Actions and queries often span several items (a supplier on three suffixes): list them all
  const ofProject = r => (r.itemIds || []).filter(id => ids.has(id));
  const names = r => ofProject(r).map(id => itemName.get(id)).filter(Boolean).map(short).join(', ');

  const blockers = lanes.filter(l => l.blocker && by(party, l.bic))
    .map(l => ({ item: laneName(l), text: l.blocker, with: l.bic || '', itemId: l.itemId }));

  // One row per item lane and issue (stage, rev, date): a set of drawings goes out together
  const returns = lanes.filter(l => by(party, l.bic)).flatMap(l => {
    const sets = new Map();
    for (const d of l.drawings.filter(x => x.awaiting)) {
      const stage = `${d.awaiting.stage}${d.awaiting.rev ? ` ${d.awaiting.rev}` : ''}`;
      const k = `${stage}|${d.awaiting.since}`;
      if (!sets.has(k)) sets.set(k, { item: laneName(l), itemId: l.itemId, stage, since: d.awaiting.since, due: d.awaiting.due, days: d.waitingDays, nos: [], ids: [] });
      sets.get(k).nos.push(d.no);
      sets.get(k).ids.push(d.id);
    }
    return [...sets.values()].map(r => ({ ...r, count: r.nos.length, drawing: drawingRange(r.nos) }));
  }).sort((a, b) => b.days - a.days || a.item.localeCompare(b.item, undefined, { numeric: true }));

  const behind = lanes.filter(l => l.behind && by(party, l.bic)).map(l => ({
    item: laneName(l), itemId: l.itemId, next: l.next ? `${l.next.label}${l.next.reissue ? ' reissue' : ''}` : '', nextDate: l.next?.date || null,
    nextSlip: l.next?.slip ?? null, production: l.production?.date || null, prodSlip: l.production?.slip ?? null,
  })).sort((a, b) => Math.max(b.prodSlip ?? 0, b.nextSlip ?? 0) - Math.max(a.prodSlip ?? 0, a.nextSlip ?? 0));

  // What's coming: per lane, the drawings issuing within the look-ahead
  const releases = lanes.filter(l => by(party, l.bic) || !party).map(l => {
    const due = l.drawings.filter(d => d.next && d.next.date <= until);
    const date = due.length ? due.map(d => d.next.date).sort()[0] : l.next?.date && l.next.date <= until ? l.next.date : null;
    if (!date) return null;
    const stages = [...new Set(due.map(d => `${d.next.stage}${d.next.rev ? ` ${d.next.rev}` : ''}`))];
    return { item: laneName(l), itemId: l.itemId, date, what: stages.join(', ') || (l.next ? l.next.label : ''), count: due.length, slip: l.next?.reissue ? null : l.next?.slip ?? null };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.item.localeCompare(b.item, undefined, { numeric: true }));

  const queries = [
    ...rfis.filter(r => isOpenRfi(r) && mine(r) && by(party, r.bic)).map(r => ({ ref: num('RFI', r.number), title: r.title || '', item: names(r), itemId: ofProject(r)[0], id: r.id, with: r.bic || '', due: r.due || null, status: r.status || '' })),
    ...variations.filter(v => isOpenVc(v) && mine(v) && by(party, v.bic)).map(v => ({ ref: v.code || num('VC', v.number), title: v.title || '', item: names(v), itemId: ofProject(v)[0], id: v.id, with: v.bic || '', due: v.due || null, status: v.status || '' })),
  ].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));

  const acts = actions.filter(a => isOpenAction(a) && mine(a) && by(party, a.bic)).map(a => ({
    title: a.title || '', item: names(a), itemId: ofProject(a)[0], items: ofProject(a).length, id: a.id, with: a.bic || '', due: a.due || null, overdue: !!(a.due && a.due < today),
  })).sort((a, b) => (b.overdue - a.overdue) || (a.due || '9999').localeCompare(b.due || '9999'));

  return { party, today, date: date || today, until, blockers, returns, behind, releases, queries, actions: acts };
}

// ── Sections: shared by the page (clickable rows) and the email ─────────────
const red = (cond, text, bold = cond) => (cond ? { text, tone: 'red', bold } : text);
const slip = v => red((v ?? 0) > 0, slipTxt(v), false);

/** The agenda's sections in order, as report sections; empty ones are left out. */
export function agendaSections(a) {
  const P = a.party;
  return [
    { key: 'blockers', title: P ? `Blockers with ${P}` : 'Blockers', focus: 'blockers',
      columns: [{ label: 'Item', w: 260 }, { label: 'Blocker' }, { label: 'With', w: 110, nowrap: true }],
      rows: a.blockers.map(r => ({ itemId: r.itemId, focus: 'blockers', cells: [{ text: r.item, bold: true }, r.text, r.with] })) },
    { key: 'returns', title: P ? `Drawing returns owed by ${P}` : 'Drawing returns outstanding', focus: 'drawings',
      columns: [{ label: 'Item', w: 230 }, { label: 'Drawings', w: 220 }, { label: 'Issued', w: 110, nowrap: true }, { label: 'Out', w: 70, nowrap: true }, { label: 'Expected back', w: 100, nowrap: true }],
      rows: a.returns.map(r => ({ itemId: r.itemId, focus: 'drawings', rowId: r.ids?.[0], cells: [r.item, `${r.drawing}${r.count > 1 ? ` (${r.count})` : ''}`, `${r.stage} · ${uk(r.since)}`, red(r.days > 15, `${r.days} WD`), uk(r.due) || '—'] })) },
    { key: 'behind', title: 'Programme: behind baseline', focus: 'programme',
      columns: [{ label: 'Item', w: 260 }, { label: 'Next release' }, { label: 'Slip', w: 90, nowrap: true }, { label: 'Production', w: 90, nowrap: true }, { label: 'Slip', w: 90, nowrap: true }],
      rows: a.behind.map(r => ({ itemId: r.itemId, focus: 'programme', cells: [{ text: r.item, bold: true }, r.next ? `${r.next} ${uk(r.nextDate)}` : 'all issued', slip(r.nextSlip), uk(r.production) || '—', red((r.prodSlip ?? 0) > 0, slipTxt(r.prodSlip))] })) },
    { key: 'releases', title: `Releases due by ${uk(a.until)}`, focus: 'programme',
      columns: [{ label: 'Date', w: 80, nowrap: true }, { label: 'Item' }, { label: 'Issue', w: 160 }, { label: 'Drawings', w: 80 }, { label: 'vs baseline', w: 100, nowrap: true }],
      rows: a.releases.map(r => ({ itemId: r.itemId, focus: 'programme', cells: [{ text: uk(r.date), bold: true }, r.item, r.what, String(r.count || '—'), slip(r.slip)] })) },
    { key: 'queries', title: P ? `Open RFIs and variations with ${P}` : 'Open RFIs and variations', focus: 'rfis',
      columns: [{ label: 'Ref', w: 80, nowrap: true }, { label: 'Query' }, { label: 'Item', w: 200 }, { label: 'With', w: 100, nowrap: true }, { label: 'Required by', w: 90, nowrap: true }],
      rows: a.queries.map(r => ({ itemId: r.itemId, focus: 'rfis', rowId: r.id, cells: [{ text: r.ref, bold: true }, r.title, r.item, r.with, red(!!(r.due && r.due < a.today), uk(r.due) || '—')] })) },
    { key: 'actions', title: P ? `Open actions with ${P}` : 'Open actions', focus: 'actions',
      columns: [{ label: 'Action' }, { label: 'Item', w: 200 }, { label: 'With', w: 100, nowrap: true }, { label: 'Due', w: 90, nowrap: true }],
      rows: a.actions.map(r => ({ itemId: r.itemId, focus: 'actions', rowId: r.id, cells: [r.title, r.item, r.with, red(r.overdue, uk(r.due) || '—')] })) },
  ].filter(s => s.rows.length);
}

const agendaTitle = (a, meeting) => `${meeting || 'Meeting'} agenda${a.party ? ` · ${a.party}` : ''}`;

/** The email: pick sections by key (default all), bar, greeting and sign-off. */
export function agendaEmail(a, { project = '', meeting = '', only, bar = true, intro = '', outro = '' } = {}) {
  const sections = agendaSections(a).filter(s => !only || only.includes(s.key));
  return reportEmail({ title: agendaTitle(a, meeting), meta: [project, uk(a.date)].filter(Boolean).join(' · '), sections, bar, intro, outro, empty: 'Nothing open for this party.' });
}
export const agendaHtml = (a, o) => agendaEmail(a, o).html;
export const agendaText = (a, o) => agendaEmail(a, o).text;
