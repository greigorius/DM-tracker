// Triage → Due dates: DT tasks and actions whose due date should follow the item's
// next DT delivery (hub-core/due-dates.js). Review and apply here; the sync applies
// them on its own only when DT_DUE_AUTO=on.
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Card, Badge, Button, SkeletonRows, useToast, cx } from '../../components/ui/index.js';
import { ToolbarSelect, SearchBox } from '../../components/ui/table.jsx';
import { api } from '../../lib/api.js';
import { keys } from '../../hooks/hub.js';
import { fmtDay } from './shared.jsx';

const WHY = { blank: 'No due date', moved: 'Programme moved', adopt: 'Already matches · will follow' };
const MODE_TEXT = {
  dry: 'Review mode: nothing is written automatically. Apply rows here, or set DT_DUE_AUTO=on in .env to let every sync keep them in step (up to 40 per run).',
  on: 'Automatic: every sync keeps these due dates on the next DT delivery (up to 40 per run).',
};
const key = r => `${r.db}:${r.id}`;
const Day = ({ v }) => (v ? <span className="font-mono text-[12px]">{fmtDay(v)}</span> : <span className="font-mono text-[12px] text-muted">blank</span>);

function Rows({ rows, sel, setSel, manual }) {
  const allSel = !manual && rows.length > 0 && rows.every(r => sel.has(key(r)));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-line text-left">
            {!manual && <th className="px-4 py-2 w-10"><input type="checkbox" aria-label="Select all" checked={allSel} onChange={e => setSel(e.target.checked ? new Set(rows.map(key)) : new Set())} className="w-5 h-5 accent-accent" /></th>}
            {['Task / action', 'Item', 'DT', manual ? 'Set by hand' : 'Due', 'Next DT delivery', manual ? '' : 'Why'].map(h => <th key={h} className="px-4 py-2 section-label text-[11px] font-normal whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={key(r)} className="border-b border-line last:border-b-0 hover:bg-surface-hi">
              {!manual && <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Select ${r.title}`} checked={sel.has(key(r))} onChange={e => setSel(s => { const n = new Set(s); if (e.target.checked) n.add(key(r)); else n.delete(key(r)); return n; })} className="w-5 h-5 accent-accent" /></td>}
              <td className="px-4 py-2.5 min-w-[240px]">
                <span className="font-mono text-[11px] text-muted mr-2">{r.ref || (r.db === 'todo' ? 'Task' : 'Action')}</span>
                <a href={r.url} target="_blank" rel="noreferrer" className="text-text no-underline hover:underline">{r.title || 'Untitled'}</a>
              </td>
              <td className="px-4 py-2.5 text-text-2 min-w-[200px]">{r.item}<span className="block text-[12px] text-muted">{r.project || ''}</span></td>
              <td className="px-4 py-2.5 text-text-2 whitespace-nowrap">{r.holder}</td>
              <td className="px-4 py-2.5 whitespace-nowrap">{manual ? <Day v={r.from} /> : <span className="inline-flex items-center gap-2"><Day v={r.from} /><ArrowRight size={13} className="text-muted" aria-hidden="true" /><b><Day v={r.to} /></b></span>}</td>
              <td className="px-4 py-2.5 whitespace-nowrap text-[13px] text-text-2">{manual && <Day v={r.to} />} {r.stage}{r.track ? ` · ${r.track}` : ''} <span className="text-muted">sub {fmtDay(r.sub)}</span></td>
              <td className="px-4 py-2.5">{!manual && <Badge tone={r.why === 'moved' ? 'accent' : r.why === 'adopt' ? 'muted' : 'info'}>{WHY[r.why]}</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DueReview({ project }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isPending, error } = useQuery({ queryKey: ['due-plan'], queryFn: () => api('/api/due-dates/plan') });
  const [q, setQ] = useState('');
  const [why, setWhy] = useState('all');
  const [sel, setSel] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [showManual, setShowManual] = useState(false);

  const match = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return r => (!project || r.projectId === project) && (!needle || [r.title, r.ref, r.item, r.project, r.holder].filter(Boolean).join(' ').toLowerCase().includes(needle));
  }, [q, project]);
  const rows = useMemo(() => (data?.changes || []).filter(r => match(r) && (why === 'all' || r.why === why)), [data, match, why]);
  const manual = useMemo(() => (data?.manual || []).filter(match), [data, match]);

  const apply = async list => {
    setBusy(true);
    let done = 0, failed = 0, left = list;
    try {
      // The server stops after ~8 s, so loop until everything asked for is written.
      while (left.length) {
        const r = await api('/api/due-dates/apply', { method: 'POST', body: { keys: left } });
        done += r.done.length; failed += r.failed.length;
        if (!r.done.length) break;
        const gone = new Set([...r.done, ...r.failed].map(x => `${x.db}:${x.id}`));
        left = left.filter(k => !gone.has(k));
      }
      toast.show(`Due date set on ${done} task${done === 1 ? '' : 's'} / action${done === 1 ? '' : 's'}${failed ? ` · ${failed} failed` : ''}`, failed ? { tone: 'danger' } : undefined);
    } catch (e) {
      toast.show(`Not applied: ${e.message}`, { tone: 'danger', ms: 8000 });
    } finally {
      setBusy(false);
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ['due-plan'] });
      qc.invalidateQueries({ queryKey: keys.snapshot('todo') });
      qc.invalidateQueries({ queryKey: keys.snapshot('actions') });
    }
  };

  if (isPending) return <Card className="p-4"><SkeletonRows rows={8} /></Card>;
  if (error) return <Card className="p-4 text-[14px] text-danger">Couldn’t work out the due dates: {error.message}</Card>;

  const picked = rows.filter(r => sel.has(key(r))).map(key);
  const counts = (data.changes || []).filter(match).reduce((m, r) => ({ ...m, [r.why]: (m[r.why] || 0) + 1 }), {});
  return (
    <div className="flex flex-col gap-3">
      <p className={cx('m-0 px-4 py-3 border border-line border-l-4 text-[13px]', data.mode === 'on' ? 'border-l-ok' : 'border-l-accent')}>{MODE_TEXT[data.mode] || MODE_TEXT.dry}</p>
      <p className="m-0 font-mono text-[12px] text-muted max-w-[110ch]">
        Open To Do tasks assigned to a DT and open actions with Ball in Court DT, on open items other than Design Coordination, are due on the item’s next DT delivery
        (the DT delivery for the next submission). A date you set by hand is left alone; clear it to hand it back to the programme.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} />
        <ToolbarSelect label="Why" value={why} onChange={setWhy} options={[{ value: 'all', label: 'Every reason' }, ...Object.entries(counts).map(([k, n]) => ({ value: k, label: `${WHY[k]} · ${n}` }))]} />
        <span className="ml-auto font-mono text-[12px] text-muted">{rows.length} to set · {manual.length} set by hand{data.noDate.length ? ` · ${data.noDate.length} with no DT delivery to come` : ''}</span>
        {picked.length > 0 && <Button variant="secondary" disabled={busy} onClick={() => apply(picked)}>{busy ? 'Applying…' : `Apply ${picked.length} selected`}</Button>}
        <Button disabled={busy || rows.length === 0} onClick={() => apply(rows.map(key))}>{busy ? 'Applying…' : `Apply all ${rows.length}`}</Button>
      </div>
      <Card>
        {rows.length === 0 ? <p className="m-0 p-6 text-center text-[14px] text-muted">Every DT task and action is on its item’s next DT delivery.</p> : <Rows rows={rows} sel={sel} setSel={setSel} />}
      </Card>
      {manual.length > 0 && (
        <Card>
          <button type="button" onClick={() => setShowManual(v => !v)} className="w-full px-4 py-3 text-left bg-transparent border-0 text-text-2 font-mono text-[12px] cursor-pointer">
            {showManual ? '▾' : '▸'} {manual.length} with a date set by hand (left alone)
          </button>
          {showManual && <Rows rows={manual} sel={sel} setSel={setSel} manual />}
        </Card>
      )}
    </div>
  );
}
