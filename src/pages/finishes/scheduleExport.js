// Finishes schedule as an Excel file, in the layout of EIT-TMJ-PP-XX-L-I-34100:
// sheet "Finishes Schedule" (by finish ref, sections by material) and sheet "By Spec Ref".
// Header block top left / right, blue column headers, light-blue section rows, status key and
// notes at the foot of the first sheet.
import { STATUS_KEY, NOTES } from '../../../hub-core/finishes-schedule.js';

const BLUE = 'FF005BAC', GREY = 'FF6D6E71', PALE = 'FFEAF1F9', WHITE = 'FFFFFFFF';
const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = { style: 'thin', color: { argb: 'FFC9D0D8' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

function header(ws, h, lastCol) {
  const L = n => String.fromCharCode(64 + n);
  const lab = lastCol - 1;
  ws.mergeCells(`C1:${L(Math.max(3, lab - 1))}2`);
  Object.assign(ws.getCell('C1'), { value: 'FINISHES SCHEDULE' });
  ws.getCell('C1').font = { bold: true, size: 20, color: { argb: BLUE } };
  ws.getCell('C1').alignment = { vertical: 'middle' };
  ws.mergeCells(`C3:${L(Math.max(3, lab - 1))}3`);
  ws.getCell('C3').value = h.title;
  ws.getCell('C3').font = { bold: true, size: 12, color: { argb: GREY } };
  ws.mergeCells(`C4:${L(Math.max(3, lab - 1))}4`);
  ws.getCell('C4').value = h.line;
  ws.getCell('C4').font = { size: 9, color: { argb: GREY } };
  const kv = [['Schedule No.', h.scheduleNo], ['Job Number', h.jobNo], ['Design Manager', h.dm], ['Date Created', h.created], ['Revised', h.revised], ['Samples Req.', h.samples]];
  kv.forEach(([k, v], i) => {
    const a = ws.getCell(i + 1, lab); const b = ws.getCell(i + 1, lastCol);
    a.value = k; a.font = { bold: true, size: 9, color: { argb: WHITE } }; a.fill = fill(GREY); a.border = box;
    b.value = v || ''; b.font = { size: 9 }; b.border = box;
  });
}

function table(ws, cols, sections, startRow) {
  const head = ws.getRow(startRow);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label; cell.font = { bold: true, size: 10, color: { argb: WHITE } }; cell.fill = fill(BLUE); cell.border = box;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  head.height = 20;
  let r = startRow + 1;
  for (const s of sections) {
    ws.mergeCells(r, 1, r, cols.length);
    const g = ws.getCell(r, 1);
    g.value = s.name; g.font = { bold: true, size: 10, color: { argb: BLUE } }; g.fill = fill(PALE); g.border = box;
    r++;
    for (const row of s.rows) {
      cols.forEach((c, i) => {
        const cell = ws.getCell(r, i + 1);
        cell.value = row[c.key] ?? ''; cell.font = { size: 9, bold: i === 0 }; cell.border = box;
        cell.alignment = { vertical: 'top', wrapText: true };
      });
      r++;
    }
    if (s.gap) r++;
  }
  return r;
}

/**
 * @param o.byFinish  sections from finishes-schedule byFinish
 * @param o.bySpec    sections from finishes-schedule bySpec
 * @param o.header    { title, line, scheduleNo, jobNo, dm, created, revised, samples }
 */
export async function exportSchedule({ byFinish, bySpec, header: h, fileName }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Axiom DL Hub';

  const A = wb.addWorksheet('Finishes Schedule', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 }, views: [{ state: 'frozen', ySplit: 8 }] });
  A.columns = [20, 20, 22, 34, 48, 52, 30, 20].map(width => ({ width }));
  header(A, h, 8);
  let r = table(A, [
    { key: 'ref', label: 'CAD Ref' }, { key: 'material', label: 'Material' }, { key: 'supplier', label: 'Supplier' }, { key: 'product', label: 'Product / Colour' },
    { key: 'spec', label: 'Specification' }, { key: 'usedOn', label: 'Spec Refs (Used On)' }, { key: 'sampleRef', label: 'Sample Ref' }, { key: 'status', label: 'Status' },
  ], byFinish, 8);
  r += 1;
  A.getCell(r, 1).value = 'STATUS KEY'; A.getCell(r, 1).font = { bold: true, size: 9, color: { argb: BLUE } }; r++;
  for (const [k, v] of STATUS_KEY) { A.getCell(r, 1).value = k; A.getCell(r, 1).font = { bold: true, size: 9 }; A.getCell(r, 2).value = v; A.getCell(r, 2).font = { size: 9 }; r++; }
  r++;
  for (const n of NOTES) { A.mergeCells(r, 1, r, 8); A.getCell(r, 1).value = n; A.getCell(r, 1).font = { italic: true, size: 9, color: { argb: GREY } }; r++; }

  const B = wb.addWorksheet('By Spec Ref', { pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 }, views: [{ state: 'frozen', ySplit: 8 }] });
  B.columns = [22, 20, 100, 30, 20].map(width => ({ width }));
  header(B, h, 5);
  table(B, [{ key: 'ref', label: 'CAD Ref' }, { key: 'material', label: 'Material' }, { key: 'describe', label: 'Finish Description' }, { key: 'sampleRef', label: 'Sample Ref' }, { key: 'status', label: 'Status' }],
    bySpec.map(s => ({ ...s, gap: true })), 8);

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${fileName}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
