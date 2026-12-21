// Action triage list: open actions grouped by who they sit with, stale first,
// each row editable in place (ActionRow) with a tick box for bulk changes:
// done, not required, or a new due date. Each group can be emailed as the
// DT / tracker table. Used in the item panel and on Inbox › By party.
import { useMemo, useState } from 'react';
import { Mail } from 'lucide-react';
import { Badge, cx, useToast } from '../../components/ui/index.js';
import { useUpdateRecord } from '../../hooks/hub.js';
import { EmailTablePopup } from '../../components/EmailTablePopup.jsx';
import { ActionRow } from '../items/ItemPanel.jsx';
import { fmtAction } from '../../../hub-core/team.js';
import { bulkSet } from '../../../hub-core/triage.js';

const BTN = 'min-h-9 px-3 inline-flex items-center gap-1.5 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer disabled:opacity-40';

function BulkBar({ ids, onClear }) {
  const update = useUpdateRecord('actions');
  const toast = useToast();
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (kind, label) => {
    const set = bulkSet(kind, due);
    setBusy(true);
    const res = await Promise.allSettled(ids.map(id => update.mutateAsync({ id, set })));
    setBusy(false);
    const bad = res.filter(r => r.status === 'rejected').length;
    toast.show(bad ? `${ids.length - bad} updated, ${bad} not saved` : `${ids.length} ${label}`, bad ? { tone: 'danger' } : {});
    if (!bad) onClear();
  };
  return (
    <div className="sticky top-[var(--hub-top,0px)] z-20 flex flex-wrap items-center gap-2 p-3 bg-surface-hi border border-accent">
      <span className="font-mono text-[12px] text-accent">{ids.length} selected</span>
      <button type="button" disabled={busy} onClick={() => run('done', 'marked done')} className={BTN}>Done</button>
      <button type="button" disabled={busy} onClick={() => run('notRequired', 'marked not required')} className={BTN}>Not required</button>
      <span className="inline-flex items-center gap-1.5">
        <input type="date" aria-label="New due date" value={due} onChange={e => setDue(e.target.value)}
          className="min-h-9 px-2 bg-ground border border-line-strong text-text text-[13px] outline-none focus:border-accent" />
        <button type="button" disabled={busy || !due} onClick={() => run('due', 're-dated')} className={BTN}>Set due date</button>
      </span>
      <button type="button" onClick={onClear} className="ml-auto min-h-9 px-2 bg-transparent border-0 font-mono text-[12px] text-muted hover:text-text-2 cursor-pointer">Clear</button>
    </div>
  );
}

/**
 * groups: triageGroups(...) output; d: brief data (useBriefData); lookups: bootstrap lookups
 * onOpenItem(itemId, actionId): open the item panel (global view); itemId: the item in view (item panel)
 */
export function ActionTriage({ groups, d, lookups, today, itemId, onOpenItem, emailProject }) {
  const [sel, setSel] = useState(() => new Set());
  const [emailing, setEmailing] = useState(null);
  const suppliers = useMemo(() => (d.all.suppliers || []).filter(x => !x.archived).map(x => ({ value: x.id, label: x.title || 'Untitled' })).sort((a, b) => a.label.localeCompare(b.label)), [d.all.suppliers]);
  const company = id => (d.all.suppliers || []).find(x => x.id === id);
  // Selections drop rows that have left the list (closed elsewhere)
  const live = new Set(groups.flatMap(g => g.rows.map(r => r.a.id)));
  const ids = [...sel].filter(id => live.has(id));
  const pick = (id, on) => setSel(cur => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const pickAll = (g, on) => setSel(cur => { const n = new Set(cur); for (const r of g.rows) { if (on) n.add(r.a.id); else n.delete(r.a.id); } return n; });

  const emailRows = g => g.rows.map(({ a, items }) => ({
    project: emailProject || d.projects.get(d.items_.get(items[0]?.id)?.projectId) || 'No project',
    ref: fmtAction(a), item: items.map(i => i.title.split(' - ')[0]).join(', '), title: a.title || '', party: g.label,
    raised: (a.received || a.createdAt || '').slice(0, 10), due: a.due, nextAction: a.nextAction || '',
  }));

  if (!groups.length) return <span className="text-[13px] text-muted">No open actions.</span>;
  return (
    <div className="flex flex-col gap-4">
      {ids.length > 0 && <BulkBar ids={ids} onClear={() => setSel(new Set())} />}
      {groups.map(g => {
        const all = g.rows.every(r => sel.has(r.a.id));
        const co = g.key.startsWith('co:') ? company(g.key.slice(3)) : null;
        return (
          <section key={g.key} className="flex flex-col gap-2">
            <header className="flex flex-wrap items-center gap-2 border-b border-line pb-1.5">
              <input type="checkbox" checked={all} onChange={e => pickAll(g, e.target.checked)} aria-label={`Select all with ${g.label}`} className="w-5 h-5 accent-accent cursor-pointer" />
              <span className="font-medium text-text text-[14px]">{g.label}</span>
              {g.bic && g.bic !== g.label && <span className="font-mono text-[11px] text-muted">{g.bic}</span>}
              <span className="font-mono text-[12px] text-muted">{g.open} open</span>
              {g.overdue > 0 && <Badge tone="danger">{g.overdue} overdue</Badge>}
              {g.stale > 0 && <Badge tone="danger">{g.stale} stale</Badge>}
              <button type="button" onClick={() => setEmailing(g)} className={cx(BTN, 'ml-auto')}><Mail size={13} aria-hidden="true" /> Email</button>
            </header>
            <ul className="m-0 p-0 list-none flex flex-col gap-3">
              {g.rows.map(({ a, flags, items }) => (
                <ActionRow key={a.id} a={a} itemId={itemId} lookups={lookups} today={today} team={d.all.team} suppliers={suppliers}
                  selected={sel.has(a.id)} onSelect={on => pick(a.id, on)} flags={flags}
                  items={itemId && items.length === 1 && items[0].id === itemId ? undefined : items} onOpenItem={onOpenItem ? id => onOpenItem(id, a.id) : undefined} d={d} />
              ))}
            </ul>
            {emailing === g && (
              <EmailTablePopup heading={g.label} email={co?.email} contactName={co?.contact} today={today} rows={emailRows(g)} onClose={() => setEmailing(null)} />
            )}
          </section>
        );
      })}
    </div>
  );
}
