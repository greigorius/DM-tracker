// Release: every drawing submission on one date line, as of today.
//   Passed   issued (recorded actual) or overdue (date gone, not recorded)
//   Upcoming forecast, pinned date or reissue — today onwards (Programme Dates engine)
// Grouped by week (w/c Monday) with a Today marker; opens on Today.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Card, cx } from '../../components/ui/index.js';
import { fmt } from '../../../hub-core/programme/view.js';
import { releaseEvents, weekOf } from '../../../hub-core/programme/release.js';
import { toDate, toISO } from '../../../hub-core/programme/schedule.js';
import { KIND } from './kinds.js';

const VIEWS = [
  { id: 'all', label: 'All' },
  { id: 'passed', label: 'Passed' },
  { id: 'upcoming', label: 'Upcoming' },
];
const STATUS = {
  issued: { label: 'Issued', tone: 'ok' },
  overdue: { label: 'Not recorded', tone: 'danger' },
  due: { label: 'Due', tone: 'muted' },
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const day = iso => DAYS[toDate(iso).getDay()];
const addDays = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return toISO(d); };

function Tile({ label, value, tone, active, onClick, hint }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx('flex-1 min-w-[140px] min-h-16 px-4 py-3 flex flex-col items-start gap-1 border text-left cursor-pointer',
        active ? 'bg-surface-hi border-accent' : 'bg-surface border-line hover:bg-surface-hi')}>
      <span className="section-label text-[11px]">{label}</span>
      <span className={cx('font-mono text-[22px] leading-none tabular-nums', tone)}>{value}</span>
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </button>
  );
}

function EventRow({ e, today, showProject, projectTitle, onOpen }) {
  const s = STATUS[e.status];
  const k = KIND[e.kind] || KIND.fc;
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={() => onOpen(e.viewId)}
        className={cx('w-full min-h-12 px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1.5 bg-transparent border-0 text-left text-text cursor-pointer hover:bg-surface-hi',
          e.date === today && 'bg-accent/5')}>
        <span className={cx('w-[92px] shrink-0 inline-flex items-center gap-1.5 font-mono text-[13px] whitespace-nowrap', k.text, e.kind === 'fc' && 'italic')} title={k.label}>
          <span className={cx('w-1.5 h-1.5 shrink-0', k.dot)} aria-hidden="true" />
          {day(e.date)} {fmt(e.date)}
        </span>
        <span className="w-[120px] shrink-0 flex gap-1.5">
          <Badge>{e.stageLabel}</Badge>
          {e.reissue && <Badge tone="accent">Reissue</Badge>}
        </span>
        <span className="flex-1 min-w-[200px] flex flex-col gap-0.5">
          <span className="text-[14px] font-medium leading-snug">{e.name}</span>
          <span className="font-mono text-[11px] text-muted">
            {showProject && <>{projectTitle(e.projectId)} · </>}
            {e.dwgFirst ? `${e.dwgFirst}${e.dwgCount > 1 ? ` +${e.dwgCount - 1}` : ''}` : 'No drawing no.'}
            {e.dwgCount > 0 && ` · ${e.dwgCount} dwg${e.dwgCount === 1 ? '' : 's'}`}
          </span>
        </span>
        <span className="shrink-0 flex flex-wrap items-center gap-1.5 sm:justify-end sm:w-[190px]">
          {e.issued && <Badge tone="info">{e.issued.done}/{e.issued.n} issued</Badge>}
          {e.kind === 'manual' && e.status !== 'issued' && <Badge tone="info">Pinned</Badge>}
          <Badge tone={s.tone}>{e.status === 'due' && e.date === today ? 'Due today' : s.label}</Badge>
        </span>
      </button>
    </li>
  );
}

function TodayMarker({ refEl, today }) {
  return (
    <li ref={refEl} className="flex items-center gap-3 px-4 py-1.5 bg-accent/10 border-y border-accent/50 scroll-mt-32" aria-label="Today">
      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-accent">Today · {day(today)} {fmt(today, true)}</span>
      <span className="flex-1 h-px bg-accent/40" aria-hidden="true" />
    </li>
  );
}

export function ReleaseTab({ items, today, grouped, projectTitle, onOpenReview }) {
  const [view, setView] = useState('all');
  const [only, setOnly] = useState(null); // tile filter: issued | overdue | week | due
  const todayRef = useRef(null);

  const all = useMemo(() => releaseEvents(items, today), [items, today]);
  const weekEnd = addDays(weekOf(today), 6);
  const counts = useMemo(() => ({
    issued: all.filter(e => e.status === 'issued').length,
    overdue: all.filter(e => e.status === 'overdue').length,
    week: all.filter(e => e.status === 'due' && e.date <= weekEnd).length,
    due: all.filter(e => e.status === 'due').length,
  }), [all, weekEnd]);

  const events = useMemo(() => all.filter(e => {
    if (view === 'passed' && e.status === 'due') return false;
    if (view === 'upcoming' && e.status !== 'due') return false;
    if (only === 'issued') return e.status === 'issued';
    if (only === 'overdue') return e.status === 'overdue';
    if (only === 'week') return e.status === 'due' && e.date <= weekEnd;
    if (only === 'due') return e.status === 'due';
    return true;
  }), [all, view, only, weekEnd]);

  // Weeks, newest last; the Today marker sits before the first event dated today or later
  const weeks = useMemo(() => {
    const m = new Map();
    for (const e of events) {
      const w = weekOf(e.date);
      if (!m.has(w)) m.set(w, []);
      m.get(w).push(e);
    }
    return [...m];
  }, [events]);
  const markerAt = events.find(e => e.date >= today)?.id ?? null;
  const thisWeek = weekOf(today);

  // Open on Today (once per view change)
  useEffect(() => {
    if (view !== 'all' || only) return;
    todayRef.current?.scrollIntoView({ block: 'start' });
  }, [view, only, items.length]);

  const tile = id => ({ active: only === id, onClick: () => setOnly(o => (o === id ? null : id)) });

  if (!all.length) return <Card className="p-4 text-[14px] text-muted">No submission dates for these items yet.</Card>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Tile label="Issued" value={counts.issued} tone="text-ok" hint="Recorded actuals" {...tile('issued')} />
        <Tile label="Passed · not recorded" value={counts.overdue} tone={counts.overdue ? 'text-danger' : 'text-muted'} hint="Date gone, no actual" {...tile('overdue')} />
        <Tile label="Due this week" value={counts.week} tone="text-accent" hint={`to ${fmt(weekEnd)}`} {...tile('week')} />
        <Tile label="Upcoming" value={counts.due} tone="text-text" hint="Today onwards" {...tile('due')} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Range" className="flex">
          {VIEWS.map(v => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)}
              className={cx('min-h-10 px-3.5 border font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer -ml-px first:ml-0',
                view === v.id ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>{v.label}</button>
          ))}
        </div>
        {only && <button type="button" onClick={() => setOnly(null)} className="min-h-10 bg-transparent border-0 p-0 text-[13px] text-accent cursor-pointer">Clear tile filter</button>}
        {view === 'all' && !only && (
          <button type="button" onClick={() => todayRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
            className="min-h-10 bg-transparent border-0 p-0 text-[13px] text-text-2 cursor-pointer hover:text-text">Jump to today ↓</button>
        )}
        <span className="ml-auto font-mono text-[12px] text-muted">{events.length} submission{events.length === 1 ? '' : 's'} · one row per item and stage</span>
      </div>

      {!events.length ? <Card className="p-4 text-[14px] text-muted">Nothing in this range.</Card> : (
        <Card>
          <ol className="m-0 p-0 list-none">
            {weeks.map(([w, evs]) => (
              <Fragment key={w}>
                <li className={cx('px-4 py-2 flex items-baseline gap-3 bg-bar border-b border-line sticky top-[var(--hub-top,0px)] z-[1]', w === thisWeek && 'text-accent')}>
                  <span className="section-label text-[11px]">w/c {fmt(w, true)}{w === thisWeek ? ' · this week' : ''}</span>
                  <span className="font-mono text-[11px] text-muted">{evs.length}</span>
                </li>
                {evs.map(e => (
                  <Fragment key={e.id}>
                    {e.id === markerAt && <TodayMarker refEl={todayRef} today={today} />}
                    <EventRow e={e} today={today} showProject={grouped} projectTitle={projectTitle} onOpen={onOpenReview} />
                  </Fragment>
                ))}
              </Fragment>
            ))}
            {markerAt == null && view !== 'upcoming' && <TodayMarker refEl={todayRef} today={today} />}
          </ol>
        </Card>
      )}
    </div>
  );
}
