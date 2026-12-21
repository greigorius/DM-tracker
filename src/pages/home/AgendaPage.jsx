// Meeting agenda (Home outputs): pick project, party and meeting; the agenda is
// generated from the release schedule and the open RFIs, variations and actions.
// Rows open the item panel at the place to change it; Email opens the table
// pop-out (same as the DT / tracker email) to copy into Outlook/Gmail.
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mail } from 'lucide-react';
import { PageShell, Card, SkeletonRows } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { ReportEmailPopup } from '../../components/ReportEmailPopup.jsx';
import { agendaModel, agendaParties, agendaEmail, agendaSections, uk } from '../../../hub-core/agenda.js';
import { ItemPeek, useItemPeekParams } from './ItemPeek.jsx';
import { ReportView, SectionNav } from './ReportView.jsx';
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

  const hm = useHomeModel(params.get('project') || '');
  const { s, today, options, project, projectName, model, loading } = hm;
  const peek = useItemPeekParams(params, setParams);
  const [emailing, setEmailing] = useState(false);
  const [date, setDate] = useState('');
  const day = date || today;

  const parties = useMemo(() => (model ? agendaParties(model, s) : []), [model, s]);
  const agenda = useMemo(() => (model ? agendaModel({
    model, party, actions: s.actions, rfis: s.rfis, variations: s.variations, tasks: s.tasks,
    horizon: toISO(addWD(day, ahead)), date: day,
  }) : null), [model, party, s.actions, s.rfis, s.variations, s.tasks, day, ahead]);
  const sections = useMemo(() => (agenda ? agendaSections(agenda) : []), [agenda]);
  const build = useCallback(o => agendaEmail(agenda, { project: projectName, meeting, ...o }), [agenda, projectName, meeting]);
  const subject = `${meeting} meeting agenda${party ? ` · ${party}` : ''} · ${projectName.split(' - ')[0]} · ${uk(day)}`;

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
          <button type="button" onClick={() => setEmailing(true)} disabled={!agenda} className={BTN}><Mail size={13} aria-hidden="true" /> Email / print</button>
        </span>
      </>}
    >
      {loading || !agenda ? <Card className="p-4"><SkeletonRows rows={10} /></Card> : (
        <div className="grid gap-4 lg:grid-cols-[220px_1fr] items-start">
          <SectionNav label={`${party || 'All parties'} · ${uk(day)}`} sections={sections} empty="Nothing open for this party." />
          <ReportView sections={sections} empty="Nothing open for this party." openRow={peek}
            onOpen={r => peek.open(r.itemId, r.focus, r.rowId)} />
        </div>
      )}

      {emailing && agenda && (
        <ReportEmailPopup heading={`${meeting} agenda${party ? ` · ${party}` : ''}`} subject={subject} sections={sections} build={build}
          storeKey="agendaEmail" intro={`Hi all,\n\nPlease see below the agenda for the ${meeting.toLowerCase()} meeting on ${uk(day)}.`} onClose={() => setEmailing(false)} />
      )}
      <ItemPeek peek={peek} hm={hm} subtitle={projectName} />
    </PageShell>
  );
}
