// One-line rows, the Inbox › Triage format, used in the item drill-down's side peeks and in Trackers.
// Every row is one line in a table with a header; each field saves when you change it (quick edit).
// RFI and variation descriptions are written in Notion (their full text is in the tooltip).
//   ActionLine   Type · Ref · Description · (Item) · Who · Due · Blocks · Done · ⋯
//   TodoLine     Ref · To-do · (Item) · Person · Status · End · Est h · ⋯
//   RfiLine      Ref · Question · (Item) · With · Status · Due · Stops work · Responded
//   VcLine       Ref · Description · (Item) · With · Status · Pauses · Decided
//   DrawingLine  Number · Stage · DT · Status · Last submission · ⋯
// "Who" is one dropdown: a person from the Team database (sets Ball in Court from their role, and
// Person), a supplier (Ball in Court Supplier, and Company; + Add new supplier), or a party.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MoreHorizontal, OctagonAlert } from 'lucide-react';
import { Badge, cx, useToast } from '../../components/ui/index.js';
import { useUpdateRecord, useActionToTask, useTaskToAction, useCreateSupplier, useSnapshots } from '../../hooks/hub.js';
import { DateIn, ctl } from '../brief/controls.jsx';
import { fmtDay } from '../brief/shared.jsx';
import { TODO_STATUSES, fmtAction, isFileableItem } from '../../../hub-core/team.js';

export const ROLE_BIC = { DT: 'DT', Outsourced: 'DT', DM: 'DM', DC: 'Document Control', Client: 'Client', Supplier: 'Supplier' };
const PERSON_BICS = new Set(['DT', 'DM', 'Document Control']);
export const PARTIES = ['Project Team', 'Production', 'Site', 'Contractor', 'Consultant', 'Architect', 'Client'];
const NEW = '__new';
const sel = cx(ctl, 'cursor-pointer min-w-0 w-full');
const cell = 'min-w-0';
const ref = 'font-mono text-[12px] text-text-2 whitespace-nowrap truncate';

export function useSave(db) {
  const update = useUpdateRecord(db);
  const toast = useToast();
  return (id, set, ok) => update.mutate({ id, set }, {
    onSuccess: () => ok && toast.show(ok),
    onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }),
  });
}

// ── Table frame ─────────────────────────────────────────────────────────────
// cols: CSS grid template shared by the header and every row
export function LineTable({ cols, head, children, minWidth = 880, empty }) {
  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth }}>
        <div className="grid items-center gap-2 pb-1 border-b border-line font-mono text-[11px] text-muted" style={{ gridTemplateColumns: cols }}>
          {head.map((h, i) => <span key={i} className="truncate">{h}</span>)}
        </div>
        {empty ? <p className="m-0 py-3 text-[13px] text-muted">{empty}</p>
          : <ul className="m-0 p-0 list-none">{children}</ul>}
      </div>
    </div>
  );
}
const Row = ({ cols, className, children }) => (
  <li className={cx('grid items-center gap-2 py-1.5 border-b border-line last:border-b-0', className)} style={{ gridTemplateColumns: cols }}>{children}</li>
);

// Text that saves when you leave it (Enter saves, Esc puts it back)
export function LineText({ value, onSave, label, className }) {
  const [v, setV] = useState(null);
  const shown = v ?? (value || '');
  const commit = () => { const t = shown.trim(); setV(null); if (t && t !== (value || '')) onSave(t); };
  return (
    <input type="text" aria-label={label} value={shown} title={value || ''} onChange={e => setV(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(null); e.currentTarget.blur(); } }}
      className={cx(ctl, 'min-w-0 w-full', className)} />
  );
}

const ItemCell = ({ item, projectName }) => (item
  ? <Link to={`/?project=${item.projectId}&item=${item.id}`} className={cx(cell, 'text-[13px] text-text no-underline hover:text-accent truncate')} title={projectName ? `${projectName} · ${item.title}` : item.title}>{item.title}</Link>
  : <Link to="/inbox" className="text-[13px] text-accent no-underline">No item: triage</Link>);

// A small "more" menu at the end of a row. Fixed to the screen, so a scrolling table can't clip it;
// it closes when the page scrolls or you click elsewhere.
function More({ label, children }) {
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!pos) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setPos(null); };
    const gone = () => setPos(null);
    document.addEventListener('pointerdown', close); window.addEventListener('scroll', gone, true); window.addEventListener('resize', gone);
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('scroll', gone, true); window.removeEventListener('resize', gone); };
  }, [pos]);
  const toggle = e => {
    if (pos) { setPos(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const below = window.innerHeight - r.bottom > 240;
    setPos({ right: Math.max(8, window.innerWidth - r.right), ...(below ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }) });
  };
  return (
    <span ref={ref} className="justify-self-end">
      <button type="button" aria-label={label} title={label} aria-expanded={!!pos} onClick={toggle} onKeyDown={e => e.key === 'Escape' && setPos(null)}
        className="min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi cursor-pointer"><MoreHorizontal size={16} /></button>
      {pos && <div role="menu" style={{ position: 'fixed', ...pos }}
        onChange={e => { if (e.target.tagName === 'SELECT' && e.target.dataset.close != null) setPos(null); }}
        onClick={e => { const b = e.target.closest('button, a'); if (b && b.dataset.keep == null) setPos(null); }}
        className="z-50 w-[290px] p-2 bg-surface border border-line-strong shadow-lg flex flex-col gap-1.5 text-[13px]">{children}</div>}
    </span>
  );
}
// "Change item" in a row's menu: pick another open item (live projects, this one first) to move it to
function ChangeItem({ current, onMove }) {
  const [open, setOpen] = useState(false);
  const { data: s } = useSnapshots(['tasks', 'projects']);
  const cur = s.tasks.find(t => t.id === current);
  const groups = s.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || ''))
    .map(p => ({ id: p.id, name: p.title, items: s.tasks.filter(t => t.projectId === p.id && isFileableItem(t)).sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true })) }))
    .filter(g => g.items.length).sort((a, b) => (b.id === cur?.projectId) - (a.id === cur?.projectId) || a.name.localeCompare(b.name));
  if (!open) return <MenuBtn data-keep onClick={() => setOpen(true)}>Change item…</MenuBtn>;
  return (
    <select autoFocus data-close aria-label="Move to item" value="" onChange={e => e.target.value && onMove(e.target.value, s.tasks.find(t => t.id === e.target.value)?.title)} className={cx(ctl, 'cursor-pointer w-full')}>
      <option value="">{cur ? `Now on ${cur.title}: move to…` : 'Move to item…'}</option>
      {groups.map(g => <optgroup key={g.id} label={g.name}>{g.items.filter(t => t.id !== current).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
    </select>
  );
}
const MenuBtn = ({ children, ...p }) => <button type="button" className="min-h-11 px-3 text-left border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer inline-flex items-center gap-1.5" {...p}>{children}</button>;

// ── Who ─────────────────────────────────────────────────────────────────────
export function whoOf(row, team, suppliers) {
  const p = row.personIds?.[0], c = row.companyIds?.[0];
  if (p && team.some(x => x.id === p)) return `p:${p}`;
  if (c && suppliers.some(x => x.id === c)) return `s:${c}`;
  return row.bic ? `b:${row.bic}` : '';
}
// The `set` for an action given a Who value
export function whoSet(v, team) {
  if (v.startsWith('p:')) { const p = team.find(x => x.id === v.slice(2)); const bic = ROLE_BIC[p?.role] || 'DM'; return { bic, dtId: PERSON_BICS.has(bic) ? p.id : null, companyId: null }; }
  if (v.startsWith('s:')) return { bic: 'Supplier', companyId: v.slice(2), dtId: null };
  if (v.startsWith('b:')) return { bic: v.slice(2), dtId: null, companyId: null };
  return { bic: null, dtId: null, companyId: null };
}
export function WhoSelect({ value, onChange, team, suppliers, label = 'Who', disabled, blank = 'Who…' }) {
  const add = useCreateSupplier();
  const toast = useToast();
  const people = team.filter(p => !p.archived && p.title);
  const pick = v => {
    if (v !== NEW) return onChange(v);
    const name = window.prompt('New supplier name');
    if (!name?.trim()) return;
    add.mutate({ name: name.trim() }, {
      onSuccess: ({ row, existed }) => { onChange(`s:${row.id}`); toast.show(existed ? `${row.title} is already a supplier: picked it` : `Added ${row.title} to Suppliers`); },
      onError: e => toast.show(`Not added: ${e.message}`, { tone: 'danger' }),
    });
  };
  return (
    <select aria-label={label} value={value || ''} disabled={disabled} onChange={e => pick(e.target.value)} className={cx(sel, !value && 'text-muted', disabled && 'opacity-40')}>
      <option value="">{disabled ? '—' : blank}</option>
      {['DM', 'DT', 'DC', 'Outsourced', 'Client', 'Supplier'].map(role => {
        const list = people.filter(p => p.role === role).sort((a, b) => a.title.localeCompare(b.title));
        return list.length ? <optgroup key={role} label={role === 'DC' ? 'Document Control' : role}>{list.map(p => <option key={p.id} value={`p:${p.id}`}>{p.title}</option>)}</optgroup> : null;
      })}
      <optgroup label="Suppliers">
        {suppliers.filter(c => !c.archived && c.title).sort((a, b) => a.title.localeCompare(b.title)).map(c => <option key={c.id} value={`s:${c.id}`}>{c.title}</option>)}
        <option value={NEW}>+ Add new supplier…</option>
      </optgroup>
      <optgroup label="Others">{['DM', 'DT', 'Document Control', ...PARTIES].map(b => <option key={b} value={`b:${b}`}>{b}{['DM', 'DT', 'Document Control'].includes(b) ? ' (no person)' : ''}</option>)}</optgroup>
    </select>
  );
}

// ── Actions & notes ─────────────────────────────────────────────────────────
export const actionCols = showItem => `4.5rem 5rem minmax(14rem,1fr) ${showItem ? 'minmax(9rem,14rem) ' : ''}minmax(9rem,12rem) 9.5rem 2.75rem 2.75rem 2.75rem`;
export const actionHead = showItem => ['Type', 'Ref', 'Description', ...(showItem ? ['Item'] : []), 'Who', 'Due', 'Blocks', 'Done', ''];
export function ActionLine({ a, itemId, item, projectName, showItem, team, suppliers, today }) {
  const save = useSave('actions');
  const toTask = useActionToTask();
  const toast = useToast();
  const note = a.type === 'Note';
  const overdue = !note && !a.done && a.due && a.due < today;
  const onItem = a.itemIds?.[0] || itemId;
  const move = () => toTask.mutateAsync({ id: a.id, task: { itemId: onItem } })
    .then(r => toast.show(`Moved to To-dos${r?.row?.number != null ? ` (TD-${String(r.row.number).padStart(3, '0')})` : ''} · action closed`))
    .catch(e => toast.show(`Not moved: ${e.message}`, { tone: 'danger' }));
  const iconBtn = on => cx('min-h-11 min-w-11 inline-flex items-center justify-center border cursor-pointer disabled:opacity-25 disabled:cursor-default', on);
  return (
    <Row cols={actionCols(showItem)} className={cx(a.done && 'opacity-55')}>
      <button type="button" title={note ? 'Make this an action' : 'Make this a note'}
        onClick={() => save(a.id, note ? { type: 'Action', ...(!a.bic && { bic: 'DM' }) } : { type: 'Note' }, note ? 'Now an action' : 'Now a note')}
        className={cx('min-h-9 px-1 border bg-transparent font-mono text-[11px] cursor-pointer', note ? 'text-muted border-line-strong' : 'text-info border-info/50')}>{note ? 'Note' : 'Action'}</button>
      <span className={ref} title={[a.source, fmtDay(a.received || a.createdAt)].filter(Boolean).join(' · ')}>{fmtAction(a) || 'new'}</span>
      <LineText key={`${a.id}:${a.title}`} value={a.title} label="Description" onSave={t => save(a.id, { title: t })} />
      {showItem && <ItemCell item={item} projectName={projectName} />}
      <WhoSelect value={note ? '' : whoOf(a, team, suppliers)} disabled={note} team={team} suppliers={suppliers} onChange={v => save(a.id, whoSet(v, team))} />
      {note ? <span className="font-mono text-[12px] text-muted pl-3">—</span>
        : <DateIn label="Due" value={a.due} onChange={v => save(a.id, { due: v || null })} className={cx(ctl, 'w-full', overdue && 'border-danger text-danger')} />}
      <button type="button" disabled={note} aria-pressed={!!a.blocks} aria-label="Blocks the item" title={a.blocks ? 'Blocks the item: click to turn off' : 'Click if this blocks the item'}
        onClick={() => save(a.id, { blocks: !a.blocks })} className={iconBtn(a.blocks ? 'border-danger bg-danger/15 text-danger' : 'border-line-strong bg-transparent text-muted hover:text-text-2')}><OctagonAlert size={16} /></button>
      <input type="checkbox" aria-label={note ? 'Archive' : 'Done'} title={note ? 'Archive' : 'Done'} checked={!!a.done}
        onChange={e => save(a.id, e.target.checked ? { done: true } : { done: false, ...(a.chaseStatus === 'Not Required' && { chaseStatus: 'Open' }) }, e.target.checked ? `${fmtAction(a) || 'Action'} closed` : 'Reopened')}
        className="w-4 h-4 justify-self-center cursor-pointer" />
      <More label="More">
        <ChangeItem current={onItem} onMove={(id, name) => save(a.id, { itemIds: [id] }, `${note ? 'Note' : fmtAction(a) || 'Action'} moved to ${name}`)} />
        {!note && !a.done && <MenuBtn onClick={() => save(a.id, { chaseStatus: 'Not Required', done: true }, 'Not required · closed')}>Not required</MenuBtn>}
        {!a.done && !a.taskIds?.length && onItem && <MenuBtn onClick={move} disabled={toTask.isPending}><ArrowRight size={13} aria-hidden="true" /> Make it a DT to-do</MenuBtn>}
        {a.taskIds?.length > 0 && <Badge tone="ok">In To-dos</Badge>}
        {a.boardLink && <a href={a.boardLink} target="_blank" rel="noreferrer" className="min-h-11 px-3 inline-flex items-center text-info no-underline hover:underline font-mono text-[12px]">Open on the Sheet Wall</a>}
        <span className="px-1 font-mono text-[11px] text-muted">{[a.source, a.received || a.createdAt ? `received ${fmtDay(a.received || a.createdAt)}` : null].filter(Boolean).join(' · ')}</span>
      </More>
    </Row>
  );
}

// ── To-dos ──────────────────────────────────────────────────────────────────
export const todoCols = showItem => `5rem minmax(14rem,1fr) ${showItem ? 'minmax(9rem,14rem) ' : ''}minmax(8rem,11rem) minmax(8rem,10rem) 9.5rem 5rem 2.75rem`;
export const todoHead = showItem => ['Ref', 'To-do', ...(showItem ? ['Item'] : []), 'Person', 'Status', 'End', 'Est h', ''];
export function TodoLine({ t, item, projectName, showItem, people, actions, lookups, today }) {
  const save = useSave('todo');
  const update = useUpdateRecord('todo');
  const toAction = useTaskToAction();
  const toast = useToast();
  const [bic, setBic] = useState('DT');
  const waiting = actions.filter(a => !a.archived && !a.done && (a.forTaskIds || []).includes(t.id));
  const late = !t.done && t.end && t.end < today;
  const convert = keep => toAction.mutateAsync({ id: t.id, bic, keep })
    .then(() => toast.show(keep ? 'Chase action raised; the to-do is Blocked until it closes' : 'Now an action; the to-do is in Notion Trash for 30 days'))
    .catch(e => toast.show(`Not converted: ${e.message}`, { tone: 'danger' }));
  return (
    <Row cols={todoCols(showItem)} className={cx(t.done && 'opacity-55')}>
      <span className={ref}>{t.number != null ? `TD-${String(t.number).padStart(3, '0')}` : '—'}</span>
      <span className="flex items-center gap-2 min-w-0">
        <LineText key={`${t.id}:${t.title}`} value={t.title} label="To-do" onSave={v => save(t.id, { title: v })} />
        {waiting.length > 0 && <span title={waiting.map(a => a.title).join('\n')}><Badge tone="danger">waiting</Badge></span>}
      </span>
      {showItem && <ItemCell item={item} projectName={projectName} />}
      <select aria-label="Person" value={t.personIds?.[0] || ''} onChange={e => save(t.id, { personId: e.target.value || null })} className={cx(sel, !t.personIds?.[0] && 'text-muted')}>
        <option value="">Unassigned</option>{people.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      <select aria-label="Status" value={t.status || ''} onChange={e => {
        const next = e.target.value || 'Not Started';
        const closeChase = next === 'Not Required' && waiting.length > 0 && window.confirm(`This to-do has ${waiting.length} open chase action${waiting.length === 1 ? '' : 's'}. Mark ${waiting.length === 1 ? 'it' : 'them'} Not Required too?`);
        update.mutate({ id: t.id, set: { status: next }, closeChase }, { onError: err => toast.show(`Not saved: ${err.message}`, { tone: 'danger' }) });
      }} className={cx(sel, t.status === 'Blocked' && 'text-danger')}>
        <option value="">Status…</option>{TODO_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <DateIn label="End" value={t.end} onChange={v => save(t.id, { end: v || null })} className={cx(ctl, 'w-full', late && 'border-danger text-danger')} />
      <input type="number" min="0" step="0.5" aria-label="Estimated hours" defaultValue={t.hours ?? ''} onBlur={e => { if (String(e.target.value) !== String(t.hours ?? '')) save(t.id, { hours: e.target.value }); }} className={cx(ctl, 'w-full')} />
      <More label="More">
        <ChangeItem current={t.itemIds?.[0]} onMove={(id, name) => save(t.id, { itemIds: [id] }, `${t.number != null ? `TD-${String(t.number).padStart(3, '0')}` : 'To-do'} moved to ${name}`)} />
        {!t.done && <>
          <span className="flex items-center gap-2 font-mono text-[12px] text-text-2">Chase sits with
            <select aria-label="Chase action sits with" value={bic} onChange={e => setBic(e.target.value)} className={cx(ctl, 'cursor-pointer flex-1')}>{(lookups.actionBic || ['DT', 'DM']).map(b => <option key={b} value={b}>{b}</option>)}</select>
          </span>
          <MenuBtn onClick={() => convert(true)} disabled={toAction.isPending}>Raise a chase action (keeps the to-do, Blocked)</MenuBtn>
          <MenuBtn onClick={() => convert(false)} disabled={toAction.isPending}>Replace with an action (not DT work)</MenuBtn>
        </>}
        {t.done && <span className="px-1 text-muted">Closed</span>}
      </More>
    </Row>
  );
}

// ── RFIs ────────────────────────────────────────────────────────────────────
export const rfiCols = showItem => `5.5rem minmax(14rem,1fr) ${showItem ? 'minmax(9rem,14rem) ' : ''}minmax(8rem,10rem) minmax(7rem,9rem) 9.5rem 2.75rem 9.5rem`;
export const rfiHead = showItem => ['Ref', 'RFI', ...(showItem ? ['Item'] : []), 'With', 'Status', 'Due', 'Stops', 'Responded'];
export function RfiLine({ r, item, projectName, showItem, holding, lookups, today }) {
  const save = useSave('rfis');
  const late = r.due && r.due < today && !r.responded;
  return (
    <Row cols={rfiCols(showItem)} className={cx(holding && 'bg-danger/5')}>
      <a href={r.url} target="_blank" rel="noreferrer" className={cx(ref, 'no-underline hover:text-accent')}>RFI-{String(r.number ?? '?').padStart(3, '0')}</a>
      <span className="flex items-center gap-2 min-w-0">
        <span className="text-[14px] text-text truncate" title={r.question || r.title}>{r.title || r.question || 'Untitled RFI'}</span>
        {holding && <Badge tone="danger">Holding</Badge>}
      </span>
      {showItem && <ItemCell item={item} projectName={projectName} />}
      <select aria-label="With (TBC by)" value={r.tbcBy || ''} onChange={e => save(r.id, { tbcBy: e.target.value || null })} className={cx(sel, !r.tbcBy && 'text-muted')}>
        <option value="">With…</option>{(lookups.rfiTbcBy || []).map(b => <option key={b} value={b}>{b}</option>)}
      </select>
      <select aria-label="RFI status" value={r.status || ''} onChange={e => save(r.id, { status: e.target.value || null })} className={sel}>
        <option value="">No status</option>{(lookups.rfiStatuses || []).map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <DateIn label="Response due" value={r.due} onChange={v => save(r.id, { due: v || null })} className={cx(ctl, 'w-full', late && 'border-danger text-danger')} />
      <input type="checkbox" aria-label="Stops work" title="Stops work" checked={!!r.stopsWork} onChange={e => save(r.id, { stopsWork: e.target.checked })} className="w-4 h-4 justify-self-center cursor-pointer" />
      <DateIn label="Date responded" value={r.responded} onChange={v => save(r.id, { responded: v || null })} className={cx(ctl, 'w-full')} />
    </Row>
  );
}

// ── Variations ──────────────────────────────────────────────────────────────
export const vcCols = showItem => `5.5rem minmax(14rem,1fr) ${showItem ? 'minmax(9rem,14rem) ' : ''}minmax(8rem,10rem) minmax(9rem,11rem) minmax(8rem,10rem) 9.5rem`;
export const vcHead = showItem => ['Ref', 'Variation', ...(showItem ? ['Item'] : []), 'With', 'Status', 'Pauses', 'Decided'];
export function VcLine({ v, item, projectName, showItem, holding, pausesByType, lookups }) {
  const save = useSave('variations');
  return (
    <Row cols={vcCols(showItem)} className={cx(holding && 'bg-danger/5')}>
      <a href={v.url} target="_blank" rel="noreferrer" className={cx(ref, 'no-underline hover:text-accent')}>{v.code || 'VC'}</a>
      <span className="flex items-center gap-2 min-w-0">
        <span className="text-[14px] text-text truncate" title={v.title}>{v.title || 'Untitled variation'}</span>
        {holding && <Badge tone="danger">Holding</Badge>}
      </span>
      {showItem && <ItemCell item={item} projectName={projectName} />}
      <select aria-label="With (TBC by)" value={(v.tbcBy || [])[0] || ''} onChange={e => save(v.id, { tbcBy: e.target.value ? [e.target.value] : [] })} className={cx(sel, !(v.tbcBy || [])[0] && 'text-muted')}>
        <option value="">With…</option>{(lookups.vcTbcBy || []).map(b => <option key={b} value={b}>{b}</option>)}
      </select>
      <select aria-label="Variation status" value={v.status || ''} onChange={e => save(v.id, { status: e.target.value || null })} className={sel}>
        <option value="">No status</option>{(lookups.vcStatuses || []).map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <select aria-label="Pauses the item" value={v.pauseOverride || ''} onChange={e => save(v.id, { pauseOverride: e.target.value || null })} className={sel} title={v.type ? `Type: ${v.type}` : 'No type'}>
        <option value="">{v.type ? `By type: ${pausesByType ? 'pauses' : 'no'}` : 'By type'}</option>
        {(lookups.vcPause || ['Pauses', 'Does not pause']).map(x => <option key={x} value={x}>{x}</option>)}
      </select>
      <DateIn label="Decision date" value={v.decision} onChange={x => save(v.id, { decision: x || null })} className={cx(ctl, 'w-full')} />
    </Row>
  );
}

// ── Drawings ────────────────────────────────────────────────────────────────
// The number column is as wide as the longest drawing number (13px mono ≈ 8px a character) so every
// number shows in full; the rest are kept compact and sit to the right
export const dwgCols = (longest = 24) => `${Math.max(9, longest) * 8 + 16}px 6rem minmax(8rem,10rem) minmax(8rem,10rem) minmax(10rem,1fr) 2.75rem`;
export const dwgHead = ['Number', 'Stage', 'DT', 'Status', 'Last submission', ''];
export function DrawingLine({ x, cols = dwgCols(), status, last, dtOptions, onDt, onWithdraw }) {
  const [why, setWhy] = useState('');
  return (
    <Row cols={cols}>
      <a href={x.url} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-text no-underline hover:text-accent whitespace-nowrap pr-2">{x.title || 'No number'}</a>
      <span className="font-mono text-[12px] text-text-2 truncate">{[x.stage && String(x.stage).split(' - ')[0], x.rev && `(${x.rev})`].filter(Boolean).join(' ') || '—'}</span>
      <select aria-label={`DT for ${x.title || 'drawing'}`} value={x.dtIds?.[0] || ''} onChange={e => onDt(e.target.value)} className={cx(sel, !x.dtIds?.[0] && 'text-muted')}>
        <option value="">DT…</option>{dtOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="min-w-0">{status}</span>
      <span className="font-mono text-[12px] text-muted truncate" title={last}>{last}</span>
      <More label="More">
        <span className="font-mono text-[12px] text-text-2">Withdraw (superseded or not needed)</span>
        <input value={why} onChange={e => setWhy(e.target.value)} placeholder="Reason, e.g. superseded by 34420" aria-label="Reason for withdrawing" className={cx(ctl, 'w-full')} />
        <MenuBtn onClick={() => onWithdraw(why.trim() || null)}>Withdraw</MenuBtn>
      </More>
    </Row>
  );
}
