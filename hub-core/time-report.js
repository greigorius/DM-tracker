// Reports › Time: hours spent against allocation for one project, for the DM and his customer.
// Pure: items, timesheet entries (hours.js), variations, team and programme views in; table
// sections out (src/lib/emailTable.js buildSectionsTable).
//
//   Totals       allocation, contract hours used, variation hours, remaining
//   By item      the same per item, with the last four weeks
//   By week      the last eight weeks, contract / variation, DM / DTs
//   Programme    potential movements: stages forecast away from the baseline, or at risk
//
// Contract hours are entries not flagged Variation; they count against the item's Original
// Allocation. Variation hours are shown beside the hours instructed on its variations.

import { addDays, DONE_ITEM_STATUSES } from './derive.js';

const bare = id => String(id || '').replace(/-/g, '').toLowerCase();
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const h = n => (n ? (Math.round(n * 10) / 10).toLocaleString('en-GB') : '');
const day = iso => { if (!iso) return ''; const [, m, d] = iso.slice(0, 10).split('-'); return `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}`; };
/** Monday of the week an ISO date falls in. */
export function weekOf(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(iso, -back);
}

export const WHO = [{ id: 'all', label: 'Everyone' }, { id: 'dm', label: 'DM' }, { id: 'dt', label: 'DTs' }];

/**
 * @param o.items       project items (snapshot tasks, with hrs)
 * @param o.entries     timesheet rows from hours.js
 * @param o.variations  snapshot variations
 * @param o.team        snapshot team (role 'DT' = DT; anyone else = DM side)
 * @param o.views       programme views (dates-view datesItemViews) for the items
 * @param o.who         'all' | 'dm' | 'dt'
 * @param o.liveOnly    leave out complete / omitted items
 */
export function timeReport({ items, entries = [], variations = [], team = [], views = [], today, who = 'all', liveOnly = false }) {
  const role = new Map(team.map(t => [bare(t.id), t.role === 'DT' ? 'dt' : 'dm']));
  const sideOf = e => (e.personIds || []).map(p => role.get(bare(p))).find(Boolean) || 'dm';
  const byId = new Map(items.map(i => [bare(i.id), i]));
  const list = items.filter(i => !i.archived && (!liveOnly || !DONE_ITEM_STATUSES.has(i.status))).sort((a, b) => natural(a.title, b.title));
  const recent = addDays(today, -28);
  const per = new Map(list.map(i => [bare(i.id), { con: 0, var: 0, recent: 0 }]));
  const weeks = new Map();
  let unfiled = 0;
  for (const e of entries) {
    if (!e.date || !e.hours) continue;
    const side = sideOf(e);
    if (who !== 'all' && side !== who) continue;
    const id = (e.itemIds || []).map(bare).find(i => byId.has(i));
    if (!id) { unfiled += e.hours; continue; }
    const x = per.get(id);
    if (x) { x[e.variation ? 'var' : 'con'] += e.hours; if (e.date >= recent) x.recent += e.hours; }
    const w = weekOf(e.date);
    const wk = weeks.get(w) || { con: 0, var: 0, dm: 0, dt: 0 };
    wk[e.variation ? 'var' : 'con'] += e.hours; wk[side] += e.hours;
    weeks.set(w, wk);
  }
  // hours instructed on variations, per item (an instruction split evenly across its items)
  const vcHrs = new Map();
  for (const v of variations) {
    if (v.archived || !v.estHrs || !/instruction received/i.test(v.status || '')) continue;
    const ids = (v.itemIds || []).map(bare).filter(i => per.has(i));
    for (const i of ids) vcHrs.set(i, (vcHrs.get(i) || 0) + v.estHrs / ids.length);
  }

  let tA = 0, tC = 0, tV = 0, tVi = 0, tR = 0;
  const itemRows = list.map(it => {
    const x = per.get(bare(it.id));
    const alloc = it.hrs?.allocation || 0;
    const vi = vcHrs.get(bare(it.id)) || 0;
    const remaining = alloc - x.con;
    const pct = alloc ? Math.round((x.con / alloc) * 100) : null;
    tA += alloc; tC += x.con; tV += x.var; tVi += vi; tR += x.recent;
    return {
      _id: it.id, item: it.title, status: it.status || '', alloc: h(alloc) || (x.con ? '—' : ''), used: h(x.con), pct: pct != null ? `${pct}%` : '',
      remaining: alloc ? h(remaining) || '0' : '', vUsed: h(x.var), vInstr: h(vi), recent: h(x.recent),
      _tone: { remaining: alloc && remaining < 0 ? 'red' : alloc && remaining < alloc * 0.1 ? 'amber' : '', pct: pct != null && pct > 100 ? 'red' : pct != null && pct >= 90 ? 'amber' : '', vUsed: vi && x.var > vi ? 'red' : '' },
      _has: alloc || x.con || x.var,
    };
  }).filter(r => r._has);

  const totals = {
    heading: 'Totals', note: who === 'all' ? null : `${WHO.find(w => w.id === who)?.label} hours only.`,
    columns: [{ key: 'label', label: '', bold: true, fixed: true }, { key: 'alloc', label: 'Allocation (h)', width: 100 }, { key: 'used', label: 'Contract used', width: 100 }, { key: 'remaining', label: 'Remaining', width: 90 }, { key: 'vUsed', label: 'Variation used', width: 100 }, { key: 'vInstr', label: 'Variation instructed', width: 120 }, { key: 'recent', label: 'Last 4 weeks', width: 90 }],
    groups: [{ rows: [{ label: 'Project', alloc: h(tA), used: h(tC), remaining: h(tA - tC) || '0', vUsed: h(tV), vInstr: h(tVi), recent: h(tR), _tone: { remaining: tA - tC < 0 ? 'red' : '' } }] }],
  };
  if (unfiled) totals.note = `${totals.note ? `${totals.note} ` : ''}${h(unfiled)} h booked to the project with no item are left out.`;

  const byItem = {
    heading: 'By item', note: 'Remaining = allocation less contract hours. Red: over allocation, amber: under 10% left.',
    columns: [{ key: 'item', label: 'Item', width: 200, bold: true, fixed: true }, { key: 'status', label: 'Status', width: 110, muted: true }, { key: 'alloc', label: 'Allocation', width: 76 }, { key: 'used', label: 'Contract used', width: 90 }, { key: 'pct', label: 'Used', width: 56 }, { key: 'remaining', label: 'Remaining', width: 76 }, { key: 'vUsed', label: 'Variation used', width: 90 }, { key: 'vInstr', label: 'Variation instructed', width: 100 }, { key: 'recent', label: 'Last 4 wks', width: 76 }],
    groups: [{ rows: itemRows }], empty: 'No hours or allocations yet.',
  };

  const wkRows = [];
  for (let i = 7; i >= 0; i--) {
    const w = weekOf(addDays(today, -7 * i));
    const x = weeks.get(w) || { con: 0, var: 0, dm: 0, dt: 0 };
    wkRows.push({ week: `w/c ${day(w)}`, con: h(x.con) || '0', var: h(x.var), total: h(x.con + x.var) || '0', dm: h(x.dm), dt: h(x.dt) });
  }
  const byWeek = {
    heading: 'By week', note: 'The last eight weeks. Entries are added when the weekly timesheets are merged, so the latest week may be incomplete.',
    columns: [{ key: 'week', label: 'Week', width: 110, bold: true, fixed: true }, { key: 'con', label: 'Contract', width: 80 }, { key: 'var', label: 'Variation', width: 80 }, { key: 'total', label: 'Total', width: 70 }, { key: 'dm', label: 'DM', width: 70 }, { key: 'dt', label: 'DTs', width: 70 }],
    groups: [{ rows: wkRows }],
  };

  // Programme: stages away from the baseline, or at risk
  const listIds = new Set(list.map(i => bare(i.id)));
  const mv = [];
  for (const v of views) {
    if (!listIds.has(bare(v.itemId)) || v.closed) continue;
    for (const s of v.stages || []) {
      if (s.na || s.state === 'closed') continue;
      const risk = s.conflict > 0 ? `${s.conflict}d short` : s.past ? 'DT start passed' : s.passed ? 'date passed' : '';
      const moved = s.baseline && s.sub?.date && s.variance;
      if (!moved && !risk) continue;
      mv.push({
        _id: v.itemId, item: v.name, stage: `${s.label}${s.state === 'pending' ? ' reissue' : ''}`, baseline: day(s.baseline), forecast: day(s.sub?.date),
        move: s.variance ? `${s.variance > 0 ? '+' : ''}${s.variance} WD` : '', risk: risk || (s.variance > 0 ? 'Later than baseline' : 'Earlier than baseline'),
        _tone: { move: s.variance > 0 ? 'red' : s.variance < 0 ? 'green' : '', risk: risk ? 'red' : '' }, _sort: s.sub?.date || '9',
      });
    }
  }
  mv.sort((a, b) => natural(a._sort, b._sort));
  const programme = {
    heading: 'Programme movements', note: 'Stages forecast away from the agreed baseline, or at risk. WD = working days.',
    columns: [{ key: 'item', label: 'Item', width: 200, bold: true, fixed: true }, { key: 'stage', label: 'Stage', width: 90 }, { key: 'baseline', label: 'Baseline', width: 70, nowrap: true }, { key: 'forecast', label: 'Forecast', width: 70, nowrap: true }, { key: 'move', label: 'Movement', width: 80, nowrap: true }, { key: 'risk', label: 'Why' }],
    groups: [{ rows: mv }], empty: 'Everything is on its baseline.',
  };

  return [
    { id: 'totals', ...totals },
    { id: 'items', ...byItem },
    { id: 'weeks', ...byWeek },
    { id: 'programme', ...programme },
  ];
}
