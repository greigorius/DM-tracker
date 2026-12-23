// Reports › Project summary and Reports › Agendas, for one project. Pure: snapshot rows,
// the Current position run (positions.js) and the programme views in; table sections out
// (the shape src/lib/emailTable.js buildSectionsTable draws, on screen and in the email).
//
// Project summary   one line per live item: where it is, what's next and when, on or off
//                   programme, the position and blocker from Current position, who has it.
// Agendas           the same records cut for four meetings:
//   dtm       Design team meeting (contractor, consultants, client reps, architect):
//             decisions needed, blockers, drawing positions, our open actions, AOB
//   mne       M&E coordination (no client or architect): services RFIs, clashes and
//             integration blockers, actions with the M&E consultant and contractor
//   customer  Internal meeting with the customer (e.g. TMJ): programme first, then
//             blockers, what's awaited from others, variations, our actions
//   dt        DT meeting: per DT, their next deliveries, blockers and missing
//             information, design details still open, and their to-dos
//
// Who it sits with: in anything that goes outside (dtm, mne), DM / DT / Project Team
// read as the customer company (the DM represents it; Axiom is never shown).

import { isOpenAction, isOpenRfi, isOpenVc, DONE_ITEM_STATUSES, addDays } from './derive.js';
import { nextSubmission, itemPosition } from './programme/dates-view.js';

export const AGENDAS = [
  { id: 'dtm', label: 'Design team', who: 'Contractor, consultants, client reps and architect', focus: 'RFIs, design blockers and details' },
  { id: 'mne', label: 'M&E coordination', who: 'M&E consultant and contractor', focus: 'Service integration and model clashes' },
  { id: 'customer', label: 'Customer', who: 'Internal, with the customer', focus: 'Blockers and programme' },
  { id: 'dt', label: 'DT meeting', who: 'Design technicians', focus: 'Blockers, missing information, details to resolve' },
];

const INTERNAL = new Set(['DM', 'DT', 'Project Team', 'Production', 'Site', 'Document Control']);
const OURS = new Set(['DM', 'DT', 'Project Team']);
export const SERVICES = /\b(m ?& ?e|mep|wsp|services?|ducts?|ductwork|pipes?|pipework|plenums?|airflow|air ?tight\w*|extract|supply air|ventilation|lighting|light fittings?|luminaires?|containment|power|data|cabl\w+|sprinklers?|smoke|dampers?|av|speakers?|subwoofers?|clash\w*|ifc|bim|model(s|ling)?|penetrations?|fire alarm|electrical|mechanical|hvac|grilles?|diffusers?|sockets?|floor box\w*|ups|control panel)\b/i;

const bare = id => String(id || '').replace(/-/g, '').toLowerCase();
const day = iso => { if (!iso) return ''; const [, m, d] = iso.slice(0, 10).split('-'); return `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}`; };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const rfiRef = r => `RFI-${String(r.number ?? '?').padStart(3, '0')}`;
const actRef = a => (a.number != null ? `ACT-${a.number}` : '');
// "S5 reissue" + track "S5 Reissue" → "S5 reissue", not "S5 reissue (S5 Reissue)"
const withTrack = (label, track) => (track && !String(label).toLowerCase().includes(String(track).toLowerCase()) ? `${label} (${track})` : label);

/** Everything the reports need about one project, indexed. */
export function projectData(rows, projectId, { positions = null, views = [], today, customer = '' } = {}) {
  const items = (rows.tasks || []).filter(t => !t.archived && t.projectId === projectId);
  const live = items.filter(t => !DONE_ITEM_STATUSES.has(t.status) && !/omitted/i.test(t.status || ''));
  const byId = new Map(items.map(i => [bare(i.id), i]));
  const on = r => (r.itemIds || []).some(i => byId.has(bare(i)));
  const itemOf = r => byId.get(bare((r.itemIds || []).find(i => byId.has(bare(i)))));
  const team = new Map((rows.team || []).map(t => [bare(t.id), t.title]));
  const companies = new Map([...(rows.suppliers || []), ...(rows.clients || [])].map(c => [bare(c.id), c.title]));
  const pos = new Map((positions?.items || []).map(p => [bare(p.itemId), p]));
  const viewsOf = new Map();
  for (const v of views) { const k = bare(v.itemId); if (!viewsOf.has(k)) viewsOf.set(k, []); viewsOf.get(k).push(v); }
  const ourName = customer || 'Us';
  return {
    today, items, live, itemOf, ourName,
    actions: (rows.actions || []).filter(a => isOpenAction(a) && on(a)),
    rfis: (rows.rfis || []).filter(r => isOpenRfi(r) && on(r)),
    vcs: (rows.variations || []).filter(v => isOpenVc(v) && on(v)),
    todos: (rows.todo || []).filter(t => !t.archived && !t.done && on(t)),
    submissions: (rows.submissions || []).filter(s => !s.archived && on(s)),
    person: id => team.get(bare(id)) || '',
    company: ids => (ids || []).map(i => companies.get(bare(i))).filter(Boolean).join(', '),
    position: it => pos.get(bare(it.id)) || null,
    views: it => viewsOf.get(bare(it.id)) || [],
    dtsOf: it => {
      const s = new Set((it.dtIds || []).map(bare));
      for (const d of rows.drawings || []) if (!d.archived && !d.withdrawn && (d.itemIds || []).some(i => bare(i) === bare(it.id))) for (const p of d.dtIds || []) s.add(bare(p));
      return [...s];
    },
  };
}

// ── Pieces ───────────────────────────────────────────────────────────────────
/** Where an item sits, said for the audience: outside, our side reads as the customer. */
function withOf(d, bic, { outside, personIds, companyIds } = {}) {
  const co = d.company(companyIds);
  if (co) return co;
  if (!bic) return '';
  if (outside && OURS.has(bic)) return d.ourName;
  if (bic === 'DT' && personIds?.length) return personIds.map(d.person).filter(Boolean).join(', ') || 'DT';
  return bic;
}

/** Programme line for an item: now, next, on track or not. */
export function programmeOf(d, it) {
  const vs = d.views(it);
  const next = nextSubmission(vs, d.today);
  const now = itemPosition(vs) || '';
  const off = vs.find(v => ['challenge', 'check', 'fix'].includes(v.group));
  const red = vs.flatMap(v => v.stages || []).find(s => s.rag === 'Red' && s.state !== 'closed');
  let state = 'On track', tone = 'green';
  if (!vs.length || vs.every(v => v.group === 'idle')) { state = vs[0]?.closed ? it.status || '' : 'Not programmed'; tone = ''; }
  else if (next?.late) { state = `${next.label} late`; tone = 'red'; }
  else if (off) { state = off.reason; tone = off.group === 'challenge' ? 'red' : 'amber'; }
  else if (red) { state = `${red.label} +${red.variance}d vs baseline`; tone = 'amber'; }
  // the stage's DT delivery, for the DT agenda
  let del = null;
  for (const v of vs) for (const s of v.stages || []) {
    if (s.na || s.state === 'closed' || !s.del?.date) continue;
    if (!del || s.del.date < del.date) del = { date: s.del.date, stage: withTrack(`${s.label}${s.state === 'pending' ? ' reissue' : ''}`, v.track) };
  }
  return {
    now, state, tone, del,
    next: next ? withTrack(next.label, next.track) : '', nextDate: next?.date || '',
  };
}

function blockerOf(d, it) {
  const p = d.position(it);
  if (p) return p.blocker || '';
  return [...(it.blocker || []), it.blockerNote].filter(Boolean).join(' — ');
}

const itemCol = { key: 'item', label: 'Item', width: 190, bold: true, fixed: true };

// ── Project summary ──────────────────────────────────────────────────────────
export const SUMMARY_COLUMNS = [
  itemCol,
  { key: 'status', label: 'Status', width: 110, muted: true },
  { key: 'now', label: 'Current', width: 150 },
  { key: 'next', label: 'Next', width: 120 },
  { key: 'nextDate', label: 'Date', width: 64, nowrap: true },
  { key: 'state', label: 'Programme', width: 120 },
  { key: 'position', label: 'Position' },
  { key: 'blocker', label: 'Blocker', width: 220 },
  { key: 'with', label: 'With', width: 100 },
];

/**
 * group: 'none' | 'blocked' (blocked first, then moving) | 'with' | 'programme' (off track first)
 * blockedOnly: only items with a blocker
 * outside: our side reads as the customer company
 */
export function projectSummary(d, { group = 'blocked', blockedOnly = false, outside = true } = {}) {
  const rows = d.live.map(it => {
    const pr = programmeOf(d, it);
    const p = d.position(it);
    const blocker = blockerOf(d, it);
    return {
      _id: it.id, item: it.title, status: it.status || '', now: pr.now, next: pr.next, nextDate: day(pr.nextDate),
      state: pr.state, position: p?.position || '', blocker: blocker || '—', with: withOf(d, it.bic, { outside }),
      _tone: { state: pr.tone, blocker: blocker ? 'red' : '' }, _blocked: !!blocker, _off: pr.tone === 'red' || pr.tone === 'amber',
    };
  }).filter(r => !blockedOnly || r._blocked).sort((a, b) => natural(a.item, b.item));
  let groups;
  if (group === 'blocked') groups = [{ name: 'Blocked', rows: rows.filter(r => r._blocked) }, { name: 'Moving', rows: rows.filter(r => !r._blocked) }];
  else if (group === 'programme') groups = [{ name: 'Off programme', rows: rows.filter(r => r._off) }, { name: 'On programme', rows: rows.filter(r => !r._off) }];
  else if (group === 'with') {
    const m = new Map();
    for (const r of rows) { const k = r.with || 'Unassigned'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    groups = [...m].sort((a, b) => natural(a[0], b[0])).map(([name, rs]) => ({ name, rows: rs }));
  } else groups = [{ rows }];
  return [{ columns: SUMMARY_COLUMNS, groups }];
}

// ── Agenda sections ──────────────────────────────────────────────────────────
const isServices = (...texts) => SERVICES.test(texts.filter(Boolean).join(' '));
const age = (d, iso) => (iso ? `${daysBetween(iso.slice(0, 10), d.today)}d` : '');

function decisionsSection(d, { services = false, heading = 'Decisions needed' } = {}) {
  const rows = [];
  for (const r of d.rfis) {
    if (services && !isServices(r.title, r.question)) continue;
    rows.push({ ref: rfiRef(r), item: d.itemOf(r)?.title || '', subject: r.title || r.question || '', from: withOf(d, r.tbcBy || r.bic, { outside: true }) || '—',
      due: day(r.due), open: age(d, r.raised), _tone: { due: r.due && r.due < d.today ? 'red' : '', ref: r.stopsWork ? 'red' : '' }, _sort: r.due || '9' });
  }
  if (!services) for (const v of d.vcs) {
    if (!/await|submitted|pending|review/i.test(v.status || '')) continue;
    rows.push({ ref: v.code || 'VC', item: d.itemOf(v)?.title || '', subject: `${v.title || ''}${v.status ? ` (${v.status})` : ''}`, from: withOf(d, v.bic || v.tbcBy?.[0], { outside: true }) || '—',
      due: '', open: age(d, v.requested), _sort: `9${v.requested || ''}` });
  }
  for (const a of d.actions) {
    if (INTERNAL.has(a.bic) || a.bic === 'Supplier' || !a.blocks) continue;
    if (services && !isServices(a.title, ...(a.trade || []))) continue;
    rows.push({ ref: actRef(a), item: d.itemOf(a)?.title || '', subject: a.title || '', from: withOf(d, a.bic, { outside: true, companyIds: a.companyIds }) || '—',
      due: day(a.due), open: age(d, a.received || a.createdAt), _tone: { due: a.due && a.due < d.today ? 'red' : '' }, _sort: a.due || '9' });
  }
  rows.sort((a, b) => natural(a._sort, b._sort));
  return {
    heading, note: 'Open RFIs, variations awaiting a decision and blocking actions with others. Red ref: stops work.',
    columns: [{ key: 'ref', label: 'Ref', width: 70, nowrap: true, bold: true, fixed: true }, itemCol, { key: 'subject', label: 'Decision / query', fixed: true }, { key: 'from', label: 'From', width: 110 }, { key: 'due', label: 'Due', width: 60, nowrap: true }, { key: 'open', label: 'Open', width: 50, nowrap: true, muted: true }],
    groups: [{ rows }], empty: 'Nothing awaiting a decision.',
  };
}

function blockersSection(d, { services = false, outside = true, heading = 'Blockers and coordination' } = {}) {
  const rows = d.live.map(it => ({ it, b: blockerOf(d, it) })).filter(x => x.b && (!services || isServices(x.b, d.position(x.it)?.position)))
    .map(({ it, b }) => ({ _id: it.id, item: it.title, blocker: b, with: withOf(d, it.bic, { outside }), position: d.position(it)?.position || '' }))
    .sort((a, b) => natural(a.item, b.item));
  return {
    heading, columns: [itemCol, { key: 'blocker', label: 'Blocker', fixed: true }, { key: 'with', label: 'With', width: 110 }, { key: 'position', label: 'Position' }],
    groups: [{ rows }], empty: 'No blockers recorded.',
  };
}

function drawingsSection(d, { outside = true, heading = 'Drawing positions' } = {}) {
  const rows = d.live.map(it => ({ it, pr: programmeOf(d, it) })).filter(x => x.pr.now || x.pr.next)
    .map(({ it, pr }) => ({ _id: it.id, item: it.title, now: pr.now || '—', next: pr.next || '—', date: day(pr.nextDate), state: pr.state, with: withOf(d, it.bic, { outside }), _tone: { state: pr.tone } }))
    .sort((a, b) => natural(a.item, b.item));
  // awaiting a status from others: issued, not yet returned
  const waiting = rows.filter(r => /awaiting return|issued .*· awaiting/i.test(r.now));
  const rest = rows.filter(r => !waiting.includes(r));
  return {
    heading, columns: [itemCol, { key: 'now', label: 'Current', width: 190 }, { key: 'next', label: 'Next', width: 130 }, { key: 'date', label: 'Date', width: 60, nowrap: true }, { key: 'state', label: 'Programme', width: 140 }, { key: 'with', label: 'With', width: 100 }],
    groups: [{ name: 'Awaiting status', rows: waiting }, { name: outside ? `With ${d.ourName}` : 'In progress', rows: rest }], empty: 'No drawing dates yet.',
  };
}

function actionsSection(d, { ours = true, services = false, outside = true, heading } = {}) {
  const rows = d.actions.filter(a => (ours ? OURS.has(a.bic) : !INTERNAL.has(a.bic)) && (!services || isServices(a.title, ...(a.trade || []))))
    .map(a => ({ ref: actRef(a), item: d.itemOf(a)?.title || '', action: a.title || '', with: withOf(d, a.bic, { outside, personIds: a.personIds, companyIds: a.companyIds }) || '—',
      due: day(a.due), _tone: { due: a.due && a.due < d.today ? 'red' : a.due && a.due <= addDays(d.today, 3) ? 'amber' : '', action: a.blocks ? 'red' : '' }, _sort: a.due || '9' }))
    .sort((a, b) => natural(a._sort, b._sort));
  const grouped = !ours;
  const m = new Map();
  if (grouped) for (const r of rows) { const k = r.with; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return {
    heading: heading || (ours ? `${outside ? d.ourName : 'Our'} open actions` : 'Actions with others'),
    note: ours ? 'Red action: blocks the item.' : null,
    columns: [{ key: 'ref', label: 'Ref', width: 64, nowrap: true, muted: true }, itemCol, { key: 'action', label: 'Action', fixed: true }, ...(grouped ? [] : [{ key: 'with', label: 'With', width: 110 }]), { key: 'due', label: 'Due', width: 60, nowrap: true }],
    groups: grouped ? [...m].sort((a, b) => natural(a[0], b[0])).map(([name, rs]) => ({ name, rows: rs })) : [{ rows }],
    empty: 'None open.',
  };
}

function programmeSection(d, { weeks = 4 } = {}) {
  const until = addDays(d.today, weeks * 7);
  const rows = d.live.map(it => ({ it, pr: programmeOf(d, it) }))
    .filter(x => x.pr.tone === 'red' || x.pr.tone === 'amber' || (x.pr.nextDate && x.pr.nextDate <= until))
    .map(({ it, pr }) => ({ _id: it.id, item: it.title, next: pr.next, date: day(pr.nextDate), dtDel: pr.del ? day(pr.del.date) : '', state: pr.state, blocker: blockerOf(d, it) || '', _tone: { state: pr.tone }, _sort: pr.nextDate || '9' }))
    .sort((a, b) => natural(a._sort, b._sort));
  return {
    heading: 'Programme', note: `Submissions due in the next ${weeks} weeks, and anything late or off programme.`,
    columns: [itemCol, { key: 'next', label: 'Next', width: 130 }, { key: 'date', label: 'Submission', width: 76, nowrap: true }, { key: 'dtDel', label: 'DT delivery', width: 130 }, { key: 'state', label: 'Programme', width: 150 }, { key: 'blocker', label: 'Blocker' }],
    groups: [{ name: 'Off programme', rows: rows.filter(r => r._tone.state === 'red' || r._tone.state === 'amber') }, { name: 'Coming up', rows: rows.filter(r => r._tone.state !== 'red' && r._tone.state !== 'amber') }],
    empty: 'Nothing due.',
  };
}

function awaitedSection(d) {
  // everything sitting outside, summed by who has it: the "who owes what" view for the customer
  const m = new Map();
  const add = (who, kind, iso, late) => {
    if (!who) return;
    const x = m.get(who) || { who, rfis: 0, vcs: 0, actions: 0, oldest: null, late: 0 };
    x[kind]++; if (iso && (!x.oldest || iso < x.oldest)) x.oldest = iso; if (late) x.late++;
    m.set(who, x);
  };
  for (const r of d.rfis) add(withOf(d, r.tbcBy || r.bic, { outside: false }), 'rfis', r.raised, r.due && r.due < d.today);
  for (const v of d.vcs) add(withOf(d, v.bic || v.tbcBy?.[0], { outside: false }), 'vcs', v.requested, false);
  for (const a of d.actions) if (!INTERNAL.has(a.bic)) add(withOf(d, a.bic, { companyIds: a.companyIds }), 'actions', a.received || (a.createdAt || '').slice(0, 10), a.due && a.due < d.today);
  const rows = [...m.values()].filter(x => !INTERNAL.has(x.who)).sort((a, b) => (b.rfis + b.vcs + b.actions) - (a.rfis + a.vcs + a.actions))
    .map(x => ({ with: x.who, rfis: x.rfis || '', vcs: x.vcs || '', actions: x.actions || '', late: x.late || '', oldest: x.oldest ? `${day(x.oldest)} (${age(d, x.oldest)})` : '', _tone: { late: x.late ? 'red' : '' } }));
  return {
    heading: 'Awaited from others', columns: [{ key: 'with', label: 'With', bold: true, fixed: true }, { key: 'rfis', label: 'RFIs', width: 50 }, { key: 'vcs', label: 'Variations', width: 70 }, { key: 'actions', label: 'Actions', width: 60 }, { key: 'late', label: 'Overdue', width: 60 }, { key: 'oldest', label: 'Oldest', width: 110, nowrap: true }],
    groups: [{ rows }], empty: 'Nothing with others.',
  };
}

function variationsSection(d) {
  const rows = d.vcs.map(v => ({ ref: v.code || '', item: d.itemOf(v)?.title || '', title: v.title || '', status: v.status || '', with: withOf(d, v.bic || v.tbcBy?.[0]) || '', raised: day(v.requested), _sort: v.requested || '9' }))
    .sort((a, b) => natural(a._sort, b._sort));
  return {
    heading: 'Variations', columns: [{ key: 'ref', label: 'Ref', width: 76, nowrap: true, bold: true, fixed: true }, itemCol, { key: 'title', label: 'Variation', fixed: true }, { key: 'status', label: 'Status', width: 140 }, { key: 'with', label: 'With', width: 100 }, { key: 'raised', label: 'Raised', width: 60, nowrap: true }],
    groups: [{ rows }], empty: 'No open variations.',
  };
}

function aobSection() {
  return { heading: 'Any other business', columns: [{ key: 'text', label: 'Item', fixed: true }], groups: [{ rows: [{ text: 'Items raised at the meeting' }, { text: 'Next meeting date' }] }] };
}

// DT meeting: per DT
function dtSections(d) {
  const byDt = new Map();
  for (const it of d.live) for (const p of d.dtsOf(it)) { if (!byDt.has(p)) byDt.set(p, []); byDt.get(p).push(it); }
  const name = p => d.person(p) || 'Unknown DT';
  const dts = [...byDt.keys()].sort((a, b) => natural(name(a), name(b)));

  const deliveries = [], blockers = [], details = [], todos = [];
  for (const p of dts) {
    const items = byDt.get(p).sort((a, b) => natural(a.title, b.title));
    const ids = new Set(items.map(i => bare(i.id)));
    const onMine = r => (r.itemIds || []).some(i => ids.has(bare(i)));
    deliveries.push({ name: name(p), rows: items.map(it => { const pr = programmeOf(d, it); return { _id: it.id, item: it.title, stage: pr.del?.stage || pr.next || '—', due: day(pr.del?.date || pr.nextDate), now: pr.now, _tone: { due: pr.del?.date && pr.del.date < d.today ? 'red' : pr.del?.date && pr.del.date <= addDays(d.today, 5) ? 'amber' : '' }, _sort: pr.del?.date || pr.nextDate || '9' }; }).sort((a, b) => natural(a._sort, b._sort)) });
    const bl = [];
    for (const it of items) { const b = blockerOf(d, it); if (b) bl.push({ _id: it.id, item: it.title, what: b, kind: 'Blocker', with: withOf(d, it.bic, { outside: false }) }); }
    for (const r of d.rfis.filter(onMine)) bl.push({ item: d.itemOf(r)?.title || '', what: `${rfiRef(r)} ${r.title || ''}`, kind: r.stopsWork ? 'RFI · stops work' : 'RFI', with: withOf(d, r.tbcBy || r.bic) || '' });
    for (const a of d.actions.filter(a => onMine(a) && !OURS.has(a.bic) && !INTERNAL.has(a.bic))) bl.push({ item: d.itemOf(a)?.title || '', what: a.title || '', kind: a.blocks ? 'Info · blocks' : 'Info awaited', with: withOf(d, a.bic, { companyIds: a.companyIds }) || '' });
    blockers.push({ name: name(p), rows: bl.map(r => ({ ...r, _tone: { kind: /blocker|stops|blocks/i.test(r.kind) ? 'red' : '' } })) });
    details.push({ name: name(p), rows: d.actions.filter(a => onMine(a) && OURS.has(a.bic)).map(a => ({ item: d.itemOf(a)?.title || '', what: a.title || '', with: withOf(d, a.bic, { personIds: a.personIds }), due: day(a.due), _tone: { due: a.due && a.due < d.today ? 'red' : '' }, _sort: a.due || '9' })).sort((a, b) => natural(a._sort, b._sort)) });
    todos.push({ name: name(p), rows: d.todos.filter(t => (t.personIds || []).some(x => bare(x) === p)).map(t => ({ item: d.itemOf(t)?.title || '', todo: t.title || '', due: day(t.end), hours: t.hours ? `${t.hours}h` : '', _tone: { due: t.end && t.end < d.today ? 'red' : '' }, _sort: t.end || '9' })).sort((a, b) => natural(a._sort, b._sort)) });
  }
  return [
    { heading: 'Next deliveries', columns: [itemCol, { key: 'stage', label: 'Stage', width: 150 }, { key: 'due', label: 'DT delivery', width: 80, nowrap: true }, { key: 'now', label: 'Current' }], groups: deliveries, empty: 'No DTs on live items.' },
    { heading: 'Blockers and missing information', columns: [itemCol, { key: 'kind', label: 'Type', width: 100, nowrap: true }, { key: 'what', label: 'What', fixed: true }, { key: 'with', label: 'With', width: 110 }], groups: blockers, empty: 'Nothing blocking.' },
    { heading: 'Design details to resolve', note: 'Open actions with the DM or DTs on their items.', columns: [itemCol, { key: 'what', label: 'Detail / action', fixed: true }, { key: 'with', label: 'With', width: 110 }, { key: 'due', label: 'Due', width: 60, nowrap: true }], groups: details, empty: 'None open.' },
    { heading: 'To-dos', columns: [itemCol, { key: 'todo', label: 'To-do', fixed: true }, { key: 'due', label: 'Due', width: 60, nowrap: true }, { key: 'hours', label: 'Est.', width: 50 }], groups: todos, empty: 'No open to-dos.' },
  ];
}

/** The sections of one meeting's agenda. Each has an `id` so the page can switch it off. */
export function agenda(kind, d) {
  const tag = (id, s) => ({ id, ...s });
  switch (kind) {
    case 'dtm': return [
      tag('decisions', decisionsSection(d)),
      tag('blockers', blockersSection(d)),
      tag('drawings', drawingsSection(d)),
      tag('ours', actionsSection(d, { ours: true })),
      tag('others', actionsSection(d, { ours: false, heading: 'Actions with others' })),
      tag('aob', aobSection()),
    ];
    case 'mne': return [
      tag('decisions', decisionsSection(d, { services: true, heading: 'Services RFIs and decisions' })),
      tag('blockers', blockersSection(d, { services: true, heading: 'Clashes and integration' })),
      tag('others', actionsSection(d, { ours: false, services: true, heading: 'Services actions with others' })),
      tag('ours', actionsSection(d, { ours: true, services: true, heading: `Services actions with ${d.ourName}` })),
      tag('aob', aobSection()),
    ];
    case 'customer': return [
      tag('programme', programmeSection(d)),
      tag('blockers', blockersSection(d, { outside: false, heading: 'Blockers' })),
      tag('awaited', awaitedSection(d)),
      tag('decisions', decisionsSection(d, { heading: 'Decisions and RFIs outstanding' })),
      tag('variations', variationsSection(d)),
      tag('ours', actionsSection(d, { ours: true, outside: false, heading: 'Our open actions' })),
      tag('aob', aobSection()),
    ];
    case 'dt': return dtSections(d).map((s, i) => tag(['deliveries', 'blockers', 'details', 'todos'][i], s));
    default: return [];
  }
}
