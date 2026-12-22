// Trackers › To-do review: every outstanding to-do whose wording names a drawing stage, with its end
// date put on that stage's DT delivery, and "Miro" reworded as "Sheet Wall" (hub-core/todo-review.js).
// Grouped by item, one line each: tick to save the corrected wording and date (both editable first),
// × to leave it as it is (it won't be suggested again unless the programme moves). Apply all saves
// every ticked-ready line.
import { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { SidePeek, useToast, cx } from '../../components/ui/index.js';
import { useSnapshots, useBootstrap, useUpdateRecord } from '../../hooks/hub.js';
import { programmeContext } from '../../../hub-core/programme/item-forecast.js';
import { datesItemViews } from '../../../hub-core/programme/dates-view.js';
import { londonToday } from '../../../hub-core/derive.js';
import { isOpenTodo } from '../../../hub-core/team.js';
import { todoReview } from '../../../hub-core/todo-review.js';
import { useStored, fmtDay } from '../brief/shared.jsx';
import { DateIn, ctl } from '../brief/controls.jsx';

const DBS = ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'clients', 'team', 'submissions', 'programme', 'activity', 'todo'];
const cols = '5rem minmax(16rem,1fr) 7rem 6.5rem 9.5rem 2.75rem 2.75rem';
const sig = p => `${p.toEnd || ''}|${p.toTitle}`;

/** The review's proposals for to-dos on the given project ('' = live projects), minus ones you've set aside. */
export function useTodoReview(project) {
  const snaps = useSnapshots(DBS);
  const { data } = snaps;
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const [dismissed, setDismissed] = useStored('hub.todoReview.dismissed', '{}');
  const set = useMemo(() => { try { return JSON.parse(dismissed || '{}'); } catch { return {}; } }, [dismissed]);
  const proposals = useMemo(() => {
    if (snaps.isPending) return [];
    const live = new Set(data.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || '')).map(p => p.id));
    const tasks = new Map(data.tasks.map(t => [t.id, t]));
    const inScope = t => { const it = tasks.get(t.itemIds?.[0]); return project ? it?.projectId === project : !it || live.has(it.projectId); };
    const ctx = programmeContext(data);
    const cache = new Map();
    const viewsOf = id => { if (!cache.has(id)) { try { cache.set(id, tasks.get(id) ? datesItemViews(ctx, [tasks.get(id)], today) : []); } catch { cache.set(id, []); } } return cache.get(id); };
    return todoReview(data.todo.filter(t => isOpenTodo(t) && inScope(t)), viewsOf).map(p => ({ ...p, item: tasks.get(p.itemId) || null }));
  }, [data, snaps.isPending, project, today]);
  const shown = proposals.filter(p => set[p.id] !== sig(p));
  const dismiss = p => setDismissed(JSON.stringify({ ...set, [p.id]: sig(p) }));
  return { proposals: shown, dismiss, projects: data.projects };
}

export function TodoReview({ project, onClose }) {
  const { proposals, dismiss, projects } = useTodoReview(project);
  const update = useUpdateRecord('todo');
  const toast = useToast();
  const [edits, setEdits] = useState({}); // id → { title, end }
  const [done, setDone] = useState(new Set());
  const projectName = new Map(projects.map(p => [p.id, p.title]));
  const rows = proposals.filter(p => !done.has(p.id));
  const line = p => ({ title: edits[p.id]?.title ?? p.toTitle, end: edits[p.id]?.end ?? p.toEnd });
  const changes = p => { const l = line(p); const s = {}; if (l.title.trim() && l.title.trim() !== p.fromTitle) s.title = l.title.trim(); if ((l.end || null) !== p.fromEnd) s.end = l.end || null; return s; };
  const save = (p, quiet) => {
    const set = changes(p);
    if (!Object.keys(set).length) return;
    update.mutate({ id: p.id, set }, {
      onSuccess: () => { setDone(d => new Set(d).add(p.id)); if (!quiet) toast.show('To-do corrected'); },
      onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }),
    });
  };
  const ready = rows.filter(p => Object.keys(changes(p)).length);
  const applyAll = () => { ready.forEach(p => save(p, true)); toast.show(`Corrected ${ready.length} to-do${ready.length === 1 ? '' : 's'}`); };

  // By item
  const groups = [];
  for (const p of rows) {
    const key = p.itemId || '';
    let g = groups.find(x => x.key === key);
    if (!g) groups.push(g = { key, label: p.item?.title || 'No item', sub: p.item ? projectName.get(p.item.projectId) : '', rows: [] });
    g.rows.push(p);
  }

  return (
    <SidePeek title="To-do review" count={rows.length} subtitle="Dates on the DT delivery of the stage each to-do names · Miro → Sheet Wall" onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-[13px] text-text-2 flex-1 min-w-[260px]">A to-do naming S4, S5 or A4.5 is due on that stage's DT delivery; supply or production drawings on the Production pack date (after A4.5 approval). Edit before ticking if needed.</p>
        <button type="button" onClick={applyAll} disabled={!ready.length || update.isPending}
          className="min-h-11 px-4 border border-ok text-ok bg-transparent font-mono text-[12px] cursor-pointer disabled:opacity-40 disabled:border-line-strong disabled:text-muted">Apply all {ready.length || ''}</button>
      </div>
      {!rows.length ? <p className="m-0 text-[14px] text-muted">Nothing to correct: every to-do that names a stage is on its DT delivery date.</p> : groups.map(g => (
        <section key={g.key} className="flex flex-col gap-1">
          <h3 className="m-0 flex items-baseline gap-2 text-[14px] font-semibold text-text">{g.label}{g.sub && <span className="font-mono text-[11px] font-normal text-muted">{g.sub}</span>}</h3>
          <div className="overflow-x-auto"><div className="min-w-[860px]">
            <div className="grid gap-2 pb-1 border-b border-line font-mono text-[11px] text-muted" style={{ gridTemplateColumns: cols }}>
              <span>Ref</span><span>To-do</span><span>Stage</span><span>End now</span><span>New end</span><span /><span />
            </div>
            <ul className="m-0 p-0 list-none">
              {g.rows.map(p => {
                const l = line(p);
                const ok = Object.keys(changes(p)).length > 0;
                return (
                  <li key={p.id} className="grid items-center gap-2 py-1.5 border-b border-line last:border-b-0" style={{ gridTemplateColumns: cols }}>
                    <span className="font-mono text-[12px] text-text-2">{p.todo.number != null ? `TD-${String(p.todo.number).padStart(3, '0')}` : '—'}</span>
                    <span className="flex flex-col min-w-0">
                      <input aria-label="To-do" value={l.title} title={p.wordChange ? `Was: ${p.fromTitle}` : l.title} onChange={e => setEdits(m => ({ ...m, [p.id]: { ...m[p.id], title: e.target.value } }))}
                        className={cx(ctl, 'min-w-0 w-full', p.wordChange && 'border-accent')} />
                      {p.note && <span className="font-mono text-[11px] text-accent pt-0.5">{p.note}</span>}
                    </span>
                    <span className="font-mono text-[12px] text-text-2">{p.stage ? `${p.stage}${p.track ? ` · ${p.track}` : ''}` : '—'}</span>
                    <span className="font-mono text-[12px] text-muted">{p.fromEnd ? fmtDay(p.fromEnd) : 'none'}</span>
                    <DateIn label="New end" value={l.end || ''} onChange={v => setEdits(m => ({ ...m, [p.id]: { ...m[p.id], end: v || null } }))}
                      className={cx(ctl, 'w-full', p.dateChange && 'border-accent')} />
                    <button type="button" disabled={!ok || update.isPending} onClick={() => save(p)} aria-label="Save the correction" title={ok ? 'Save' : 'Nothing to change'}
                      className={cx('min-h-11 min-w-11 inline-flex items-center justify-center border cursor-pointer', ok ? 'border-ok bg-ok text-ground' : 'border-line-strong bg-transparent text-muted opacity-50 cursor-not-allowed')}><Check size={16} /></button>
                    <button type="button" onClick={() => dismiss(p)} aria-label="Leave it as it is" title="Leave it as it is"
                      className="min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:text-danger cursor-pointer"><X size={16} /></button>
                  </li>
                );
              })}
            </ul>
          </div></div>
        </section>
      ))}
    </SidePeek>
  );
}
