import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestDue } from '../hub-core/due-rules.js';
import { isWorkday } from '../hub-core/workdays.js';

const today = '2027-01-06'; // a Wednesday
const next = { date: '2027-02-05', sub: '2027-02-10', stage: 'A4.5', track: '' };

test('DT: the DT delivery of the next stage issue', () => {
  assert.equal(suggestDue({ bic: 'DT', next, today }).date, '2027-02-05');
  assert.equal(suggestDue({ bic: 'DT', next: null, today }), null);
});

test('DM drawing review: 3 days before submission, or the submission date when nearer', () => {
  assert.equal(suggestDue({ bic: 'DM', text: 'Review S5 drawings for 051', next, today }).date, '2027-02-05', '10 Feb less 3 days = Sun 7 Feb, back to Fri 5 Feb');
  assert.equal(suggestDue({ bic: 'DM', text: 'QA check A4.5 set', next: { ...next, sub: '2027-01-08' }, today }).date, '2027-01-08');
  assert.equal(suggestDue({ bic: 'DM', text: 'Chase Hawkins for samples', next, today }).date, '2027-01-29', 'not a review: 5 working days before the DT delivery');
});

test('Supplier: 3 days, or now when blocking', () => {
  assert.equal(suggestDue({ bic: 'Supplier', today }).date, '2027-01-11', 'Sat 9th moves to Mon 11th');
  assert.equal(suggestDue({ bic: 'Supplier', blocks: true, today }).date, today);
});

test('External: 7 days', () => {
  assert.equal(suggestDue({ bic: 'Architect', today }).date, '2027-01-13');
  const xmas = suggestDue({ bic: 'Client', today: '2026-12-18' }).date;
  assert.ok(xmas >= '2026-12-25' && isWorkday(xmas), 'over Christmas: the next working day after the shutdown');
});
