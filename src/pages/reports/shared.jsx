// Shared by the Reports pages (Project summary, Agendas, Time): one project's records, its
// programme views and the latest Current position run, plus small controls.
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../../components/ui/index.js';
import { useSnapshots, useBootstrap, usePositions } from '../../hooks/hub.js';
import { programmeContext } from '../../../hub-core/programme/item-forecast.js';
import { datesItemViews } from '../../../hub-core/programme/dates-view.js';
import { projectData } from '../../../hub-core/meeting-reports.js';
import { londonToday } from '../../../hub-core/derive.js';

const DBS = ['tasks', 'actions', 'rfis', 'variations', 'submissions', 'drawings', 'projects', 'clients', 'team', 'suppliers', 'todo', 'programme', 'activity'];

export function useReportData(projectId) {
  const { data, isPending } = useSnapshots(DBS);
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const pos = usePositions(projectId);
  const project = data.projects.find(p => p.id === projectId) || null;
  const customer = (project?.clientIds || []).map(id => data.clients.find(c => c.id === id)?.title).find(Boolean) || '';
  const views = useMemo(() => {
    if (isPending || !projectId) return [];
    try {
      const ctx = programmeContext(data);
      return datesItemViews(ctx, data.tasks.filter(t => !t.archived && t.projectId === projectId), today);
    } catch (err) { console.error('[reports] programme', err); return []; }
  }, [data, isPending, projectId, today]);
  const d = useMemo(() => (isPending || !projectId ? null : projectData(data, projectId, { positions: pos.data?.items ? pos.data : null, views, today, customer })),
    [data, isPending, projectId, pos.data, views, today, customer]);
  return { d, data, views, isPending, today, project, customer, positions: pos.data };
}

const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
export const ukDay = dm;

/** Tabs-as-buttons (the same look as the Brief's view switch). */
export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-line">
      {options.map(o => (
        <button key={o.id} type="button" role="tab" aria-selected={value === o.id} onClick={() => onChange(o.id)} title={o.title}
          className={cx('min-h-11 px-4 border-0 border-b-2 -mb-px font-mono text-[12px] uppercase tracking-[0.1em] cursor-pointer', value === o.id ? 'bg-surface-hi text-text border-accent' : 'bg-transparent text-muted border-transparent hover:text-text-2')}>{o.label}</button>
      ))}
    </div>
  );
}

export const chip = on => cx('min-h-9 px-3 border text-[12px] cursor-pointer', on ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-text-2 hover:text-text');

export function PickProject() {
  return <p className="m-0 p-6 border border-line text-[14px] text-text-2">Pick a project in the toolbar.</p>;
}

/** Where the position and blocker lines came from. */
export function PositionsNote({ positions }) {
  if (!positions || positions.none || !positions.items) {
    return <p className="m-0 text-[12px] text-muted">Positions and blockers come from <Link to="/inbox/position" className="text-info">Inbox › Current position</Link>. It hasn't been run for this project, so items show their Notion blocker only.</p>;
  }
  return <p className="m-0 text-[12px] text-muted">Positions as at {dm(positions.asOf)}, from <Link to="/inbox/position" className="text-info">Inbox › Current position</Link> (update or correct lines there).</p>;
}
