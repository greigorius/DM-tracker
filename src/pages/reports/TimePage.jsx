// Reports › Time: hours against allocation for the project (contract vs variation), by item and
// by week, and the programme movements behind them — for the DM and his customer.
// Timesheet entries are copied into the Hub in the background (hub-core/hours.js).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw } from 'lucide-react';
import { SkeletonRows } from '../../components/ui/index.js';
import { ToolbarButton } from '../../components/ui/table.jsx';
import { TablePopup, SectionsView } from '../../components/TablePopup.jsx';
import { api } from '../../lib/api.js';
import { useStored } from '../brief/shared.jsx';
import { timeReport, WHO } from '../../../hub-core/time-report.js';
import { useReportData, PickProject, chip, ukDay } from './shared.jsx';

const REFRESH_AFTER_MS = 60 * 60_000;
const key = p => ['hours', p];
const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');

function useHours(projectId) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key(projectId), enabled: !!projectId,
    queryFn: ({ signal }) => api(`/api/hours?project=${encodeURIComponent(projectId)}`, { signal }),
    refetchInterval: x => (x.state.data?.running ? 5000 : false),
  });
  const run = useMutation({
    mutationFn: full => api('/api/hours/refresh', { method: 'POST', body: { projectId, full } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(projectId) }),
  });
  return { ...q, run };
}

function Controls({ who, setWho, live, setLive }) {
  return (
    <>
      {WHO.map(w => <button key={w.id} type="button" aria-pressed={who === w.id} onClick={() => setWho(w.id)} className={chip(who === w.id)}>{w.label}</button>)}
      <span className="mx-1 w-px h-6 bg-line" />
      <button type="button" aria-pressed={live} onClick={() => setLive(!live)} className={chip(live)}>Live items only</button>
    </>
  );
}

export default function TimePage() {
  const { project } = useOutletContext();
  const nav = useNavigate();
  const r = useReportData(project);
  const hrs = useHours(project);
  const [who, setWho] = useStored('hub.reports.time.who', 'all');
  const [liveS, setLiveS] = useStored('hub.reports.time.live', '');
  const [offS, setOffS] = useStored('hub.reports.time.off', '');
  const [popup, setPopup] = useState(false);
  const doc = hrs.data;
  // first visit, or a copy over an hour old: refresh it in the background
  const { mutate, isPending: starting } = hrs.run;
  useEffect(() => {
    if (!doc || !project || doc.running || doc.error || starting) return;
    if (doc.none || !doc.fetchedAt || Date.now() - Date.parse(doc.fetchedAt) > REFRESH_AFTER_MS) mutate(false);
  }, [doc, project, starting, mutate]);

  const live = liveS === '1';
  const sections = useMemo(() => (!r.d ? [] : timeReport({ items: r.d.items, entries: doc?.rows || [], variations: r.data.variations, team: r.data.team, views: r.views, today: r.today, who, liveOnly: live })),
    [r.d, r.data, r.views, r.today, doc?.rows, who, live]);
  if (!project) return <PickProject />;
  if (r.isPending || !r.d || hrs.isPending) return <SkeletonRows rows={10} />;

  const off = new Set(String(offS || '').split(',').filter(Boolean));
  const toggle = id => { const s = new Set(off); if (s.has(id)) s.delete(id); else s.add(id); setOffS([...s].join(',')); };
  const shown = sections.filter(s => !off.has(s.id));
  const ctl = { who, setWho, live, setLive: v => setLiveS(v ? '1' : '') };
  const name = r.project?.title || 'Project';
  const busy = doc?.running || hrs.run.isPending;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Controls {...ctl} />
        <span className="mx-1 w-px h-6 bg-line" />
        {sections.map(s => <button key={s.id} type="button" aria-pressed={!off.has(s.id)} onClick={() => toggle(s.id)} className={chip(!off.has(s.id))}>{s.heading}</button>)}
        <ToolbarButton className="ml-auto" onClick={() => setPopup(true)}><Copy size={14} aria-hidden="true" /> Copy table…</ToolbarButton>
      </div>
      <p className="m-0 flex flex-wrap items-center gap-2 text-[12px] text-muted">
        {doc?.none && !busy ? 'Timesheets not copied yet.' : busy ? 'Reading timesheets from Notion…' : `${(doc?.rows || []).length.toLocaleString('en-GB')} timesheet entries, read ${when(doc?.fetchedAt)}.`}
        {doc?.error && <span className="text-danger">Last refresh failed: {doc.error}</span>}
        <button type="button" disabled={busy} onClick={() => hrs.run.mutate(false)} className="min-h-9 px-2 inline-flex items-center gap-1.5 bg-transparent border border-line-strong text-text-2 text-[12px] cursor-pointer disabled:opacity-40"><RefreshCw size={13} className={busy ? 'animate-spin' : ''} aria-hidden="true" /> Refresh</button>
      </p>
      <SectionsView sections={shown} onRow={row => nav(`/?item=${row._id}`)} />
      {popup && (
        <TablePopup sections={shown} label="Time and programme" heading={name} subtitle={ukDay(r.today)} storeKey="time"
          intro={`Hi,\n\nPlease see below the hours to date against allocation on ${name}, and where the programme is moving.`}
          extra={<Controls {...ctl} />} onClose={() => setPopup(false)} />
      )}
    </div>
  );
}
