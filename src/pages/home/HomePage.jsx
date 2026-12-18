// Home (Hub overhaul, Dec 2026): the drawing release schedule for one project.
// Metric tiles across the top filter it; each row is an item lane, expandable to
// its drawings; clicking a row opens the item panel, where all editing happens.
// "On track" means meeting the baseline: slip is working days behind it.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Download, Pin, X } from 'lucide-react';
import { PageShell, Card, Badge, SkeletonRows, SidePeek, useToast, cx } from '../../components/ui/index.js';
import { ToolbarSelect, SearchBox } from '../../components/ui/table.jsx';
import { useBootstrap, useSnapshots } from '../../hooks/hub.js';
import { useProgrammeDates } from '../../hooks/programmeDates.js';
import { useBriefData } from '../brief/shared.jsx';
import { ItemPanel } from '../items/ItemPanel.jsx';
import { bicContext } from '../../../hub-core/item-bic.js';
import { buildDrawingRevs } from '../../../hub-core/drawingRevs.js';
import { homeModel, filterLanes } from '../../../hub-core/home.js';
import { revisedRows } from '../../../hub-core/programme/revised.js';
import { fmt } from '../../../hub-core/programme/view.js';

const HOME_DBS = ['tasks', 'drawings', 'submissions', 'programme', 'projects', 'variations', 'rfis', 'actions', 'team', 'todo'];
const LAST_PROJECT = 'hub.home.project';
const SORTS = [
  { value: '', label: 'Sort: item' },
  { value: 'next', label: 'Sort: next release' },
  { value: 'slip', label: 'Sort: most behind' },
];
const TONE_TEXT = { danger: 'text-danger', ok: 'text-ok', accent: 'text-accent', info: 'text-info', muted: 'text-text' };

const remember = v => { try { localStorage.setItem(LAST_PROJECT, v); } catch { /* storage off */ } };
const recall = () => { try { return localStorage.getItem(LAST_PROJECT) || ''; } catch { return ''; } };

function Slip({ v, reissue, size = 'md' }) {
  if (reissue) return <span className="font-mono text-[12px] text-muted" title="A reissue has no baseline of its own">reissue</span>;
  if (v == null) return <span className="font-mono text-[12px] text-muted" title="No baseline for this date">—</span>;
  const cls = v > 0 ? 'text-danger font-semibold' : 'text-ok';
  return <span className={cx('font-mono tabular-nums', size === 'sm' ? 'text-[12px]' : 'text-[13px]', cls)}>{v > 0 ? `+${v}` : v === 0 ? '0' : v}</span>;
}

function Tile({ m, on, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} title={on ? 'Show all lanes' : `Show only: ${m.label}`}
      className={cx('flex flex-col items-start gap-1 p-3 min-h-[92px] border text-left cursor-pointer outline-none focus-visible:border-accent',
        on ? 'bg-surface-hi border-accent' : 'bg-surface border-line hover:border-line-strong')}>
      <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted leading-tight">{m.label}</span>
      <span className={cx('text-[26px] font-semibold leading-none tabular-nums', TONE_TEXT[m.tone] || 'text-text')}>{m.value}</span>
      <span className="text-[12px] text-text-2 leading-tight">{m.sub}</span>
    </button>
  );
}

// The lane's next release with the revision its drawings will carry
function nextRev(lane) {
  if (!lane.next) return null;
  const st = lane.next.stage === 'PRD' ? 'PRD' : lane.next.stage;
  const hit = lane.drawings.filter(d => d.next && (d.next.stage === st || (st === 'A4.5' && d.next.stage === 'PRD'))).sort((a, b) => a.next.date.localeCompare(b.next.date))[0];
  return hit?.next.rev || null;
}

function DrawingRows({ lane }) {
  if (!lane.drawings.length) return <tr><td colSpan={9} className="px-4 py-3 text-[13px] text-muted bg-ground">No drawings on this lane.</td></tr>;
  const head = (
    <tr key="head" className="bg-ground border-b border-line/60 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
      <td className="pl-10 pr-3 pt-2 pb-1">Drawing</td><td className="px-3 pt-2 pb-1">Title</td>
      <td className="px-3 pt-2 pb-1" colSpan={2}>Last issue</td><td className="px-3 pt-2 pb-1">Out with client</td>
      <td className="px-3 pt-2 pb-1" colSpan={4}>Next issue</td>
    </tr>
  );
  return [head, ...lane.drawings.map(d => (
    <tr key={d.id} className="bg-ground border-b border-line/60 text-[13px]">
      <td className="pl-10 pr-3 py-2 font-mono text-[12px] whitespace-nowrap">{d.no}</td>
      <td className="px-3 py-2 text-text-2 max-w-[280px] truncate" title={d.name}>{d.name || '—'}</td>
      <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap" colSpan={2}>
        {d.last ? <>{d.last.stage} {d.last.rev || ''} · {fmt(d.last.date)}{d.last.grade && <> · <b>{d.last.grade}</b></>}</> : <span className="text-muted">not issued</span>}
      </td>
      <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap">
        {d.awaiting ? <span className={d.waitingDays > 15 ? 'text-danger' : 'text-text-2'}>out {d.waitingDays} WD{d.awaiting.due ? ` · back ${fmt(d.awaiting.due)}` : ''}</span> : ''}
      </td>
      <td className="px-3 py-2 font-mono text-[12px] whitespace-nowrap" colSpan={4}>
        {d.next ? <><i>{fmt(d.next.date)}</i> {d.next.stage} {d.next.rev || ''}{d.next.note && <span className="text-muted"> · {d.next.note}</span>}</> : <span className="text-muted">nothing due</span>}
      </td>
    </tr>
  ))];
}

export default function HomePage() {
  const [params, setParams] = useSearchParams();
  // One URL update per change: separate setParams calls in the same tick overwrite each other
  const setMany = useCallback((pairs, replace = true) => setParams(cur => {
    const n = new URLSearchParams(cur);
    for (const [k, v] of Object.entries(pairs)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace }), [setParams]);
  const setP = useCallback((k, v, replace = true) => setMany({ [k]: v }, replace), [setMany]);
  const metric = params.get('f') || '', sort = params.get('sort') || '', open = params.get('item') || '';
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());

  const { data: s, isPending } = useSnapshots(HOME_DBS);
  const dates = useProgrammeDates();
  const d = useBriefData('');
  const { data: boot } = useBootstrap();
  const today = dates.today;

  // One project at a time: the URL's, else the last used, else the one with most live items
  const options = d.projectOptions || [];
  const project = params.get('project') || recall() || options.slice().sort((a, b) => (parseInt(b.label.match(/\((\d+)\)$/)?.[1], 10) || 0) - (parseInt(a.label.match(/\((\d+)\)$/)?.[1], 10) || 0))[0]?.value || '';
  useEffect(() => { if (project) remember(project); }, [project]);

  const revs = useMemo(() => (dates.ctx ? buildDrawingRevs({
    drawings: s.drawings, submissions: s.submissions, programmeRows: s.programme, tasks: s.tasks,
    projects: s.projects, variations: s.variations, rfis: s.rfis, today,
  }) : new Map()), [dates.ctx, s.drawings, s.submissions, s.programme, s.tasks, s.projects, s.variations, s.rfis, today]);
  const model = useMemo(() => (dates.ctx && project ? homeModel({ ctx: dates.ctx, tasks: s.tasks, revs, actions: s.actions, team: s.team, projectId: project, today }) : null),
    [dates.ctx, project, s.tasks, revs, s.actions, s.team, today]);

  const lanes = useMemo(() => {
    if (!model) return [];
    const list = filterLanes(model, { metric, q });
    if (sort === 'next') return [...list].sort((a, b) => (a.next?.date || '9999').localeCompare(b.next?.date || '9999'));
    if (sort === 'slip') return [...list].sort((a, b) => Math.max(b.production?.slip ?? -999, b.next?.slip ?? -999) - Math.max(a.production?.slip ?? -999, a.next?.slip ?? -999));
    return list;
  }, [model, metric, q, sort]);

  const toggle = key => setExpanded(cur => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const allOpen = lanes.length > 0 && lanes.every(l => expanded.has(l.key));

  // Item panel (the Items page's), in a side peek
  const bicCtx = useMemo(() => bicContext(d.all), [d.all]);
  const openItem = open ? d.all.tasks.find(t => t.id === open) : null;

  // Revised programme for issue: this project's items, one row per lane
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const pname = options.find(o => o.value === project)?.label.replace(/\s*\(\d+\)$/, '') || 'Project';
  const exportRevised = async () => {
    if (!dates.ctx || !model) return;
    setExporting(true);
    try {
      const ids = new Set(model.lanes.map(l => l.itemId));
      const rows = revisedRows(dates.ctx, s.tasks.filter(t => ids.has(t.id)).sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true })), today);
      const { exportRevisedXlsx } = await import('../items/revisedXlsx.js');
      await exportRevisedXlsx({
        rows, today, hasClient: rows.some(r => r.client), title: `${pname} — Revised design programme`,
        filename: `${today.slice(2).replace(/-/g, '')}_${(pname.split(' - ')[0] || 'Programme').replace(/[^\w-]+/g, '_')}_Revised_Programme.xlsx`,
      });
      toast.show(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'}`);
    } catch (e) { toast.show(`Export failed: ${e.message}`, { tone: 'danger' }); } finally { setExporting(false); }
  };

  const loading = isPending || dates.isPending || d.isPending;
  const active = model?.metrics.find(m => m.key === metric);

  return (
    <PageShell
      title="Home"
      subtitle={project ? `${pname} · drawing release schedule against baseline` : 'Drawing release schedule'}
      toolbar={<>
        <ToolbarSelect label="Project" value={project} onChange={v => { remember(v); setMany({ project: v, f: '', item: '' }); setExpanded(new Set()); }}
          options={options.length ? options : [{ value: '', label: 'Loading projects…' }]} />
        <ToolbarSelect label="Sort" value={sort} onChange={v => setP('sort', v)} options={SORTS} />
        <SearchBox value={q} onChange={setQ} placeholder="Item, lane or drawing" />
        <span className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => setExpanded(allOpen ? new Set() : new Set(lanes.map(l => l.key)))} disabled={!lanes.length}
            className="min-h-11 px-3 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer disabled:opacity-40">
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
          <button type="button" onClick={exportRevised} disabled={exporting || !model} title="Excel of this project's programme dates, one row per lane, for issue"
            className="min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer disabled:opacity-40">
            <Download size={13} aria-hidden="true" /> {exporting ? 'Exporting…' : 'Revised programme'}
          </button>
        </span>
      </>}
    >
      {loading || !model ? <Card className="p-4"><SkeletonRows rows={10} /></Card> : (
        <>
          <section aria-label="Delivery metrics" className="grid gap-2 grid-cols-2 sm:grid-cols-4 xl:grid-cols-7">
            {model.metrics.map(m => <Tile key={m.key} m={m} on={metric === m.key} onClick={() => setP('f', metric === m.key ? '' : m.key)} />)}
          </section>

          <Card className="overflow-x-auto">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
              <h2 className="m-0 font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-text-2">Release schedule</h2>
              <span className="font-mono text-[12px] text-muted">{lanes.length} of {model.lanes.length} lanes · slip in working days vs baseline · <i>italic</i> = forecast</span>
              {active && (
                <button type="button" onClick={() => setP('f', '')} className="ml-auto min-h-9 px-2 inline-flex items-center gap-1 border border-accent text-accent bg-transparent font-mono text-[12px] cursor-pointer">
                  {active.label} <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            {!lanes.length ? <p className="m-0 px-4 py-6 text-[14px] text-muted">No lanes match.</p> : (
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="text-left font-mono text-[11px] uppercase tracking-[0.08em] text-muted border-b border-line">
                    <th className="px-4 py-2 font-normal">Item / lane</th>
                    <th className="px-3 py-2 font-normal">Next release</th>
                    <th className="px-3 py-2 font-normal">Baseline</th>
                    <th className="px-3 py-2 font-normal text-right">Slip</th>
                    <th className="px-3 py-2 font-normal">Out with client</th>
                    <th className="px-3 py-2 font-normal">Production</th>
                    <th className="px-3 py-2 font-normal text-right">Slip</th>
                    <th className="px-3 py-2 font-normal">Sits with</th>
                    <th className="px-3 py-2 font-normal">Blocker</th>
                  </tr>
                </thead>
                <tbody>
                  {lanes.map(l => {
                    const isOpen = expanded.has(l.key), rev = nextRev(l);
                    const late = l.behind || l.overdue;
                    return (
                      <Fragment key={l.key}>
                        <tr onClick={() => setP('item', l.itemId, false)} className={cx('border-b border-line cursor-pointer hover:bg-surface-hi', open === l.itemId && 'bg-surface-hi')}>
                          <td className="px-4 py-2.5 min-w-[260px]">
                            <span className="flex items-start gap-2">
                              <button type="button" onClick={e => { e.stopPropagation(); toggle(l.key); }} aria-expanded={isOpen}
                                aria-label={`${isOpen ? 'Hide' : 'Show'} drawings for ${l.item}${l.track ? ` ${l.track}` : ''}`}
                                className="shrink-0 -ml-1 min-h-8 min-w-8 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer">
                                {isOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                              </button>
                              <span className="flex flex-col gap-1 min-w-0">
                                <span className={cx('font-semibold leading-snug', late && 'text-danger')}>{l.item}</span>
                                <span className="flex flex-wrap items-center gap-1.5">
                                  {l.multi && <Badge tone={l.track ? 'info' : 'muted'}>{l.track || 'Main'}</Badge>}
                                  <span className="font-mono text-[11px] text-muted">{l.drawings.length} dwg{l.drawings.length === 1 ? '' : 's'}</span>
                                  {l.overdue && <Badge tone="danger">Overdue</Badge>}
                                  {l.next?.conflict > 0 && <Badge tone="danger">{l.next.conflict} WD short</Badge>}
                                </span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {l.next ? (
                              <span className="flex flex-col">
                                <span className="font-mono text-[13px]"><i>{fmt(l.next.date)}</i>{l.next.pinned && <Pin size={11} className="inline ml-1 text-accent" aria-label="pinned" />}</span>
                                <span className="font-mono text-[11px] text-muted">{l.next.label}{rev ? ` ${rev}` : ''}{l.next.reissue ? ' · reissue' : ''}</span>
                              </span>
                            ) : <span className="font-mono text-[12px] text-muted">all issued</span>}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[13px] text-text-2 whitespace-nowrap">{l.next?.baseline ? fmt(l.next.baseline) : '—'}</td>
                          <td className="px-3 py-2.5 text-right"><Slip v={l.next?.slip} reissue={l.next?.reissue} /></td>
                          <td className="px-3 py-2.5 font-mono text-[12px] whitespace-nowrap">
                            {l.awaiting ? <span className="flex flex-col"><span>{l.awaiting.stage} since {fmt(l.awaiting.since)}</span>{l.awaiting.due && <span className="text-muted">back <i>{fmt(l.awaiting.due)}</i></span>}</span> : <span className="text-muted">—</span>}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[13px] whitespace-nowrap">
                            {l.production?.date ? <>{l.production.actual ? fmt(l.production.date) : <i>{fmt(l.production.date)}</i>}{l.production.pinned && <Pin size={11} className="inline ml-1 text-accent" aria-label="pinned" />}</> : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right"><Slip v={l.production?.slip} /></td>
                          <td className="px-3 py-2.5 text-[13px] text-text-2 whitespace-nowrap">{l.bic || '—'}</td>
                          <td className="px-3 py-2.5 text-[13px] text-text-2 max-w-[300px]">
                            <span className="line-clamp-2" title={l.blocker || l.reissueReason}>{l.blocker || (l.reissueReason ? `Reissue: ${l.reissueReason}` : '—')}</span>
                          </td>
                        </tr>
                        {isOpen && <DrawingRows lane={l} />}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      {openItem && (
        <SidePeek wide title={openItem.title || 'Item'} subtitle={pname} onClose={() => setP('item', '', false)}>
          <ItemPanel key={openItem.id} item={openItem} d={d} prog={null} todos={s.todo || []} lookups={boot?.lookups || {}} bicCtx={bicCtx} isCoord={false} dates={dates} />
        </SidePeek>
      )}
    </PageShell>
  );
}
