// Reports › Agendas: the project's open records cut for the meeting you're in. Pick the meeting
// at the top; sections can be switched off; Copy agenda pastes it into an email or the invite.
//   Design team · M&E coordination · Customer · DT meeting   (hub-core/meeting-reports.js)
import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { SkeletonRows } from '../../components/ui/index.js';
import { ToolbarButton } from '../../components/ui/table.jsx';
import { TablePopup, SectionsView } from '../../components/TablePopup.jsx';
import { useStored } from '../brief/shared.jsx';
import { AGENDAS, agenda } from '../../../hub-core/meeting-reports.js';
import { useReportData, PickProject, PositionsNote, Segmented, chip, ukDay } from './shared.jsx';

export default function AgendasPage() {
  const { project } = useOutletContext();
  const r = useReportData(project);
  const [kind, setKind] = useStored('hub.reports.agenda', 'dtm');
  const meta = AGENDAS.find(a => a.id === kind) || AGENDAS[0];
  if (!project) return <PickProject />;
  if (r.isPending || !r.d) return <SkeletonRows rows={10} />;
  // keyed by meeting, so each keeps its own section and column choices
  return <Agenda key={meta.id} r={r} meta={meta} setKind={setKind} />;
}

function Agenda({ r, meta, setKind }) {
  const nav = useNavigate();
  const kind = meta.id;
  const [offStored, setOffStored] = useStored(`hub.reports.agenda.${kind}.off`, '');
  const [popup, setPopup] = useState(false);

  const all = agenda(meta.id, r.d);
  const off = new Set(String(offStored || '').split(',').filter(Boolean));
  const toggle = id => { const s = new Set(off); if (s.has(id)) s.delete(id); else s.add(id); setOffStored([...s].join(',')); };
  const sections = all.filter(s => !off.has(s.id)).map((s, i) => ({ ...s, heading: `${i + 1}. ${s.heading}` }));
  const count = s => s.groups.reduce((n, g) => n + g.rows.length, 0);
  const name = r.project?.title || 'Project';

  return (
    <div className="flex flex-col gap-3">
      <Segmented label="Meeting" value={meta.id} onChange={setKind} options={AGENDAS.map(a => ({ id: a.id, label: a.label, title: `${a.who}: ${a.focus}` }))} />
      <p className="m-0 text-[13px] text-text-2"><strong className="font-semibold text-text">{meta.who}.</strong> {meta.focus}.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mr-1">Sections</span>
        {all.map(s => <button key={s.id} type="button" aria-pressed={!off.has(s.id)} onClick={() => toggle(s.id)} className={chip(!off.has(s.id))}>{s.heading}<span className="ml-1.5 font-mono text-[11px] text-muted">{count(s)}</span></button>)}
        <ToolbarButton className="ml-auto" onClick={() => setPopup(true)}><Copy size={14} aria-hidden="true" /> Copy agenda…</ToolbarButton>
      </div>
      <PositionsNote positions={r.positions} />
      <SectionsView sections={sections} onRow={row => nav(`/?item=${row._id}`)} />
      {popup && (
        <TablePopup sections={sections} label={`${meta.label} agenda`} heading={name} subtitle={ukDay(r.today)} storeKey={`agenda-${kind}`}
          intro={`Hi all,\n\nPlease find the agenda for the ${meta.label.toLowerCase()} meeting below.`} onClose={() => setPopup(false)} />
      )}
    </div>
  );
}
