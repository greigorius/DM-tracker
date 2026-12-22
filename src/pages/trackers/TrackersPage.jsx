// Trackers: the open actions, laid out like the DT summary emails (a heading per person, company
// or party, then Item · Ref · Action · Due), in the Hub's own styles.
//   All        (/trackers)            everything open, blockers first, by Ball in Court
//   Team       (/trackers/team)       by person: DM, DTs, Document Control, Production; DT summary emails
//   Suppliers  (/trackers/suppliers)  by supplier company
//   External   (/trackers/external)   Project Team, Site, Architect, Client, Consultant, Contractor
// The project in the toolbar is shared with Home and Inbox. Tick Done to close an action; click an
// item to open its drill-down on Home, where everything else is edited.
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { PageShell, Card, SkeletonRows, useToast, cx } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { useSnapshots, useBootstrap, useUpdateRecord } from '../../hooks/hub.js';
import { useStored, fmtDay } from '../brief/shared.jsx';
import { fmtAction } from '../../../hub-core/team.js';
import { londonToday } from '../../../hub-core/derive.js';
import { EmailPreview } from '../team/EmailPreview.jsx';

const DBS = ['actions', 'tasks', 'projects', 'team', 'suppliers'];
const TEAM_BICS = ['DM', 'DT', 'Document Control', 'Production'];
const EXTERNAL_BICS = ['Project Team', 'Site', 'Architect', 'Client', 'Consultant', 'Contractor'];
const ALL_ORDER = ['DM', 'DT', 'Document Control', 'Production', 'Supplier', ...EXTERNAL_BICS];
const VIEWS = {
  '/trackers': { title: 'Trackers', subtitle: 'Every open action, blockers first' },
  '/trackers/team': { title: 'Team', subtitle: 'Open actions with you and your team, by person' },
  '/trackers/suppliers': { title: 'Suppliers', subtitle: 'Open actions with suppliers, by company' },
  '/trackers/external': { title: 'External', subtitle: 'Open actions with the project team, site and consultants' },
};
const FILTERS = [['open', 'All open'], ['blockers', 'Blockers'], ['overdue', 'Overdue']];

export default function TrackersPage() {
  const { pathname } = useLocation();
  const view = pathname.replace(/\/$/, '') || '/trackers';
  const meta = VIEWS[view] || VIEWS['/trackers'];
  const { data: s, isPending } = useSnapshots(DBS);
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const [project, setProject] = useStored('hub.brief.project', '');
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [email, setEmail] = useState(null);
  const save = useUpdateRecord('actions');
  const toast = useToast();

  const live = useMemo(() => s.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || '')), [s.projects]);
  const projectName = useMemo(() => new Map(s.projects.map(p => [p.id, p.title])), [s.projects]);
  const items = useMemo(() => new Map(s.tasks.map(t => [t.id, t])), [s.tasks]);
  const people = useMemo(() => new Map(s.team.map(p => [p.id, p])), [s.team]);
  const companies = useMemo(() => new Map(s.suppliers.map(c => [c.id, c])), [s.suppliers]);

  // Open actions in scope, with where they sit
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const liveIds = new Set(live.map(p => p.id));
    return s.actions.filter(a => !a.archived && !a.done && a.type !== 'Note').map(a => {
      const item = items.get(a.itemIds?.[0]);
      const person = people.get(a.personIds?.[0]), company = companies.get(a.companyIds?.[0]);
      return { a, item, projectId: item?.projectId, person, company, overdue: !!a.due && a.due < today };
    }).filter(r => (project ? r.projectId === project : !r.projectId || liveIds.has(r.projectId))
      && (filter !== 'blockers' || r.a.blocks) && (filter !== 'overdue' || r.overdue)
      && (!needle || [r.a.title, r.item?.title, r.person?.title, r.company?.title, fmtAction(r.a)].some(x => (x || '').toLowerCase().includes(needle))));
  }, [s.actions, items, people, companies, live, project, filter, q, today]);

  // Group them the way this view reads
  const groups = useMemo(() => {
    const by = new Map();
    const put = (key, label, sub, r, extra) => { if (!by.has(key)) by.set(key, { key, label, sub, rows: [], ...extra }); by.get(key).rows.push(r); };
    for (const r of rows) {
      const bic = r.a.bic || 'Not set';
      if (view === '/trackers/team') {
        if (!TEAM_BICS.includes(bic)) continue;
        if (r.person) put(`p:${r.person.id}`, r.person.title, r.person.role === 'DT' ? 'DT' : bic, r, { dtId: r.person.role === 'DT' ? r.person.id : null, order: TEAM_BICS.indexOf(bic) });
        else put(`b:${bic}`, bic, 'no person set', r, { order: TEAM_BICS.indexOf(bic) + 0.5 });
      } else if (view === '/trackers/suppliers') {
        if (bic !== 'Supplier') continue;
        if (r.company) put(`c:${r.company.id}`, r.company.title, [r.company.contact, r.company.email].filter(Boolean).join(' · '), r);
        else put('c:none', 'No company set', '', r, { order: 99 });
      } else if (view === '/trackers/external') {
        if (!EXTERNAL_BICS.includes(bic)) continue;
        put(`b:${bic}`, bic, '', r, { order: EXTERNAL_BICS.indexOf(bic) });
      } else {
        if (r.a.blocks) put('blockers', 'Blockers', 'stopping an item', r, { order: -1 });
        else put(`b:${bic}`, bic, '', r, { order: ALL_ORDER.includes(bic) ? ALL_ORDER.indexOf(bic) : 50 });
      }
    }
    for (const g of by.values()) g.rows.sort((x, y) => (y.a.blocks - x.a.blocks) || String(x.a.due || '9999').localeCompare(String(y.a.due || '9999')) || (x.item?.title || '').localeCompare(y.item?.title || '', undefined, { numeric: true }));
    return [...by.values()].sort((x, y) => (x.order ?? 10) - (y.order ?? 10) || x.label.localeCompare(y.label));
  }, [rows, view]);

  const done = r => save.mutate({ id: r.a.id, set: { done: true } }, {
    onSuccess: () => toast.show(`${fmtAction(r.a) || 'Action'} closed`, { action: { label: 'Undo', onClick: () => save.mutate({ id: r.a.id, set: { done: false } }) } }),
    onError: e => toast.show(`Not closed: ${e.message}`, { tone: 'danger' }),
  });
  const dtIds = groups.filter(g => g.dtId).map(g => g.dtId);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <PageShell title={meta.title} subtitle={meta.subtitle} toolbar={<>
      <ToolbarSelect label="Project" value={project} onChange={setProject} options={[{ value: '', label: 'All live projects' }, ...live.map(p => ({ value: p.id, label: p.title }))]} />
      <span role="radiogroup" aria-label="Show" className="flex">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}
            className={cx('min-h-11 px-3 border -ml-px first:ml-0 font-mono text-[12px] cursor-pointer', filter === id ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>{label}</button>
        ))}
      </span>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search actions, items, people" aria-label="Search"
        className="min-h-11 px-3 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent w-[260px]" />
      <span className="font-mono text-[12px] text-muted">{total} open</span>
      {view === '/trackers/team' && dtIds.length > 0 && (
        <button type="button" onClick={() => setEmail(dtIds)} className="ml-auto min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer">
          <Mail size={14} aria-hidden="true" /> DT summary emails
        </button>
      )}
    </>}>
      {isPending ? <Card className="p-4"><SkeletonRows rows={10} /></Card>
        : !groups.length ? <Card className="p-4 text-[14px] text-muted">Nothing open here.</Card>
        : groups.map(g => (
          <Card key={g.key} className="p-0 overflow-hidden">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 border-b border-line">
              <h2 className={cx('m-0 text-[16px] font-semibold', g.key === 'blockers' ? 'text-danger' : 'text-text')}>{g.label}</h2>
              {g.sub && <span className="font-mono text-[12px] text-muted">{g.sub}</span>}
              <span className="font-mono text-[12px] text-muted">{g.rows.length} open</span>
              {g.dtId && <button type="button" onClick={() => setEmail([g.dtId])} className="ml-auto min-h-9 px-2 inline-flex items-center gap-1.5 bg-transparent border-0 text-muted hover:text-text font-mono text-[12px] cursor-pointer"><Mail size={13} aria-hidden="true" /> Email</button>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-[14px]">
                <thead>
                  <tr className="text-left font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                    <th className="px-4 py-2 font-normal w-[24%]">Item</th>
                    <th className="px-2 py-2 font-normal w-[8%]">Ref</th>
                    <th className="px-2 py-2 font-normal">Action</th>
                    {view !== '/trackers/team' && view !== '/trackers/suppliers' && <th className="px-2 py-2 font-normal w-[14%]">With</th>}
                    <th className="px-2 py-2 font-normal w-[11%]">Due</th>
                    <th className="px-4 py-2 font-normal w-[6%] text-right">Done</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map(r => (
                    <tr key={r.a.id} className="border-t border-line align-top">
                      <td className="px-4 py-2">
                        {r.item ? <Link to={`/?project=${r.projectId}&item=${r.item.id}`} className="text-text no-underline hover:text-accent">{r.item.title}</Link> : <Link to="/inbox" className="text-accent no-underline">No item: triage</Link>}
                        {!project && r.projectId && <span className="block font-mono text-[11px] text-muted">{projectName.get(r.projectId)}</span>}
                      </td>
                      <td className="px-2 py-2 font-mono text-[12px] text-text-2 whitespace-nowrap">{fmtAction(r.a)}</td>
                      <td className="px-2 py-2 text-text-2">
                        {r.a.blocks && <span className="mr-2 px-1 border border-danger/60 text-danger font-mono text-[10px] uppercase">Blocks</span>}
                        {r.a.title}
                      </td>
                      {view !== '/trackers/team' && view !== '/trackers/suppliers' && <td className="px-2 py-2 text-text-2">{r.person?.title || r.company?.title || (g.key === 'blockers' ? r.a.bic : '') || <span className="text-muted">—</span>}</td>}
                      <td className={cx('px-2 py-2 whitespace-nowrap', r.overdue ? 'text-danger' : 'text-text-2')}>{r.a.due ? fmtDay(r.a.due) : <span className="text-muted">—</span>}{r.overdue && <span className="block font-mono text-[11px]">overdue</span>}</td>
                      <td className="px-4 py-2 text-right">
                        <input type="checkbox" aria-label={`Close ${fmtAction(r.a) || r.a.title}`} onChange={() => done(r)} className="w-4 h-4 cursor-pointer" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      {email && <EmailPreview dtIds={email} projectId={project} projectName={project ? projectName.get(project) : ''} onClose={() => setEmail(null)} />}
    </PageShell>
  );
}
