// Weekly report (Home outputs): what was issued and returned in the week, the
// programme against baseline, next week's releases, blockers, RFIs/variations and
// actions. Rows open the item panel at the place to change it; Email opens the
// table pop-out (same as the DT / tracker email) to copy into Outlook/Gmail.
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mail } from 'lucide-react';
import { PageShell, Card, SkeletonRows } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { ReportEmailPopup } from '../../components/ReportEmailPopup.jsx';
import { weeklyModel, weeklyEmail, weeklySections, weeklySummary, uk } from '../../../hub-core/weekly.js';
import { ItemPeek, useItemPeekParams } from './ItemPeek.jsx';
import { ReportView, SectionNav } from './ReportView.jsx';
import { useHomeModel, rememberProject } from './useHomeModel.js';

const BTN = 'min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer no-underline disabled:opacity-40';
const AUDIENCES = [
  { value: 'client', label: 'For the client' },
  { value: 'internal', label: 'Internal (full detail)' },
];

export default function WeeklyPage() {
  const [params, setParams] = useSearchParams();
  const setMany = useCallback(pairs => setParams(cur => {
    const n = new URLSearchParams(cur);
    for (const [k, v] of Object.entries(pairs)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);
  const audience = params.get('audience') || 'client';

  const hm = useHomeModel(params.get('project') || '');
  const { s, today, options, project, projectName, clientName, model, revs, loading } = hm;
  const peek = useItemPeekParams(params, setParams);
  const [emailing, setEmailing] = useState(false);
  const [weekEnd, setWeekEnd] = useState('');
  const end = weekEnd || today;

  const weekly = useMemo(() => (model ? weeklyModel({
    model, revs, actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks,
    weekEnd: end, audience, client: clientName,
  }) : null), [model, revs, s.actions, s.rfis, s.variations, s.tasks, end, audience, clientName]);
  const sections = useMemo(() => (weekly ? weeklySections(weekly) : []), [weekly]);
  const build = useCallback(o => weeklyEmail(weekly, { project: projectName, ...o }), [weekly, projectName]);
  const subject = `Weekly design report · ${projectName.split(' - ')[0]} · w/e ${uk(end)}`;

  const sm = weekly?.summary;
  return (
    <PageShell
      title="Weekly report"
      subtitle={`${projectName} · week ending ${uk(end)}`}
      toolbar={<>
        <Link to={`/?project=${encodeURIComponent(project)}`} className={BTN}><ArrowLeft size={13} aria-hidden="true" /> Home</Link>
        <ToolbarSelect label="Project" value={project} onChange={v => { rememberProject(v); setMany({ project: v }); }}
          options={options.length ? options : [{ value: '', label: 'Loading projects…' }]} />
        <ToolbarSelect label="Audience" value={audience} onChange={v => setMany({ audience: v === 'client' ? '' : v })} options={AUDIENCES} />
        <label className="flex items-center gap-2 font-mono text-[12px] text-text-2">
          Week ending
          <input type="date" value={end} onChange={e => setWeekEnd(e.target.value)}
            className="min-h-11 px-2 bg-ground border border-line-strong text-text text-[13px] outline-none focus:border-accent" />
        </label>
        <span className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => setEmailing(true)} disabled={!weekly} className={BTN}><Mail size={13} aria-hidden="true" /> Email / print</button>
        </span>
      </>}
    >
      {loading || !weekly ? <Card className="p-4"><SkeletonRows rows={10} /></Card> : (
        <div className="grid gap-4 lg:grid-cols-[240px_1fr] items-start">
          <div className="flex flex-col gap-4 lg:sticky lg:top-[calc(var(--hub-top,0px)+16px)]">
            <aside aria-label="Week at a glance" className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mb-1">{uk(weekly.from)} – {uk(weekly.to)}</span>
              {[
                ['Drawings issued', sm.issued],
                ['Drawings returned', sm.returned],
                ['Lanes behind baseline', `${sm.behind} of ${sm.lanes}`],
                ['Production behind', sm.prodBehind ? `${sm.prodBehind} · worst +${sm.worst} WD` : 'none'],
                ['Out for review', sm.outstanding ? `${sm.outstanding} · oldest ${sm.oldest} WD` : 'none'],
                ['Due next week', sm.comingUp],
                ['Actions open', `${weekly.actions.open} · ${weekly.actions.overdue} overdue`],
              ].map(([k, v]) => (
                <span key={k} className="flex justify-between gap-2 text-[13px] text-text-2 border-b border-line py-1.5">
                  <span>{k}</span><span className="font-mono text-text">{v}</span>
                </span>
              ))}
              {audience === 'client' && <span className="mt-2 text-[12px] text-muted leading-snug">Items with DM or DT show as {clientName || 'the design team'}; actions are shown as counts.</span>}
            </aside>
            <SectionNav label="Sections" sections={sections} empty="Nothing this week." />
          </div>
          <div className="flex flex-col gap-4">
            <Card className="p-4 text-[14px] text-text-2 leading-relaxed">{weeklySummary(weekly)}</Card>
            <ReportView sections={sections} empty="Nothing this week." openRow={peek} onOpen={r => peek.open(r.itemId, r.focus, r.rowId)} />
          </div>
        </div>
      )}

      {emailing && weekly && (
        <ReportEmailPopup heading={`Weekly report · ${audience === 'client' ? 'client' : 'internal'}`} subject={subject} sections={sections} build={build} hasSummary
          storeKey={`weeklyEmail.${audience}`} intro={`Hi all,\n\nPlease see below this week's design report for ${projectName.split(' - ')[0]}.`} onClose={() => setEmailing(false)} />
      )}
      <ItemPeek peek={peek} hm={hm} subtitle={projectName} />
    </PageShell>
  );
}
