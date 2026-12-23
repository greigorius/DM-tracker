// Email-friendly table of open actions, for pasting into Outlook or Gmail
// (Suppliers lens peek, Actions tracker). Pure: rows in, HTML + plain text out.
//
// Why it looks like 2005 HTML: Outlook desktop renders with Word and Gmail
// strips <style> blocks and classes, so everything is a table with inline
// styles, borders on every cell, widths as attributes, hex colours, Arial.

export const EMAIL_COLUMNS = [
  { key: 'ref', label: 'Ref', width: 70 },
  { key: 'item', label: 'Item', width: 150 },
  { key: 'title', label: 'Query / action', width: null },
  { key: 'party', label: 'With', width: 120 },
  { key: 'raised', label: 'Raised', width: 72 },
  { key: 'due', label: 'Required by', width: 84 },
  { key: 'status', label: 'Status', width: 88 },
  { key: 'nextAction', label: 'Next step', width: 150 },
];

const FONT = 'Arial, Helvetica, sans-serif';
const C = { ink: '#1f2933', muted: '#5f6b7a', line: '#c9d0d8', head: '#eef1f4', group: '#f6f7f9', bar: '#1f2933', red: '#b42318', redBg: '#fdecea', amber: '#8a5a00', amberBg: '#fff4d6' };

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const br = s => esc(s).replace(/\r?\n/g, '<br>');
// Colour on the cell alone is lost when pasting into Outlook/Gmail (text falls back
// to black), so every run of text carries its own <font color> and inline span colour.
const txt = (html, { color = '#1f2933', size = 13, bold = false } = {}) => {
  const inner = `<span style="color:${color};font-family:${FONT};font-size:${size}px;${bold ? 'font-weight:bold;' : ''}">${html}</span>`;
  return `<font face="${FONT}" color="${color}">${bold ? `<b>${inner}</b>` : inner}</font>`;
};
const days = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** dd/mm/yy */
export const ukDate = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');

/** Overdue / due soon from the required-by date */
export function dueState(due, today) {
  if (!due) return { label: '', tone: '' };
  const n = days(today, due.slice(0, 10));
  if (n < 0) return { label: `${-n}d overdue`, tone: 'red' };
  if (n === 0) return { label: 'Due today', tone: 'amber' };
  if (n <= 3) return { label: `Due in ${n}d`, tone: 'amber' };
  return { label: 'Open', tone: '' };
}

/** rows: { project, ref, item, title, party, raised, due, nextAction } — grouped by project, in the order given */
export function groupByProject(rows) {
  const m = new Map();
  for (const r of rows) { const k = r.project || 'No project'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m].map(([project, list]) => ({ project, rows: list }));
}

const cellStyle = (x = {}) => [
  `border:1px solid ${C.line}`, 'padding:6px 8px', `font-family:${FONT}`, 'font-size:13px', 'line-height:18px',
  `color:${x.color || C.ink}`, 'text-align:left', 'vertical-align:top',
  x.bg && `background-color:${x.bg}`, x.bold && 'font-weight:bold', x.nowrap && 'white-space:nowrap', x.width && `width:${x.width}px`,
].filter(Boolean).join(';');
const td = (html, x = {}) => `<td${x.width ? ` width="${x.width}"` : ''}${x.bg ? ` bgcolor="${x.bg}"` : ''} align="left" valign="top" style="${cellStyle(x)}">${txt(html, { color: x.color || C.ink, bold: x.bold })}</td>`;

function cell(r, key, width, today) {
  const st = dueState(r.due, today);
  switch (key) {
    case 'ref': return td(esc(r.ref || ''), { width, nowrap: true, bold: true });
    case 'item': return td(esc(r.item || '—'), { width });
    case 'title': return td(br(r.title));
    case 'party': return td(esc(r.party || ''), { width });
    case 'raised': return td(esc(ukDate(r.raised)), { width, nowrap: true, color: C.muted });
    case 'due': return td(esc(ukDate(r.due) || '—'), { width, nowrap: true, color: st.tone === 'red' ? C.red : C.ink, bold: st.tone === 'red' });
    case 'status': return td(esc(st.label || 'Open'), { width, nowrap: true, bold: !!st.tone, color: st.tone === 'red' ? C.red : st.tone === 'amber' ? C.amber : C.muted, bg: st.tone === 'red' ? C.redBg : st.tone === 'amber' ? C.amberBg : null });
    case 'nextAction': return td(br(r.nextAction || ''), { width });
    default: return td('');
  }
}

/**
 * @param {object} o
 * @param {Array} o.rows        see groupByProject
 * @param {string[]} o.columns  keys from EMAIL_COLUMNS
 * @param {string} o.today      yyyy-mm-dd (London)
 * @param {string} [o.title]    dark title bar text; empty = no bar
 * @param {string} [o.intro]    text above the table
 * @param {string} [o.outro]    text below the table (sign-off)
 */
export function buildEmailTable({ rows, columns, today, title = '', intro = '', outro = '' }) {
  const cols = EMAIL_COLUMNS.filter(c => columns.includes(c.key));
  const n = cols.length;
  const groups = groupByProject(rows);
  const p = t => (t ? `<p style="margin:0 0 12px 0;font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${txt(br(t), { size: 14 })}</p>` : '');
  const bar = title ? `<tr><td colspan="${n}" bgcolor="${C.bar}" style="background-color:${C.bar};border:1px solid ${C.bar};padding:8px 10px;font-family:${FONT};font-size:14px;line-height:18px;font-weight:bold;color:#ffffff;">${txt(esc(title), { color: '#ffffff', size: 14, bold: true })}${txt(`&nbsp;&nbsp;·&nbsp;&nbsp;${rows.length} open&nbsp;&nbsp;·&nbsp;&nbsp;${ukDate(today)}`, { color: '#c9d1db', size: 14 })}</td></tr>` : '';
  const head = `<tr>${cols.map(c => `<th${c.width ? ` width="${c.width}"` : ''} bgcolor="${C.head}" align="left" style="${cellStyle({ bg: C.head, bold: true, color: C.muted, width: c.width })};font-size:12px;">${txt(esc(c.label), { color: C.muted, size: 12, bold: true })}</th>`).join('')}</tr>`;
  const body = groups.map(g =>
    `<tr><td colspan="${n}" bgcolor="${C.group}" style="background-color:${C.group};border:1px solid ${C.line};padding:6px 8px;font-family:${FONT};font-size:13px;line-height:18px;font-weight:bold;color:${C.ink};">${txt(esc(g.project), { bold: true })}${txt(`&nbsp;&nbsp;(${g.rows.length})`, { color: C.muted })}</td></tr>`
    + g.rows.map(r => `<tr>${cols.map(c => cell(r, c.key, c.width, today)).join('')}</tr>`).join('')).join('');
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;">${bar}${head}${body}</table>`;
  const html = `<div style="font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${p(intro)}${table}${outro ? `<p style="margin:12px 0 0 0;font-size:1px;line-height:1px;">&nbsp;</p>${p(outro)}` : ''}</div>`;

  const lines = [];
  if (intro) lines.push(intro, '');
  if (title) lines.push(`${title} · ${rows.length} open · ${ukDate(today)}`, '');
  for (const g of groups) {
    lines.push(g.project, '-'.repeat(Math.min(60, g.project.length)));
    for (const r of g.rows) {
      const st = dueState(r.due, today);
      lines.push(`• ${columns.includes('ref') && r.ref ? `${r.ref}  ` : ''}${r.item ? `${r.item} — ` : ''}${r.title}`);
      const meta = [
        columns.includes('party') && r.party,
        r.due && `required by ${ukDate(r.due)}`,
        st.tone && st.label,
        columns.includes('nextAction') && r.nextAction && `next: ${r.nextAction}`,
      ].filter(Boolean);
      if (meta.length) lines.push(`  ${meta.join(' · ')}`);
    }
    lines.push('');
  }
  if (outro) lines.push(outro);
  return { html, text: lines.join('\n').trim() };
}

/** Copies as rich HTML (pastes as a table) with a plain-text fallback. */
export async function copyRich(html, text) {
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
      return true;
    }
  } catch { /* fall through to the selection copy */ }
  const el = document.createElement('div');
  el.contentEditable = 'true';
  el.style.cssText = 'position:fixed;left:-9999px;top:0;background:#fff';
  el.innerHTML = html;
  document.body.appendChild(el);
  const range = document.createRange(); range.selectNodeContents(el);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  sel.removeAllRanges(); el.remove();
  return ok;
}

// ── Any table, in sections ───────────────────────────────────────────────────
// For reports that aren't open-action lists (project summary, agendas, time, finishes).
//   sections: [{ heading?, note?, columns: [{ key, label, width?, bold?, nowrap?, muted? }],
//                groups: [{ name?, rows: [{ [key]: text, _tone?: { [key]: 'red'|'amber'|'green' } }] }] }]
// A group with no name gets no group row. Columns are filtered by `show` (keys) when given.
const TONE = { red: [C.red, C.redBg], amber: [C.amber, C.amberBg], green: ['#1e6b3a', '#e7f4ec'] };

export function buildSectionsTable({ sections, show, title = '', subtitle = '', intro = '', outro = '' }) {
  const keep = cols => (show ? cols.filter(c => c.fixed || show.includes(c.key)) : cols);
  const p = t => (t ? `<p style="margin:0 0 12px 0;font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${txt(br(t), { size: 14 })}</p>` : '');
  const h = t => `<p style="margin:16px 0 6px 0;font-family:${FONT};font-size:15px;line-height:20px;font-weight:bold;color:${C.ink};">${txt(esc(t), { size: 15, bold: true })}</p>`;
  const small = t => (t ? `<p style="margin:0 0 6px 0;font-family:${FONT};font-size:12px;line-height:16px;color:${C.muted};">${txt(br(t), { color: C.muted, size: 12 })}</p>` : '');
  const bar = title ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:980px;border-collapse:collapse;"><tr><td bgcolor="${C.bar}" style="background-color:${C.bar};border:1px solid ${C.bar};padding:8px 10px;font-family:${FONT};font-size:14px;line-height:18px;font-weight:bold;color:#ffffff;">${txt(esc(title), { color: '#ffffff', size: 14, bold: true })}${subtitle ? txt(`&nbsp;&nbsp;·&nbsp;&nbsp;${esc(subtitle)}`, { color: '#c9d1db', size: 14 }) : ''}</td></tr></table>` : '';
  const lines = [];
  if (intro) lines.push(intro, '');
  if (title) lines.push(subtitle ? `${title} · ${subtitle}` : title, '');
  const parts = sections.filter(s => s.groups.some(g => g.rows.length) || s.empty).map(s => {
    const cols = keep(s.columns);
    const n = cols.length;
    // fixed widths only on short no-wrap columns (refs, dates); text columns share the rest
    const fw = c => (c.nowrap ? c.width : null);
    const head = `<tr>${cols.map(c => `<th${fw(c) ? ` width="${fw(c)}"` : ''} bgcolor="${C.head}" align="left" style="${cellStyle({ bg: C.head, bold: true, color: C.muted, width: fw(c) })};font-size:12px;${!fw(c) && c.width ? `min-width:${c.width}px;` : ''}">${txt(esc(c.label), { color: C.muted, size: 12, bold: true })}</th>`).join('')}</tr>`;
    const body = s.groups.filter(g => g.rows.length).map(g =>
      (g.name ? `<tr><td colspan="${n}" bgcolor="${C.group}" style="background-color:${C.group};border:1px solid ${C.line};padding:6px 8px;font-family:${FONT};font-size:13px;line-height:18px;font-weight:bold;color:${C.ink};">${txt(esc(g.name), { bold: true })}${g.count === false ? '' : txt(`&nbsp;&nbsp;(${g.rows.length})`, { color: C.muted })}</td></tr>` : '')
      + g.rows.map(r => `<tr>${cols.map(c => {
        const t = TONE[r._tone?.[c.key]];
        return td(br(r[c.key] ?? ''), { width: fw(c), bold: c.bold || !!t, nowrap: c.nowrap, color: t ? t[0] : c.muted ? C.muted : C.ink, bg: t ? t[1] : null });
      }).join('')}</tr>`).join('')).join('');
    if (s.heading) lines.push(s.heading.toUpperCase(), '');
    for (const g of s.groups.filter(x => x.rows.length)) {
      if (g.name) lines.push(g.name, '-'.repeat(Math.min(60, g.name.length)));
      for (const r of g.rows) {
        const [first, ...rest] = cols.map(c => [c, String(r[c.key] ?? '').replace(/\s*\n\s*/g, ' ').trim()]).filter(([, v]) => v);
        if (!first) continue;
        lines.push(`• ${first[1]}${rest.length ? ` — ${rest.map(([c, v]) => (c.plainLabel === false ? v : `${c.label}: ${v}`)).join(' · ')}` : ''}`);
      }
      lines.push('');
    }
    const table = s.groups.some(g => g.rows.length)
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:980px;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;">${head}${body}</table>`
      : small(s.empty);
    return `${s.heading ? h(s.heading) : ''}${small(s.note)}${table}`;
  });
  if (outro) lines.push(outro);
  const html = `<div style="font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${p(intro)}${bar}${parts.join('')}${outro ? `<p style="margin:12px 0 0 0;font-size:1px;line-height:1px;">&nbsp;</p>${p(outro)}` : ''}</div>`;
  return { html, text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}
