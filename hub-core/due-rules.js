// When a new action or to-do is due, once its item and who it sits with are known.
// Used by Inbox › Triage (the one-line queue and "Other records missing something").
//   DT                       the DT delivery of the item's next stage issue
//   DM, a drawing review     3 days before that stage's submission date, or the submission
//                            date itself when it is less than 3 days away
//   DM / Document Control /  5 working days before the next DT delivery
//     Production (other)
//   Supplier                 3 days from today; today if it blocks the item
//   External (Project Team,  7 days from today
//     Site, Architect, Client, Consultant, Contractor)
// Days are calendar days; a date that lands on a weekend, bank holiday or the shutdown moves
// to the next working day (back to the one before, for "before" dates). Pure.
import { addWD, isWorkday } from './workdays.js';

export const EXTERNAL_BICS = ['Project Team', 'Site', 'Architect', 'Client', 'Consultant', 'Contractor'];
const REVIEW = /\b(review|check|qa|mark[\s-]?up|comment|approv\w*|sign[\s-]?off|grade)\b/i;

const iso = d => d.toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const days = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const fwd = date => { let d = date; while (!isWorkday(d)) d = addDays(d, 1); return d; };
const back = date => { let d = date; while (!isWorkday(d)) d = addDays(d, -1); return d; };

/**
 * @param o.bic     Ball in Court
 * @param o.blocks  blocks the item
 * @param o.text    the action's wording (a DM drawing review is spotted from it)
 * @param o.next    the item's next stage issue: { date: DT delivery, sub: submission, stage, track } or null
 * @param o.today   yyyy-mm-dd
 * @returns { date, why } or null when it can't be worked out (pick a date)
 */
export function suggestDue({ bic, blocks, text, next, today }) {
  if (!bic) return null;
  if (bic === 'Supplier') return blocks ? { date: today, why: 'Supplier, blocking: due now' } : { date: fwd(addDays(today, 3)), why: 'Supplier: 3 days' };
  if (EXTERNAL_BICS.includes(bic)) return { date: fwd(addDays(today, 7)), why: `${bic}: 7 days` };
  const at = next?.stage ? `${next.stage}${next.track ? ` (${next.track})` : ''}` : '';
  if (bic === 'DT') return next?.date ? { date: next.date, why: `DT delivery for ${at}` } : null;
  if (bic === 'DM' && REVIEW.test(text || '') && next?.sub) {
    const left = days(today, next.sub);
    return left < 3 ? { date: next.sub, why: `Review: ${at} submission` } : { date: back(addDays(next.sub, -3)), why: `Review: 3 days before ${at} submission` };
  }
  return next?.date ? { date: addWD(next.date, -5), why: `5 working days before ${at} DT delivery` } : null;
}
