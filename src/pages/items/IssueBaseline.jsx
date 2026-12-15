// Issue Baseline (Workspace › Items toolbar): the listed items' dates, as this page shows
// them, become the baseline. Preview first (same pure plan the server writes), then issue.
import { useMemo, useState } from 'react';
import { SidePeek, Button, useToast } from '../../components/ui/index.js';
import { baselinePlan, defaultBaselineRef } from '../../../hub-core/programme/baseline.js';
import { useIssueBaseline } from '../../hooks/programmeDates.js';
import { fmt } from '../../../hub-core/programme/view.js';

export function IssueBaselinePeek({ ctx, items, today, projectName, onClose }) {
  const [ref, setRef] = useState(defaultBaselineRef(today));
  const [progress, setProgress] = useState(null);
  const toast = useToast();
  const issue = useIssueBaseline();
  const plan = useMemo(() => (ctx ? baselinePlan(ctx, items, { today, ref }) : null), [ctx, items, today, ref]);
  const groups = useMemo(() => {
    const m = new Map();
    for (const w of plan?.writes || []) {
      const k = `${w.itemId}::${w.track}`;
      if (!m.has(k)) m.set(k, { item: w.item, track: w.track, lines: [] });
      m.get(k).lines.push(w);
    }
    return [...m.values()];
  }, [plan]);

  const go = () => issue.mutate({ itemIds: [...new Set(plan.writes.map(w => w.itemId))], ref, onProgress: (d, left) => setProgress({ d, left }) }, {
    onSuccess: r => {
      toast.show(`Baseline "${r.ref}" issued: ${r.done} stage date${r.done === 1 ? '' : 's'}${r.failed.length ? ` · ${r.failed.length} failed` : ''}`, r.failed.length ? { tone: 'danger', ms: 8000 } : undefined);
      if (!r.failed.length) onClose();
    },
    onError: e => toast.show(`Baseline not issued: ${e.message}`, { tone: 'danger', ms: 8000 }),
  });

  return (
    <SidePeek title="Issue baseline" subtitle={projectName} count={plan ? `${plan.writes.length} stage date${plan.writes.length === 1 ? '' : 's'}` : null} onClose={onClose}>
      <p className="m-0 text-[14px] text-text-2 max-w-[65ch]">
        The dates this page shows for the listed items become the baseline that RAG and variance are measured against, replacing the client programme baseline.
        Stages already issued keep their baseline. Each item gets an activity entry.
      </p>
      <label className="flex flex-col gap-1.5">
        <span className="font-mono text-[12px] text-muted">Baseline ref</span>
        <input value={ref} onChange={e => setRef(e.target.value)} maxLength={120}
          className="min-h-11 px-3 bg-ground border border-line-strong text-[16px] outline-none focus:border-accent" />
      </label>
      {!plan ? <p className="m-0 text-muted text-[14px]">Programme dates are still loading.</p>
        : !plan.writes.length ? <p className="m-0 text-muted text-[14px]">Nothing to change: the listed items are already on this baseline, or have no dates still to issue.</p>
        : (
          <div className="flex flex-col gap-3">
            <span className="font-mono text-[12px] text-muted">{plan.items} item{plan.items === 1 ? '' : 's'} · {plan.tracks} track{plan.tracks === 1 ? '' : 's'} · baseline → new date</span>
            {groups.map(g => (
              <section key={`${g.item}::${g.track}`} className="flex flex-col gap-1 border-l-2 border-line pl-3">
                <span className="text-[14px] font-semibold">{g.item}{g.track ? <span className="font-mono text-[12px] font-normal text-muted"> · {g.track}</span> : null}</span>
                {g.lines.map(w => (
                  <span key={w.rowId} className="font-mono text-[12px] text-text-2">
                    {w.stage} <span className="text-muted">{w.from ? fmt(w.from, true) : 'none'}</span> → {fmt(w.to, true)}
                  </span>
                ))}
              </section>
            ))}
          </div>
        )}
      <div className="flex items-center gap-3 sticky bottom-0 bg-ground py-3 border-t border-line">
        <Button onClick={go} disabled={!plan?.writes.length || issue.isPending}>
          {issue.isPending ? `Issuing… ${progress ? `${progress.d} done` : ''}` : 'Issue baseline'}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={issue.isPending}>Cancel</Button>
      </div>
    </SidePeek>
  );
}
