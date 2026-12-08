// Top of the item panel: a row of key-metric badges under the title, and every blocker
// on the item gathered from the lists below (blocking actions, stop-work RFIs, pausing
// variations, blocked to-dos, the item's Blocker Note, programme conflicts).
import { Badge, TypeTag, cx } from '../../components/ui/index.js';
import { fmt } from '../../../hub-core/programme/view.js';
import { fmtDay } from '../brief/shared.jsx';

function Metric({ label, value, tone = 'muted', title }) {
  return (
    <span title={title} className={cx('inline-flex items-baseline gap-1.5 px-2.5 py-1.5 border font-mono text-[12px] whitespace-nowrap',
      tone === 'danger' ? 'border-danger/60 text-danger' : tone === 'accent' ? 'border-accent/60 text-accent' : tone === 'ok' ? 'border-ok/60 text-ok' : tone === 'info' ? 'border-info/60 text-info' : 'border-line-strong text-text-2')}>
      <span className="text-[10px] uppercase tracking-[0.1em] opacity-80">{label}</span><span className="text-[13px]">{value}</span>
    </span>
  );
}

export function MetricBadges({ item, summary, forecast, next, dtName, isCoord }) {
  const c = summary.counts;
  // Production: the latest across tracks (the item isn't done until every lane is)
  const prods = (forecast || []).filter(s => (s.base || s.stage) === 'Production' && s.sub);
  const prod = prods.sort((a, b) => b.sub.localeCompare(a.sub))[0];
  const behind = prod?.variance;
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Key metrics">
      <Metric label="Status" value={item.status || '—'} tone={/blocked/i.test(item.status || '') ? 'danger' : 'muted'} />
      {!isCoord && <Metric label="BIC" value={item.bic || '—'} tone={item.bic === 'DM' ? 'accent' : 'muted'} />}
      {!isCoord && <Metric label="DT" value={dtName || 'Unassigned'} tone={dtName ? 'muted' : 'accent'} />}
      {next && <Metric label="Next" value={`${next.label} ${fmt(next.date)}`} tone="info" />}
      {prod?.sub && (
        <Metric label={prods.length > 1 ? `Production · ${prods.length} lanes` : 'Production'} value={<>{fmt(prod.sub, true)}{behind != null && <span className={cx('ml-1.5', behind > 0 ? 'text-danger' : 'text-ok')}>{behind > 0 ? '+' : ''}{behind}d</span>}</>}
          tone={prod.conflict ? 'danger' : prod.pinned ? 'accent' : 'muted'} title={behind != null ? 'Working days vs the client programme date' : undefined} />
      )}
      <Metric label="Blockers" value={summary.blockers.length} tone={summary.blockers.length ? 'danger' : 'ok'} />
      <Metric label="Actions" value={<>{c.actions}{c.overdue > 0 && <span className="ml-1.5 text-danger">{c.overdue} late</span>}</>} tone={c.overdue ? 'danger' : 'muted'} />
      <Metric label="RFIs" value={<>{c.rfis}{c.stopWork > 0 && <span className="ml-1.5 text-danger">{c.stopWork} stop</span>}</>} tone={c.stopWork ? 'danger' : c.rfis ? 'info' : 'muted'} />
      <Metric label="VCs" value={<>{c.vcs}{c.pausing > 0 && <span className="ml-1.5 text-danger">{c.pausing} pausing</span>}</>} tone={c.pausing ? 'danger' : c.vcs ? 'accent' : 'muted'} />
      <Metric label="To-dos" value={<>{c.todos}{c.blockedTodos > 0 && <span className="ml-1.5 text-danger">{c.blockedTodos} blocked</span>}</>} />
    </div>
  );
}

const KIND_TAG = { action: 'action', rfi: 'rfi', vc: 'vc', task: 'task', note: 'note', date: 'date' };

export function Blockers({ blockers }) {
  if (!blockers.length) return <span className="text-[13px] text-ok">Nothing blocking this item.</span>;
  return (
    <ul className="m-0 p-0 list-none flex flex-col border border-danger/50 bg-surface">
      {blockers.map(b => (
        <li key={b.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-b border-line last:border-b-0">
          <TypeTag kind={KIND_TAG[b.kind]} blocking />
          {b.ref && <span className="font-mono text-[12px] text-text-2 whitespace-nowrap">{b.ref}</span>}
          {b.url ? <a href={b.url} target="_blank" rel="noreferrer" className="flex-1 min-w-[200px] text-[14px] text-text no-underline hover:underline">{b.text}</a>
            : <span className="flex-1 min-w-[200px] text-[14px] text-text">{b.text}</span>}
          <span className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-muted">
            {b.extra && <Badge tone="danger">{b.extra}</Badge>}
            {b.who && <span>{b.who}</span>}
            {b.date && <span className={b.late ? 'text-danger' : ''}>{b.late ? 'was due' : 'due'} {fmtDay(b.date)}</span>}
            {b.since && <span>since {fmtDay(b.since)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

