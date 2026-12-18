// Weekly report (Home outputs): what was issued and returned in the week, the
// programme against baseline, next week's releases, blockers, RFIs/variations and
// actions. The preview is the email: Copy pastes it into Outlook/Gmail.
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Copy, Printer } from 'lucide-react';
import { PageShell, Card, SkeletonRows, useToast } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { copyRich } from '../../lib/emailTable.js';
import { weeklyModel, weeklyHtml, weeklyText, uk } from '../../../hub-core/weekly.js';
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

  const { s, today, options, project, projectName, clientName, model, revs, loading } = useHomeModel(params.get('project') || '');
  const [weekEnd, setWeekEnd] = useState('');
  const end = weekEnd || today;

  const weekly = useMemo(() => (model ? weeklyModel({
    model, revs, actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks,
    weekEnd: end, audience, client: clientName,
  }) : null), [model, revs, s.actions, s.rfis, s.variations, s.tasks, end, audience, clientName]);
  const opts = useMemo(() => ({ project: projectName }), [projectName]);
  const html = useMemo(() => (weekly ? weeklyHtml(weekly, opts) : ''), [weekly, opts]);

  const toast = useToast();
  const copy = async () => {
    const ok = await copyRich(html, weeklyText(weekly, opts));
    toast.show(ok ? 'Report copied: paste into your email' : 'Copy failed: select the preview and copy', ok ? {} : { tone: 'danger' });
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.show('Pop-up blocked: allow pop-ups to print', { tone: 'danger' }); return; }
    w.document.write(`<!doctype html><html><head><title>Weekly design report · ${projectName} · ${uk(end)}</title><style>@page{margin:14mm}body{margin:0;background:#fff}</style></head><body>${html}</body></html>`);
    w.document.close(); w.focus(); w.print();
  };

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
          <button type="button" onClick={copy} disabled={!weekly} className={BTN}><Copy size={13} aria-hidden="true" /> Copy for email</button>
          <button type="button" onClick={print} disabled={!weekly} className={BTN}><Printer size={13} aria-hidden="true" /> Print</button>
        </span>
      </>}
    >
      {loading || !weekly ? <Card className="p-4"><SkeletonRows rows={10} /></Card> : (
        <div className="grid gap-4 lg:grid-cols-[220px_1fr] items-start">
          <aside aria-label="Week at a glance" className="flex flex-col gap-1 lg:sticky lg:top-4">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mb-1">{uk(weekly.from)} – {uk(weekly.to)}</span>
            {[
              ['Drawings issued', sm.issued],
              ['Drawings returned', sm.returned],
              ['Lanes behind baseline', `${sm.behind} of ${sm.lanes}`],
              ['Production behind', sm.prodBehind ? `${sm.prodBehind} · worst +${sm.worst} WD` : 'none'],
              ['Out for review', sm.outstanding ? `${sm.outstanding} · oldest ${sm.oldest} WD` : 'none'],
              ['Due next week', sm.comingUp],
            ].map(([k, v]) => (
              <span key={k} className="flex justify-between gap-2 text-[13px] text-text-2 border-b border-line py-1.5">
                <span>{k}</span><span className="font-mono text-text">{v}</span>
              </span>
            ))}
            {audience === 'client' && <span className="mt-2 text-[12px] text-muted leading-snug">Items with DM or DT show as {clientName || 'the design team'}; actions are shown as counts.</span>}
          </aside>
          {/* The email itself, on white as it will arrive */}
          <Card className="p-5 bg-white overflow-x-auto">
            <div className="text-[#1f2933]" dangerouslySetInnerHTML={{ __html: html }} />
          </Card>
        </div>
      )}
    </PageShell>
  );
}
