// Trackers: everything open that someone has to do, as one-line tables (the Inbox › Triage format),
// a heading per person, company or party, every field editable in the row.
//   All        (/trackers)            everyone, blockers first
//   Team       (/trackers/team)       you, the DTs, Document Control, Production; DT summary emails
//   Suppliers  (/trackers/suppliers)  by supplier company
//   External   (/trackers/external)   Project Team, Site, Architect, Client, Consultant, Contractor
// Toolbar: project (shared with Home and Inbox); what to list (All, Actions, To-dos, RFIs, Variations);
// who (any one person, supplier or party with something open: the rows narrow to theirs); group by
// (who it sits with, project, item, supplier, DT: picking one person groups by project, or by item
// when a project is picked); All open / Blockers / Overdue; search. With All, each group holds a
// table per kind. Summary table: the rows as shown, as an email-ready table to copy for anyone
// (the DT summary emails are one click on from it on Team). To-do review (with To-dos or All): to-dos
// naming a drawing stage put on that stage's DT delivery, Miro → Sheet Wall (TodoReview.jsx).
// Click an item to open its drill-down.
import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Mail, Table2, CalendarCheck } from 'lucide-react';
import { PageShell, Card, SkeletonRows, cx } from '../../components/ui/index.js';
import { ToolbarSelect } from '../../components/ui/table.jsx';
import { useSnapshots, useBootstrap } from '../../hooks/hub.js';
import { useStored } from '../brief/shared.jsx';
import { isOpenTodo, fmtAction } from '../../../hub-core/team.js';
import { isOpenRfi, isOpenVc, londonToday } from '../../../hub-core/derive.js';
import { PAUSE_TYPES } from '../brief/statusModel.js';
import { EmailPreview } from '../team/EmailPreview.jsx';
import { EmailTablePopup } from '../../components/EmailTablePopup.jsx';
import { TodoReview, useTodoReview } from './TodoReview.jsx';
import { LineTable, ActionLine, actionCols, actionHead, TodoLine, todoCols, todoHead, RfiLine, rfiCols, rfiHead, VcLine, vcCols, vcHead } from '../items/lines.jsx';

const DBS = ['actions', 'todo', 'rfis', 'variations', 'tasks', 'projects', 'team', 'suppliers'];
const TEAM_BICS = ['DM', 'DT', 'Document Control', 'Production'];
const EXTERNAL_BICS = ['Project Team', 'Site', 'Architect', 'Client', 'Consultant', 'Contractor'];
const ORDER = [...TEAM_BICS, 'Supplier', ...EXTERNAL_BICS];
const VIEWS = {
  '/trackers': { title: 'Trackers', subtitle: 'Everything open, blockers first', bics: null },
  '/trackers/team': { title: 'Team', subtitle: 'Open with you and your team, by person', bics: TEAM_BICS },
  '/trackers/suppliers': { title: 'Suppliers', subtitle: 'Open with suppliers, by company', bics: ['Supplier'] },
  '/trackers/external': { title: 'External', subtitle: 'Open with the project team, site and consultants', bics: EXTERNAL_BICS },
};
const TYPES = [['all', 'All'], ['actions', 'Actions'], ['todos', 'To-dos'], ['rfis', 'RFIs'], ['vcs', 'Variations']];
const KIND_LABEL = { action: 'Actions', todo: 'To-dos', rfi: 'RFIs', vc: 'Variations' };
const GROUPS = [['who', 'By who'], ['project', 'By project'], ['item', 'By item'], ['supplier', 'By supplier'], ['dt', 'By DT']];
const FILTERS = [['open', 'All open'], ['blockers', 'Blockers'], ['overdue', 'Overdue']];
const chip = on => cx('min-h-11 px-3 border -ml-px first:ml-0 font-mono text-[12px] cursor-pointer whitespace-nowrap', on ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong');

export default function TrackersPage() {
  const { pathname } = useLocation();
  const view = pathname.replace(/\/$/, '') || '/trackers';
  const meta = VIEWS[view] || VIEWS['/trackers'];
  const { data: s, isPending } = useSnapshots(DBS);
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const lookups = boot?.lookups || {};
  const [project, setProject] = useStored('hub.brief.project', '');
  const [type, setType] = useStored('hub.trackers.type', 'actions');
  const [who, setWho] = useState('');
  const [groupBy, setGroupBy] = useStored('hub.trackers.group', 'who');
  const [summary, setSummary] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const review = useTodoReview(project);
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [email, setEmail] = useState(null);

  const live = useMemo(() => s.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || '')), [s.projects]);
  const projectName = useMemo(() => new Map(s.projects.map(p => [p.id, p.title])), [s.projects]);
  const items = useMemo(() => new Map(s.tasks.map(t => [t.id, t])), [s.tasks]);
  const people = useMemo(() => new Map(s.team.map(p => [p.id, p])), [s.team]);
  const companies = useMemo(() => new Map(s.suppliers.map(c => [c.id, c])), [s.suppliers]);
  const personOpts = useMemo(() => s.team.filter(p => !p.archived && p.title).sort((a, b) => a.title.localeCompare(b.title)).map(p => ({ value: p.id, label: p.title })), [s.team]);

  // Every open record of the chosen type, with its item, where it sits (bic) and how it groups
  const rows = useMemo(() => {
    const liveIds = new Set(live.map(p => p.id));
    const needle = q.trim().toLowerCase();
    const inScope = item => (project ? item?.projectId === project : !item || liveIds.has(item.projectId));
    const out = [];
    const add = (rec, kind, bic, group, extra = {}) => {
      const item = items.get(rec.itemIds?.[0]);
      if (!inScope(item)) return;
      if (meta.bics && !meta.bics.includes(bic)) return;
      out.push({ rec, kind, bic, item, ...group, ...extra });
    };
    if (type === 'all' || type === 'actions') for (const a of s.actions) {
      if (a.archived || a.done || a.type === 'Note') continue;
      const p = people.get(a.personIds?.[0]), c = companies.get(a.companyIds?.[0]);
      const bic = a.bic || 'Not set';
      const g = view === '/trackers/team' && p ? { key: `p:${p.id}`, label: p.title, sub: bic, dtId: p.role === 'DT' ? p.id : null }
        : view === '/trackers/suppliers' ? (c ? { key: `c:${c.id}`, label: c.title, sub: [c.contact, c.email].filter(Boolean).join(' · ') } : { key: 'c:none', label: 'No company set', sub: '' })
        : view === '/trackers' && a.blocks ? { key: 'blockers', label: 'Blockers', sub: 'stopping an item', order: -1 }
        : { key: `b:${bic}`, label: bic, sub: view === '/trackers/team' ? 'no person set' : '' };
      add(a, 'action', bic, g, { blocks: !!a.blocks, due: a.due, text: [a.title, fmtAction(a), p?.title, c?.title].join(' '), ref: fmtAction(a), title: a.title, company: c, dtPerson: p?.role === 'DT' ? p : null,
        who: p ? ['p', p.id, p.title] : c ? ['s', c.id, c.title] : ['b', bic, bic] });
    }
    if (type === 'all' || type === 'todos') for (const t of s.todo) {
      if (!isOpenTodo(t)) continue;
      const p = people.get(t.personIds?.[0]);
      add(t, 'todo', 'DT', p ? { key: `p:${p.id}`, label: p.title, sub: p.role || '', dtId: p.role === 'DT' ? p.id : null } : { key: 'p:none', label: 'Unassigned', sub: '' },
        { blocks: t.status === 'Blocked', due: t.end, text: [t.title, p?.title].join(' '), ref: t.number != null ? `TD-${String(t.number).padStart(3, '0')}` : '', title: t.title, dtPerson: p?.role === 'DT' ? p : null, who: p ? ['p', p.id, p.title] : ['b', 'Unassigned', 'Unassigned'] });
    }
    if (type === 'all' || type === 'rfis') for (const r of s.rfis) {
      if (!isOpenRfi(r)) continue;
      const bic = r.tbcBy || 'Not set';
      add(r, 'rfi', bic, { key: `b:${bic}`, label: bic, sub: '' }, { blocks: !!r.stopsWork, due: r.responded ? null : r.due, text: [r.title, r.question, `RFI-${r.number}`].join(' '), ref: `RFI-${String(r.number ?? '?').padStart(3, '0')}`, title: r.title || r.question, who: ['b', bic, bic] });
    }
    if (type === 'all' || type === 'vcs') for (const v of s.variations) {
      if (!isOpenVc(v)) continue;
      const bic = (v.tbcBy || [])[0] || 'Not set';
      add(v, 'vc', bic, { key: `b:${bic}`, label: bic, sub: '' }, { blocks: v.pauseOverride === 'Pauses' || (!v.pauseOverride && PAUSE_TYPES.has(v.type)), due: null, text: [v.title, v.code].join(' '), ref: v.code || 'VC', title: v.title, who: ['b', bic, bic] });
    }
    return out.filter(r => (filter !== 'blockers' || r.blocks) && (filter !== 'overdue' || (r.due && r.due < today))
      && (!needle || `${r.text} ${r.item?.title || ''}`.toLowerCase().includes(needle)));
  }, [s, type, view, meta.bics, items, people, companies, live, project, filter, q, today]);

  // Everyone with something open in this list, for the Who filter: team, suppliers, others
  const whoKey = r => `${r.who[0]}:${r.who[1]}`;
  const whoGroups = useMemo(() => {
    const m = new Map();
    for (const r of rows) { const k = whoKey(r); if (!m.has(k)) m.set(k, { k, kind: r.who[0], label: r.who[2], n: 0 }); m.get(k).n++; }
    const list = [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
    return [['p', 'Team'], ['s', 'Suppliers'], ['b', 'Others']].map(([kind, label]) => ({ label, opts: list.filter(x => x.kind === kind) })).filter(g => g.opts.length);
  }, [rows]);
  // One person picked: their things by project (by item once a project is picked)
  const mode = groupBy === 'who' && who ? (project ? 'item' : 'project') : groupBy;
  const groupOf = r => {
    if (mode === 'project') { const pid = r.item?.projectId; return { key: `pr:${pid || ''}`, label: pid ? projectName.get(pid) : 'No item yet', sub: '', order: pid ? 0 : 1 }; }
    if (mode === 'item') return r.item ? { key: `it:${r.item.id}`, label: r.item.title, sub: project ? '' : projectName.get(r.item.projectId), order: 0 } : { key: 'it:', label: 'No item yet', sub: '', order: 1 };
    if (mode === 'supplier') return r.company ? { key: `c:${r.company.id}`, label: r.company.title, sub: [r.company.contact, r.company.email].filter(Boolean).join(' · '), order: 0 } : { key: 'c:', label: 'No supplier', sub: 'not with a supplier', order: 1 };
    if (mode === 'dt') {
      const dt = r.dtPerson || people.get(r.item?.dtIds?.[0]);
      return dt ? { key: `dt:${dt.id}`, label: dt.title, sub: r.dtPerson ? '' : "the item's DT", dtId: dt.role === 'DT' ? dt.id : null, order: 0 } : { key: 'dt:', label: 'No DT', sub: '', order: 1 };
    }
    return { key: r.key, label: r.label, sub: r.sub, dtId: r.dtId, order: r.order ?? (ORDER.includes(r.bic) ? ORDER.indexOf(r.bic) : 50) };
  };
  const groups = (() => {
    const by = new Map();
    for (const r of rows.filter(x => !who || whoKey(x) === who)) { const g = groupOf(r); if (!by.has(g.key)) by.set(g.key, { ...g, rows: [] }); by.get(g.key).rows.push(r); }
    for (const g of by.values()) g.rows.sort((x, y) => (y.blocks - x.blocks) || String(x.due || '9999').localeCompare(String(y.due || '9999')) || (x.item?.title || '').localeCompare(y.item?.title || '', undefined, { numeric: true }));
    return [...by.values()].sort((x, y) => x.order - y.order || x.label.localeCompare(y.label));
  })();
  const shown = groups;
  const total = shown.reduce((n, g) => n + g.rows.length, 0);
  const dtIds = [...new Set(shown.flatMap(g => g.rows).map(r => r.dtPerson?.id).filter(Boolean))];
  const picked = who.startsWith('p:') ? { dtId: s.team.find(p => p.id === who.slice(2))?.role === 'DT' ? who.slice(2) : null } : null;

  const tableOf = (kind, list) => {
    const pn = r => projectName.get(r.item?.projectId);
    const g = { rows: list };
    const type = { action: 'actions', todo: 'todos', rfi: 'rfis', vc: 'vcs' }[kind];
    if (type === 'todos') return <LineTable cols={todoCols(true)} head={todoHead(true)} minWidth={1000}>{g.rows.map(r => <TodoLine key={r.rec.id} t={r.rec} item={r.item} projectName={pn(r)} showItem people={personOpts} actions={s.actions} lookups={lookups} today={today} />)}</LineTable>;
    if (type === 'rfis') return <LineTable cols={rfiCols(true)} head={rfiHead(true)} minWidth={1040}>{g.rows.map(r => <RfiLine key={r.rec.id} r={r.rec} item={r.item} projectName={pn(r)} showItem holding={r.blocks} lookups={lookups} today={today} />)}</LineTable>;
    if (type === 'vcs') return <LineTable cols={vcCols(true)} head={vcHead(true)} minWidth={1040}>{g.rows.map(r => <VcLine key={r.rec.id} v={r.rec} item={r.item} projectName={pn(r)} showItem holding={false} pausesByType={PAUSE_TYPES.has(r.rec.type)} lookups={lookups} />)}</LineTable>;
    return <LineTable cols={actionCols(true)} head={actionHead(true)} minWidth={1080}>{g.rows.map(r => <ActionLine key={r.rec.id} a={r.rec} item={r.item} projectName={pn(r)} showItem team={s.team} suppliers={s.suppliers} today={today} />)}</LineTable>;
  };
  const table = g => {
    const kinds = ['action', 'todo', 'rfi', 'vc'].filter(k => g.rows.some(r => r.kind === k));
    if (kinds.length === 1) return tableOf(kinds[0], g.rows);
    return kinds.map(k => (
      <div key={k} className="flex flex-col gap-1 pt-3">
        <h3 className="m-0 section-label text-[11px] font-normal">{KIND_LABEL[k]} · {g.rows.filter(r => r.kind === k).length}</h3>
        {tableOf(k, g.rows.filter(r => r.kind === k))}
      </div>
    ));
  };

  // The rows as shown, for the Summary table (grouped the same way)
  const summaryRows = shown.flatMap(g => g.rows.map(r => ({
    project: g.label, ref: r.ref, item: r.item?.title || '', title: r.title || '', party: r.who[2],
    raised: r.rec.received || r.rec.raised || r.rec.createdAt || '', due: r.due || '', nextAction: '',
  })));
  const whoName = who ? whoGroups.flatMap(g => g.opts).find(o => o.k === who)?.label : '';
  const heading = [whoName || meta.title, project ? projectName.get(project) : null].filter(Boolean).join(' · ');
  const company = who.startsWith('s:') ? companies.get(who.slice(2)) : null;

  return (
    <PageShell title={meta.title} subtitle={meta.subtitle} toolbar={<>
      <ToolbarSelect label="Project" value={project} onChange={v => { setProject(v); setWho(''); }} options={[{ value: '', label: 'All live projects' }, ...live.map(p => ({ value: p.id, label: p.title }))]} />
      <span role="radiogroup" aria-label="List" className="flex">
        {TYPES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={type === id} onClick={() => { setType(id); setWho(''); }} className={chip(type === id)}>{label}</button>)}
      </span>
      <select aria-label="Filter by person or company" value={who} onChange={e => setWho(e.target.value)}
        className={cx('min-h-11 px-3 bg-ground border border-line-strong text-[13px] outline-none focus:border-accent cursor-pointer max-w-[240px]', who ? 'text-accent border-accent' : 'text-text-2')}>
        <option value="">Everyone</option>
        {whoGroups.map(g => <optgroup key={g.label} label={g.label}>{g.opts.map(o => <option key={o.k} value={o.k}>{o.label} ({o.n})</option>)}</optgroup>)}
      </select>
      <select aria-label="Group by" value={groupBy} onChange={e => setGroupBy(e.target.value)}
        className="min-h-11 px-3 bg-ground border border-line-strong text-[13px] text-text-2 outline-none focus:border-accent cursor-pointer">
        {GROUPS.map(([id, label]) => <option key={id} value={id}>{id === 'who' && who ? `By ${project ? 'item' : 'project'} (one person)` : label}</option>)}
      </select>
      <span role="radiogroup" aria-label="Show" className="flex">
        {FILTERS.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)} className={chip(filter === id)}>{label}</button>)}
      </span>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search"
        className="min-h-11 px-3 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent w-[200px]" />
      <span className="font-mono text-[12px] text-muted">{total} open</span>
      {(type === 'all' || type === 'todos') && (
        <button type="button" onClick={() => setReviewing(true)} title="To-dos naming a stage, put on its DT delivery; Miro → Sheet Wall"
          className={cx('ml-auto min-h-11 px-3 inline-flex items-center gap-2 border bg-transparent hover:bg-surface-hi font-mono text-[12px] cursor-pointer', review.proposals.length ? 'border-accent text-accent' : 'border-line-strong text-text-2')}>
          <CalendarCheck size={14} aria-hidden="true" /> To-do review{review.proposals.length ? ` · ${review.proposals.length}` : ''}
        </button>
      )}
      <button type="button" onClick={() => setSummary(true)} disabled={!total}
        className={cx(type === 'all' || type === 'todos' ? '' : 'ml-auto', 'min-h-11 px-3 inline-flex items-center gap-2 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer disabled:opacity-40')}>
        <Table2 size={14} aria-hidden="true" /> Summary table
      </button>
    </>}>
      {isPending ? <Card className="p-4"><SkeletonRows rows={10} /></Card>
        : !shown.length ? <Card className="p-4 text-[14px] text-muted">{type === 'todos' && (view === '/trackers/suppliers' || view === '/trackers/external') ? 'To-dos are DT work: see Team or All.' : 'Nothing open here.'}</Card>
        : shown.map(g => (
          <Card key={g.key} className="p-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 border-b border-line">
              <h2 className={cx('m-0 text-[16px] font-semibold', g.key === 'blockers' ? 'text-danger' : 'text-text')}>{g.label}</h2>
              {g.sub && <span className="font-mono text-[12px] text-muted">{g.sub}</span>}
              <span className="font-mono text-[12px] text-muted">{g.rows.length} open</span>
              {g.dtId && <button type="button" onClick={() => setEmail([g.dtId])} className="ml-auto min-h-9 px-2 inline-flex items-center gap-1.5 bg-transparent border-0 text-muted hover:text-text font-mono text-[12px] cursor-pointer"><Mail size={13} aria-hidden="true" /> Email</button>}
            </div>
            <div className="px-4 pb-2">{table(g)}</div>
          </Card>
        ))}
      {reviewing && <TodoReview project={project} onClose={() => setReviewing(false)} />}
      {summary && (
        <EmailTablePopup label="Summary table" rows={summaryRows} today={today} heading={heading} showParty={!who}
          email={company?.email} contactName={company?.contact}
          intro={`Hi${company?.contact ? ` ${company.contact.split(/\s+/)[0]}` : ''},\n\nPlease see below what's currently open${whoName ? ` with ${whoName}` : ''}${project ? ` on ${projectName.get(project)}` : ''}. Could you come back to us on each by the date shown.`}
          extra={view === '/trackers/team' && dtIds.length > 0 ? (
            <button type="button" onClick={() => { setSummary(false); setEmail(picked?.dtId ? [picked.dtId] : dtIds); }}
              className="ml-3 min-h-9 px-2 inline-flex items-center gap-1.5 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[11px] cursor-pointer shrink-0">
              <Mail size={13} aria-hidden="true" /> Send DT emails…
            </button>
          ) : null}
          onClose={() => setSummary(false)} />
      )}
      {email && <EmailPreview dtIds={email} projectId={project} projectName={project ? projectName.get(project) : ''} onClose={() => setEmail(null)} />}
    </PageShell>
  );
}
