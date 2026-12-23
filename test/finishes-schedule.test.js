import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listed, sectionOf, scheduleRow, byFinish, bySpec } from '../hub-core/finishes-schedule.js';

const VEN = { id: 'v', title: 'VEN-01', approved: 'B', materialType: 'VENEER', faceMaterial: 'RIFT CUT EURO WHITE OAK', core: 'MR MDF', fireRating: 'EURO CLASS B', sheen: '10% GLOSS FINISH', finish: 'LINEN LIGHT OAK', specRefs: ['LIN-826', 'BAL-111'], sampleRef: 'EIT-TMJ-PP-ZZ-SM-X-00304' };
const MF = { id: 'm', title: 'MF-04', approved: 'B', materialType: 'METAL', faceMaterial: 'PPC', finish: 'RAL 8019', sheen: '30% GLOSS FINISH', specRefs: ['BAL-111', 'FL-601'] };
const FA = { id: 'f', title: 'FA-01', approved: 'B', materialType: 'FABRIC', supplier: 'KVADRAT', brand: 'CASA', productCode: '0652', specRefs: ['CLG-703'] };
const CPT = { id: 'c', title: 'CPT-01', approved: 'B', materialType: 'CARPET', specRefs: ['FL-601'] };
const TIM2 = { id: 't', title: 'TIM-02', materialType: 'TIMBER', specRefs: ['FL-801'] };
const GONE = [
  { id: 'x1', title: 'FA-04', approved: 'Not Submitted', actionRequired: 'OMITTED', specRefs: ['LIN-823'] },
  { id: 'x2', title: 'FF-01', materialType: 'TIMBER', finishInfo: '**DUPLICATE OF #00309** TIMBER', specRefs: ['FL-804'] },
  { id: 'x3', title: 'M-01', approved: 'C', materialType: 'METAL', specRefs: ['BAL-111'] },
];

test('rows in the schedule format', () => {
  assert.deepEqual(scheduleRow(VEN), { id: 'v', url: undefined, ref: 'VEN-01', material: 'VENEER', supplier: '—', product: 'LINEN LIGHT OAK', spec: 'RIFT CUT EURO WHITE OAK ON MR MDF | EURO CLASS B | 10% GLOSS FINISH', usedOn: 'LIN-826, BAL-111', sampleRef: 'EIT-TMJ-PP-ZZ-SM-X-00304', status: 'B', describe: 'LINEN LIGHT OAK | RIFT CUT EURO WHITE OAK ON MR MDF | EURO CLASS B | 10% GLOSS FINISH' });
  assert.equal(scheduleRow(MF).material, 'METAL – PPC');
  assert.equal(scheduleRow(MF).spec, '30% GLOSS FINISH');
  assert.equal(scheduleRow(FA).product, 'CASA | 0652');
  assert.equal(scheduleRow(TIM2).sampleRef, 'TBC');
  assert.equal(scheduleRow(TIM2).status, 'Not Submitted');
});

test('omitted, duplicates and rejected are left out', () => {
  assert.ok(GONE.every(f => !listed(f)));
  assert.ok(listed(VEN));
});

test('sections: flooring by spec ref, the rest by material', () => {
  assert.equal(sectionOf(TIM2), 'FLOORING');
  assert.equal(sectionOf(CPT), 'FLOORING');
  assert.equal(sectionOf(VEN), 'TIMBER & VENEER');
  assert.equal(sectionOf(MF), 'METAL');
  const s = byFinish([VEN, MF, FA, CPT, TIM2, ...GONE]);
  assert.deepEqual(s.map(x => x.name), ['TIMBER & VENEER', 'FABRIC, LEATHER & ACOUSTIC', 'METAL', 'FLOORING']);
  assert.deepEqual(s[3].rows.map(r => r.ref), ['CPT-01', 'TIM-02']);
});

test('by spec ref: one section per ref, finishes under each', () => {
  const s = bySpec([VEN, MF, FA, CPT, ...GONE]);
  assert.deepEqual(s.map(x => x.name), ['BAL-111', 'CLG-703', 'FL-601', 'LIN-826']);
  assert.deepEqual(s[0].rows.map(r => r.ref), ['VEN-01', 'MF-04']); // schedule order: timber before metal
});
