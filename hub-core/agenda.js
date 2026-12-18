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

  const blockers = lanes.filter(l => l.blocker && by(party, l.bic))
    .map(l => ({ item: laneName(l), text: l.blocker, with: l.bic || '' }));

  // One row per item lane and issue (stage, rev, date): a set of drawings goes out together
  const returns = lanes.filter(l => by(party, l.bic)).flatMap(l => {
    const sets = new Map();
    for (const d of l.drawings.filter(x => x.awaiting)) {
      const stage = `${d.awaiting.stage}${d.awaiting.rev ? ` ${d.awaiting.rev}` : ''}`;
      const k = `${stage}|${d.awaiting.since}`;
      if (!sets.has(k)) sets.set(k, { item: laneName(l), stage, since: d.awaiting.since, due: d.awaiting.due, days: d.waitingDays, nos: [] });
      sets.get(k).nos.push(d.no);
    }
    return [...sets.values()].map(r => ({ ...r, count: r.nos.length, drawing: drawingRange(r.nos) }));
  }).sort((a, b) => b.days - a.days || a.item.localeCompare(b.item, undefined, { numeric: true }));

  const behind = lanes.filter(l => l.behind && by(party, l.bic)).map(l => ({
    item: laneName(l), next: l.next ? `${l.next.label}${l.next.reissue ? ' reissue' : ''}` : '', nextDate: l.next?.date || null,
    nextSlip: l.next?.slip ?? null, production: l.production?.date || null, prodSlip: l.production?.slip ?? null,
  })).sort((a, b) => Math.max(b.prodSlip ?? 0, b.nextSlip ?? 0) - Math.max(a.prodSlip ?? 0, a.nextSlip ?? 0));

  // What's coming: per lane, the drawings issuing within the look-ahead
  const releases = lanes.filter(l => by(party, l.bic) || !party).map(l => {
    const due = l.drawings.filter(d => d.next && d.next.date <= until);
    const date = due.length ? due.map(d => d.next.date).sort()[0] : l.next?.date && l.next.date <= until ? l.next.date : null;
    if (!date) return null;
    const stages = [...new Set(due.map(d => `${d.next.stage}${d.next.rev ? ` ${d.next.rev}` : ''}`))];
    return { item: laneName(l), date, what: stages.join(', ') || (l.next ? l.next.label : ''), count: due.length, slip: l.next?.reissue ? null : l.next?.slip ?? null };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.item.localeCompare(b.item, undefined, { numeric: true }));

  const queries = [
    ...rfis.filter(r => isOpenRfi(r) && mine(r) && by(party, r.bic)).map(r => ({ ref: num('RFI', r.number), title: r.title || '', item: itemName.get(r.itemIds?.[0]) || '', with: r.bic || '', due: r.due || null, status: r.status || '' })),
    ...variations.filter(v => isOpenVc(v) && mine(v) && by(party, v.bic)).map(v => ({ ref: v.code || num('VC', v.number), title: v.title || '', item: itemName.get(v.itemIds?.[0]) || '', with: v.bic || '', due: v.due || null, status: v.status || '' })),
  ].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));

  const acts = actions.filter(a => isOpenAction(a) && mine(a) && by(party, a.bic)).map(a => ({
    title: a.title || '', item: itemName.get(a.itemIds?.[0]) || '', with: a.bic || '', due: a.due || null, overdue: !!(a.due && a.due < today),
  })).sort((a, b) => (b.overdue - a.overdue) || (a.due || '9999').localeCompare(b.due || '9999'));

  return { party, today, date: date || today, until, blockers, returns, behind, releases, queries, actions: acts };
}

// ── Email / print rendering ────────────────────────────────────────────────
// Inline styles and tables only: Outlook renders with Word and Gmail strips <style>.
const FONT = 'Arial, Helvetica, sans-serif';
const C = { ink: '#1f2933', muted: '#5f6b7a', line: '#c9d0d8', head: '#eef1f4', bar: '#1f2933', red: '#b42318', ok: '#1a7f37' };
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const uk = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
const slipTxt = v => (v == null ? '—' : v > 0 ? `+${v} WD` : v === 0 ? 'on baseline' : `${v} WD`);
const font = (html, { color = C.ink, size = 13, bold = false } = {}) => `<font face="${FONT}" color="${color}"><span style="color:${color};font-family:${FONT};font-size:${size}px;${bold ? 'font-weight:bold;' : ''}">${html}</span></font>`;
const cell = (html, { w, color, bold, nowrap, head } = {}) => `<${head ? 'th' : 'td'}${w ? ` width="${w}"` : ''}${head ? ` bgcolor="${C.head}"` : ''} align="left" valign="top" style="border:1px solid ${C.line};padding:6px 8px;text-align:left;vertical-align:top;${head ? `background-color:${C.head};` : ''}${nowrap ? 'white-space:nowrap;' : ''}">${font(html, { color: head ? C.muted : color || C.ink, size: head ? 12 : 13, bold: bold || head })}</${head ? 'th' : 'td'}>`;
const table = (cols, rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;margin:0 0 4px 0;"><tr>${cols.map(c => cell(esc(c.label), { w: c.w, head: true })).join('')}</tr>${rows.join('')}</table>`;
const h = (n, title, count) => `<p style="margin:18px 0 6px 0;">${font(`${n}. ${esc(title)}`, { size: 15, bold: true })}${font(`&nbsp;&nbsp;(${count})`, { color: C.muted, size: 13 })}</p>`;

/** The agenda's sections in order, with what each holds; empty ones are left out. */
export function agendaSections(a) {
  return [
    { key: 'blockers', title: a.party ? `Blockers with ${a.party}` : 'Blockers', rows: a.blockers },
    { key: 'returns', title: a.party ? `Drawing returns owed by ${a.party}` : 'Drawing returns outstanding', rows: a.returns },
    { key: 'behind', title: 'Programme: behind baseline', rows: a.behind },
    { key: 'releases', title: `Releases due by ${uk(a.until)}`, rows: a.releases },
    { key: 'queries', title: a.party ? `Open RFIs and variations with ${a.party}` : 'Open RFIs and variations', rows: a.queries },
    { key: 'actions', title: a.party ? `Open actions with ${a.party}` : 'Open actions', rows: a.actions },
  ].filter(s => s.rows.length);
}

export function agendaHtml(a, { project = '', meeting = '' } = {}) {
  const title = `${meeting || 'Meeting'} agenda${a.party ? ` · ${a.party}` : ''}`;
  const parts = [`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;"><tr><td bgcolor="${C.bar}" style="background-color:${C.bar};padding:10px 12px;">${font(esc(title), { color: '#ffffff', size: 15, bold: true })}${font(`&nbsp;&nbsp;·&nbsp;&nbsp;${esc(project)}&nbsp;&nbsp;·&nbsp;&nbsp;${uk(a.date)}`, { color: '#c9d1db', size: 14 })}</td></tr></table>`];
  const secs = agendaSections(a);
  if (!secs.length) parts.push(`<p style="margin:12px 0;">${font('Nothing open for this party.', { color: C.muted })}</p>`);
  secs.forEach((s, i) => {
    parts.push(h(i + 1, s.title, s.rows.length));
    if (s.key === 'blockers') parts.push(table([{ label: 'Item' , w: 260 }, { label: 'Blocker' }, { label: 'With', w: 110 }], s.rows.map(r => `<tr>${cell(esc(r.item), { bold: true })}${cell(esc(r.text))}${cell(esc(r.with), { nowrap: true })}</tr>`)));
    if (s.key === 'returns') parts.push(table([{ label: 'Item', w: 230 }, { label: 'Drawings', w: 220 }, { label: 'Issued', w: 110 }, { label: 'Out', w: 70 }, { label: 'Expected back', w: 100 }], s.rows.map(r => `<tr>${cell(esc(r.item))}${cell(`${esc(r.drawing)}${r.count > 1 ? font(` (${r.count})`, { color: C.muted }) : ''}`)}${cell(`${esc(r.stage)} · ${uk(r.since)}`, { nowrap: true })}${cell(`${r.days} WD`, { nowrap: true, color: r.days > 15 ? C.red : C.ink, bold: r.days > 15 })}${cell(uk(r.due) || '—', { nowrap: true })}</tr>`)));
    if (s.key === 'behind') parts.push(table([{ label: 'Item', w: 260 }, { label: 'Next release' }, { label: 'Slip', w: 90 }, { label: 'Production', w: 90 }, { label: 'Slip', w: 90 }], s.rows.map(r => `<tr>${cell(esc(r.item), { bold: true })}${cell(`${esc(r.next)} ${uk(r.nextDate)}`)}${cell(slipTxt(r.nextSlip), { nowrap: true, color: (r.nextSlip ?? 0) > 0 ? C.red : C.ink })}${cell(uk(r.production) || '—', { nowrap: true })}${cell(slipTxt(r.prodSlip), { nowrap: true, color: (r.prodSlip ?? 0) > 0 ? C.red : C.ink, bold: (r.prodSlip ?? 0) > 0 })}</tr>`)));
    if (s.key === 'releases') parts.push(table([{ label: 'Date', w: 80 }, { label: 'Item' }, { label: 'Issue', w: 160 }, { label: 'Drawings', w: 80 }, { label: 'vs baseline', w: 100 }], s.rows.map(r => `<tr>${cell(uk(r.date), { nowrap: true, bold: true })}${cell(esc(r.item))}${cell(esc(r.what))}${cell(String(r.count || '—'))}${cell(slipTxt(r.slip), { nowrap: true, color: (r.slip ?? 0) > 0 ? C.red : C.ink })}</tr>`)));
    if (s.key === 'queries') parts.push(table([{ label: 'Ref', w: 80 }, { label: 'Query' }, { label: 'Item', w: 200 }, { label: 'With', w: 100 }, { label: 'Required by', w: 90 }], s.rows.map(r => `<tr>${cell(esc(r.ref), { nowrap: true, bold: true })}${cell(esc(r.title))}${cell(esc(r.item))}${cell(esc(r.with), { nowrap: true })}${cell(uk(r.due) || '—', { nowrap: true, color: r.due && r.due < a.today ? C.red : C.ink, bold: !!(r.due && r.due < a.today) })}</tr>`)));
    if (s.key === 'actions') parts.push(table([{ label: 'Action' }, { label: 'Item', w: 200 }, { label: 'With', w: 100 }, { label: 'Due', w: 90 }], s.rows.map(r => `<tr>${cell(esc(r.title))}${cell(esc(r.item))}${cell(esc(r.with), { nowrap: true })}${cell(uk(r.due) || '—', { nowrap: true, color: r.overdue ? C.red : C.ink, bold: r.overdue })}</tr>`)));
  });
  return `<div style="font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${parts.join('')}</div>`;
}

export function agendaText(a, { project = '', meeting = '' } = {}) {
  const L = [`${meeting || 'Meeting'} agenda${a.party ? ` · ${a.party}` : ''} · ${project} · ${uk(a.date)}`, ''];
  agendaSections(a).forEach((s, i) => {
    L.push(`${i + 1}. ${s.title} (${s.rows.length})`);
    for (const r of s.rows) {
      if (s.key === 'blockers') L.push(`  • ${r.item}: ${r.text}${r.with ? ` [${r.with}]` : ''}`);
      if (s.key === 'returns') L.push(`  • ${r.item}: ${r.drawing}${r.count > 1 ? ` (${r.count} dwgs)` : ''} ${r.stage} issued ${uk(r.since)}, out ${r.days} WD${r.due ? `, expected ${uk(r.due)}` : ''}`);
      if (s.key === 'behind') L.push(`  • ${r.item}: ${r.next} ${uk(r.nextDate)} (${slipTxt(r.nextSlip)}), production ${uk(r.production)} (${slipTxt(r.prodSlip)})`);
      if (s.key === 'releases') L.push(`  • ${uk(r.date)} ${r.item}: ${r.what}${r.count ? ` · ${r.count} dwg` : ''}${r.slip ? ` (${slipTxt(r.slip)})` : ''}`);
      if (s.key === 'queries') L.push(`  • ${r.ref} ${r.title}${r.item ? ` (${r.item})` : ''}${r.due ? ` · required ${uk(r.due)}` : ''}`);
      if (s.key === 'actions') L.push(`  • ${r.title}${r.item ? ` (${r.item})` : ''}${r.due ? ` · due ${uk(r.due)}${r.overdue ? ' OVERDUE' : ''}` : ''}`);
    }
    L.push('');
  });
  return L.join('\n').trim();
}
