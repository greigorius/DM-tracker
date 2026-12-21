// The item side panel (spec claude/item-tracker-spec.md §3.2): the item's
// current position, editable on the fly. Every field saves on change
// (optimistic, rolled back with a toast if Notion refuses). Status and Ball in
// Court are derived by the sync, so they are shown with their reason and
// changed by editing the record that drives them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, ArrowRight, ChevronRight } from 'lucide-react';
import { Badge, cx, useToast, SidePeek } from '../../components/ui/index.js';
import { useUpdateRecord, useActionToTask, useCreateAction, useCreateRfi, useCreateVariation, useTaskToAction } from '../../hooks/hub.js';
import { ItemPosition, St } from '../brief/ItemPosition.jsx';
import { statusModel, linked, bare } from '../brief/statusModel.js';
import { Sel, DateIn, Check, ctl } from '../brief/controls.jsx';
import { fmtDay } from '../brief/shared.jsx';
import { StageGrid } from '../programme/parts.jsx';
import { deriveItemBic } from '../../../hub-core/item-bic.js';
import { Responsible } from '../actions/Responsible.jsx';
import { bicSet } from '../actions/party.js';
import { useActiveMeeting } from '../meetings/useMeeting.js';
import { ProgrammeEditor } from './ProgrammeEditor.jsx';
import { MetricBadges, Blockers } from './ItemSummary.jsx';
import { itemSummary, groupByAssignee } from './summary.js';
import { trackForecasts, nextWithRev } from '../../hooks/programmeDates.js';
import { useDraftIds, draftKey } from './drafts.js';
import { ItemThread } from './ItemThread.jsx';
import { itemThread } from '../../../hub-core/item-thread.js';
import { triageGroups } from '../../../hub-core/triage.js';
import { ActionTriage } from '../triage/ActionTriage.jsx';

import { TODO_STATUSES, fmtAction } from '../../../hub-core/team.js';
const has = (ids, id) => (ids || []).some(x => bare(x) === bare(id));

// Bring a row or section into view and flash it, for links in from reports
const FLASH = ['outline', 'outline-2', 'outline-accent', 'outline-offset-4'];
export function flash(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add(...FLASH);
  setTimeout(() => el.classList.remove(...FLASH), 2400);
}
// The newest side peek's body holds the row (peeks can stack)
const rowIn = id => [...document.querySelectorAll('[data-peek-body]')].at(-1)?.querySelector(`[data-row="${CSS.escape(id)}"]`);

// ── Blocker: the item's own Blocker field and note (what agendas show) ──────
function BlockerEdit({ item, options, save }) {
  const on = new Set(item.blocker || []);
  const [note, setNote] = useState(item.blockerNote || '');
  const commit = () => { const t = note.trim(); if (t !== (item.blockerNote || '')) save(item.id, { blockerNote: t || null }, t ? 'Blocker note saved' : 'Blocker note cleared'); };
  const toggle = o => { const n = new Set(on); if (n.has(o)) n.delete(o); else n.add(o); save(item.id, { blocker: [...n] }, n.has(o) ? `Blocker: ${o}` : `${o} cleared`); };
  return (
    <div className="flex flex-col gap-2 p-3 bg-surface border border-line">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mr-1">Item blocker</span>
        {options.map(o => (
          <button key={o} type="button" aria-pressed={on.has(o)} onClick={() => toggle(o)}
            className={cx('min-h-9 px-3 border text-[12px] cursor-pointer', on.has(o) ? 'bg-surface-hi border-danger text-danger' : 'bg-transparent border-line-strong text-text-2 hover:text-text')}>{o}</button>
        ))}
        {!options.length && on.size > 0 && [...on].map(o => <Badge key={o} tone="danger">{o}</Badge>)}
      </span>
      <input type="text" aria-label="Blocker note" placeholder="Blocker note: who it sits with and what the problem is" value={note}
        onChange={e => setNote(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setNote(item.blockerNote || ''); e.currentTarget.blur(); } }}
        className={cx(ctl, 'w-full')} />
    </div>
  );
}

function Section({ title, count, children, right }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="m-0 flex items-center justify-between gap-3 section-label text-[11px] font-normal">
        <span>{title}{count != null && <span className="text-muted"> · {count}</span>}</span>{right}
      </h3>
      {children}
    </section>
  );
}

function useSave(db) {
  const update = useUpdateRecord(db);
  const toast = useToast();
  return (id, set, ok, extra) => update.mutate({ id, set, ...extra }, {
    onSuccess: () => ok && toast.show(ok),
    onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }),
  });
}

// Text that saves when you leave the field (or press Enter)
function InlineText({ value, onSave, label, className }) {
  const [v, setV] = useState(value || '');
  const commit = () => { const t = v.trim(); if (!t) { setV(value || ''); return; } if (t !== (value || '')) onSave(t); };
  return (
    <input type="text" aria-label={label} value={v} onChange={e => setV(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value || ''); e.currentTarget.blur(); } }}
      className={cx('min-h-9 px-2 bg-transparent border border-transparent hover:border-line-strong focus:border-accent focus:bg-ground text-text text-[14px] outline-none w-full', className)} />
  );
}

// ── Quick add (§3.2): one line, Enter saves, linked to the item ─────────────
const KINDS = [
  { id: 'Note', label: 'Note', ph: 'Note (info)…' },
  { id: 'Action', label: 'Action', ph: 'Action…' },
  { id: 'rfi', label: 'RFI', ph: 'RFI question…' },
  { id: 'vc', label: 'Variation', ph: 'Variation description…' },
];
function QuickAdd({ itemId }) {
  const [kind, setKind] = useState('Note');
  const [text, setText] = useState('');
  const action = useCreateAction(), rfi = useCreateRfi(), vc = useCreateVariation();
  const { id: meetingId } = useActiveMeeting();
  const m = meetingId ? { meetingId } : {};
  const toast = useToast();
  const fail = e => toast.show(`Not added: ${e.message}`, { tone: 'danger' });
  const add = () => {
    const t = text.trim();
    if (!t) return;
    if (kind === 'rfi') rfi.mutate({ itemId, question: t, bic: 'DM', ...m }, { onError: fail });
    else if (kind === 'vc') vc.mutate({ itemId, description: t, raisedBy: 'DM', ...m }, { onError: fail });
    else action.mutate({ itemId, type: kind, text: t, bic: 'DM', ...m }, { onError: fail });
    setText('');
  };
  const k = KINDS.find(x => x.id === kind);
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 bg-surface border border-line">
      <span role="radiogroup" aria-label="Add" className="flex">
        {KINDS.map(x => (
          <button key={x.id} type="button" role="radio" aria-checked={kind === x.id} onClick={() => setKind(x.id)}
            className={cx('min-h-11 px-3 border -ml-px first:ml-0 font-mono text-[12px] cursor-pointer', kind === x.id ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>
            + {x.label}
          </button>
        ))}
      </span>
      <input type="text" aria-label={k.ph} placeholder={k.ph} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') add(); }} className={cx(ctl, 'flex-1 min-w-[220px]')} />
      <button type="button" onClick={add} disabled={!text.trim()} className="min-h-11 px-4 border border-accent text-accent bg-transparent font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40 disabled:cursor-default">Add</button>
    </div>
  );
}

// One action can cover several items: add another (same project first)
function LinkItem({ a, d, save }) {
  const [open, setOpen] = useState(false);
  const first = d.items_.get(a.itemIds?.[0]);
  const [proj, setProj] = useState(first?.projectId || '');
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-7 px-2 border border-dashed border-line-strong bg-transparent text-muted hover:text-text-2 text-[12px] cursor-pointer">+ item</button>;
  const have = new Set(a.itemIds || []);
  const items = d.all.tasks.filter(i => i.projectId === proj && !i.archived && !have.has(i.id)).sort((x, y) => (x.title || '').localeCompare(y.title || '', undefined, { numeric: true }));
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {!first && <Sel label="Project" value={proj} onChange={setProj} blank="Project…" options={d.projectOptions} />}
      <Sel label="Add item" value="" onChange={v => { if (v) { save(a.id, { itemIds: [...(a.itemIds || []), v] }, 'Item linked'); setOpen(false); } }}
        blank={proj ? 'Add item…' : 'Pick a project'} options={items.map(i => ({ value: i.id, label: i.title }))} />
      <button type="button" onClick={() => setOpen(false)} className="min-h-9 px-2 bg-transparent border-0 text-muted cursor-pointer">Cancel</button>
    </span>
  );
}

// ── Actions & notes (§3.2 item 6) ───────────────────────────────────────────
// Triage extras (all optional): selected/onSelect show a tick box; flags (hub-core/triage.js)
// show stale / no date / no one; items + onOpenItem list every item the action covers; d lets you link another.
export function ActionRow({ a, itemId, lookups, today, team, suppliers, selected, onSelect, flags, items, onOpenItem, d }) {
  const save = useSave('actions');
  const toTask = useActionToTask();
  const toast = useToast();
  const isNote = a.type === 'Note';
  const overdue = !isNote && !a.done && a.due && a.due < today;
  const flip = () => save(a.id, isNote ? { type: 'Action', ...(!a.bic && { bic: 'DM' }) } : { type: 'Note' }, isNote ? 'Now an action' : 'Now a note');
  // mutateAsync, not mutate(…, callbacks): the row drops out of open-action
  // lists as soon as it's ticked, and mutate's per-call callbacks never fire
  // once the row has unmounted, so a failure reverted silently.
  const move = () => toTask.mutateAsync({ id: a.id, task: { itemId: a.itemIds?.[0] || itemId } })
    .then(r => toast.show(`Moved to Tasks${r?.row?.number != null ? ` (TD-${String(r.row.number).padStart(3, '0')})` : ''} · action closed`))
    .catch(e => toast.show(`Not moved to Tasks: ${e.message}`, { tone: 'danger' }));
  return (
    <li data-row={a.id} className={cx('flex flex-col gap-1 pl-3 border-l-2', a.blocks && !a.done && !isNote ? 'border-danger' : isNote ? 'border-line' : 'border-accent', a.done && 'opacity-60')}>
      <span className="flex items-center gap-2">
        {onSelect && <input type="checkbox" checked={!!selected} onChange={e => onSelect(e.target.checked)} aria-label={`Select ${a.title || 'action'}`} className="shrink-0 w-5 h-5 accent-accent cursor-pointer" />}
        <button type="button" onClick={flip} title={isNote ? 'Make this an action' : 'Make this a note'}
          className={cx('shrink-0 min-h-7 px-2 border font-mono text-[11px] cursor-pointer bg-transparent', isNote ? 'border-line-strong text-muted' : 'border-accent text-accent')}>
          {isNote ? 'Note' : 'Action'}
        </button>
        {fmtAction(a) && <span className="shrink-0 font-mono text-[12px] text-text-2 whitespace-nowrap">{fmtAction(a)}</span>}
        <InlineText key={`${a.id}:${a.title}`} value={a.title} label="Text" onSave={t => save(a.id, { title: t })} />
      </span>
      {(flags || items) && (
        <span className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-muted">
          {flags?.stale && <Badge tone="danger">Stale · {flags.overdue} WD overdue</Badge>}
          {flags?.noDue && <Badge tone="accent">No due date</Badge>}
          {flags?.noPerson && <Badge tone="accent">No one named</Badge>}
          {items?.map(it => (
            <button key={it.id} type="button" onClick={() => onOpenItem?.(it.id)} disabled={!onOpenItem} title={it.title}
              className="min-h-7 px-2 border border-line-strong bg-transparent text-text-2 hover:text-text hover:bg-surface-hi text-[12px] cursor-pointer disabled:cursor-default max-w-[260px] truncate">
              {it.title.split(' - ').slice(0, 2).join(' - ') || 'Item'}
            </button>
          ))}
          {d && <LinkItem a={a} d={d} save={save} />}
        </span>
      )}
      <span className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-muted">
        {!isNote && <>
          <Sel label="Sits with" value={a.bic} onChange={v => save(a.id, bicSet(a, v, team))} blank="Sits with…" options={lookups.actionBic || []} />
          <span className="w-[220px]"><Responsible row={a} team={team} suppliers={suppliers} save={set => save(a.id, set)} compact /></span>
          <DateIn label="Due" value={a.due} onChange={v => save(a.id, { due: v || null })} />
          {overdue && <Badge tone="danger">Overdue</Badge>}
          <Check label="Blocks item" checked={a.blocks} onChange={v => save(a.id, { blocks: v })} />
          <Check label="Done" checked={a.done && a.chaseStatus !== 'Not Required'} onChange={v => save(a.id, v ? { done: true } : { done: false, ...(a.chaseStatus === 'Not Required' && { chaseStatus: 'Open' }) })} />
          <Check label="Not required" checked={a.done && a.chaseStatus === 'Not Required'} onChange={v => save(a.id, v ? { chaseStatus: 'Not Required', done: true } : { chaseStatus: 'Open', done: false }, v ? 'Not required · closed' : 'Reopened')} />
        </>}
        {!a.done && !a.taskIds?.length && !(a.itemIds?.[0] || itemId) && <span className="text-accent" title="A To Do task has to sit on an item">Link an item to make it a task</span>}
        {!a.done && !a.taskIds?.length && (a.itemIds?.[0] || itemId) && (
          <button type="button" onClick={move} disabled={toTask.isPending} className="min-h-11 px-3 inline-flex items-center gap-1.5 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer">
            <ArrowRight size={13} aria-hidden="true" /> Task
          </button>
        )}
        {a.taskIds?.length > 0 && <Badge tone="ok">In Tasks</Badge>}
        <span>{[a.source, fmtDay(a.received || a.createdAt)].filter(Boolean).join(' · ')}</span>
        {isNote && <Check label="Archive" checked={a.done} onChange={v => save(a.id, { done: v })} />}
      </span>
    </li>
  );
}

// ── To-dos (§3.2 item 7) ────────────────────────────────────────────────────
export function TodoRow({ t, people, actions, lookups }) {
  const save = useSave('todo');
  const toAction = useTaskToAction();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [bic, setBic] = useState('DT');
  const [keep, setKeep] = useState(true);
  const waiting = actions.filter(a => !a.archived && !a.done && (a.forTaskIds || []).includes(t.id));
  const convert = () => toAction.mutateAsync({ id: t.id, bic, keep })
    .then(() => { setOpen(false); toast.show(keep ? 'Chase action raised; the task is Blocked until it closes' : 'Now an action; the To Do is in Notion Trash for 30 days'); })
    .catch(e => toast.show(`Not converted: ${e.message}`, { tone: 'danger' }));
  return (
    <li data-row={t.id} className={cx('flex flex-col gap-1 pl-3 border-l-2', t.done ? 'border-line opacity-60' : t.status === 'Blocked' ? 'border-danger' : 'border-ok')}>
      <InlineText key={`${t.id}:${t.title}`} value={t.title} label="To-do" onSave={v => save(t.id, { title: v })} />
      <span className="flex flex-wrap items-center gap-2 font-mono text-[12px] text-muted">
        {t.number != null && <span>TD-{String(t.number).padStart(3, '0')}</span>}
        <Sel label="Status" value={t.status} onChange={v => {
          const next = v || 'Not Started';
          const closeChase = next === 'Not Required' && waiting.length > 0 && window.confirm(`This task has ${waiting.length} open chase action${waiting.length === 1 ? '' : 's'}. Mark ${waiting.length === 1 ? 'it' : 'them'} Not Required too?`);
          save(t.id, { status: next }, null, { closeChase });
        }} blank="Status…" options={TODO_STATUSES} />
        <Sel label="Person" value={t.personIds?.[0] || ''} onChange={v => save(t.id, { personId: v || null })} blank="Unassigned" options={people} />
        <span>End</span><DateIn label="End date" value={t.end} onChange={v => save(t.id, { end: v || null })} />
        <span>Est h</span><input type="number" min="0" step="0.5" aria-label="Estimated hours" defaultValue={t.hours ?? ''} onBlur={e => { if (String(e.target.value) !== String(t.hours ?? '')) save(t.id, { hours: e.target.value }); }} className={cx(ctl, 'w-20')} />
        {waiting.map(a => <span key={a.id} title={a.title}><Badge tone="danger">waiting on {a.bic || 'action'}</Badge></span>)}
        {!t.done && !open && <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-3 inline-flex items-center gap-1.5 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer"><ArrowRight size={13} aria-hidden="true" /> Chase / action</button>}
      </span>
      {open && (
        <span className="flex flex-col gap-1.5 p-2 border border-accent text-[13px] text-text-2">
          <span className="flex flex-wrap items-center gap-2">Chase action sits with <Sel label="Ball in court" value={bic} onChange={v => setBic(v || 'DT')} options={lookups.actionBic || []} /></span>
          <label className="flex items-start gap-2 cursor-pointer"><input type="radio" checked={keep} onChange={() => setKeep(true)} className="mt-1" /><span><b>Keep the task</b>: stays Blocked with its {t.hours ? `${t.hours} h` : 'hours'} estimate until the chase closes.</span></label>
          <label className="flex items-start gap-2 cursor-pointer"><input type="radio" checked={!keep} onChange={() => setKeep(false)} className="mt-1" /><span><b>Replace the task</b>: not DT work; the To Do goes to Notion Trash.</span></label>
          <span className="flex gap-2">
            <button type="button" onClick={convert} disabled={toAction.isPending} className="min-h-11 px-3 border border-accent text-accent bg-transparent font-mono text-[12px] cursor-pointer">{keep ? 'Raise chase action' : 'Replace with action'}</button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-3 border border-line-strong text-text-2 bg-transparent font-mono text-[12px] cursor-pointer">Cancel</button>
          </span>
        </span>
      )}
    </li>
  );
}

// One assignee's rows inside a list section
function AssigneeGroup({ label, count, children }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-2 font-mono text-[12px] text-text-2 border-b border-line pb-1">
        <span className="font-medium text-text">{label}</span><span className="text-muted">{count}</span>
      </span>
      {children}
    </div>
  );
}

// ── Summary card: one line or two on the main page; opens its side peek ─────
function PeekCard({ title, count, lines, alert, onOpen }) {
  return (
    <button type="button" onClick={onOpen}
      className={cx('group flex-[1_1_200px] flex flex-col gap-1.5 p-4 text-left bg-surface hover:bg-surface-hi border-0 border-l-2 cursor-pointer min-w-0', alert ? 'border-danger' : 'border-transparent')}>
      <span className="flex items-center justify-between gap-2 w-full">
        <span className="section-label text-[11px]">{title}{count != null && <span className="text-muted"> · {count}</span>}</span>
        <ChevronRight size={14} className="text-muted group-hover:text-text-2" aria-hidden="true" />
      </span>
      {lines.filter(Boolean).map((l, i) => (
        <span key={i} className={cx('text-[13px] break-words', i === 0 ? 'text-text-2' : 'font-mono text-[12px] text-muted', l.tone === 'danger' && 'text-danger')}>{l.text ?? l}</span>
      ))}
    </button>
  );
}

const PEEKS = [
  { id: 'thread', title: 'Log and activity' },
  { id: 'actions', title: 'Actions & notes' },
  { id: 'todos', title: 'To-dos' },
  { id: 'rfis', title: 'RFIs & variations' },
  { id: 'drawings', title: 'Drawings' },
];

// ── Panel ───────────────────────────────────────────────────────────────────
// focus: open a side peek ('actions', 'todos', 'rfis', 'drawings', 'thread') or scroll to a
// section ('blockers', 'programme') on arrival; focusRow: the record to bring into view in it.
export function ItemPanel({ item, d, prog, todos, lookups, bicCtx, isCoord, onClose, dates, focus, focusRow }) {
  const today = d.today;
  const save = useSave('tasks');
  const [showDoneActions, setShowDoneActions] = useState(() => !!(focus === 'actions' && focusRow && d.all.actions.find(a => a.id === focusRow)?.done));
  const blockersRef = useRef(null), programmeRef = useRef(null);

  const actions = useMemo(() => d.all.actions.filter(a => !a.archived && has(a.itemIds, item.id))
    .sort((a, b) => (a.done - b.done) || String(b.received || b.createdAt).localeCompare(String(a.received || a.createdAt))), [d.all.actions, item.id]);
  const itemTodos = useMemo(() => todos.filter(t => !t.archived && has(t.itemIds, item.id)).sort((a, b) => (a.done - b.done) || String(a.end || '9').localeCompare(String(b.end || '9'))), [todos, item.id]);
  const suppliers = useMemo(() => (d.all.suppliers || []).filter(x => !x.archived).map(x => ({ value: x.id, label: x.title || 'Untitled' })).sort((a, b) => a.label.localeCompare(b.label)), [d.all.suppliers]);
  const people = useMemo(() => [...d.all.team].filter(p => !p.archived).sort((a, b) => (a.title || '').localeCompare(b.title || '')).map(p => ({ value: p.id, label: p.title })), [d.all.team]);

  const rule = statusModel(d).items.get(bare(item.id));
  const bic = deriveItemBic(item, bicCtx);
  const openActions = actions.filter(a => !a.done);
  const notes = openActions.filter(a => a.type === 'Note');
  // Open actions by who they sit with, stale first (one action can cover several items)
  const triage = useMemo(() => triageGroups({
    actions: d.all.actions, today, itemIds: new Set([item.id]),
    companyName: id => (d.all.suppliers || []).find(x => x.id === id)?.title || '',
    personName: d.personName, itemTitle: id => d.items_.get(id)?.title || '',
  }), [d.all.actions, d.all.suppliers, d.personName, d.items_, today, item.id]);
  const doneActions = actions.length - openActions.length;

  // Programme Dates forecast with any unapplied draft (badges follow the draft live)
  // Every track: stages are labelled with the track so blockers say which lane
  const drafts = useDraftIds();
  const lanes = useMemo(() => trackForecasts(dates?.ctx, item, today, t => drafts[draftKey(item.id, t)]).filter(l => l.forecast), [dates?.ctx, item, today, drafts]);
  const multi = lanes.length > 1;
  const forecast = useMemo(() => (lanes.length ? lanes.flatMap(l => l.forecast.map(s => (multi && l.track ? { ...s, stage: `${l.track} · ${s.stage}`, lane: l.track, base: s.stage } : { ...s, base: s.stage }))) : null), [lanes, multi]);
  const summary = useMemo(() => itemSummary({ item, d, todos, forecast, today }), [item, d, todos, forecast, today]);
  const next = forecast ? nextWithRev(lanes, today) : prog?.next || null;
  const dtName = d.personName(item.dtIds?.[0]);

  // To-dos sub-divided by assignee
  const todoGroups = groupByAssignee(itemTodos, t => d.personName(t.personIds?.[0]) || 'Unassigned');

  // Side peeks: one open at a time, closed when you pick another item
  const [peekState, setPeekState] = useState(() => (PEEKS.some(p => p.id === focus) ? { item: item.id, id: focus } : null));
  useEffect(() => {
    const t = setTimeout(() => {
      if (focus === 'blockers') flash(blockersRef.current);
      else if (focus === 'programme') flash(programmeRef.current);
      else if (focusRow) flash(rowIn(focusRow));
    }, 150);
    return () => clearTimeout(t);
  }, [focus, focusRow, item.id]);
  const peek = peekState?.item === item.id ? peekState.id : null;
  const openPeek = id => setPeekState({ item: item.id, id });
  const closePeek = useCallback(() => setPeekState(null), []);

  // What each summary card says
  const thread = useMemo(() => itemThread(item.id, d.all, d.personName), [item.id, d.all, d.personName]);
  const pos = useMemo(() => linked(d, statusModel(d), item.id), [d, item.id]);
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const realOpen = openActions.filter(a => a.type !== 'Note');
  const overdueActions = realOpen.filter(a => a.due && a.due < today).length;
  const blockingActions = realOpen.filter(a => a.blocks).length;
  const nextAction = [...realOpen].filter(a => a.due).sort((a, b) => a.due.localeCompare(b.due))[0];
  const openTodos = itemTodos.filter(t => !t.done);
  const blockedTodos = openTodos.filter(t => t.status === 'Blocked').length;
  const nextTodo = openTodos.filter(t => t.end).sort((a, b) => a.end.localeCompare(b.end))[0];
  const stopRfis = pos.openRfis.filter(r => r.stopsWork).length;
  const heldVcs = pos.openVcs.filter(pos.vcHold).length;
  const nextRfi = pos.openRfis.filter(r => r.due).sort((a, b) => a.due.localeCompare(b.due))[0];
  const liveDws = pos.dws.filter(x => !x.withdrawn);
  const dwgCounts = {};
  for (const x of liveDws) dwgCounts[x.status || 'No status'] = (dwgCounts[x.status || 'No status'] || 0) + 1;
  const last = thread.at(-1);

  const cards = {
    thread: { count: thread.length, lines: last ? [last.text, `${fmtDay(last.at)}${last.meta ? ` · ${last.meta}` : ''}`] : ['Nothing logged yet'] },
    actions: {
      count: openActions.length, alert: overdueActions > 0 || blockingActions > 0,
      lines: [
        realOpen.length ? [plural(realOpen.length, 'open action'), overdueActions && `${overdueActions} overdue`, blockingActions && `${blockingActions} blocking`].filter(Boolean).join(' · ') : 'No open actions',
        nextAction && `Next due ${fmtDay(nextAction.due)}: ${nextAction.title}`,
        openActions.length - realOpen.length > 0 && plural(openActions.length - realOpen.length, 'note'),
      ],
    },
    todos: {
      count: openTodos.length, alert: blockedTodos > 0,
      lines: [
        openTodos.length ? [plural(openTodos.length, 'open to-do'), blockedTodos && `${blockedTodos} blocked`].filter(Boolean).join(' · ') : 'No open to-dos',
        nextTodo && `Next end ${fmtDay(nextTodo.end)}: ${nextTodo.title}`,
      ],
    },
    rfis: {
      count: pos.openRfis.length + pos.openVcs.length, alert: stopRfis > 0 || heldVcs > 0,
      lines: [
        [pos.openRfis.length ? `${plural(pos.openRfis.length, 'open RFI')}${stopRfis ? ` · ${stopRfis} stop work` : ''}` : 'No open RFIs',
          pos.openVcs.length ? `${plural(pos.openVcs.length, 'open variation')}${heldVcs ? ` · ${heldVcs} holding` : ''}` : 'no open variations'].join(' · '),
        nextRfi && `Response due ${fmtDay(nextRfi.due)}: ${nextRfi.title || nextRfi.question || ''}`,
      ],
    },
    drawings: {
      count: liveDws.length,
      lines: [liveDws.length ? Object.entries(dwgCounts).map(([k, n]) => `${n} ${k}`).join(' · ') : 'No drawings yet'],
    },
  };

  return (
    <section aria-label="Selected item" className="flex-1 min-w-0 w-full flex flex-col gap-6 scroll-mt-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className="font-mono text-[12px] text-muted">{d.projects.get(item.projectId) || 'No project'}{isCoord ? ' · Design Coordination' : ''}</span>
          <h2 className="m-0 text-[24px] font-semibold leading-tight">{item.title || 'Untitled'}</h2>
        </div>
        <span className="flex gap-2">
          {prog && <Link to={`/programme/${item.projectId}?tab=review&item=${item.id}`} className="min-h-11 px-3 inline-flex items-center border border-line-strong text-text-2 no-underline font-mono text-[12px] uppercase tracking-[0.08em] hover:bg-surface-hi">Programme</Link>}
          <a href={item.url} target="_blank" rel="noreferrer" className="min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong text-text-2 no-underline font-mono text-[12px] uppercase tracking-[0.08em] hover:bg-surface-hi">
            Notion <ExternalLink size={13} aria-hidden="true" />
          </a>
          {onClose && <button type="button" onClick={onClose} className="min-h-11 px-3 border border-line-strong bg-transparent text-text-2 cursor-pointer lg:hidden">Back</button>}
        </span>
      </div>

      <MetricBadges item={item} summary={summary} forecast={forecast} next={next} dtName={dtName} isCoord={isCoord} />

      <div className="grid gap-px bg-line border border-line" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <div className="flex flex-col gap-1.5 p-4 bg-surface">
          <span className="section-label text-[11px]">Status</span>
          <St v={item.status} />
          <span className="text-[12px] text-muted">{rule ? (rule.locked ? 'Locked' : rule.proposed !== rule.current ? `Rule says ${rule.proposed} · next sync` : rule.reason) : 'Set by the sync'}</span>
        </div>
        <div className="flex flex-col gap-1.5 p-4 bg-surface">
          <span className="section-label text-[11px]">Ball in court</span>
          <span className="font-mono text-[16px]">{(bic.skip ? item.bic : bic.bic) || '—'}</span>
          <span className="text-[12px] text-muted">{bic.skip ? `${bic.skip} (manual)` : bic.reason}{!bic.skip && (bic.bic || null) !== (item.bic || null) ? ' · next sync' : ''}</span>
        </div>
        <div className="flex flex-col gap-1.5 p-4 bg-surface">
          <span className="section-label text-[11px]">DT</span>
          <Sel label="Assigned DT" value={item.dtIds?.[0] || ''} onChange={v => save(item.id, { dtId: v || null }, 'DT updated')} blank="Unassigned" options={d.dts.map(x => ({ value: x.id, label: x.name }))} />
          {(() => { const others = d.drawingDts(item.id).filter(id => !item.dtIds?.includes(id)); return others.length ? <span className="text-[12px] text-muted">Also drawing: {others.map(d.personName).filter(Boolean).join(', ')}</span> : null; })()}
        </div>
      </div>

      <ItemPosition itemId={item.id} d={d} lookups={lookups} parts={['status']} />

      <div ref={blockersRef} className="scroll-mt-4">
        <Section title="Blockers" count={summary.blockers.length}>
          <BlockerEdit key={`${item.id}:${item.blockerNote || ''}`} item={item} options={lookups.taskBlockers || []} save={save} />
          <Blockers blockers={summary.blockers} />
        </Section>
      </div>

      <QuickAdd itemId={item.id} />

      <div className="flex flex-wrap gap-px bg-line border border-line">
        {PEEKS.map(p => <PeekCard key={p.id} title={p.title} {...cards[p.id]} onOpen={() => openPeek(p.id)} />)}
      </div>

      {!isCoord && (
        <div ref={programmeRef}><Section title="Programme">
          <ProgrammeEditor item={item} ctx={dates?.ctx} today={today}
            fallback={<span className="text-[13px] text-muted">{prog ? 'No Programme Dates rows for this item yet.' : 'Not on the programme (project not live, or item closed).'}</span>} />
        </Section></div>
      )}

      {peek && (
        <SidePeek title={PEEKS.find(p => p.id === peek).title} count={cards[peek].count} subtitle={item.title || 'Untitled'} onClose={closePeek}>
          {peek === 'thread' && <ItemThread item={item} d={d} showTitle={false} />}

          {peek === 'actions' && (
            <>
              <ActionTriage groups={triage} d={d} lookups={lookups} today={today} itemId={item.id} emailProject={d.projects.get(item.projectId)} />
              {(notes.length > 0 || doneActions > 0) && (
                <section className="flex flex-col gap-2">
                  <span className="flex items-center gap-3 font-mono text-[12px] text-text-2 border-b border-line pb-1">
                    <span className="font-medium text-text">Notes{showDoneActions ? ' and closed actions' : ''}</span>
                    {doneActions > 0 && (
                      <button type="button" onClick={() => setShowDoneActions(s => !s)} className="ml-auto bg-transparent border-0 p-0 font-mono text-[12px] text-muted cursor-pointer hover:text-text-2">
                        {showDoneActions ? 'Hide' : 'Show'} {doneActions} closed
                      </button>
                    )}
                  </span>
                  <ul className="m-0 p-0 list-none flex flex-col gap-3">
                    {[...notes, ...(showDoneActions ? actions.filter(a => a.done && a.type !== 'Note') : [])].map(a => <ActionRow key={a.id} a={a} itemId={item.id} lookups={lookups} today={today} team={d.all.team} suppliers={suppliers} />)}
                  </ul>
                </section>
              )}
            </>
          )}

          {peek === 'todos' && (
            itemTodos.length ? todoGroups.map(g => (
              <AssigneeGroup key={g.key} label={g.label} count={g.rows.filter(t => !t.done).length}>
                <ul className="m-0 p-0 list-none flex flex-col gap-3">{g.rows.map(t => <TodoRow key={t.id} t={t} people={people} actions={d.all.actions} lookups={lookups} />)}</ul>
              </AssigneeGroup>
            )) : <span className="text-[13px] text-muted">None · use → Task on an action to add one</span>
          )}

          {peek === 'rfis' && <ItemPosition itemId={item.id} d={d} lookups={lookups} parts={['rfis', 'vcs']} />}
          {peek === 'drawings' && <ItemPosition itemId={item.id} d={d} lookups={lookups} parts={['drawings']} />}

          {(peek === 'actions' || peek === 'thread') && <QuickAdd itemId={item.id} />}
        </SidePeek>
      )}
    </section>
  );
}
