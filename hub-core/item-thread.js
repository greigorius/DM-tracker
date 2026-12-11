// Item thread: one item's history as a single chronological list, built from
// the snapshots the Hub already holds. Nothing here is typed in by hand —
// submissions, RFIs, variations, actions and notes, the Item Activity Log and
// meetings each turn into entries, so the thread is complete without anyone
// keeping it up.
//
// Shared by the browser (Workspace → Items panel) and tests.

const bare = id => String(id || '').replace(/-/g, '');
const on = (ids, itemId) => (ids || []).some(x => bare(x) === bare(itemId));
const day = v => (v ? String(v).slice(0, 10) : null);
const short = v => (v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

export const THREAD_GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'drawings', label: 'Drawings' },
  { id: 'rfis', label: 'RFIs & variations' },
  { id: 'actions', label: 'Actions & notes' },
  { id: 'log', label: 'Log & meetings' },
];

const initials = name => (name || '').split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rfiRef = r => (r.number != null ? `RFI-${String(r.number).padStart(3, '0')}` : 'RFI');
const actRef = a => (a.number != null ? `ACT-${a.number}` : null);

const GRADE_TONE = { A: 'ok', NA: 'ok', Approved: 'ok', B: 'accent', C: 'danger', Rejected: 'danger' };

// Submissions → drawing events. Drawings issued together (same day, stage,
// revision and event) make one entry, so a set of twelve sheets reads as one line.
function submissionEvents(subs, drawingNo, personName) {
  const groups = new Map();
  const add = (kind, at, s, extra = {}) => {
    if (!at) return;
    const key = [kind, day(at), s.stage || '', s.revision || '', extra.grade || ''].join('|');
    if (!groups.has(key)) groups.set(key, { kind, at: day(at), stage: s.stage, rev: s.revision, subs: [], ...extra });
    groups.get(key).subs.push(s);
  };
  for (const s of subs) {
    const qaBounce = s.grade === 'QA Rejected' || (s.status === 'Rejected' && !s.issued);
    add('submitted', s.submitted || s.createdAt, s);
    if (qaBounce) add('bounced', s.reviewed, s);
    if (s.issued) add('issued', s.issued, s);
    if (s.issued && s.grade && s.grade !== 'QA Rejected') add('graded', s.reviewed, s, { grade: s.grade });
  }
  return [...groups.values()].map(g => {
    const label = [g.stage, g.rev].filter(Boolean).join(' ');
    const nos = [...new Set(g.subs.map(s => drawingNo(s.drawingIds?.[0])).filter(Boolean))];
    const sheets = nos.length > 2 ? plural(nos.length, 'drawing') : nos.join(', ');
    const by = [...new Set(g.subs.flatMap(s => s.dtIds || []).map(id => initials(personName(id))).filter(Boolean))].join(', ');
    const prd = g.stage === 'PRD';
    const text = {
      submitted: `${label} submitted for QA`,
      bounced: `${label} bounced back to the DT`,
      issued: prd ? `${label} issued to production` : `${label} issued to the client`,
      graded: prd || g.stage === 'A4.5' ? `${label} ${g.grade === 'Approved' ? 'signed off' : 'rejected'}` : `${label} returned grade ${g.grade}`,
    }[g.kind];
    return {
      id: `sub:${g.kind}:${g.at}:${label}:${g.grade || ''}`,
      at: g.at,
      group: 'drawings',
      kind: g.kind,
      text,
      meta: [sheets, g.kind === 'submitted' && by ? `by ${by}` : null].filter(Boolean).join(' · '),
      tone: g.kind === 'bounced' ? 'danger' : g.kind === 'graded' ? GRADE_TONE[g.grade] || 'muted' : g.kind === 'issued' ? 'info' : 'muted',
      url: g.subs.length === 1 ? g.subs[0].url : null,
      auto: true,
    };
  });
}

function rfiEvents(rfis) {
  const out = [];
  for (const r of rfis) {
    const ref = rfiRef(r);
    const name = r.title || r.question || '';
    out.push({
      id: `rfi:${r.id}:raised`, at: day(r.raised || r.createdAt), group: 'rfis', kind: 'rfi',
      text: `${ref} raised: ${name}`.trim(),
      meta: [r.status === 'Raise' ? 'still to send' : r.tbcBy && `with ${r.tbcBy}`, r.stopsWork && 'stops work', r.due && `response due ${short(r.due)}`].filter(Boolean).join(' · '),
      tone: r.stopsWork ? 'danger' : 'accent', url: r.url, auto: true,
    });
    if (r.responded) out.push({ id: `rfi:${r.id}:responded`, at: day(r.responded), group: 'rfis', kind: 'rfi-answer', text: `${ref} answered`, meta: name, tone: 'ok', url: r.url, auto: true });
    if (r.closed) out.push({ id: `rfi:${r.id}:closed`, at: day(r.closed), group: 'rfis', kind: 'rfi-closed', text: `${ref} closed`, meta: name, tone: 'muted', url: r.url, auto: true });
  }
  return out;
}

function variationEvents(vcs) {
  const out = [];
  for (const v of vcs) {
    const ref = v.code || 'Variation';
    out.push({
      id: `vc:${v.id}:raised`, at: day(v.requested || v.createdAt), group: 'rfis', kind: 'vc',
      text: `${ref} raised: ${v.title || ''}`.trim(),
      meta: [v.type, v.raisedBy && `by ${v.raisedBy}`, v.bic && `with ${v.bic}`].filter(Boolean).join(' · '),
      tone: 'accent', url: v.url, auto: true,
    });
    if (v.decision) out.push({
      id: `vc:${v.id}:decided`, at: day(v.decision), group: 'rfis', kind: 'vc-decision',
      text: `${ref} decided${v.status ? `: ${v.status}` : ''}`,
      meta: [v.addedDays ? `${v.addedDays} days added` : null, v.title].filter(Boolean).join(' · '),
      tone: 'ok', url: v.url, auto: true,
    });
  }
  return out;
}

function actionEvents(actions, personName) {
  const out = [];
  for (const a of actions) {
    const note = a.type === 'Note';
    const who = (a.personIds || []).map(personName).filter(Boolean).join(', ') || a.bic;
    out.push({
      id: `act:${a.id}:open`, at: a.createdAt || day(a.received), group: 'actions', kind: note ? 'note' : 'action',
      text: a.title || '',
      meta: note ? [a.source && a.source !== 'Manual' ? a.source : null].filter(Boolean).join(' · ')
        : [actRef(a), who && `with ${who}`, a.due && `due ${short(a.due)}`, a.blocks && 'blocks item'].filter(Boolean).join(' · '),
      tone: note ? 'muted' : a.blocks ? 'danger' : 'accent', url: a.url, auto: false, note, open: !note && !a.done,
      actionId: a.id,
    });
    if (!note && a.done && a.closedOn) out.push({
      id: `act:${a.id}:closed`, at: day(a.closedOn), group: 'actions', kind: 'action-done',
      text: `${a.chaseStatus === 'Not Required' ? 'Not required' : 'Done'}: ${a.title || ''}`.trim(),
      meta: actRef(a) || '', tone: 'ok', url: a.url, auto: true,
    });
  }
  return out;
}

function activityEvents(rows) {
  return rows.map(x => ({
    id: `log:${x.id}`, at: x.at, group: 'log', kind: 'log',
    text: x.title || '',
    meta: [x.tag, x.source, x.detail].filter(Boolean).join(' · '),
    tone: 'muted', url: x.url, auto: true,
  }));
}

function meetingEvents(rows) {
  return rows.map(m => ({
    id: `mtg:${m.id}`, at: day(m.date || m.createdAt), group: 'log', kind: 'meeting',
    text: `Discussed at ${m.title || 'a meeting'}`,
    meta: [m.type, m.summary].filter(Boolean).join(' · '),
    tone: 'info', url: m.url, auto: true,
  }));
}

/**
 * @param itemId
 * @param snaps        { submissions, drawings, rfis, variations, actions, activity, meetings } snapshot rows
 * @param personName   id → name (Team DB)
 * @returns entries oldest first: { id, at, group, kind, text, meta, tone, url, auto }
 */
export function itemThread(itemId, snaps = {}, personName = () => '') {
  const live = rows => (rows || []).filter(r => !r.archived && on(r.itemIds, itemId));
  const drawings = new Map((snaps.drawings || []).map(d => [bare(d.id), d.title]));
  // RFIs and submissions on one of the item's drawings belong to the item too
  const itemDwgs = new Set((snaps.drawings || []).filter(d => !d.archived && on(d.itemIds, itemId)).map(d => bare(d.id)));
  const viaDrawing = r => !r.archived && (on(r.itemIds, itemId) || (r.drawingIds || []).some(x => itemDwgs.has(bare(x))));
  const rfis = (snaps.rfis || []).filter(viaDrawing);
  const subs = (snaps.submissions || []).filter(viaDrawing);
  const drawingNo = id => drawings.get(bare(id)) || null;
  const entries = [
    ...submissionEvents(subs, drawingNo, personName),
    ...rfiEvents(rfis),
    ...variationEvents(live(snaps.variations)),
    ...actionEvents(live(snaps.actions), personName),
    ...activityEvents(live(snaps.activity)),
    ...meetingEvents(live(snaps.meetings)),
  ].filter(e => e.at);
  // Oldest first; a date-only value sorts at the start of its day
  return entries.sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.id.localeCompare(b.id));
}

export function filterThread(entries, group) {
  return !group || group === 'all' ? entries : entries.filter(e => e.group === group);
}
