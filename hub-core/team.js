// Team page, DT summary emails and the Triage Team checks. Pure functions over
// snapshot rows (no SDK import), so the browser and the server share them.

import { addDays } from './derive.js';
import { DESIGN_CLOSED } from './programme/dates-view.js';

export const TODO_STATUSES = ['Not Started', 'In Progress', 'Blocked', 'Done', 'Not Required'];
// Done and Not Required both close a to-do (Not Required keeps relations and history instead of deleting).
export const CLOSED_TODO_STATUSES = ['Done', 'Not Required'];
export const isClosedTodoStatus = s => CLOSED_TODO_STATUSES.includes(s);
export const TEAM_ROLES = ['DT', 'DM', 'DC', 'Outsourced', 'Client', 'Supplier'];
export const EMAIL_WINDOW_DAYS = 14;

// Status is the one completion flag. Rows not yet backfilled fall back to Task Done.
export const todoStatus = r => r.status || (r.done ? 'Done' : 'Not Started');
export const isOpenTodo = r => !r.archived && !isClosedTodoStatus(todoStatus(r));
export const isDt = t => !t.archived && t.role === 'DT';
export const isOverdue = (r, today) => !!r.end && r.end < today;
export const fmtTodo = r => (r.number != null ? `TD-${String(r.number).padStart(3, '0')}` : '');
// Actions & Info reference (Notion unique ID "Action ID", prefix ACT)
export const fmtAction = a => (a?.number != null ? `ACT-${String(a.number).padStart(3, '0')}` : '');

// Monday of the week containing `today` (ISO date).
export function weekCommencing(today) {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays(today, dow === 0 ? -6 : 1 - dow);
}
const longDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const sumHours = rows => rows.reduce((n, r) => n + (Number.isFinite(r.hours) ? r.hours : 0), 0);
const hasHours = rows => rows.some(r => Number.isFinite(r.hours));
const round1 = n => Math.round(n * 10) / 10;

// Group a DT's rows by item: items by earliest end date, tasks by end date.
export function groupByItem(rows, itemsById) {
  const map = new Map();
  for (const r of rows) {
    const k = r.itemIds?.[0] || '—';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  const byEnd = (a, b) => (a.end || '9999').localeCompare(b.end || '9999');
  return [...map.entries()].map(([itemId, rs]) => {
    const sorted = [...rs].sort(byEnd);
    const item = itemsById.get(itemId);
    return { itemId, item, title: item?.title || 'No item', projectId: item?.projectId || null, rows: sorted, first: sorted[0]?.end || '9999' };
  }).sort((a, b) => a.first.localeCompare(b.first) || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS_COLOUR = { 'Not Started': '#666666', 'In Progress': '#1f5fbf', Blocked: '#c0392b', Done: '#2e7d32', 'Not Required': '#8d6e63', Open: '#1f5fbf', Chasing: '#b35f00', 'Response in': '#2e7d32', 'Not issued': '#666666' };
const daysLate = (iso, today) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${iso}T12:00:00Z`)) / 864e5);

// ── DT summary email (spec claude/team-page-staging.md Rev B §5) ────────────
// All open to-dos and the DT's open actions (Ball in Court = DT, Person = DT),
// no date window. Urgent work (overdue, blocking, due within 14 days) is listed
// first, then everything grouped by item.

/** Open action assigned to this DT (not a note, not closed, not moved to Tasks). */
export const isOpenDtAction = (a, dtId) => !a.archived && a.type !== 'Note' && !a.done && !a.taskIds?.length
  && a.bic === 'DT' && (!dtId || a.personIds?.includes(dtId));

// One row shape for tasks and actions in the email.
function emailRows(dt, todos, actions) {
  const tasks = todos.filter(r => r.personIds?.includes(dt.id) && isOpenTodo(r)).map(r => ({
    kind: 'Task', id: r.id, title: r.title || 'Untitled', ref: fmtTodo(r), status: todoStatus(r), end: r.end || null,
    hours: Number.isFinite(r.hours) ? r.hours : null, blocking: todoStatus(r) === 'Blocked', nextAction: null, itemIds: r.itemIds || [],
  }));
  const acts = actions.filter(a => isOpenDtAction(a, dt.id)).map(a => ({
    kind: 'Action', id: a.id, title: a.title || '(no text)', ref: fmtAction(a), status: a.chaseStatus || 'Open', end: a.due || null,
    hours: null, blocking: !!a.blocks, nextAction: a.nextAction || null, itemIds: a.itemIds || [],
  }));
  return { tasks, acts };
}

export const PROGRAMME_TAG = '#programme';

/**
 * Programme revisions applied on the Items page (Activity Log, tag #programme) in the
 * last `days`, for items this DT is on (item DT, or DT on one of its drawings).
 * Newest first: [{ itemId, title, at, lines }].
 */
export function programmeChangesFor(dt, { activity = [], itemsById, drawings = [], today, days = EMAIL_WINDOW_DAYS }) {
  const from = addDays(today, -days);
  const bare = id => String(id || '').replace(/-/g, '');
  const mine = new Set();
  for (const it of itemsById.values()) if ((it.dtIds || []).includes(dt.id)) mine.add(bare(it.id));
  for (const d of drawings) if (!d.archived && (d.dtIds || []).includes(dt.id)) for (const i of d.itemIds || []) mine.add(bare(i));
  return activity
    .filter(a => !a.archived && a.tag === PROGRAMME_TAG && String(a.at || '').slice(0, 10) >= from && (a.itemIds || []).some(i => mine.has(bare(i))))
    .map(a => {
      const itemId = a.itemIds.find(i => mine.has(bare(i)));
      const lines = String(a.detail || '').split('\n\n')[0].split('\n').map(x => x.trim()).filter(Boolean);
      return { itemId, title: itemsById.get(itemId)?.title || 'Item', at: String(a.at).slice(0, 10), lines: lines.length ? lines : [a.title || ''] };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** Item still in design: not omitted, not In Production or later (design complete). */
export const isOpenItem = i => !i.archived && i.status !== 'Omitted' && !DESIGN_CLOSED.test(i.status || '');

/**
 * A DT's open items (item DT, or DT on one of its drawings), still in design: In
 * Production and beyond counts as design complete. Each with the DT start and DT
 * delivery of its current and upcoming stages, from the Programme page views
 * (dates-view.js, Programme Dates engine). Sorted by the earliest DT date.
 * [{ itemId, title, projectId, stages: [{ label, start, del }], noDates }]
 */
export function dtItemsFor(dt, { tasks = [], drawings = [], views = [] }) {
  const bare = id => String(id || '').replace(/-/g, '');
  const viaDrawings = new Set();
  for (const d of drawings) if (!d.archived && (d.dtIds || []).includes(dt.id)) for (const i of d.itemIds || []) viaDrawings.add(bare(i));
  const byItem = new Map();
  for (const v of views) { if (!byItem.has(v.itemId)) byItem.set(v.itemId, []); byItem.get(v.itemId).push(v); }
  return tasks
    .filter(i => isOpenItem(i) && ((i.dtIds || []).includes(dt.id) || viaDrawings.has(bare(i.id))))
    .map(i => {
      const vs = byItem.get(i.id) || [];
      const stages = vs.flatMap(v => (v.stages || [])
        .filter(st => !st.na && st.state !== 'closed' && !st.noForecast && (st.start?.date || st.del?.date))
        .map(st => ({ label: `${st.label}${st.state === 'pending' ? ' reissue' : ''}${v.track ? ` · ${v.track}` : ''}`, start: st.start?.date || null, del: st.del?.date || null })))
        .sort((x, y) => (x.start || x.del || '9999').localeCompare(y.start || y.del || '9999'));
      const first = stages.reduce((m, st) => { const x = st.start || st.del; return !m || (x && x < m) ? x : m; }, null);
      return { itemId: i.id, title: i.title || 'Untitled', projectId: i.projectId || null, stages, noDates: !stages.length, first: first || '9999' };
    })
    .sort((a, b) => a.first.localeCompare(b.first) || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

/**
 * One DT's email. `todos` / `actions` are all rows; scope is applied here.
 * `items` = dtItemsFor(...) rows, shown first as "Your items" (DT start / delivery of current and
 * upcoming stages). `programme` = programmeChangesFor(...) rows, shown next as "Programme changes".
 * Returns { empty: true } when the DT has nothing open and no programme changes.
 */
export function buildDtEmail({ dt, todos = [], actions = [], programme: allProgramme = [], items = [], itemsById, projectsById, today, windowDays = EMAIL_WINDOW_DAYS }) {
  const windowEnd = addDays(today, windowDays);
  // Open items only: tasks, actions and programme changes on items that are complete, in
  // production or later, or omitted are left out (rows with no item stay).
  const itemOpen = ids => { const it = itemsById.get(ids?.[0]); return !it || isOpenItem(it); };
  const rowsAll = emailRows(dt, todos, actions);
  const tasks = rowsAll.tasks.filter(r => itemOpen(r.itemIds));
  const acts = rowsAll.acts.filter(r => itemOpen(r.itemIds));
  const programme = allProgramme.filter(p => itemOpen([p.itemId]));
  const rows = [...tasks, ...acts];
  if (!rows.length && !programme.length && !items.length) return { dtId: dt.id, empty: true };

  const late = r => isOverdue(r, today);
  const soon = r => !!r.end && r.end <= windowEnd;
  const urgent = rows.filter(r => late(r) || r.blocking || soon(r))
    .sort((a, b) => (a.end || '9999').localeCompare(b.end || '9999'));
  const overdue = rows.filter(late).length;
  const dueSoon = rows.filter(r => soon(r) && !late(r)).length;
  const est = hasHours(tasks) ? round1(sumHours(tasks)) : null;
  const first = (dt.title || '').split(/\s+/)[0] || 'there';
  const subject = `Your tasks & actions — w/c ${longDate(weekCommencing(today))}`;

  // Items by earliest due; undated rows go last. Tasks before actions in an item.
  const kindOrder = r => (r.kind === 'Task' ? 0 : 1);
  const groups = groupByItem(rows, itemsById).map(g => ({
    ...g, rows: [...g.rows].sort((a, b) => kindOrder(a) - kindOrder(b) || (a.end || '9999').localeCompare(b.end || '9999')),
  }));
  const itemLabel = ids => {
    const it = itemsById.get(ids?.[0]);
    return it ? it.title : 'No item';
  };
  const projLabel = g => projectsById.get(g.projectId) || '';

  // Inline styles and fixed widths only: Outlook and Gmail render these the same.
  const font = 'font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#222222;';
  const th = 'padding:6px 8px;border:1px solid #dddddd;text-align:left;font-weight:bold;background:#f5f0e8;';
  const td = 'padding:6px 8px;border:1px solid #dddddd;vertical-align:top;';
  const pill = k => `<span style="display:inline-block;padding:1px 6px;font-size:11px;border:1px solid ${k === 'Task' ? '#1f5fbf' : '#e57c00'};color:${k === 'Task' ? '#1f5fbf' : '#b35f00'};">${k}</span>`;
  const dueCell = r => (!r.end ? '<span style="color:#999999;">no date</span>'
    : late(r) ? `<span style="color:#c0392b;font-weight:bold;">${shortDate(r.end)} · ${daysLate(r.end, today)} d late</span>`
    : shortDate(r.end));
  const statusCell = r => `<span style="color:${STATUS_COLOUR[r.status] || '#555555'};">${esc(r.status)}</span>${r.blocking ? ' <span style="color:#c0392b;font-weight:bold;">· Blocking</span>' : ''}`;
  const extraCell = r => (r.kind === 'Task' ? (r.hours != null ? `${r.hours} h` : '') : (r.nextAction ? `Next: ${esc(r.nextAction)}` : ''));
  const titleCell = r => `${r.ref ? `<span style="color:#555555;font-weight:bold;font-size:11px;white-space:nowrap;">${esc(r.ref)}</span> ` : ''}${esc(r.title)}`;
  const table = (cols, body) => `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;width:100%;${font}">
<thead><tr>${cols.map(([l, w]) => `<th width="${w}" style="${th}">${l}</th>`).join('')}</tr></thead>
<tbody>
${body}
</tbody></table>`;

  const urgentHtml = urgent.length ? table(
    [['Item', '22%'], ['Type', '9%'], ['Description', '47%'], ['Due', '22%']],
    urgent.map(r => `<tr><td style="${td}">${esc(itemLabel(r.itemIds))}</td><td style="${td}">${pill(r.kind)}</td><td style="${td}">${titleCell(r)}${r.blocking ? ' <span style="color:#c0392b;font-weight:bold;">· Blocking</span>' : ''}</td><td style="${td}white-space:nowrap;">${dueCell(r)}</td></tr>`).join('\n'),
  ) : '<p style="margin:0;color:#555555;">Nothing overdue, blocking or due in the next two weeks.</p>';

  const allHtml = table(
    [['Type', '9%'], ['Description', '41%'], ['Status', '16%'], ['Due', '16%'], ['Hours / next', '18%']],
    groups.map(g => {
      const head = `<tr><td colspan="5" style="padding:10px 8px 4px;font-weight:bold;border-top:2px solid #e57c00;">${esc(g.title)}${projLabel(g) ? ` <span style="font-weight:normal;color:#888888;">· ${esc(projLabel(g))}</span>` : ''}</td></tr>`;
      return `${head}\n${g.rows.map(r => `<tr><td style="${td}">${pill(r.kind)}</td><td style="${td}">${titleCell(r)}</td><td style="${td}">${statusCell(r)}</td><td style="${td}white-space:nowrap;">${dueCell(r)}</td><td style="${td}">${extraCell(r)}</td></tr>`).join('\n')}`;
    }).join('\n'),
  );

  // Your items: one row per current / upcoming stage; DT delivery passed shows red
  const dtDate = (iso, isDel) => (!iso ? '<span style="color:#999999;">—</span>'
    : isDel && iso < today ? `<span style="color:#c0392b;font-weight:bold;">${shortDate(iso)} · ${daysLate(iso, today)} d late</span>` : shortDate(iso));
  const itemsHtml = items.length ? `<p style="margin:0 0 6px;font-weight:bold;font-size:14px;">Your items</p>
${table([['Item', '40%'], ['Stage', '16%'], ['DT start', '20%'], ['DT delivery', '24%']],
    items.map(it => {
      const proj = projectsById.get(it.projectId) || '';
      const name = `${esc(it.title)}${proj ? `<br><span style="color:#888888;font-size:11px;">${esc(proj)}</span>` : ''}`;
      if (it.noDates) return `<tr><td style="${td}">${name}</td><td colspan="3" style="${td}color:#999999;">No programme dates yet</td></tr>`;
      return it.stages.map((st, k) => `<tr><td style="${td}${k ? 'border-top:0;' : ''}">${k ? '' : name}</td><td style="${td}white-space:nowrap;">${esc(st.label)}</td><td style="${td}white-space:nowrap;">${dtDate(st.start)}</td><td style="${td}white-space:nowrap;">${dtDate(st.del, true)}</td></tr>`).join('\n');
    }).join('\n'))}
<p style="margin:0 0 18px;"></p>` : '';

  const progHtml = programme.length ? `<p style="margin:0 0 6px;font-weight:bold;font-size:14px;">Programme changes</p>
${table([['Item', '28%'], ['Changed', '14%'], ['New dates', '58%']],
    programme.map(p => `<tr><td style="${td}">${esc(p.title)}</td><td style="${td}white-space:nowrap;">${shortDate(p.at)}</td><td style="${td}">${p.lines.map(esc).join('<br>')}</td></tr>`).join('\n'))}
<p style="margin:0 0 18px;"></p>` : '';

  const summaryParts = [
    items.length ? `${items.length} open item${items.length === 1 ? '' : 's'}` : null,
    programme.length ? `${programme.length} programme change${programme.length === 1 ? '' : 's'}` : null,
    `${tasks.length} task${tasks.length === 1 ? '' : 's'}`,
    `${acts.length} action${acts.length === 1 ? '' : 's'}`,
    `${overdue} overdue`,
    `${dueSoon} due in the next 14 days`,
    est != null ? `${est} est. hrs` : null,
  ].filter(Boolean);

  // The tables on their own (summary, Needs attention, Everything by item): what
  // "Copy table" puts on the clipboard to paste into an email written by hand.
  const tableHtml = `<div style="${font}">
<p style="margin:0 0 14px;padding:8px 10px;background:#f5f0e8;border-left:3px solid #e57c00;font-weight:bold;">${summaryParts.join(' &nbsp;·&nbsp; ')}</p>
${itemsHtml}${progHtml}<p style="margin:0 0 6px;font-weight:bold;font-size:14px;">Needs attention</p>
${urgentHtml}
<p style="margin:18px 0 6px;font-weight:bold;font-size:14px;">Everything, by item</p>
${allHtml}
<p style="margin:12px 0 0;font-size:12px;color:#888888;">If you need to verify anything, contact DM – Greig.</p>
</div>`;

  const html = `<div style="${font}">
<p style="margin:0 0 10px;">Hi ${esc(first)},</p>
<p style="margin:0 0 10px;">Here are your open items, tasks and actions.</p>
<p style="margin:0 0 14px;padding:8px 10px;background:#f5f0e8;border-left:3px solid #e57c00;font-weight:bold;">${summaryParts.join(' &nbsp;·&nbsp; ')}</p>
${itemsHtml}${progHtml}<p style="margin:0 0 6px;font-weight:bold;font-size:14px;">Needs attention</p>
${urgentHtml}
<p style="margin:18px 0 6px;font-weight:bold;font-size:14px;">Everything, by item</p>
${allHtml}
<p style="margin:16px 0 0;font-size:12px;color:#888888;">If anything here is done, not needed or wrong, reply and let me know. If you need to verify anything, contact DM – Greig.</p>
</div>`;

  const line = r => `  - [${r.kind}]${r.ref ? ` ${r.ref}` : ''} ${r.title} | ${r.status}${r.blocking ? ' | BLOCKING' : ''} | ${r.end ? shortDate(r.end) : 'no date'}${late(r) ? ` OVERDUE (${daysLate(r.end, today)} d)` : ''}${r.kind === 'Task' && r.hours != null ? ` | ${r.hours} h` : ''}${r.nextAction ? ` | Next: ${r.nextAction}` : ''}`;
  const tableLines = [
    summaryParts.join(' · '), '',
    ...(items.length ? ['YOUR ITEMS', ...items.flatMap(it => [`  ${it.title}${projectsById.get(it.projectId) ? ` (${projectsById.get(it.projectId)})` : ''}`,
      ...(it.noDates ? ['    No programme dates yet'] : it.stages.map(st => `    ${st.label}: DT start ${st.start ? shortDate(st.start) : '—'} · DT delivery ${st.del ? shortDate(st.del) : '—'}${st.del && st.del < today ? ` LATE (${daysLate(st.del, today)} d)` : ''}`))]), ''] : []),
    ...(programme.length ? ['PROGRAMME CHANGES', ...programme.flatMap(p => [`  ${p.title} (changed ${shortDate(p.at)})`, ...p.lines.map(l => `    ${l}`)]), ''] : []),
    'NEEDS ATTENTION',
    ...(urgent.length ? urgent.map(r => `${line(r)} | ${itemLabel(r.itemIds)}`) : ['  Nothing overdue, blocking or due in the next two weeks.']), '',
    'EVERYTHING, BY ITEM',
    ...groups.flatMap(g => [`${g.title}${projLabel(g) ? ` (${projLabel(g)})` : ''}`, ...g.rows.map(line), '']),
    'If you need to verify anything, contact DM – Greig.',
  ];
  const tableText = tableLines.join('\n').trim();
  const text = [`Hi ${first},`, '', 'Here are your open items, tasks and actions.', ...tableLines].join('\n').trim();

  return {
    dtId: dt.id, name: dt.title, to: dt.email || null, subject, html, text, tableHtml, tableText,
    meta: { itemCount: items.length, programmeCount: programme.length, taskCount: tasks.length, actionCount: acts.length, overdueCount: overdue, dueSoonCount: dueSoon, estHours: est },
  };
}

// ── Triage "Team" checks ────────────────────────────────────────────────────
// severity: error | warning | info. Only errors count towards the nav badge.
export function teamIssues({ todo = [], team = [], actions = [] }) {
  const open = todo.filter(isOpenTodo);
  const people = team.filter(t => !t.archived);
  return {
    noPerson: open.filter(r => !r.personIds?.length),
    noItem: open.filter(r => !r.itemIds?.length),
    noEnd: open.filter(r => !r.end),
    dtNoEmail: people.filter(t => isDt(t) && !t.email),
    noRole: people.filter(t => !t.role),
    noHours: open.filter(r => !Number.isFinite(r.hours)),
    dtActionNoPerson: actions.filter(a => isOpenDtAction(a) && !a.personIds?.length),
    blockedNoLink: open.filter(r => todoStatus(r) === 'Blocked' && !r.rfiIds?.length && !r.vcIds?.length && !r.actionIds?.length),
  };
}
export function teamErrorCount(issues) {
  return issues.noPerson.length + issues.noItem.length + issues.noEnd.length + issues.dtNoEmail.length + (issues.dtActionNoPerson?.length || 0);
}
