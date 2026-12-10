// DT task / action due dates from the programme.
//
// Open DT-held records on an open item (not the project's Design Coordination item)
// are due on the item's next DT delivery: the DT delivery date of the stage whose
// submission comes next (Programme Dates forecast, same as Workspace → Items).
//   DT-held   To Do task whose Person is a DT (Team role DT); action with Ball in Court DT
//   Owned     "Programme Due" records the date the Hub last set. While the due date
//             still equals it, the Hub keeps it in step with the programme. A due date
//             that differs (typed in the Hub or Notion) was set by hand: left alone.
//             Clear the due date to hand it back to the programme.
// Pure: snapshots in, plan out. due-dates-sync.js writes it.

import { programmeContext } from './programme/item-forecast.js';
import { datesItemViews } from './programme/dates-view.js';
import { isDt, isOpenDtAction, isOpenItem } from './team.js';

export const isCoordItem = t => /design\s*co-?ordination/i.test(t?.title || '');

/** The next submission's DT delivery across an item's lanes: { date, sub, stage, track } or null. */
export function nextDtDelivery(views) {
  let best = null;
  for (const v of views || []) {
    for (const s of v.stages || []) {
      if (s.na || s.state === 'closed' || s.noForecast || !s.sub?.date || !s.del?.date) continue;
      if (!best || s.sub.date < best.sub) best = { date: s.del.date, sub: s.sub.date, stage: `${s.label}${s.state === 'pending' ? ' reissue' : ''}`, track: v.track || '' };
    }
  }
  return best;
}

// One record against its target: a change, a hand-set date, or nothing to do.
function judge(cur, auto, target) {
  if (!cur) return { why: 'blank' };
  if (auto && cur === auto) return cur === target ? null : { why: 'moved' };
  if (cur === target) return auto === target ? null : { why: 'adopt' }; // matches already: mark it so it follows
  return { manual: true };
}

/**
 * @param snaps  { tasks, todo, actions, team, drawings, programme, activity, variations, rfis, projects }
 * @returns { changes: [{ db, id, ref, title, url, itemId, item, projectId, project, holder, from, to, stage, sub, why }],
 *            manual: [...same, with `to` = the programme date], noDate: [{ db, id, title, item }] }
 */
export function duePlan(snaps, today) {
  const items = new Map((snaps.tasks || []).map(t => [t.id, t]));
  const people = new Map((snaps.team || []).map(p => [p.id, p]));
  const projects = new Map((snaps.projects || []).map(p => [p.id, p.title]));
  const recs = [];
  for (const r of snaps.todo || []) {
    if (r.archived || r.done) continue;
    const dt = people.get(r.personIds?.[0]);
    if (dt && isDt(dt)) recs.push({ db: 'todo', r, cur: r.end || null, holder: dt.title, ref: r.number != null ? `TD-${String(r.number).padStart(3, '0')}` : '' });
  }
  for (const a of snaps.actions || []) {
    if (!isOpenDtAction(a)) continue;
    recs.push({ db: 'actions', r: a, cur: a.due || null, holder: people.get(a.personIds?.[0])?.title || 'DT', ref: a.number != null ? `ACT-${String(a.number).padStart(3, '0')}` : '' });
  }

  const ctx = programmeContext(snaps);
  const targets = new Map();
  const targetOf = item => {
    if (!targets.has(item.id)) targets.set(item.id, nextDtDelivery(datesItemViews(ctx, [item], today)));
    return targets.get(item.id);
  };

  const changes = [], manual = [], noDate = [];
  for (const { db, r, cur, holder, ref } of recs) {
    const item = (r.itemIds || []).map(id => items.get(id)).find(Boolean);
    if (!item || isCoordItem(item) || !isOpenItem(item)) continue;
    const t = targetOf(item);
    const base = { db, id: r.id, ref, title: r.title, url: r.url, itemId: item.id, item: item.title, projectId: item.projectId, project: projects.get(item.projectId) || null, holder };
    if (!t) { noDate.push(base); continue; }
    const j = judge(cur, r.programmeDue || null, t.date);
    if (!j) continue;
    const row = { ...base, from: cur, to: t.date, stage: t.stage, sub: t.sub, track: t.track };
    if (j.manual) manual.push(row); else changes.push({ ...row, why: j.why });
  }
  const byDate = (a, b) => (a.to || '').localeCompare(b.to || '') || (a.item || '').localeCompare(b.item || '');
  return { changes: changes.sort(byDate), manual: manual.sort(byDate), noDate };
}
