// Report documents (meeting agenda, weekly report): sections of rows that the
// page shows as clickable tables and the email pop-out renders in the same
// table format as the DT / tracker email (src/lib/emailTable.js): dark title
// bar, grey group row per section, column header row, every cell bordered,
// inline styles only so Outlook and Gmail keep it. Pure.
//
// section: { key, title, note?, columns: [{ label, w?, nowrap?, right? }],
//            rows: [{ cells: [cell], itemId?, focus?, rowId? }] }
// cell:    string | { text, bold?, tone?: 'red' | 'muted' | 'ok' | 'amber' }

const FONT = 'Arial, Helvetica, sans-serif';
const C = { ink: '#1f2933', muted: '#5f6b7a', line: '#c9d0d8', head: '#eef1f4', group: '#f6f7f9', bar: '#1f2933', red: '#b42318', redBg: '#fdecea', ok: '#1a7f37', amber: '#8a5a00' };
const TONE = { red: C.red, muted: C.muted, ok: C.ok, amber: C.amber };

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const br = s => esc(s).replace(/\r?\n/g, '<br>');
export const uk = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
export const slipTxt = v => (v == null ? '—' : v > 0 ? `+${v} WD` : v === 0 ? 'on baseline' : `${v} WD`);
export const cellText = c => (c == null ? '' : typeof c === 'object' ? String(c.text ?? '') : String(c));

const txt = (html, { color = C.ink, size = 13, bold = false } = {}) => {
  const inner = `<span style="color:${color};font-family:${FONT};font-size:${size}px;${bold ? 'font-weight:bold;' : ''}">${html}</span>`;
  return `<font face="${FONT}" color="${color}">${bold ? `<b>${inner}</b>` : inner}</font>`;
};
const style = (x = {}) => [
  `border:1px solid ${C.line}`, 'padding:6px 8px', `font-family:${FONT}`, 'font-size:13px', 'line-height:18px',
  `color:${x.color || C.ink}`, `text-align:${x.right ? 'right' : 'left'}`, 'vertical-align:top',
  x.bg && `background-color:${x.bg}`, x.bold && 'font-weight:bold', x.nowrap && 'white-space:nowrap', x.w && `width:${x.w}px`,
].filter(Boolean).join(';');

function td(c, col) {
  const o = typeof c === 'object' && c ? c : { text: c };
  const color = TONE[o.tone] || C.ink;
  const x = { w: col.w, nowrap: col.nowrap, right: col.right, bold: o.bold, color, bg: o.tone === 'red' && o.bold ? C.redBg : null };
  return `<td${col.w ? ` width="${col.w}"` : ''}${x.bg ? ` bgcolor="${x.bg}"` : ''} align="${col.right ? 'right' : 'left'}" valign="top" style="${style(x)}">${txt(br(o.text ?? ''), { color, bold: o.bold })}</td>`;
}

function sectionTable(s, { bar, n }) {
  const cols = s.columns;
  const span = cols.length;
  const group = `<tr><td colspan="${span}" bgcolor="${C.group}" style="background-color:${C.group};border:1px solid ${C.line};padding:7px 8px;font-family:${FONT};font-size:13px;line-height:18px;">${txt(esc(`${n}. ${s.title}`), { bold: true })}${txt(`&nbsp;&nbsp;(${s.rows.length})${s.note ? `&nbsp;&nbsp;·&nbsp;&nbsp;${esc(s.note)}` : ''}`, { color: C.muted })}</td></tr>`;
  const head = `<tr>${cols.map(c => `<th${c.w ? ` width="${c.w}"` : ''} bgcolor="${C.head}" align="${c.right ? 'right' : 'left'}" style="${style({ bg: C.head, bold: true, color: C.muted, w: c.w, right: c.right })};font-size:12px;">${txt(esc(c.label), { color: C.muted, size: 12, bold: true })}</th>`).join('')}</tr>`;
  const body = s.rows.map(r => `<tr>${cols.map((c, i) => td(r.cells[i], c)).join('')}</tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;">${bar || ''}${group}${s.rows.length ? head + body : ''}</table>`;
}

/**
 * reportEmail({ title, meta, summary, sections, bar, intro, outro })
 *   title: bar text (bold); meta: bar text after it (project, date); summary: paragraph under the bar
 *   sections: only those to include, in order; bar: show the dark title bar
 * → { html, text }
 */
export function reportEmail({ title, meta = '', summary = '', sections = [], bar = true, intro = '', outro = '', empty = 'Nothing to report.' }) {
  const p = (t, m = '0 0 12px 0') => (t ? `<p style="margin:${m};font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${txt(br(t), { size: 14 })}</p>` : '');
  const gap = '<p style="margin:0;font-size:10px;line-height:10px;">&nbsp;</p>';
  const barRow = span => `<tr><td colspan="${span}" bgcolor="${C.bar}" style="background-color:${C.bar};border:1px solid ${C.bar};padding:8px 10px;font-family:${FONT};font-size:14px;line-height:18px;">${txt(esc(title), { color: '#ffffff', size: 14, bold: true })}${meta ? txt(`&nbsp;&nbsp;·&nbsp;&nbsp;${esc(meta)}`, { color: '#c9d1db', size: 14 }) : ''}</td></tr>`;
  const parts = [p(intro)];
  // The bar sits on top of the first table; with a summary it stands alone above it
  const barAlone = bar && (summary || !sections.length);
  if (barAlone) parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:820px;border-collapse:collapse;">${barRow(1)}</table>`);
  if (summary) parts.push(p(summary, '10px 0 10px 0'));
  if (!sections.length) parts.push(p(empty, '10px 0 0 0'));
  sections.forEach((s, i) => {
    if (i) parts.push(gap);
    parts.push(sectionTable(s, { bar: bar && !barAlone && i === 0 ? barRow(s.columns.length) : '', n: i + 1 }));
  });
  if (outro) parts.push(`<p style="margin:12px 0 0 0;font-size:1px;line-height:1px;">&nbsp;</p>${p(outro)}`);
  const html = `<div style="font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${parts.join('')}</div>`;

  const L = [];
  if (intro) L.push(intro, '');
  if (bar) L.push(`${title}${meta ? ` · ${meta}` : ''}`, '');
  if (summary) L.push(summary, '');
  if (!sections.length) L.push(empty, '');
  sections.forEach((s, i) => {
    L.push(`${i + 1}. ${s.title} (${s.rows.length})${s.note ? ` · ${s.note}` : ''}`);
    for (const r of s.rows) {
      const vals = r.cells.map(cellText);
      const [first, ...rest] = vals;
      L.push(`  • ${first}${rest.filter(Boolean).length ? ` — ${rest.filter(Boolean).join(' · ')}` : ''}`);
    }
    L.push('');
  });
  if (outro) L.push(outro);
  return { html, text: L.join('\n').trim() };
}
