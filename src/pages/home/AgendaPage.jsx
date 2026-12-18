// Meeting agenda (Home outputs): pick project, party and meeting; the agenda is
// generated from the release schedule and the open RFIs, variations and actions.
// The preview is the email: what you see is what Copy pastes into Outlook/Gmail.
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Copy, Printer } from 'lucide-react';
import { PageShell, Card, SkeletonRows, useToast } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { copyRich } from '../../lib/emailTable.js';
import { agendaModel, agendaParties, agendaHtml, agendaText, agendaSections, uk } from '../../../hub-core/agenda.js';
import { addWD, toISO } from '../../../hub-core/programme/schedule.js';
import { useHomeModel, rememberProject } from './useHomeModel.js';

const MEETINGS = ['Design team', 'Client progress', 'Coordination', 'Internal', 'Site', 'Supplier'];
const AHEAD = [5, 10, 15, 20];
const BTN = 'min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer no-underline disabled:opacity-40';

export default function AgendaPage() {
  const [params, setParams] = useSearchParams();
  const setMany = useCallback(pairs => setParams(cur => {
    const n = new URLSearchParams(cur);
    for (const [k, v] of Object.entries(pairs)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);
  const party = params.get('party') || '';
  const meeting = params.get('meeting') || MEETINGS[0];
  const ahead = Number(params.get('ahead')) || 10;

  const { s, today, options, project, projectName, model, loading } = useHomeModel(params.get('project') || '');
  const [date, setDate] = useState('');
  const day = date || today;

  const parties = useMemo(() => (model ? agendaParties(model, s) : []), [model, s]);
  const agenda = useMemo(() => (model ? agendaModel({
    model, party, actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks,
    horizon: toISO(addWD(day, ahead)), date: day,
  }) : null), [model, party, s.actions, s.rfis, s.variations, s.tasks, day, ahead]);
  const opts = useMemo(() => ({ project: projectName, meeting }), [projectName, meeting]);
  const html = useMemo(() => (agenda ? agendaHtml(agenda, opts) : ''), [agenda, opts]);
  const sections = agenda ? agendaSections(agenda) : [];

  const toast = useToast();
  const copy = async () => {
    const ok = await copyRich(html, agendaText(agenda, opts));
    toast.show(ok ? 'Agenda copied: paste into your email' : 'Copy failed: select the preview and copy', ok ? {} : { tone: 'danger' });
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.show('Pop-up blocked: allow pop-ups to print', { tone: 'danger' }); return; }
    w.document.write(`<!doctype html><html><head><title>${meeting} agenda · ${projectName}</title><style>@page{margin:14mm}body{margin:0;background:#fff}</style></head><body>${html}</body></html>`);
    w.document.close(); w.focus(); w.print();
  };

  return (
    <PageShell
      title="Meeting agenda"
      subtitle={`${projectName} · from the release schedule, RFIs, variations and actions`}
      toolbar={<>
        <Link to={`/?project=${encodeURIComponent(project)}`} className={BTN}><ArrowLeft size={13} aria-hidden="true" /> Home</Link>
        <ToolbarSelect label="Project" value={project} onChange={v => { rememberProject(v); setMany({ project: v, party: '' }); }}
          options={options.length ? options : [{ value: '', label: 'Loading projects…' }]} />
        <ToolbarSelect label="Party" value={party} onChange={v => setMany({ party: v })}
          options={[{ value: '', label: 'All parties' }, ...parties.map(p => ({ value: p, label: p }))]} />
        <ToolbarSelect label="Meeting" value={meeting} onChange={v => setMany({ meeting: v })} options={MEETINGS.map(m => ({ value: m, label: m }))} />
        <ToolbarSelect label="Look ahead" value={String(ahead)} onChange={v => setMany({ ahead: v === '10' ? '' : v })}
          options={AHEAD.map(n => ({ value: String(n), label: `Look ahead ${n} WD` }))} />
        <label className="flex items-center gap-2 font-mono text-[12px] text-text-2">
          Date
          <input type="date" value={day} onChange={e => setDate(e.target.value)}
            className="min-h-11 px-2 bg-ground border border-line-strong text-text text-[13px] outline-none focus:border-accent" />
        </label>
        <span className="ml-auto flex items-center gap-2">
          <button type="button" onClick={copy} disabled={!agenda} className={BTN}><Copy size={13} aria-hidden="true" /> Copy for email</button>
          <button type="button" onClick={print} disabled={!agenda} className={BTN}><Printer size={13} aria-hidden="true" /> Print</button>
        </span>
      </>}
    >
      {loading || !agenda ? <Card className="p-4"><SkeletonRows rows={10} /></Card> : (
        <div className="grid gap-4 lg:grid-cols-[220px_1fr] items-start">
          <nav aria-label="Agenda sections" className="flex flex-col gap-1 lg:sticky lg:top-4">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mb-1">{party || 'All parties'} · {uk(day)}</span>
            {sections.length ? sections.map((x, i) => (
              <span key={x.key} className="flex justify-between gap-2 text-[13px] text-text-2 border-b border-line py-1.5">
                <span>{i + 1}. {x.title}</span><span className="font-mono text-muted">{x.rows.length}</span>
              </span>
            )) : <span className="text-[13px] text-muted">Nothing open for this party.</span>}
          </nav>
          {/* The email itself, on white as it will arrive */}
          <Card className="p-5 bg-white overflow-x-auto">
            <div className="text-[#1f2933]" dangerouslySetInnerHTML={{ __html: html }} />
          </Card>
        </div>
      )}
    </PageShell>
  );
}
