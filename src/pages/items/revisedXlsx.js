// Revised design programme (Items page export) — client-facing Excel, light and print-ready.
// Rows from hub-core/programme/revised.js. Actual dates plain, forecast italic, pinned bold.
import ExcelJS from 'exceljs';

const xl = iso => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const C = { head: 'FF1F2329', sub: 'FFEDEFF2', line: 'FFD0D4DA', muted: 'FF6B6F76', danger: 'FFC0392B', ok: 'FF2E8B57', band: 'FFF7F8FA' };

export async function exportRevisedXlsx({ rows, title, today, filename, hasClient }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Axiom DL Hub';
  wb.created = new Date();
  const ws = wb.addWorksheet('Programme', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });

  const cols = [
    ['Item', 46], ['Track', 14], ['Dwgs', 7],
    ['S4 issue', 12], ['S4 return', 12], ['S5 issue', 12], ['S5 return', 12],
    ['A4.5 / PRD issue', 14], ['Sign-off', 12], ['Production start', 15],
    ...(hasClient ? [['Client production', 15], ['vs client (WD)', 12]] : []),
    ['Notes', 48],
  ];
  ws.columns = cols.map(([, width]) => ({ width }));
  const n = cols.length;

  ws.mergeCells(1, 1, 1, n);
  Object.assign(ws.getCell(1, 1), { value: title, font: { bold: true, size: 14, color: { argb: C.head } } });
  ws.mergeCells(2, 1, 2, n);
  Object.assign(ws.getCell(2, 1), { value: `Issued ${today.split('-').reverse().join('/')} · Actual dates in plain text, forecast dates in italics, fixed (pinned) dates in bold.`, font: { size: 9, color: { argb: C.muted } } });
  const hr = ws.getRow(4);
  cols.forEach(([h], i) => { hr.getCell(i + 1).value = h; });
  hr.height = 30;
  hr.eachCell(c => {
    c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.head } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });

  const dateCell = (c, v) => {
    c.value = v.kind === 'na' ? 'N/A' : xl(v.date);
    if (c.value instanceof Date) c.numFmt = 'dd/mm/yy';
    c.font = { size: 10, italic: v.kind === 'fc', bold: v.kind === 'pin', color: { argb: v.kind === 'na' ? C.muted : C.head } };
    c.alignment = { horizontal: 'center', vertical: 'top' };
  };

  let band = false, lastItem = null;
  for (const r of rows) {
    if (r.itemId !== lastItem) { band = !band; lastItem = r.itemId; }
    const row = ws.addRow([]);
    row.getCell(1).value = r.item;
    row.getCell(2).value = r.track || (rows.some(x => x.itemId === r.itemId && x.track) ? 'Main' : '');
    row.getCell(3).value = r.drawings || null;
    [r.s4.sub, r.s4.ret, r.s5.sub, r.s5.ret, r.con.sub, r.con.ret, r.prod].forEach((v, i) => dateCell(row.getCell(4 + i), v));
    let col = 11;
    if (hasClient) {
      dateCell(row.getCell(col), { date: r.client, kind: 'act' });
      const vc = row.getCell(col + 1);
      vc.value = r.variance;
      vc.font = { size: 10, bold: r.variance > 0, color: { argb: r.variance > 0 ? C.danger : C.ok } };
      vc.alignment = { horizontal: 'center', vertical: 'top' };
      col += 2;
    }
    row.getCell(col).value = r.notes || null;
    row.getCell(col).font = { size: 9, color: { argb: C.muted } };
    for (let i = 1; i <= n; i++) {
      const c = row.getCell(i);
      if (band) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.band } };
      c.border = { bottom: { style: 'thin', color: { argb: C.line } } };
      if (i <= 3 || i === col) c.alignment = { vertical: 'top', wrapText: true };
    }
    if (!row.getCell(1).font) row.getCell(1).font = { size: 10 };
  }

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: n } };
  ws.headerFooter.oddFooter = `&L&8${title}&R&8Page &P of &N`;
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
