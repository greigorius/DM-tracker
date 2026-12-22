// Triage › Positions: the front page of Triage, for the chosen project.
//   1. To triage (TriageQueue.jsx): every loose note and action, and what the meeting notes suggest,
//      one line each: set item, who and due, tick to file it, or bin it.
//   2. Each live item's position and blocker, worked out by Claude from Notion and the meeting notes
//      (hub-core/positions.js). Lines can be corrected; a correction is kept and passed to the next run.
// Runs itself each weekday morning once a project has been run; Update runs it now.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X, RefreshCw, Copy, Printer, ChevronDown, ChevronRight, Pencil } from 'lucide-react';
import { Card, Badge, Button, useToast, cx } from '../../components/ui/index.js';
import { SearchBox } from '../../components/ui/table.jsx';
import { usePositions, useRunPositions, useEditPosition } from '../../hooks/hub.js';
import { TriageQueue } from './TriageQueue.jsx';
import { Sel, DateIn, ctl } from './controls.jsx';
import { BICS, fmtDay } from './shared.jsx';

const KIND = { note: ['Note', 'muted'], action: ['Action', 'info'], blocker: ['Blocker', 'danger'] };
const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');
const iconBtn = 'min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi cursor-pointer disabled:opacity-40';
const FILTERS = [['all', 'All'], ['blocked', 'Blocked'], ['changed', 'New since last run']];

// The list as text, like the one Claude wrote in chat: for an email or a meeting agenda
function asText(doc, items) {
  const lines = [`Item positions and blockers at ${fmtDay(doc.asOf)} — ${doc.project}`, ''];
  for (const i of items) {
    lines.push(`- ${i.name}: ${i.position || 'no update'}`);
    if (i.blocker) lines.push(`  Blocker: ${i.blocker}`);
  }
  const open = (doc.checks || []).concat(doc.unmatched || []).filter(c => !doc.decided?.[c.key]);
  if (open.length) lines.push('', 'Please check', ...open.map(c => `- ${c.text}`));
  return lines.join('\n');
}

function ItemRow({ i, decided, busy, onEdit }) {
  const [editing, setEditing] = useState(false);
  const [pos, setPos] = useState(i.position || '');
  const [blk, setBlk] = useState(i.blocker || '');
  const start = () => { setPos(i.position || ''); setBlk(i.blocker || ''); setEditing(true); };
  const save = () => onEdit({ itemId: i.itemId, position: pos, blocker: blk }, () => setEditing(false));
  const saved = (i.suggestions || []).filter(s => decided[s.key]?.decision === 'accept').length;
  return (
    <li id={`pos-${i.itemId}`} className="px-4 py-3 border-b border-line last:border-b-0 flex flex-col gap-1 scroll-mt-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <Link to={`/workspace/items?item=${i.itemId}`} className="text-[15px] font-semibold text-text no-underline hover:underline">{i.name}</Link>
        {i.status && <span className="font-mono text-[11px] text-muted">{i.status}</span>}
        {i.changed && <Badge tone="accent">new</Badge>}
        {saved > 0 && <span className="font-mono text-[11px] text-ok">{saved} saved</span>}
        {i.edited && <span className="font-mono text-[11px] text-muted" title={`Corrected ${new Date(i.edited).toLocaleString('en-GB')}`}>corrected</span>}
        {!editing && <button type="button" onClick={start} title="Correct the wording" aria-label={`Correct ${i.name}`} className="ml-auto min-h-9 min-w-9 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text-2 cursor-pointer"><Pencil size={15} /></button>}
      </div>
      {editing ? (
        <div className="flex flex-col gap-2 mt-1">
          <label className="flex flex-col gap-1 font-mono text-[11px] text-muted">Position
            <textarea value={pos} onChange={e => setPos(e.target.value)} rows={2} className={cx(ctl, 'py-2 resize-y leading-snug font-sans')} autoFocus /></label>
          <label className="flex flex-col gap-1 font-mono text-[11px] text-muted">Blocker (leave empty for none)
            <textarea value={blk} onChange={e => setBlk(e.target.value)} rows={1} className={cx(ctl, 'py-2 resize-y leading-snug font-sans')} /></label>
          <div className="flex gap-2">
            <Button onClick={save} disabled={busy}>Save</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : <>
        <p className="m-0 text-[14px] text-text-2">{i.position || <span className="text-muted">No update</span>}</p>
        {i.blocker && <p className="m-0 text-[14px] text-danger"><span className="font-semibold">Blocker:</span> {i.blocker}</p>}
      </>}
      {i.sources?.length > 0 && <p className="m-0 font-mono text-[11px] text-muted">{i.sources.join(' · ')}</p>}
    </li>
  );
}

export function Positions({ project }) {
  const toast = useToast();
  const { data: doc, isPending, error } = usePositions(project);
  const run = useRunPositions(project);
  const edit = useEditPosition(project);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [showMeetings, setShowMeetings] = useState(false);
  const decided = doc?.decided || {};

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (doc?.items || []).filter(i => (filter === 'all' || (filter === 'blocked' && i.blocker) || (filter === 'changed' && i.changed))
      && (!needle || [i.name, i.position, i.blocker].filter(Boolean).join(' ').toLowerCase().includes(needle)));
  }, [doc, filter, q]);

  if (!project) return <Card className="p-6 text-center text-[14px] text-muted">Pick a project in the toolbar to see its item positions and blockers.</Card>;
  if (isPending) return <Card className="p-6 text-[14px] text-muted">Loading…</Card>;
  if (error) return <Card className="p-6 text-[14px] text-danger">{error.message}</Card>;

  const onEdit = (vars, done) => edit.mutate(vars, { onSuccess: () => { done(); toast.show('Corrected'); }, onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }) });
  const onRun = () => run.mutate(undefined, { onError: e => toast.show(e.message, { tone: 'danger' }) });
  const running = !!doc?.running || run.isPending;
  const meetings = doc?.meetings || [];
  const read = meetings.filter(m => m.relevant !== false && !m.empty).length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-col gap-0.5 min-w-[16rem] flex-1">
          <h2 className="m-0 text-[17px] font-semibold text-text">Triage · item positions and blockers{doc?.asOf ? ` at ${fmtDay(doc.asOf)}` : ''}</h2>
          <p className="m-0 font-mono text-[12px] text-muted">
            {running ? 'Updating from Notion and the meeting notes… (a minute or two)'
              : doc?.generatedAt ? `Updated ${when(doc.generatedAt)} · ${read} meeting${read === 1 ? '' : 's'} read`
              : 'Not run yet for this project. Update reads its items and the last two weeks of meeting notes.'}
          </p>
          {doc?.error && !running && <p className="m-0 text-[13px] text-danger">Last update failed: {doc.error}</p>}
        </div>
        <Button onClick={onRun} disabled={running} className="inline-flex items-center gap-2"><RefreshCw size={15} className={cx(running && 'animate-spin')} aria-hidden="true" />{running ? 'Updating' : 'Update now'}</Button>
        {doc?.items?.length > 0 && <>
          <button type="button" className={iconBtn} title="Copy as text" aria-label="Copy the list as text" onClick={() => navigator.clipboard.writeText(asText(doc, items)).then(() => toast.show('Copied'))}><Copy size={16} /></button>
          <button type="button" className={iconBtn} title="Print or save as PDF" aria-label="Print or save as PDF" onClick={() => window.print()}><Printer size={16} /></button>
        </>}
      </Card>

      {doc && <TriageQueue doc={doc} project={project} />}

      {doc?.items?.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={q} onChange={setQ} />
            {FILTERS.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                className={cx('min-h-11 px-3 border font-mono text-[12px] cursor-pointer', filter === k ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-muted hover:text-text-2')}>{l}</button>
            ))}
            <span className="ml-auto font-mono text-[12px] text-muted">{items.length} of {doc.items.length} items</span>
          </div>
          <Card><ul className="m-0 p-0 list-none">{items.map(i => <ItemRow key={i.itemId} i={i} decided={decided} onEdit={onEdit} busy={edit.isPending} />)}</ul></Card>
        </>
      )}

      {meetings.length > 0 && (
        <Card className="p-4">
          <button type="button" onClick={() => setShowMeetings(v => !v)} aria-expanded={showMeetings} className="bg-transparent border-0 p-0 cursor-pointer inline-flex items-center gap-1 text-[14px] text-text-2">
            {showMeetings ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Meetings read ({meetings.length})
          </button>
          {showMeetings && (
            <ul className="m-0 mt-2 p-0 list-none flex flex-col gap-1">
              {meetings.map(m => (
                <li key={m.id} className={cx('text-[13px]', m.relevant === false || m.empty ? 'text-muted' : 'text-text-2')}>
                  <a href={m.url} target="_blank" rel="noreferrer" className="text-inherit">{m.title || 'Untitled meeting'}</a> · {fmtDay(m.date)}
                  {m.empty ? ' · nothing in it yet' : m.relevant === false ? ' · another project' : m.itemIds?.length ? ` · ${m.itemIds.length} item${m.itemIds.length > 1 ? 's' : ''}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
