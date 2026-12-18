// Weekly report: what moved in the week and where the project stands now, for
// one project. Built on the Home model (lanes, drawings, slip vs baseline) and
// the drawing register (every issue and return with its date). Pure.
//
// Audience "client" is for the client's team: anything sitting with DM or DT is
// shown as the client company (we work as part of it), and internal action
// detail is reduced to counts. Audience "internal" shows everything.

import { isOpenAction, isOpenRfi, isOpenVc } from './derive.js';
import { addWD, toISO, wdBetween } from './programme/schedule.js';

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
          if (!out.has(key)) out.set(key, { item: laneName(l), stage: `${stage}${e.rev ? ` ${e.rev}` : ''}`, date: hit.date, grade: hit.grade || null, issued: e.issued?.date || null, nos: [] });
          out.get(key).nos.push(d.no);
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

  const issued = sets(lanes, revs, e => (e.issued?.kind === 'act' && inWeek(e.issued.date, from, to) ? { date: e.issued.date } : null));
  const returned = sets(lanes, revs, e => (e.result?.kind === 'act' && inWeek(e.result.date, from, to) ? { date: e.result.date, grade: e.result.grade || '' } : null));
  const grades = {};
  for (const r of returned) { const g = r.grade || '—'; grades[g] = (grades[g] || 0) + r.count; }

  const behind = lanes.filter(l => l.behind).map(l => ({
    item: laneName(l), next: l.next ? `${l.next.label}${l.next.reissue ? ' reissue' : ''}` : '', nextDate: l.next?.date || null,
    nextSlip: l.next?.slip ?? null, production: l.production?.date || null, prodSlip: l.production?.slip ?? null, with: who(l.bic),
  })).sort((a, b) => Math.max(b.prodSlip ?? 0, b.nextSlip ?? 0) - Math.max(a.prodSlip ?? 0, a.nextSlip ?? 0));

  const comingUp = lanes.map(l => {
    const due = l.drawings.filter(d => d.next && d.next.date > to && d.next.date <= nextTo);
    if (!due.length) return null;
    const date = due.map(d => d.next.date).sort()[0];
    return { item: laneName(l), date, what: [...new Set(due.map(d => `${d.next.stage}${d.next.rev ? ` ${d.next.rev}` : ''}`))].join(', '), count: due.length };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));

  const blockers = lanes.filter(l => l.blocker).map(l => ({ item: laneName(l), text: l.blocker, with: who(l.bic) }));

  const outstanding = lanes.flatMap(l => l.drawings.filter(d => d.awaiting).map(d => ({ lane: l, d })));
  const oldest = outstanding.reduce((m, x) => Math.max(m, x.d.waitingDays), 0);

  const rf = rfis.filter(r => !r.archived && mine(r));
  const vc = variations.filter(v => !v.archived && mine(v));
  const queries = {
    raised: [
      ...rf.filter(r => inWeek(r.raised, from, to)).map(r => ({ ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title || '', item: itemName.get(r.itemIds?.[0]) || '', with: who(r.bic) })),
      ...vc.filter(v => inWeek(v.requested || (v.createdAt || '').slice(0, 10), from, to)).map(v => ({ ref: v.code || `VC-${v.number ?? '?'}`, title: v.title || '', item: itemName.get(v.itemIds?.[0]) || '', with: who(v.bic) })),
    ],
    closed: rf.filter(r => inWeek(r.closed || r.answered || r.responded, from, to) && !isOpenRfi(r)).map(r => ({ ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title || '', item: itemName.get(r.itemIds?.[0]) || '' })),
    open: rf.filter(isOpenRfi).length + vc.filter(isOpenVc).length,
    overdue: rf.filter(r => isOpenRfi(r) && r.due && r.due < to).length,
  };

  const act = actions.filter(a => !a.archived && a.type !== 'Note' && mine(a));
  const actionsW = {
    raised: act.filter(a => inWeek((a.createdAt || '').slice(0, 10), from, to)).map(a => ({ title: a.title || '', item: itemName.get(a.itemIds?.[0]) || '', with: who(a.bic), due: a.due || null })),
    closed: act.filter(a => a.done && inWeek(a.closedOn, from, to)).map(a => ({ title: a.title || '', item: itemName.get(a.itemIds?.[0]) || '', with: who(a.bic) })),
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

// ── Email / print rendering (inline styles, tables only) ───────────────────
const FONT = 'Arial, Helvetica, sans-serif';
const C = { ink: '#1f2933', muted: '#5f6b7a', line: '#c9d0d8', head: '#eef1f4', bar: '#1f2933', red: '#b42318', ok: '#1a7f37', soft: '#f6f7f9' };
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const uk = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
const slipTxt = v => (v == null ? '—' : v > 0 ? `+${v} WD` : v === 0 ? 'on baseline' : `${v} WD`);
const font = (html, { color = C.ink, size = 13, bold = false } = {}) => `<font face="${FONT}" color="${color}"><span style="color:${color};font-family:${FONT};font-size:${size}px;${bold ? 'font-weight:bold;' : ''}">${html}</span></font>`;
const cell = (html, { w, color, bold, nowrap, head } = {}) => `<${head ? 'th' : 'td'}${w ? ` width="${w}"` : ''}${head ? ` bgcolor="${C.head}"` : ''} align="left" valign="top" style="border:1px solid ${C.line};padding:6px 8px;text-align:left;vertical-align:top;${head ? `background-color:${C.head};` : ''}${nowrap ? 'white-space:nowrap;' : ''}">${font(html, { color: head ? C.muted : color || C.ink, size: head ? 12 : 13, bold: bold || head })}</${head ? 'th' : 'td'}>`;
const table = (cols, rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;margin:0 0 4px 0;"><tr>${cols.map(c => cell(esc(c.label), { w: c.w, head: true })).join('')}</tr>${rows.join('')}</table>`;
const h = (title, note = '') => `<p style="margin:18px 0 6px 0;">${font(esc(title), { size: 15, bold: true })}${note ? font(`&nbsp;&nbsp;${esc(note)}`, { color: C.muted, size: 13 }) : ''}</p>`;
const none = t => `<p style="margin:0 0 4px 0;">${font(esc(t), { color: C.muted })}</p>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** One-paragraph summary of the week, in words. */
export function weeklySummary(w) {
  const s = w.summary;
  const g = Object.entries(s.grades).sort().map(([k, n]) => `${n} ${k}`).join(', ');
  return [
    `${plural(s.issued, 'drawing')} issued and ${plural(s.returned, 'drawing')} returned${g ? ` (${g})` : ''} this week.`,
    s.prodBehind ? `${plural(s.prodBehind, 'item lane')} ${s.prodBehind === 1 ? 'is' : 'are'} behind the baseline production date, the furthest by ${s.worst} working days.` : 'All production dates are on or ahead of baseline.',
    s.outstanding ? `${plural(s.outstanding, 'drawing')} ${s.outstanding === 1 ? 'is' : 'are'} out for review, the oldest for ${s.oldest} working days.` : 'No drawings are out for review.',
    s.comingUp ? `${plural(s.comingUp, 'drawing')} ${s.comingUp === 1 ? 'is' : 'are'} due to issue next week.` : '',
  ].filter(Boolean).join(' ');
}

export function weeklyHtml(w, { project = '' } = {}) {
  const parts = [`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;"><tr><td bgcolor="${C.bar}" style="background-color:${C.bar};padding:10px 12px;">${font('Weekly design report', { color: '#ffffff', size: 15, bold: true })}${font(`&nbsp;&nbsp;·&nbsp;&nbsp;${esc(project)}&nbsp;&nbsp;·&nbsp;&nbsp;week ending ${uk(w.to)}`, { color: '#c9d1db', size: 14 })}</td></tr></table>`];
  parts.push(`<p style="margin:12px 0 4px 0;max-width:820px;">${font(esc(weeklySummary(w)), { size: 14 })}</p>`);
  const sets = (rows, withGrade) => table(
    [{ label: 'Date', w: 76 }, { label: 'Item', w: 240 }, { label: 'Drawings' }, { label: 'Issue', w: 90 }, ...(withGrade ? [{ label: 'Grade', w: 60 }] : [])],
    rows.map(r => `<tr>${cell(uk(r.date), { nowrap: true })}${cell(esc(r.item))}${cell(`${esc(r.drawings)}${r.count > 1 ? font(` (${r.count})`, { color: C.muted }) : ''}`)}${cell(esc(r.stage), { nowrap: true })}${withGrade ? cell(esc(r.grade || '—'), { bold: true, color: r.grade === 'C' ? C.red : C.ink }) : ''}</tr>`));

  parts.push(h('Issued this week', `${uk(w.from)} – ${uk(w.to)}`));
  parts.push(w.issued.length ? sets(w.issued, false) : none('Nothing issued this week.'));
  parts.push(h('Returned this week'));
  parts.push(w.returned.length ? sets(w.returned, true) : none('Nothing returned this week.'));

  parts.push(h('Programme against baseline', `${w.behind.length} of ${w.summary.lanes} lanes behind`));
  parts.push(w.behind.length ? table([{ label: 'Item', w: 260 }, { label: 'Next release' }, { label: 'Slip', w: 90 }, { label: 'Production', w: 90 }, { label: 'Slip', w: 90 }],
    w.behind.map(r => `<tr>${cell(esc(r.item), { bold: true })}${cell(r.next ? `${esc(r.next)} ${uk(r.nextDate)}` : 'all issued')}${cell(slipTxt(r.nextSlip), { nowrap: true, color: (r.nextSlip ?? 0) > 0 ? C.red : C.ink })}${cell(uk(r.production) || '—', { nowrap: true })}${cell(slipTxt(r.prodSlip), { nowrap: true, color: (r.prodSlip ?? 0) > 0 ? C.red : C.ink, bold: (r.prodSlip ?? 0) > 0 })}</tr>`))
    : none('Every lane is on or ahead of baseline.'));

  parts.push(h('Next week', `to ${uk(w.nextTo)}`));
  parts.push(w.comingUp.length ? table([{ label: 'Date', w: 76 }, { label: 'Item' }, { label: 'Issue', w: 160 }, { label: 'Drawings', w: 80 }],
    w.comingUp.map(r => `<tr>${cell(uk(r.date), { nowrap: true, bold: true })}${cell(esc(r.item))}${cell(esc(r.what))}${cell(String(r.count))}</tr>`)) : none('No issues forecast next week.'));

  if (w.blockers.length) {
    parts.push(h('Blockers', `${w.blockers.length}`));
    parts.push(table([{ label: 'Item', w: 260 }, { label: 'Blocker' }, { label: 'With', w: 130 }], w.blockers.map(r => `<tr>${cell(esc(r.item), { bold: true })}${cell(esc(r.text))}${cell(esc(r.with), { nowrap: true })}</tr>`)));
  }

  const q = w.queries;
  parts.push(h('RFIs and variations', `${q.open} open${q.overdue ? ` · ${q.overdue} RFI${q.overdue === 1 ? '' : 's'} past response date` : ''}`));
  if (q.raised.length) parts.push(table([{ label: 'Raised', w: 90 }, { label: 'Query' }, { label: 'Item', w: 220 }, { label: 'With', w: 110 }], q.raised.map(r => `<tr>${cell(esc(r.ref), { bold: true, nowrap: true })}${cell(esc(r.title))}${cell(esc(r.item))}${cell(esc(r.with), { nowrap: true })}</tr>`)));
  if (q.closed.length) parts.push(table([{ label: 'Closed', w: 90 }, { label: 'Query' }, { label: 'Item', w: 220 }], q.closed.map(r => `<tr>${cell(esc(r.ref), { bold: true, nowrap: true })}${cell(esc(r.title))}${cell(esc(r.item))}</tr>`)));
  if (!q.raised.length && !q.closed.length) parts.push(none('None raised or closed this week.'));

  const a = w.actions;
  parts.push(h('Actions', `${a.open} open${a.overdue ? ` · ${a.overdue} overdue` : ''} · ${a.raised.length} raised · ${a.closed.length} closed this week`));
  if (w.audience === 'internal') {
    if (a.closed.length) parts.push(table([{ label: 'Closed this week' }, { label: 'Item', w: 240 }, { label: 'With', w: 110 }], a.closed.map(r => `<tr>${cell(esc(r.title))}${cell(esc(r.item))}${cell(esc(r.with), { nowrap: true })}</tr>`)));
    if (a.raised.length) parts.push(table([{ label: 'Raised this week' }, { label: 'Item', w: 240 }, { label: 'With', w: 110 }, { label: 'Due', w: 80 }], a.raised.map(r => `<tr>${cell(esc(r.title))}${cell(esc(r.item))}${cell(esc(r.with), { nowrap: true })}${cell(uk(r.due) || '—', { nowrap: true })}</tr>`)));
  }
  return `<div style="font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${parts.join('')}</div>`;
}

export function weeklyText(w, { project = '' } = {}) {
  const L = [`Weekly design report · ${project} · week ending ${uk(w.to)}`, '', weeklySummary(w), ''];
  const sec = (title, rows, fn) => { L.push(title); if (!rows.length) L.push('  None'); for (const r of rows) L.push(`  • ${fn(r)}`); L.push(''); };
  sec('Issued this week', w.issued, r => `${uk(r.date)} ${r.item}: ${r.drawings}${r.count > 1 ? ` (${r.count})` : ''} ${r.stage}`);
  sec('Returned this week', w.returned, r => `${uk(r.date)} ${r.item}: ${r.drawings}${r.count > 1 ? ` (${r.count})` : ''} ${r.stage} — ${r.grade || '—'}`);
  sec('Behind baseline', w.behind, r => `${r.item}: ${r.next ? `${r.next} ${uk(r.nextDate)} (${slipTxt(r.nextSlip)})` : 'all issued'}, production ${uk(r.production)} (${slipTxt(r.prodSlip)})`);
  sec('Next week', w.comingUp, r => `${uk(r.date)} ${r.item}: ${r.what} · ${r.count} dwg`);
  if (w.blockers.length) sec('Blockers', w.blockers, r => `${r.item}: ${r.text}${r.with ? ` [${r.with}]` : ''}`);
  L.push(`RFIs and variations: ${w.queries.open} open, ${w.queries.raised.length} raised, ${w.queries.closed.length} closed this week`);
  L.push(`Actions: ${w.actions.open} open, ${w.actions.overdue} overdue, ${w.actions.raised.length} raised, ${w.actions.closed.length} closed this week`);
  return L.join('\n').trim();
}
