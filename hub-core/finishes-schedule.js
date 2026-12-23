// The finishes schedule (EIT-TMJ-PP-XX-L-I-34100 format), from the Finishes database.
//   byFinish   sections by material (Timber & veneer, Fabric leather & acoustic, Metal, Glass,
//              Paint & plaster, Flooring, Other); columns CAD Ref · Material · Supplier ·
//              Product / Colour · Specification · Spec Refs (Used On) · Sample Ref · Status
//   bySpec     a section per spec ref (BAL-111…); columns CAD Ref · Material · Finish
//              Description · Sample Ref · Status
// Left out, as the schedule's note says: rejected (C), superseded, duplicates, omitted, not in
// scope. Pure: finish rows in, sections out.

export const STATUS_KEY = [
  ['A', 'Approved'],
  ['B', 'Approved subject to comments'],
  ['Awaiting Approval', 'Submitted, awaiting response'],
  ['Not Submitted', 'Sample not yet submitted'],
];
export const NOTES = [
  'Rejected (C), superseded, omitted and mock-up samples are not listed. Items marked “Not Submitted” with sample ref TBC require a new sample.',
  'M-XX references (e.g. M-05) are metal types only, not finishes. The finish to the metal is listed separately under its MF-XX reference.',
];
export const SECTIONS = ['TIMBER & VENEER', 'FABRIC, LEATHER & ACOUSTIC', 'METAL', 'GLASS', 'PAINT & PLASTER', 'FLOORING', 'OTHER'];

const DROP = /\*\*\s*(omitted|duplicate|not in (tmj )?scope|superseded)/i;
const up = s => String(s || '').trim();
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/** Is this finish on the schedule? */
export const listed = f => !f.archived && up(f.title) && f.approved !== 'C' && !/omitted|superseded/i.test(f.actionRequired || '') && !DROP.test(f.finishInfo || '');

export function sectionOf(f) {
  const m = up(f.materialType).toUpperCase();
  const refs = f.specRefs || [];
  if (/FLOOR|CARPET/.test(m) || (refs.length && refs.every(r => /^FL-/i.test(r)))) return 'FLOORING';
  if (/VENEER|TIMBER|WOOD/.test(m)) return 'TIMBER & VENEER';
  if (/FABRIC|LEATHER|ACOUSTIC|TEXTILE|UPHOLSTER/.test(m)) return 'FABRIC, LEATHER & ACOUSTIC';
  if (/METAL|STEEL|BRASS|ALUMIN|MESH/.test(m)) return 'METAL';
  if (/GLASS|MIRROR/.test(m)) return 'GLASS';
  if (/PAINT|PLASTER|GRG|RENDER|LACQUER/.test(m)) return 'PAINT & PLASTER';
  return 'OTHER';
}

/** The schedule's columns for one finish. */
export function scheduleRow(f) {
  const material = [up(f.materialType), /^(PPC|MESH|TUBES?)$/i.test(up(f.faceMaterial)) ? up(f.faceMaterial) : ''].filter(Boolean).join(' – ');
  const product = [up(f.brand), up(f.productCode)].filter(Boolean).join(' | ') || up(f.finish);
  const face = up(f.faceMaterial) && !/^(PPC|MESH|TUBES?)$/i.test(up(f.faceMaterial)) ? up(f.faceMaterial) : '';
  const base = [face, up(f.core)].filter(Boolean).join(' ON ');
  const spec = [base, up(f.fireRating), up(f.sheen), up(f.lipping), up(f.matchingPattern)]
    .concat(product === up(f.finish) ? [] : [up(f.finish)]).filter(Boolean).join(' | ');
  return {
    id: f.id, url: f.url, ref: up(f.title), material: material || '—', supplier: up(f.supplier) || '—', product: product || '—',
    spec, usedOn: (f.specRefs || []).join(', '), sampleRef: up(f.sampleRef) || 'TBC', status: f.approved || 'Not Submitted',
    describe: [up(f.supplier), product, spec].filter(Boolean).join(' | '),
  };
}

export function byFinish(finishes) {
  const rows = finishes.filter(listed);
  return SECTIONS.map(name => ({ name, rows: rows.filter(f => sectionOf(f) === name).map(scheduleRow).sort((a, b) => natural(a.ref, b.ref)) }))
    .filter(s => s.rows.length);
}

export function bySpec(finishes) {
  const by = new Map();
  for (const f of finishes.filter(listed)) for (const ref of f.specRefs || []) (by.get(ref) || by.set(ref, []).get(ref)).push({ ...scheduleRow(f), _sec: SECTIONS.indexOf(sectionOf(f)) });
  // within a spec ref: in schedule order (timber, fabric, metal, glass, paint, flooring), then by ref
  return [...by].sort((a, b) => natural(a[0], b[0])).map(([name, rows]) => ({ name, rows: rows.sort((a, b) => a._sec - b._sec || natural(a.ref, b.ref)).map(({ _sec, ...r }) => r) }));
}
