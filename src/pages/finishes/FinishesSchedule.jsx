// Registers › Finishes › By Finish Ref / By Spec Ref: the finishes schedule for one project, in the
// layout of the schedule issued to the client (hub-core/finishes-schedule.js). The header block's
// numbers aren't in Notion, so they're typed once per project and kept in this browser.
import { useMemo, useState } from 'react';
import { Copy, Download, Pencil } from 'lucide-react';
import { PageShell, SkeletonRows, cx, useToast } from '../../components/ui/index.js';
import { ToolbarSelect, ToolbarButton, SearchBox } from '../../components/ui/table.jsx';
import { TablePopup, SectionsView } from '../../components/TablePopup.jsx';
import { useSnapshots, useBootstrap } from '../../hooks/hub.js';
import { useStored } from '../brief/shared.jsx';
import { londonToday } from '../../../hub-core/derive.js';
import { byFinish, bySpec, listed, STATUS_KEY, NOTES } from '../../../hub-core/finishes-schedule.js';
import { exportSchedule } from './scheduleExport.js';

export const VIEWS = [{ id: 'finish', label: 'By Finish Ref' }, { id: 'spec', label: 'By Spec Ref' }, { id: 'register', label: 'Register' }];
const STATUS = [['all', 'All'], ['open', 'Not yet A'], ['missing', 'Not submitted']];
const TONE = { A: 'green', B: '', 'Awaiting Approval': 'amber', 'Not Submitted': 'red' };
const dots = iso => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '');
const bare = id => String(id || '').replace(/-/g, '').toLowerCase();

export function useFinishesView() {
  return useStored('hub.finishes.view', 'finish');
}

export function FinishesViewSwitch({ value, onChange }) {
  return (
    <div role="tablist" aria-label="Finishes view" className="flex flex-wrap border-b border-line">
      {VIEWS.map(v => (
        <button key={v.id} type="button" role="tab" aria-selected={value === v.id} onClick={() => onChange(v.id)}
          className={cx('min-h-11 px-4 border-0 border-b-2 -mb-px font-mono text-[12px] uppercase tracking-[0.1em] cursor-pointer', value === v.id ? 'bg-surface-hi text-text border-accent' : 'bg-transparent text-muted border-transparent hover:text-text-2')}>{v.label}</button>
      ))}
    </div>
  );
}

const FINISH_COLS = [
  { key: 'ref', label: 'CAD Ref', width: 110, bold: true, fixed: true, nowrap: true },
  { key: 'material', label: 'Material', width: 110 },
  { key: 'supplier', label: 'Supplier', width: 110 },
  { key: 'product', label: 'Product / Colour', width: 170 },
  { key: 'spec', label: 'Specification' },
  { key: 'usedOn', label: 'Spec Refs (Used On)', width: 200 },
  { key: 'sampleRef', label: 'Sample Ref', width: 170, nowrap: true },
  { key: 'status', label: 'Status', width: 110 },
];
const SPEC_COLS = [
  { key: 'ref', label: 'CAD Ref', width: 110, bold: true, fixed: true, nowrap: true },
  { key: 'material', label: 'Material', width: 110 },
  { key: 'describe', label: 'Finish Description' },
  { key: 'sampleRef', label: 'Sample Ref', width: 170, nowrap: true },
  { key: 'status', label: 'Status', width: 110 },
];

function HeaderBlock({ h, setH, editing, setEditing }) {
  const F = [['scheduleNo', 'Schedule No.'], ['jobNo', 'Job Number'], ['dm', 'Design Manager'], ['created', 'Date Created'], ['revised', 'Revised'], ['samples', 'Samples Req.']];
  const inp = 'min-h-9 px-2 bg-ground border border-line-strong text-text text-[13px] outline-none focus:border-accent w-full';
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(260px,360px)] border border-line p-4">
      <div className="flex flex-col gap-1 min-w-0">
        <span className="text-[22px] font-bold tracking-tight text-info">FINISHES SCHEDULE</span>
        {editing ? (
          <>
            <input aria-label="Title line" value={h.title} onChange={e => setH({ title: e.target.value })} className={inp} />
            <input aria-label="Project line" value={h.line} onChange={e => setH({ line: e.target.value })} className={inp} placeholder="Site  |  Architect: …  |  Main Contractor: …" />
          </>
        ) : (
          <>
            <span className="text-[14px] font-semibold text-text-2">{h.title}</span>
            <span className="text-[12px] text-muted">{h.line || 'Add the site, architect and main contractor with Edit header.'}</span>
          </>
        )}
        <button type="button" onClick={() => setEditing(!editing)} className="self-start mt-1 min-h-9 px-2 inline-flex items-center gap-1.5 bg-transparent border border-line-strong text-text-2 text-[12px] cursor-pointer"><Pencil size={13} aria-hidden="true" /> {editing ? 'Done' : 'Edit header'}</button>
      </div>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] text-[12px] border border-line">
        {F.map(([k, l]) => [
          <dt key={`${k}t`} className="px-2 py-1 bg-[#6D6E71] text-white font-semibold border-b border-line">{l}</dt>,
          <dd key={`${k}d`} className="m-0 px-2 py-1 border-b border-line min-w-0">{editing && k !== 'revised' ? <input aria-label={l} value={h[k] || ''} onChange={e => setH({ [k]: e.target.value })} className={cx(inp, 'min-h-7')} /> : (h[k] || '—')}</dd>,
        ])}
      </dl>
    </div>
  );
}

export function FinishesSchedule({ view, setView }) {
  const toast = useToast();
  const { data, isPending } = useSnapshots(['finishes', 'tasks', 'projects', 'clients']);
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const [project, setProject] = useStored('hub.finishes.project', '');
  const [status, setStatus] = useStored('hub.finishes.status', 'all');
  const [q, setQ] = useState('');
  const [popup, setPopup] = useState(false);
  const [editing, setEditing] = useState(false);
  const [headers, setHeaders] = useStored('hub.finishes.headers', '{}');

  // finishes per project (the Project relation, else the first item's project)
  const items = useMemo(() => new Map(data.tasks.map(t => [bare(t.id), t])), [data.tasks]);
  const projOf = f => f.projectIds?.[0] || items.get(bare(f.itemIds?.[0]))?.projectId || null;
  const counts = new Map();
  for (const f of data.finishes) if (listed(f)) { const p = projOf(f); if (p) counts.set(p, (counts.get(p) || 0) + 1); }
  const options = [...counts].map(([id, n]) => ({ value: id, label: `${data.projects.find(p => bare(p.id) === bare(id))?.title || 'Unknown'} (${n})` })).sort((a, b) => a.label.localeCompare(b.label));
  const pid = project && counts.has(project) ? project : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const proj = data.projects.find(p => bare(p.id) === bare(pid));
  const client = (proj?.clientIds || []).map(id => data.clients.find(c => bare(c.id) === bare(id))?.title).find(Boolean) || '';

  const mine = data.finishes.filter(f => bare(projOf(f)) === bare(pid));
  const needle = q.trim().toLowerCase();
  const pass = f => (status === 'all' || (status === 'open' ? f.approved !== 'A' : !f.approved || f.approved === 'Not Submitted'))
    && (!needle || [f.title, f.materialType, f.supplier, f.brand, f.productCode, f.finish, f.faceMaterial, f.sampleRef, ...(f.specRefs || [])].filter(Boolean).join(' ').toLowerCase().includes(needle));
  const shown = mine.filter(pass);
  const latest = mine.map(f => (f.editedAt || '').slice(0, 10)).sort().at(-1) || today;

  const allH = (() => { try { return JSON.parse(headers || '{}'); } catch { return {}; } })();
  const job = (proj?.title || '').match(/\b\d{2}-\d{3}\b/)?.[0] || '';
  const h = {
    title: `${(proj?.title || '').replace(/^\d{2}-\d{3}\s*/, '').toUpperCase()}${job ? `  |  JOB ${job}` : ''}`, line: '', scheduleNo: '', jobNo: job, dm: 'Greig Fensome', created: '', samples: '',
    ...(allH[bare(pid)] || {}), revised: dots(latest),
  };
  const setH = patch => setHeaders(JSON.stringify({ ...allH, [bare(pid)]: { ...(allH[bare(pid)] || {}), ...patch } }));

  const tone = s => s.map(sec => ({ ...sec, rows: sec.rows.map(r => ({ ...r, _id: r.id, _tone: { status: TONE[r.status] || '' } })) }));
  const fSecs = tone(byFinish(shown));
  const sSecs = tone(bySpec(shown));
  const sections = view === 'spec'
    ? [{ columns: SPEC_COLS, groups: sSecs.map(s => ({ name: s.name, rows: s.rows, count: false })) }]
    : [{ columns: FINISH_COLS, groups: fSecs.map(s => ({ name: s.name, rows: s.rows, count: false })) }];
  const listedN = shown.filter(listed).length;

  const exportX = async () => {
    try {
      await exportSchedule({ byFinish: tone(byFinish(mine)), bySpec: tone(bySpec(mine)), header: h, fileName: `${h.scheduleNo || 'Finishes Schedule'}${client ? ` - ${client}` : ''}`.replace(/[^\w .-]/g, '') });
    } catch (err) { toast.show(`Export failed: ${err.message}`, { tone: 'danger' }); }
  };

  const toolbar = (
    <>
      <ToolbarSelect label="Project" value={pid} onChange={setProject} options={options.length ? options : [{ value: '', label: 'No finishes yet' }]} />
      <SearchBox value={q} onChange={setQ} placeholder="Ref, material, supplier, spec ref…" />
      <span className="ml-auto flex flex-wrap gap-2">
        <ToolbarButton onClick={() => setPopup(true)} disabled={!listedN}><Copy size={14} aria-hidden="true" /> Copy table…</ToolbarButton>
        <ToolbarButton onClick={exportX} disabled={!mine.length}><Download size={14} aria-hidden="true" /> Excel</ToolbarButton>
      </span>
    </>
  );

  return (
    <PageShell title="Finishes" subtitle="Finishes schedule, by finish ref or by spec ref" toolbar={toolbar}>
      <FinishesViewSwitch value={view} onChange={setView} />
      {isPending ? <SkeletonRows rows={10} /> : !pid ? <p className="m-0 text-[14px] text-muted">No finishes in the Finishes database yet.</p> : (
        <>
          <HeaderBlock h={h} setH={setH} editing={editing} setEditing={setEditing} />
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS.map(([k, l]) => <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)} className={cx('min-h-9 px-3 border text-[12px] cursor-pointer', status === k ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-text-2 hover:text-text')}>{l}</button>)}
            <span className="ml-2 font-mono text-[12px] text-muted">{listedN} finish{listedN === 1 ? '' : 'es'}{view === 'spec' ? ` on ${sSecs.length} spec refs` : ''}</span>
          </div>
          <SectionsView sections={sections} onRow={r => r.url && window.open(r.url, '_blank', 'noreferrer')} />
          <div className="flex flex-col gap-1 text-[12px] text-muted">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-info">Status key</span>
            {STATUS_KEY.map(([k, v]) => <span key={k}><strong className="text-text-2">{k}</strong> · {v}</span>)}
            {NOTES.map(n => <em key={n} className="mt-1">{n}</em>)}
          </div>
        </>
      )}
      {popup && (
        <TablePopup sections={sections} label={view === 'spec' ? 'Finishes by spec ref' : 'Finishes schedule'} heading={proj?.title || 'Project'} subtitle={h.revised ? `Revised ${h.revised}` : ''}
          storeKey={`finishes-${view}`} intro="Hi all,\n\nPlease see below the current finishes schedule." onClose={() => setPopup(false)} />
      )}
    </PageShell>
  );
}
