// Action triage: open actions grouped by who they sit with (a supplier or other
// company by name, a DT by name, else the ball in court), stale ones first.
// One action can cover several items (a supplier across three suffixes): it is
// listed once, with every item it covers. Used by the item panel (one item) and
// the Inbox › By party page (a project, or everything). Pure.

import { wdBetween } from './programme/schedule.js';

export const STALE_WD = 20;
const COMPANY_BICS = new Set(['Supplier', 'Contractor', 'Consultant', 'Architect', 'Client']);

export const isOpenActionRow = a => !a.archived && a.type !== 'Note' && !a.done;

/** What's wrong with an open action: overdue (working days), stale (over STALE_WD), no due date, no one named. */
export function staleFlags(a, today) {
  const overdue = a.due && a.due < today ? Math.max(1, wdBetween(a.due, today)) : 0;
  const named = (a.personIds || []).length || (a.companyIds || []).length || a.contact;
  return { overdue, stale: overdue > STALE_WD, noDue: !a.due, noPerson: !named };
}

/** Group key and label: the company or person it sits with, else its ball in court. */
export function partyOf(a, { companyName = () => '', personName = () => '' } = {}) {
  const bic = a.bic || '';
  const company = (a.companyIds || []).map(companyName).find(Boolean);
  const person = (a.personIds || []).map(personName).find(Boolean);
  if (company && (COMPANY_BICS.has(bic) || !bic)) return { key: `co:${a.companyIds[0]}`, label: company, bic: bic || 'Supplier' };
  if (person && (bic === 'DT' || bic === 'Production' || bic === 'Project Team')) return { key: `p:${a.personIds[0]}`, label: person, bic };
  return { key: `bic:${bic || 'none'}`, label: bic ? (bic === 'Supplier' ? 'Supplier (no company)' : bic) : 'No ball in court', bic };
}

const ORDER = ['DM', 'Supplier', 'Contractor', 'Consultant', 'Architect', 'Client', 'Project Team', 'Production', 'Site', 'DT'];

/**
 * triageGroups({ actions, today, itemIds?, companyName, personName, itemTitle })
 *   itemIds: a Set of items in scope (an action is in scope if it covers any); omit for every action
 * → [{ key, label, bic, rows: [{ a, flags, items: [{ id, title }] }], open, overdue, stale }]
 */
export function triageGroups({ actions = [], today, itemIds = null, companyName, personName, itemTitle = () => '' }) {
  const groups = new Map();
  for (const a of actions) {
    if (!isOpenActionRow(a)) continue;
    const ids = a.itemIds || [];
    if (itemIds && !ids.some(id => itemIds.has(id))) continue;
    const p = partyOf(a, { companyName, personName });
    if (!groups.has(p.key)) groups.set(p.key, { ...p, rows: [] });
    groups.get(p.key).rows.push({ a, flags: staleFlags(a, today), items: ids.map(id => ({ id, title: itemTitle(id) })) });
  }
  const rank = g => { const i = ORDER.indexOf(g.bic); return i < 0 ? ORDER.length : i; };
  return [...groups.values()].map(g => {
    // Stale first, then the rest by due date (no date last)
    g.rows.sort((x, y) => (y.flags.stale - x.flags.stale) || (x.a.due || '9999').localeCompare(y.a.due || '9999'));
    return { ...g, open: g.rows.length, overdue: g.rows.filter(r => r.flags.overdue).length, stale: g.rows.filter(r => r.flags.stale).length };
  }).sort((x, y) => rank(x) - rank(y) || y.stale - x.stale || x.label.localeCompare(y.label));
}

/** The update for a bulk action on actions. */
export function bulkSet(kind, value) {
  if (kind === 'done') return { done: true };
  if (kind === 'notRequired') return { chaseStatus: 'Not Required', done: true };
  if (kind === 'due') return { due: value || null };
  return null;
}
