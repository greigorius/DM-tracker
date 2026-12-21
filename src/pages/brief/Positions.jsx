// Triage › Positions: the front page of Triage. Each live item's position and blocker for the chosen
// project, worked out by Claude from Notion and the meeting notes since the last run
// (hub-core/positions.js). What the meetings said that Notion doesn't hold yet comes as suggestions:
// tick to save it to Notion, × to drop it. "Please check" lists what Claude had to guess or found
// disagreeing. Every line can be corrected (meeting transcripts mishear): a corrected position or
// blocker is kept and passed to the next run as right; a suggestion's text is saved as edited. A "Please
// check" point can open its item's editor or move onto an item as a note; an action to file can go on another item. Runs itself each weekday morning once a project has been run; Update runs it now.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X, RefreshCw, Copy, Printer, ChevronDown, ChevronRight, Pencil } from 'lucide-react';
import { Card, Badge, Button, useToast, cx } from '../../components/ui/index.js';
import { SearchBox } from '../../components/ui/table.jsx';
import { usePositions, useRunPositions, useDecidePosition, useEditPosition } from '../../hooks/hub.js';
import { Sel, DateIn, ctl } from './controls.jsx';
import { BICS, fmtDay } from './shared.jsx';

const KIND = { note: ['Note', 'muted'], action: ['Action', 'info'], blocker: ['Blocker', 'danger'] };
const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');
const iconBtn = 'min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi cursor-pointer disabled:opacity-40';
const FILTERS = [['all', 'All'], ['blocked', 'Blocked'], ['changed', 'New since last run'], ['todo', 'To tick']];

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

function Suggestion({ s, onDecide, busy, itemId, itemOpts }) {
  const [withWho, setWith] = useState(s.with || 'DM');
  const [due, setDue] = useState(s.due || '');
  const [text, setText] = useState(s.text);
  const [label, tone] = KIND[s.kind] || KIND.note;
  const edit = { ...(text.trim() !== s.text && { text: text.trim() }), ...(s.kind !== 'note' && { with: withWho, due: due || null }) };
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5">
      <Badge tone={tone} className="py-1">{label}</Badge>
      <textarea aria-label={`${label} text`} value={text} onChange={e => setText(e.target.value)} rows={Math.min(4, Math.ceil(text.length / 70) || 1)}
        className={cx(ctl, 'py-2 min-w-0 flex-1 basis-[14rem] resize-y leading-snug', text.trim() !== s.text && 'border-accent')} />
      {s.kind !== 'note' && <Sel label="With" value={withWho} onChange={setWith} options={BICS} blank="With…" className="max-w-[150px]" />}
      {s.kind !== 'note' && <DateIn label="Due" value={due} onChange={setDue} />}
      <Sel label="Move to another item" blank="Move to…" value="" options={itemOpts.filter(o => o.value !== itemId)} className="max-w-[130px]"
        onChange={v => v && onDecide(s.key, 'move', { itemId: v, ...edit, ...(text.trim() !== s.text && { text: text.trim() }) })} />
      <button type="button" className={iconBtn} disabled={busy || !text.trim()} title="Save to Notion" aria-label={`Save ${label.toLowerCase()} to Notion`}
        onClick={() => onDecide(s.key, 'accept', Object.keys(edit).length ? edit : undefined)}><Check size={16} /></button>
      <button type="button" className={iconBtn} disabled={busy} title="Not needed" aria-label="Not needed" onClick={() => onDecide(s.key, 'dismiss')}><X size={16} /></button>
    </li>
  );
}

function ItemRow({ i, decided, onDecide, busy, onEdit, editNow, onEditOpened, itemOpts }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (editNow) { start(); onEditOpened(); } }, [editNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pos, setPos] = useState(i.position || '');
  const [blk, setBlk] = useState(i.blocker || '');
  const start = () => { setPos(i.position || ''); setBlk(i.blocker || ''); setEditing(true); };
  const save = () => onEdit({ itemId: i.itemId, position: pos, blocker: blk }, () => setEditing(false));
  const open = (i.suggestions || []).filter(s => !decided[s.key]);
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
      {open.length > 0 && <ul className="m-0 mt-1 p-0 pl-3 list-none border-l-2 border-accent/50">{open.map(s => <Suggestion key={s.key} s={s} onDecide={onDecide} busy={busy} itemId={i.itemId} itemOpts={itemOpts} />)}</ul>}
    </li>
  );
}

export function Positions({ project }) {
  const toast = useToast();
  const { data: doc, isPending, error } = usePositions(project);
  const run = useRunPositions(project);
  const decide = useDecidePosition(project);
  const edit = useEditPosition(project);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [showMeetings, setShowMeetings] = useState(false);
  const [editId, setEditId] = useState(null);
  const [fileTo, setFileTo] = useState({});
  const decided = doc?.decided || {};

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (doc?.items || []).filter(i => (filter === 'all' || (filter === 'blocked' && i.blocker) || (filter === 'changed' && i.changed) || (filter === 'todo' && (i.suggestions || []).some(s => !decided[s.key])))
      && (!needle || [i.name, i.position, i.blocker].filter(Boolean).join(' ').toLowerCase().includes(needle)));
  }, [doc, filter, q, decided]);

  if (!project) return <Card className="p-6 text-center text-[14px] text-muted">Pick a project in the toolbar to see its item positions and blockers.</Card>;
  if (isPending) return <Card className="p-6 text-[14px] text-muted">Loading…</Card>;
  if (error) return <Card className="p-6 text-[14px] text-danger">{error.message}</Card>;

  const onDecide = (key, decision, edit, then) => decide.mutate({ key, decision, edit }, {
    onSuccess: () => { if (decision === 'accept') toast.show('Saved to Notion'); if (decision === 'move') toast.show('Moved: edit and tick it on the item'); if (decision === 'move' && edit?.itemId) setTimeout(() => document.getElementById(`pos-${edit.itemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); then?.(); },
    onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }),
  });
  const onEdit = (vars, done) => edit.mutate(vars, { onSuccess: () => { done(); toast.show('Corrected'); }, onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }) });
  const onRun = () => run.mutate(undefined, { onError: e => toast.show(e.message, { tone: 'danger' }) });
  const running = !!doc?.running || run.isPending;
  const checks = [...(doc?.checks || []), ...(doc?.unmatched || []).map(u => ({ ...u, unmatched: true }))].filter(c => !decided[c.key]);
  const filing = (doc?.filing || []).filter(f => !decided[f.key]);
  const itemOpts = (doc?.items || []).map(i => ({ value: i.itemId, label: i.name }));
  // open an item's editor (or just show it) from the sections above
  const openItem = (id, edit = true) => {
    setFilter('all'); setQ('');
    if (edit) setEditId(id);
    setTimeout(() => document.getElementById(`pos-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const meetings = doc?.meetings || [];
  const read = meetings.filter(m => m.relevant !== false && !m.empty).length;
  const toTick = (doc?.items || []).reduce((n, i) => n + (i.suggestions || []).filter(s => !decided[s.key]).length, 0) + filing.length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-col gap-0.5 min-w-[16rem] flex-1">
          <h2 className="m-0 text-[17px] font-semibold text-text">Item positions and blockers{doc?.asOf ? ` at ${fmtDay(doc.asOf)}` : ''}</h2>
          <p className="m-0 font-mono text-[12px] text-muted">
            {running ? 'Updating from Notion and the meeting notes… (a minute or two)'
              : doc?.generatedAt ? `Updated ${when(doc.generatedAt)} · ${read} meeting${read === 1 ? '' : 's'} read${toTick ? ` · ${toTick} to tick` : ''}`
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

      {checks.length > 0 && (
        <Card className="p-4">
          <h3 className="m-0 mb-2 text-[15px] font-semibold text-text">Please check</h3>
          <ul className="m-0 p-0 list-none flex flex-col gap-1">
            {checks.map(c => {
              const on = c.itemId && doc.items.find(i => i.itemId === c.itemId);
              return (
                <li key={c.key} className="flex flex-wrap items-center gap-2 py-1">
                  <span className="text-[14px] text-text-2 flex-1 basis-[16rem]">{c.unmatched && <Badge className="mr-2">not matched</Badge>}{c.text}</span>
                  {on && <button type="button" className={iconBtn} title={`Correct ${on.name}`} aria-label={`Correct ${on.name}`} onClick={() => openItem(on.itemId)}><Pencil size={15} /></button>}
                  <Sel label="Move to an item as a note" blank="Move to item…" value="" options={itemOpts} className="max-w-[200px]"
                    onChange={v => v && onDecide(c.key, 'move', { itemId: v }, () => openItem(v, false))} />
                  <button type="button" className={iconBtn} title="Done" aria-label="Done with this point" onClick={() => onDecide(c.key, 'dismiss')}><Check size={16} /></button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {filing.length > 0 && (
        <Card className="p-4">
          <h3 className="m-0 mb-2 text-[15px] font-semibold text-text">Actions to file on an item</h3>
          <ul className="m-0 p-0 list-none flex flex-col gap-1">
            {filing.map(f => (
              <li key={f.key} className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] text-text flex-1 basis-[14rem]">{f.action}</span>
                <Sel label="File on item" blank="Pick an item" value={fileTo[f.key] ?? f.itemId} options={itemOpts} className="max-w-[240px]"
                  onChange={v => setFileTo(m => ({ ...m, [f.key]: v }))} />
                <button type="button" className={iconBtn} title="File it" aria-label="File it on that item" disabled={!(fileTo[f.key] ?? f.itemId)}
                  onClick={() => onDecide(f.key, 'accept', (fileTo[f.key] ?? f.itemId) !== f.itemId ? { itemId: fileTo[f.key] } : undefined)}><Check size={16} /></button>
                <button type="button" className={iconBtn} title="Leave it" aria-label="Leave it unfiled" onClick={() => onDecide(f.key, 'dismiss')}><X size={16} /></button>
              </li>
            ))}
          </ul>
        </Card>
      )}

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
          <Card><ul className="m-0 p-0 list-none">{items.map(i => <ItemRow key={i.itemId} i={i} decided={decided} onDecide={onDecide} onEdit={onEdit} busy={decide.isPending || edit.isPending} editNow={editId === i.itemId} onEditOpened={() => setEditId(null)} itemOpts={itemOpts} />)}</ul></Card>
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
