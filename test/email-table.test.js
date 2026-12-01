import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEmailTable, dueState, ukDate, groupByProject } from '../src/lib/emailTable.js';

const today = '2026-12-01';
const rows = [
  { project: '24-354 · EIT Auditorium', item: 'Suffix 112', title: 'Fire rating <evidence> & test cert', party: 'Acme', raised: '2026-11-10', due: '2026-11-27', nextAction: 'Chase' },
  { project: '24-367 · EIT Observatory Hall', item: 'LIN-826', title: 'Lead time', raised: '2026-11-26', due: '2026-12-02' },
  { project: '24-354 · EIT Auditorium', item: 'BAL-115', title: 'Glass sample', raised: '', due: '' },
];

test('dates and due state', () => {
  assert.equal(ukDate('2026-11-27'), '27/11/26');
  assert.deepEqual(dueState('2026-11-27', today), { label: '4d overdue', tone: 'red' });
  assert.equal(dueState('2026-12-02', today).tone, 'amber');
  assert.equal(dueState('2026-12-20', today).label, 'Open');
  assert.equal(dueState('', today).label, '');
});

test('groups by project in first-seen order', () => {
  const g = groupByProject(rows);
  assert.deepEqual(g.map(x => [x.project, x.rows.length]), [['24-354 · EIT Auditorium', 2], ['24-367 · EIT Observatory Hall', 1]]);
});

test('email-safe html: inline styles only, escaped, cell borders', () => {
  const { html, text } = buildEmailTable({ rows, columns: ['item', 'title', 'due', 'status'], today, title: 'Open items — Acme' });
  assert.ok(!/<style|class=/.test(html));
  assert.ok(html.includes('&lt;evidence&gt; &amp; test cert'));
  assert.ok(html.includes('4d overdue'));
  assert.ok(html.includes('bgcolor="#fdecea"'));
  assert.equal((html.match(/<th /g) || []).length, 4);
  assert.ok(!html.includes('Next step'));
  assert.ok(text.includes('• Suffix 112 — Fire rating <evidence> & test cert'));
  assert.ok(text.includes('required by 27/11/26 · 4d overdue'));
});

test('intro and sign-off only when given', () => {
  const a = buildEmailTable({ rows, columns: ['title'], today });
  const b = buildEmailTable({ rows, columns: ['title'], today, intro: 'Hi Dave,', outro: 'Kind regards,\nGreig' });
  assert.ok(!a.html.includes('Hi Dave'));
  assert.ok(b.html.includes('Hi Dave,') && b.html.includes('Kind regards,<br>Greig'));
  assert.ok(b.text.startsWith('Hi Dave,') && b.text.endsWith('Greig'));
});

test('text carries its own colour so it survives pasting', () => {
  const { html } = buildEmailTable({ rows, columns: ['item', 'title', 'due', 'status'], today, title: 'Open items — Acme' });
  assert.ok(html.includes('<font face="Arial, Helvetica, sans-serif" color="#ffffff"><b><span style="color:#ffffff;'));
  assert.ok(html.includes('color="#b42318"'));
  assert.ok(html.includes('color="#5f6b7a"'));
  // every cell's content is wrapped
  const cells = html.match(/<t[dh][^>]*>(.*?)<\/t[dh]>/g);
  assert.ok(cells.every(c => /<t[dh][^>]*><font /.test(c)));
});

test('Ref column: bold, first, and in the plain text', () => {
  const r = [{ project: 'P', ref: 'ACT-042', item: 'Suffix 112', title: 'Lead time', due: '' }];
  const { html, text } = buildEmailTable({ rows: r, columns: ['ref', 'item', 'title'], today });
  assert.ok(html.indexOf('ACT-042') < html.indexOf('Lead time'));
  assert.match(html, />Ref</);
  assert.match(text, /ACT-042 {2}Suffix 112 — Lead time/);
});
