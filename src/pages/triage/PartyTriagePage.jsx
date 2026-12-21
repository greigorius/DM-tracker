// Triage › By party: every open action grouped by who it sits with (a supplier
// by name, a DT, the architect…), stale ones first, so one supplier's actions
// across several items are worked through together. Tick several to close or
// re-date them at once; Email sends a group as the tracker table; an item chip
// opens that item's panel at the action.
import { useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Card, SkeletonRows, cx } from '../../components/ui/index.js';
import { SearchBox } from '../../components/ui/table.jsx';
import { useBootstrap, useSnapshots } from '../../hooks/hub.js';
import { useProgrammeDates } from '../../hooks/programmeDates.js';
import { triageGroups, STALE_WD } from '../../../hub-core/triage.js';
import { ActionTriage } from './ActionTriage.jsx';
import { ItemPeek, useItemPeekParams } from '../home/ItemPeek.jsx';

const SHOW = [
  { id: '', label: 'All open' },
  { id: 'stale', label: `Stale (${STALE_WD}+ WD overdue)` },
  { id: 'overdue', label: 'Overdue' },
  { id: 'gaps', label: 'No date or no one' },
  { id: 'unfiled', label: 'No item' },
];
const KEEP = {
  stale: r => r.flags.stale, overdue: r => r.flags.overdue > 0, gaps: r => r.flags.noDue || r.flags.noPerson, unfiled: r => !r.items.length,
};

export default function PartyTriagePage() {
  const { data: d, project } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const peek = useItemPeekParams(params, setParams);
  const show = params.get('show') || '';
  const [q, setQ] = useState('');
  const { data: boot } = useBootstrap();
  const { data: s } = useSnapshots(['todo']);
  const dates = useProgrammeDates();
  const today = d.today;

  const all = useMemo(() => triageGroups({
    actions: d.all.actions, today,
    companyName: id => (d.all.suppliers || []).find(x => x.id === id)?.title || '',
    personName: d.personName, itemTitle: id => d.items_.get(id)?.title || '',
  }), [d.all.actions, d.all.suppliers, d.personName, d.items_, today]);

  // Project: an action is in if any of its items is (no item: only under All projects)
  const groups = useMemo(() => {
    const words = q.trim().toLowerCase();
    const keep = r => (!project || r.items.some(i => d.items_.get(i.id)?.projectId === project))
      && (!KEEP[show] || KEEP[show](r))
      && (!words || `${r.a.title} ${r.items.map(i => i.title).join(' ')}`.toLowerCase().includes(words));
    return all.map(g => {
      const rows = g.rows.filter(keep);
      return { ...g, rows, open: rows.length, overdue: rows.filter(r => r.flags.overdue).length, stale: rows.filter(r => r.flags.stale).length };
    }).filter(g => g.rows.length);
  }, [all, project, show, q, d.items_]);

  const counts = useMemo(() => {
    const rows = all.flatMap(g => g.rows).filter(r => !project || r.items.some(i => d.items_.get(i.id)?.projectId === project));
    return Object.fromEntries(SHOW.map(x => [x.id, x.id ? rows.filter(KEEP[x.id]).length : rows.length]));
  }, [all, project, d.items_]);
  const setShow = v => setParams(cur => { const n = new URLSearchParams(cur); if (v) n.set('show', v); else n.delete('show'); return n; }, { replace: true });

  if (d.isPending) return <Card className="p-4"><SkeletonRows rows={10} /></Card>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {SHOW.map(x => (
          <button key={x.id || 'all'} type="button" aria-pressed={show === x.id} onClick={() => setShow(x.id)}
            className={cx('min-h-11 px-3 border font-mono text-[12px] cursor-pointer', show === x.id ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-muted hover:text-text-2')}>
            {x.label} · {counts[x.id]}
          </button>
        ))}
        <span className="ml-auto"><SearchBox value={q} onChange={setQ} placeholder="Action or item" /></span>
      </div>
      <ActionTriage groups={groups} d={d} lookups={boot?.lookups || {}} today={today} onOpenItem={(itemId, actionId) => peek.open(itemId, 'actions', actionId)} />
      <ItemPeek peek={peek} hm={{ s: s || {}, d, dates }} subtitle={d.projects.get(d.items_.get(peek.item)?.projectId) || ''} />
    </div>
  );
}
