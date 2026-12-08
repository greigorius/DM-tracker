// Item panel summary data: counts and blockers for one item, and list grouping by assignee.
// Pure functions over snapshot rows (rendered by ItemSummary.jsx).
import { isOpenAction, isOpenRfi } from '../../../hub-core/derive.js';
import { variationHolds, rfiHolds } from '../../../netlify/functions/_statusRules.js';
import { fmtAction, fmtTodo } from '../../../hub-core/team.js';
import { fmt } from '../../../hub-core/programme/view.js';
import { bare } from '../brief/statusModel.js';

const has = (ids, id) => (ids || []).some(x => bare(x) === bare(id));
const OPEN_VC = new Set(['Awaiting Design Info', 'Awaiting Instruction']);
const rfiRef = r => (r.number != null ? `RFI-${String(r.number).padStart(3, '0')}` : 'RFI');

/** Counts and blockers for one item, from the snapshot rows. */
export function itemSummary({ item, d, todos, forecast, today }) {
  const actions = d.all.actions.filter(a => !a.archived && has(a.itemIds, item.id));
  const open = actions.filter(isOpenAction);
  const rfis = d.all.rfis.filter(r => !r.archived && has(r.itemIds, item.id) && isOpenRfi(r));
  const vcs = d.all.variations.filter(v => !v.archived && has(v.itemIds, item.id));
  const holding = vcs.filter(v => variationHolds({ type: v.type, override: v.pauseOverride, status: v.status, requestDate: v.requested, decisionDate: v.decision }, today));
  const openVcs = vcs.filter(v => OPEN_VC.has(v.status) || holding.includes(v));
  const itemTodos = todos.filter(t => !t.archived && has(t.itemIds, item.id));
  const openTodos = itemTodos.filter(t => !t.done);
  const who = ids => (ids || []).map(d.personName).filter(Boolean).join(', ');

  const blockers = [];
  if (item.blockerNote) blockers.push({ kind: 'note', key: 'note', text: item.blockerNote, who: item.bic || null, ref: 'Blocker note' });
  for (const a of open.filter(a => a.blocks)) {
    blockers.push({ kind: 'action', key: a.id, ref: fmtAction(a), text: a.title || '(no text)', who: [who(a.personIds), a.bic].filter(Boolean).join(' · ') || null,
      date: a.due, late: !!a.due && a.due < today, url: a.url });
  }
  for (const r of rfis.filter(r => r.stopsWork && rfiHolds({ ...r, created: r.createdAt }, today))) {
    blockers.push({ kind: 'rfi', key: r.id, ref: rfiRef(r), text: r.title || r.question || '(no question)', who: r.bic || r.tbcBy || null, date: r.due, late: !!r.due && r.due < today, url: r.url, extra: 'Stops work' });
  }
  for (const v of holding) {
    blockers.push({ kind: 'vc', key: v.id, ref: v.code || 'VC', text: v.title || '(no description)', who: v.bic || null, since: v.requested, url: v.url, extra: v.status });
  }
  for (const t of openTodos.filter(t => t.status === 'Blocked')) {
    blockers.push({ kind: 'task', key: t.id, ref: fmtTodo(t), text: t.title || 'Untitled', who: who(t.personIds) || null, date: t.end, late: !!t.end && t.end < today, url: t.url, extra: 'Blocked' });
  }
  for (const s of forecast || []) {
    if (s.conflict > 0) blockers.push({ kind: 'date', key: `c-${s.stage}`, ref: s.stage, text: `${s.conflict} working days short of the ${s.pinned ? 'pinned' : 'needed'} date (${fmt((s.reissue || s).sub, true)})`, who: 'Programme' });
    else if (s.startPast) blockers.push({ kind: 'date', key: `p-${s.stage}`, ref: s.stage, text: `DT start ${fmt(s.dtStart, true)} is already in the past`, who: 'Programme' });
  }

  const overdue = open.filter(a => a.due && a.due < today).length;
  return { blockers, counts: { actions: open.length, overdue, rfis: rfis.length, stopWork: rfis.filter(r => r.stopsWork).length, vcs: openVcs.length, pausing: holding.length, todos: openTodos.length, blockedTodos: openTodos.filter(t => t.status === 'Blocked').length } };
}

// ── Grouping by assignee (Actions & notes, To-dos) ───────────────────────────
const ORDER = ['DM', 'DT'];
/** [{ key, label, rows }] — DM first, then DT, people/parties A–Z, Unassigned, Notes last. */
export function groupByAssignee(rows, keyOf) {
  const m = new Map();
  for (const r of rows) { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  const rank = k => (k === 'Notes' ? 99 : k === 'Unassigned' ? 98 : ORDER.includes(k) ? ORDER.indexOf(k) : 10);
  return [...m].map(([key, list]) => ({ key, label: key, rows: list })).sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
}
