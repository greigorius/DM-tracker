// Revised programme rows (Items page export): one row per item track, from the
// Programme Dates engine. Pure, so it's tested and shared with the Excel writer.

import { itemTracks, itemForecast } from './item-forecast.js';

const ISSUE = ['S4', 'S5', 'A4.5'];
const COORD = /^0{2,}\d?-|^00[01]-/; // 000- / 001- Design Coordination & Document Control items

// One date cell: { date, kind: 'act' | 'pin' | 'fc' | 'na' }
const cell = (date, kind) => ({ date: date || null, kind: date ? kind : null });

function stageCells(s) {
  if (!s) return { sub: cell(null), ret: cell(null) };
  if (s.notRequired) return { sub: { date: null, kind: 'na' }, ret: { date: null, kind: 'na' } };
  const f = s.reissue || s;
  const subAct = s.subActual && !s.reissue;
  const retAct = s.apprActual && !s.reissue;
  return {
    sub: cell(f.sub, subAct ? 'act' : s.pinned ? 'pin' : 'fc'),
    ret: cell(f.appr, retAct ? 'act' : s.apprOverride ? 'pin' : 'fc'),
    grade: retAct ? s.grade : null,
    reissue: !!s.reissue,
  };
}

function notes(stages, today) {
  const out = [];
  for (const s of stages) {
    if (s.conflict > 0) out.push(`${s.stage} needs ${s.conflict} more working days than the date allows`);
    if (s.reissue) out.push(`${s.stage} reissue (${s.reissueReason || `returned ${s.grade}`})`);
    const f = s.reissue || s;
    if (!s.subActual && !s.notRequired && !s.noForecast && f.sub && f.sub < today) out.push(`${s.stage} date has passed`);
  }
  return out.join('; ');
}

/** Rows for the given items: [{ item, track, drawings, s4, s5, con, conLabel, prod, client, variance, notes }] */
export function revisedRows(ctx, items, today) {
  const rows = [];
  for (const item of items) {
    if (COORD.test(item.title || '')) continue;
    for (const t of itemTracks(ctx, item.id)) {
      if (!t.hasRows) continue;
      const fc = itemForecast(ctx, item, { today, track: t.track });
      if (!fc) continue;
      const by = Object.fromEntries(fc.map(s => [s.stage, s]));
      const nca = !!by.PRD && !by['A4.5'];
      const prod = by.Production;
      // Client date only when the baseline came from the client programme (not the calculated seed)
      const prodRow = t.rows?.Production;
      const isClient = /client/i.test(prodRow?.baseline?.source || '');
      rows.push({
        itemId: item.id, item: item.title || 'Untitled', track: t.track, drawings: t.drawings.filter(d => d.type === 'Drawing').length || t.drawings.length,
        s4: stageCells(by.S4), s5: stageCells(by.S5), con: stageCells(nca ? by.PRD : by['A4.5']), conLabel: nca ? 'PRD' : 'A4.5',
        prod: prod?.notRequired ? { date: null, kind: 'na' } : prod ? cell(prod.sub, prod.subActual ? 'act' : prod.pinned ? 'pin' : 'fc') : cell(null),
        client: isClient ? prod?.baselineSub || null : null,
        variance: isClient ? prod?.variance ?? null : null,
        notes: fc.every(s => s.withdrawn) ? 'Lane withdrawn' : notes(fc.filter(s => ISSUE.includes(s.stage) || s.stage === 'PRD'), today),
      });
    }
  }
  return rows;
}
