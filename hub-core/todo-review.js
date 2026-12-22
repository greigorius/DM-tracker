// To-do review: corrections for every outstanding to-do whose wording ties it to a drawing stage.
//   Date      a to-do that names a stage is due on that stage's DT delivery (Programme Dates):
//               S4 · S5 · A4.5 (PRD on No Client Approval items) → that stage's DT delivery
//               supply / production / shop / workshop / fabrication drawings, production pack
//                 → the Production pack: after A4.5 approval, due on the production date
//             When several stages are named the furthest one wins: "A4.5 drawings incorporating
//             S5 comments" is A4.5 work. On an item with tracks, the track whose stage is still
//             open comes first. A stage already issued gives no date (shown as a note).
//   Wording   "Miro" becomes "Sheet Wall".
// Pure: to-dos and item views in, proposals out. The page applies the ones you tick.

const STAGE_ORDER = ['S4', 'S5', 'A4.5', 'Production'];
const PRODUCTION = /\b(supply|production|shop|workshop|fabrication|manufactur\w*)\s+(drawings?|pack|dwgs?|info(?:rmation)?)\b|\bproduction\s+pack\b|\bsupply\s+pack\b/i;

/** The stage a to-do's wording points at (the furthest named), or null. */
export function stageOf(text) {
  const t = String(text || '');
  const found = new Set();
  if (/\bS-?4\b/i.test(t)) found.add('S4');
  if (/\bS-?5\b/i.test(t)) found.add('S5');
  if (/\bA\s?4\.5\b|\bC01\b|\bPRD\b|\bconstruction\s+issue\b/i.test(t)) found.add('A4.5');
  if (PRODUCTION.test(t)) found.add('Production');
  for (let i = STAGE_ORDER.length - 1; i >= 0; i--) if (found.has(STAGE_ORDER[i])) return STAGE_ORDER[i];
  return null;
}

/** The wording with Miro replaced by Sheet Wall (same text when there's nothing to change). */
export const fixWording = text => String(text || '').replace(/\bmiro\b(\s+board)?/gi, 'Sheet Wall');

/**
 * The DT delivery for a stage across an item's views (one per track): { date, track, closed, label } or null.
 * views: datesItemView results for one item.
 */
export function stageDelivery(views, stage) {
  const hits = [];
  for (const v of views || []) {
    if (stage === 'Production') {
      if (v.prod?.date) hits.push({ date: v.prod.date, track: v.track || '', closed: v.prod.kind === 'act', label: 'Production pack' });
      continue;
    }
    const s = (v.stages || []).find(x => !x.na && (x.label.split(' ')[0] === stage || (stage === 'A4.5' && x.key === 'c01')));
    if (s) hits.push({ date: s.del?.date || null, track: v.track || '', closed: s.state === 'closed', label: s.label.split(' ')[0] });
  }
  if (!hits.length) return null;
  // Open stages first, then the earliest DT delivery
  hits.sort((a, b) => (a.closed - b.closed) || String(a.date || '9999').localeCompare(String(b.date || '9999')));
  return hits[0];
}

/**
 * @param todos       open to-do rows
 * @param viewsOf     itemId → item views (datesItemViews for that item), or [] when off the programme
 * @returns [{ id, todo, itemId, stage, track, fromEnd, toEnd, fromTitle, toTitle, note }] — only to-dos with something to change or say
 */
export function todoReview(todos, viewsOf) {
  const out = [];
  for (const t of todos) {
    const itemId = t.itemIds?.[0] || null;
    const toTitle = fixWording(t.title);
    const stage = stageOf(t.title);
    let toEnd = t.end || null, track = '', note = '';
    if (stage) {
      const d = itemId ? stageDelivery(viewsOf(itemId), stage) : null;
      if (!itemId) note = 'No item, so no programme to follow';
      else if (!d) note = `${stage} isn't on this item's programme`;
      else if (d.closed) note = `${d.label}${d.track ? ` (${d.track})` : ''} already delivered: is this to-do still needed?`;
      else if (!d.date) note = `${d.label} has no DT delivery date yet`;
      else { toEnd = d.date; track = d.track; }
    }
    const dateChange = toEnd !== (t.end || null);
    const wordChange = toTitle !== (t.title || '');
    if (!dateChange && !wordChange && !note) continue;
    out.push({ id: t.id, todo: t, itemId, stage, track, fromEnd: t.end || null, toEnd, fromTitle: t.title || '', toTitle, dateChange, wordChange, note });
  }
  return out;
}
