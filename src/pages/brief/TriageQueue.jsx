// Triage › Positions, phase one: get every loose note and action onto the system correctly, or bin it.
// One line each:  [ ] Type  Ref  {description}  {item}  {who}  {due}  ⛔  ✓  ×
//   Rows      Claude's suggestions from the meeting notes, its "please check" points, and every open
//             A&I note or action on no item (any project: the item you pick decides the project).
//   Item      any open item on a live project, this project's first. Picking it is the filing.
//   Who       a person from the Team DB (sets Ball in Court from their role, and Person), a supplier
//             from the Suppliers DB (Ball in Court Supplier, and Company), or a party (Project Team,
//             Site, Architect…). "Add new supplier…" makes one. Filled in where it can be: the
//             action's own person or company, the item's DT when the ball is with the DT, and
//             Greig Fensome when it's with the DM.
//   ⛔        marks an action as blocking its item (Blocks Item); on or off before filing.
//   Due       hub-core/due-rules.js: DT → the next issue's DT delivery; a DM drawing review → 3 days
//             before that submission (or on it if nearer); other internal → 5 working days before the
//             DT delivery; Supplier → 3 days (now if blocking); external → 7 days. Pick a date to override.
//   ✓         turns green once everything the type needs is filled (a note needs only its item);
//             one click files it. × drops a suggestion, or moves an existing record to Notion's trash.
//   Tick boxes set the item or who on several lines at once, or file / delete them together.
import { useMemo, useState } from 'react';
import { Check, X, OctagonAlert } from 'lucide-react';
import { Card, useToast, cx } from '../../components/ui/index.js';
import { useSnapshots, useBootstrap, useDecidePosition, useUpdateRecord, useTrashRecord, useCreateSupplier } from '../../hooks/hub.js';
import { programmeContext } from '../../../hub-core/programme/item-forecast.js';
import { datesItemViews } from '../../../hub-core/programme/dates-view.js';
import { nextDtDelivery } from '../../../hub-core/due-dates.js';
import { suggestDue } from '../../../hub-core/due-rules.js';
import { londonToday } from '../../../hub-core/derive.js';
import { isFileableItem, fmtAction } from '../../../hub-core/team.js';
import { DateIn, ctl } from './controls.jsx';
import { fmtDay } from './shared.jsx';

const DBS = ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'clients', 'team', 'submissions', 'programme', 'activity', 'actions', 'suppliers'];
const KIND = { action: ['Action', 'text-info border-info/50'], note: ['Note', 'text-muted border-line-strong'] };
// who → Ball in Court. People carry their Team role; only DT / DM / DC keep the Person relation.
const ROLE_BIC = { DT: 'DT', Outsourced: 'DT', DM: 'DM', DC: 'Document Control', Client: 'Client', Supplier: 'Supplier' };
const PERSON_BICS = new Set(['DT', 'DM', 'Document Control']);
const PARTIES = ['Project Team', 'Production', 'Site', 'Contractor', 'Consultant', 'Architect', 'Client'];
const NEW = '__new';
const EXTERNAL = new Set(['Project Team', 'Site', 'Architect', 'Client', 'Consultant', 'Contractor']);
const SHOW = 40;
const sel = cx(ctl, 'cursor-pointer min-w-0 w-full');

function kindOf(a) { return a.type === 'Note' ? 'note' : 'action'; }

export function TriageQueue({ doc, project }) {
  const toast = useToast();
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const snaps = useSnapshots(DBS);
  const { data } = snaps;
  const decide = useDecidePosition(project);
  const update = useUpdateRecord('actions');
  const trash = useTrashRecord('actions');
  const addSupplier = useCreateSupplier();
  const [over, setOver] = useState({}); // row id → { kind, text, itemId, who, due }
  const [picked, setPicked] = useState(new Set());
  const [all, setAll] = useState(false);
  const decided = useMemo(() => doc?.decided || {}, [doc]);

  const tasks = useMemo(() => new Map(data.tasks.map(t => [t.id, t])), [data.tasks]);
  const team = useMemo(() => data.team.filter(p => !p.archived && p.title), [data.team]);
  const people = useMemo(() => new Map(team.map(p => [p.id, p])), [team]);
  const dm = team.find(p => /greig\s+fensome/i.test(p.title)) || team.find(p => p.role === 'DM');
  const suppliers = useMemo(() => data.suppliers.filter(c => !c.archived && c.title).sort((a, b) => a.title.localeCompare(b.title)), [data.suppliers]);
  const supplierIds = useMemo(() => new Set(suppliers.map(c => c.id)), [suppliers]);

  // Open items on live projects, grouped by project, this one first
  const itemGroups = useMemo(() => {
    const live = data.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || ''));
    const name = new Map(live.map(p => [p.id, p.title]));
    const by = new Map();
    for (const t of data.tasks) if (name.has(t.projectId) && isFileableItem(t)) (by.get(t.projectId) || by.set(t.projectId, []).get(t.projectId)).push(t);
    return [...by].map(([pid, list]) => ({ pid, name: name.get(pid), items: list.sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true })) }))
      .sort((a, b) => (b.pid === project) - (a.pid === project) || a.name.localeCompare(b.name));
  }, [data.projects, data.tasks, project]);

  // The next DT delivery of an item, worked out once per item as it's needed
  const ctx = useMemo(() => (snaps.isPending ? null : programmeContext(data)), [data, snaps.isPending]);
  const delivery = useMemo(() => {
    const cache = new Map();
    return id => {
      if (!ctx || !tasks.get(id)) return null;
      if (!cache.has(id)) { try { cache.set(id, nextDtDelivery(datesItemViews(ctx, [tasks.get(id)], today))); } catch { cache.set(id, null); } }
      return cache.get(id);
    };
  }, [ctx, tasks, today]);

  const whoFor = (bic, personId, itemId, companyId) => {
    if (personId && people.has(personId)) return `p:${personId}`;
    if (companyId && supplierIds.has(companyId)) return `s:${companyId}`;
    if (bic === 'DT') { const dt = tasks.get(itemId)?.dtIds?.[0]; return dt && people.has(dt) ? `p:${dt}` : ''; } // no DT on the item: you pick
    if (bic === 'DM') return dm ? `p:${dm.id}` : 'b:DM';
    return bic ? `b:${bic}` : '';
  };
  const bicOf = who => (who?.startsWith('p:') ? ROLE_BIC[people.get(who.slice(2))?.role] || 'DM' : who?.startsWith('s:') ? 'Supplier' : who?.slice(2) || null);

  // Every line to triage, with its starting values
  const base = useMemo(() => {
    if (!doc && snaps.isPending) return [];
    const rows = [];
    const filingIds = new Set((doc?.filing || []).map(f => f.actionId));
    for (const i of doc?.items || []) for (const s of i.suggestions || []) {
      if (decided[s.key]) continue;
      rows.push({ id: `s:${s.key}`, key: s.key, src: 'doc', kind: s.kind === 'note' ? 'note' : 'action', blocks: s.kind === 'blocker', ref: 'new', text: s.text, itemId: i.itemId, bic: s.with || 'DM', personId: null, due: s.due || null });
    }
    for (const c of [...(doc?.checks || []), ...(doc?.unmatched || [])]) {
      if (decided[c.key]) continue;
      rows.push({ id: `c:${c.key}`, key: c.key, src: 'doc', kind: 'note', ref: c.meetingId !== undefined ? 'meeting' : 'check', text: c.text, itemId: c.itemId || '', bic: 'DM', personId: null, due: null });
    }
    const acts = new Map(data.actions.map(a => [a.id, a]));
    for (const f of doc?.filing || []) {
      const a = acts.get(f.actionId);
      if (decided[f.key] || !a || a.archived || a.itemIds?.length) continue;
      rows.push({ id: `f:${f.key}`, key: f.key, src: 'doc', actionId: a.id, kind: kindOf(a), blocks: !!a.blocks, ref: fmtAction(a), text: a.title || '', itemId: f.itemId, bic: a.bic, personId: a.personIds?.[0], companyId: a.companyIds?.[0], due: a.due || null, existing: true });
    }
    const loose = data.actions.filter(a => !a.archived && !a.done && !a.itemIds?.length && !filingIds.has(a.id) && !/^closed$/i.test(a.chaseStatus || ''))
      .sort((a, b) => (b.received || '').localeCompare(a.received || '') || (b.number || 0) - (a.number || 0));
    for (const a of loose) rows.push({ id: `a:${a.id}`, src: 'act', actionId: a.id, kind: kindOf(a), blocks: !!a.blocks, ref: fmtAction(a), text: a.title || '', itemId: '', bic: a.bic, personId: a.personIds?.[0], companyId: a.companyIds?.[0], due: a.due || null, existing: true, received: a.received });
    return rows;
  }, [doc, decided, data.actions, snaps.isPending]);

  // A line as it stands: its start values with your changes, who and due filled in where they can be
  const line = r => {
    const o = over[r.id] || {};
    const kind = o.kind || r.kind;
    const itemId = o.itemId ?? r.itemId;
    const who = o.who ?? whoFor(r.bic, r.personId, itemId, r.companyId);
    const blocks = kind !== 'note' && (o.blocks ?? !!r.blocks);
    const bic = bicOf(who);
    let due = o.due, auto = null;
    if (due === undefined) {
      if (r.due && o.itemId === undefined && o.who === undefined) due = r.due;
      else {
        const g = itemId || bic === 'Supplier' || EXTERNAL.has(bic) ? suggestDue({ bic, blocks: kind !== 'note' && (o.blocks ?? !!r.blocks), text: o.text ?? r.text, next: itemId ? delivery(itemId) : null, today }) : null;
        if (g) { due = g.date; auto = g.why; } else due = null;
      }
    }
    const text = o.text ?? r.text;
    const ready = !!text.trim() && !!itemId && (kind === 'note' || (!!who && !!due));
    return { ...r, kind, blocks, itemId, who, bic, due, auto, text, ready };
  };
  const lines = base.map(line);
  const set = (id, patch) => setOver(m => ({ ...m, [id]: { ...m[id], ...patch } }));
  const gone = id => { setPicked(p => { const n = new Set(p); n.delete(id); return n; }); setOver(m => { const { [id]: _x, ...rest } = m; return rest; }); };

  const file = (l, quiet) => {
    const personId = l.who?.startsWith('p:') && PERSON_BICS.has(l.bic) ? l.who.slice(2) : null;
    const companyId = l.who?.startsWith('s:') ? l.who.slice(2) : null;
    const done = () => { gone(l.id); if (!quiet) toast.show('Filed'); };
    const fail = e => toast.show(`Not filed: ${e.message}`, { tone: 'danger' });
    if (l.src === 'doc') {
      decide.mutate({ key: l.key, decision: 'accept', edit: { kind: l.kind === 'note' ? 'note' : l.blocks ? 'blocker' : 'action', text: l.text.trim(), itemId: l.itemId, ...(l.kind !== 'note' && { bic: l.bic, personId, companyId, due: l.due }) } }, { onSuccess: done, onError: fail });
    } else {
      const s = { title: l.text.trim(), itemIds: [l.itemId], type: l.kind === 'note' ? 'Note' : 'Action', blocks: l.blocks };
      if (l.kind !== 'note') Object.assign(s, { bic: l.bic, dtId: personId, companyId, due: l.due });
      update.mutate({ id: l.actionId, set: s }, { onSuccess: done, onError: fail });
    }
  };
  const drop = (l, quiet) => {
    const fail = e => toast.show(`Not deleted: ${e.message}`, { tone: 'danger' });
    if (l.src === 'doc') decide.mutate({ key: l.key, decision: 'dismiss' }, { onError: fail });
    if (l.existing) trash.mutate({ id: l.actionId }, {
      onError: fail,
      onSuccess: () => !quiet && toast.show(`${l.ref || 'Record'} moved to Notion's trash`, { ms: 8000, action: { label: 'Undo', onClick: () => trash.mutate({ id: l.actionId, restore: true }) } }),
    });
    gone(l.id);
  };

  const chosen = lines.filter(l => picked.has(l.id));
  const ready = chosen.filter(l => l.ready);
  const toggle = id => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const bulkSet = patch => { for (const l of chosen) set(l.id, patch); };
  const bulkFile = () => { ready.forEach(l => file(l, true)); toast.show(`Filed ${ready.length}`); };
  const bulkDrop = () => {
    const real = chosen.filter(l => l.existing).length;
    if (real && !window.confirm(`Delete ${chosen.length} line${chosen.length > 1 ? 's' : ''}? ${real} existing record${real > 1 ? 's go' : ' goes'} to Notion's trash (kept 30 days).`)) return;
    chosen.forEach(l => drop(l, true));
    toast.show(`Deleted ${chosen.length}`);
  };

  const itemSel = (value, onChange, label = 'Item') => (
    <select aria-label={label} value={value || ''} onChange={e => onChange(e.target.value)} className={cx(sel, !value && 'text-muted')}>
      <option value="">Item…</option>
      {itemGroups.map(g => <optgroup key={g.pid} label={g.name}>{g.items.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
    </select>
  );
  // "Add new supplier…": name it, it's made in the Suppliers DB and picked
  const pickWho = apply => v => {
    if (v !== NEW) return apply(v);
    const name = window.prompt('New supplier name');
    if (!name?.trim()) return;
    addSupplier.mutate({ name: name.trim() }, {
      onSuccess: ({ row, existed }) => { apply(`s:${row.id}`); toast.show(existed ? `${row.title} is already a supplier: picked it` : `Added ${row.title} to Suppliers`); },
      onError: e => toast.show(`Not added: ${e.message}`, { tone: 'danger' }),
    });
  };
  const whoSel = (value, onChange, label = 'Who', disabled = false) => (
    <select aria-label={label} value={value || ''} onChange={e => pickWho(onChange)(e.target.value)} disabled={disabled} className={cx(sel, !value && 'text-muted', disabled && 'opacity-40')}>
      <option value="">{disabled ? '—' : 'Who…'}</option>
      {['DT', 'DM', 'DC', 'Outsourced', 'Client', 'Supplier'].map(role => {
        const list = team.filter(p => p.role === role);
        return list.length ? <optgroup key={role} label={role === 'DC' ? 'Document Control' : role}>{list.map(p => <option key={p.id} value={`p:${p.id}`}>{p.title}</option>)}</optgroup> : null;
      })}
      <optgroup label="Suppliers">{suppliers.map(c => <option key={c.id} value={`s:${c.id}`}>{c.title}</option>)}<option value={NEW}>+ Add new supplier…</option></optgroup>
      <optgroup label="Others">{PARTIES.map(b => <option key={b} value={`b:${b}`}>{b}</option>)}</optgroup>
    </select>
  );

  if (!lines.length) return snaps.isPending ? null : <Card className="p-4 text-[14px] text-muted">Nothing to triage: every note and action is on an item.</Card>;
  const shown = all ? lines : lines.slice(0, SHOW);
  const allPicked = shown.length > 0 && shown.every(l => picked.has(l.id));
  const cols = 'grid grid-cols-[2rem_4.75rem_4.5rem_minmax(12rem,1fr)_minmax(9rem,15rem)_minmax(8rem,12rem)_9.5rem_2.75rem_2.75rem_2.75rem] items-center gap-2';

  return (
    <Card className="p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="m-0 text-[15px] font-semibold text-text">To triage</h3>
        <span className="font-mono text-[12px] text-muted">{lines.length} line{lines.length === 1 ? '' : 's'} · {lines.filter(l => l.ready).length} ready to file</span>
      </div>

      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2 bg-surface-hi border border-line-strong">
          <span className="font-mono text-[12px] text-text-2">{chosen.length} ticked</span>
          <div className="w-56">{itemSel('', v => v && bulkSet({ itemId: v }), 'Set item on ticked lines')}</div>
          <div className="w-44">{whoSel('', v => v && bulkSet({ who: v }), 'Set who on ticked lines')}</div>
          <button type="button" onClick={bulkFile} disabled={!ready.length} className="min-h-11 px-3 border border-ok text-ok bg-transparent font-mono text-[12px] cursor-pointer disabled:opacity-40 disabled:border-line-strong disabled:text-muted">File {ready.length}</button>
          <button type="button" onClick={bulkDrop} className="min-h-11 px-3 border border-line-strong text-danger bg-transparent font-mono text-[12px] cursor-pointer">Delete {chosen.length}</button>
          <button type="button" onClick={() => setPicked(new Set())} className="ml-auto min-h-11 px-3 border-0 bg-transparent text-muted font-mono text-[12px] cursor-pointer">Clear</button>
        </div>
      )}

      <div className="overflow-x-auto">
        <div className="min-w-[60rem]">
          <div className={cx(cols, 'font-mono text-[11px] text-muted pb-1 border-b border-line')}>
            <input type="checkbox" aria-label="Tick all shown" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map(l => l.id)))} className="w-4 h-4 justify-self-center cursor-pointer" />
            <span>Type</span><span>Ref</span><span>Description</span><span>Item</span><span>Who</span><span>Due</span><span title="Blocks the item">Blocks</span><span /><span />
          </div>
          <ul className="m-0 p-0 list-none">
            {shown.map(l => {
              const [label, tone] = KIND[l.kind];
              const note = l.kind === 'note';
              return (
                <li key={l.id} className={cx(cols, 'py-1.5 border-b border-line last:border-b-0', picked.has(l.id) && 'bg-surface-hi')}>
                  <input type="checkbox" aria-label="Tick this line" checked={picked.has(l.id)} onChange={() => toggle(l.id)} className="w-4 h-4 justify-self-center cursor-pointer" />
                  <button type="button" title="Change the type" onClick={() => set(l.id, { kind: note ? 'action' : 'note' })}
                    className={cx('min-h-9 px-1 border bg-transparent font-mono text-[11px] cursor-pointer', tone)}>{label}</button>
                  <span className={cx('font-mono text-[11px] truncate', l.existing ? 'text-text-2' : 'text-muted')} title={l.received ? `Received ${fmtDay(l.received)}` : undefined}>{l.ref}</span>
                  <input aria-label="Description" value={l.text} title={l.text} onChange={e => set(l.id, { text: e.target.value })} className={cx(ctl, 'min-w-0 w-full', !l.text.trim() && 'border-danger')} />
                  {itemSel(l.itemId, v => set(l.id, { itemId: v }))}
                  {whoSel(note ? '' : l.who, v => set(l.id, { who: v }), 'Who', note)}
                  {note ? <span className="font-mono text-[12px] text-muted pl-3">—</span> : (
                    <span title={l.auto || (l.itemId && !l.due ? 'No programme date for this item: pick one' : undefined)}>
                      <DateIn label="Due" value={l.due || ''} onChange={v => set(l.id, { due: v || undefined })} className={cx(ctl, 'w-full', l.auto && 'text-text-2', !l.due && l.itemId && 'border-accent')} />
                    </span>
                  )}
                  <button type="button" disabled={note} aria-pressed={l.blocks} onClick={() => set(l.id, { blocks: !l.blocks })}
                    title={note ? 'Notes don\'t block' : l.blocks ? 'Blocks the item: click to turn off' : 'Click if this blocks the item'} aria-label="Blocks the item"
                    className={cx('min-h-11 min-w-11 inline-flex items-center justify-center border cursor-pointer disabled:opacity-25 disabled:cursor-default', l.blocks ? 'border-danger bg-danger/15 text-danger' : 'border-line-strong bg-transparent text-muted hover:text-text-2')}><OctagonAlert size={16} /></button>
                  <button type="button" disabled={!l.ready} onClick={() => file(l)}
                    title={l.ready ? 'File it' : note ? 'Pick an item' : 'Fill in item, who and due'} aria-label="File it"
                    className={cx('min-h-11 min-w-11 inline-flex items-center justify-center border cursor-pointer', l.ready ? 'border-ok bg-ok text-ground hover:opacity-90' : 'border-line-strong bg-transparent text-muted opacity-50 cursor-not-allowed')}><Check size={16} /></button>
                  <button type="button" onClick={() => drop(l)} title={l.existing ? 'Delete (to Notion trash)' : 'Not needed'} aria-label="Delete"
                    className="min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:text-danger cursor-pointer"><X size={16} /></button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      {lines.length > SHOW && <button type="button" onClick={() => setAll(v => !v)} className="self-start min-h-9 px-2 bg-transparent border-0 text-accent font-mono text-[12px] cursor-pointer">{all ? 'Show fewer' : `Show all ${lines.length}`}</button>}
    </Card>
  );
}
