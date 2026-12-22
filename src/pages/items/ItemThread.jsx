// Item thread (Workspace → Items panel): the item's whole history in one
// chronological list, newest at the bottom like a chat. Entries come from the
// snapshots (hub-core/item-thread.js); your own notes and actions stand out,
// everything the system logged sits quieter. The quick add below it is the
// composer.
import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { cx } from '../../components/ui/index.js';
import { itemThread, filterThread, THREAD_GROUPS } from '../../../hub-core/item-thread.js';
import { fmtDay } from '../brief/shared.jsx';

const PAGE = 25;
const EDGE = { ok: 'border-ok', danger: 'border-danger', accent: 'border-accent', info: 'border-info', muted: 'border-line-strong' };
const KIND_LABEL = {
  submitted: 'Submitted', bounced: 'Bounced', issued: 'Issued', graded: 'Returned',
  rfi: 'RFI', 'rfi-answer': 'RFI', 'rfi-closed': 'RFI', vc: 'Variation', 'vc-decision': 'Variation',
  note: 'Note', action: 'Action', 'action-done': 'Action', log: 'Log', meeting: 'Meeting',
};
const time = at => (String(at).length > 10 ? new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : '');

function Entry({ e }) {
  const own = !e.auto; // typed by you: notes and actions
  return (
    <li className={cx('flex flex-col gap-0.5 pl-3 py-1 border-l-2', EDGE[e.tone] || EDGE.muted, own && 'bg-surface pr-3 py-2')}>
      <span className="flex items-baseline gap-2 min-w-0">
        <span className={cx('shrink-0 font-mono text-[11px] uppercase tracking-[0.08em]', own ? 'text-accent' : 'text-muted')}>{KIND_LABEL[e.kind] || e.kind}</span>
        <span className={cx('min-w-0 text-[14px] break-words', own ? 'text-text' : 'text-text-2')}>{e.text}</span>
        {e.open && <span className="shrink-0 font-mono text-[11px] text-accent">open</span>}
        {e.url && (
          <a href={e.url} target="_blank" rel="noreferrer" aria-label="Open in Notion" className="ml-auto shrink-0 text-muted hover:text-text-2">
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </span>
      {(e.meta || time(e.at)) && (
        <span className="font-mono text-[12px] text-muted break-words">{[time(e.at), e.meta].filter(Boolean).join(' · ')}</span>
      )}
    </li>
  );
}

export function ItemThread({ item, d, children, showTitle = true }) {
  const [group, setGroup] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const all = useMemo(() => itemThread(item.id, d.all, d.personName), [item.id, d.all, d.personName]);
  const entries = filterThread(all, group);
  // Newest first: the latest `limit` entries, most recent at the top
  const shown = entries.slice(-limit).reverse();
  const hidden = entries.length - shown.length;
  const counts = useMemo(() => Object.fromEntries(THREAD_GROUPS.map(g => [g.id, filterThread(all, g.id).length])), [all]);

  // Day headers between entries
  const days = [];
  for (const e of shown) {
    const k = String(e.at).slice(0, 10);
    if (!days.length || days.at(-1).day !== k) days.push({ day: k, rows: [] });
    days.at(-1).rows.push(e);
  }

  return (
    <section aria-label="Thread" className="flex flex-col gap-2.5">
      <h3 className="m-0 flex flex-wrap items-center justify-between gap-3 section-label text-[11px] font-normal">
        {showTitle && <span>Thread<span className="text-muted"> · {all.length}</span></span>}
        <span role="radiogroup" aria-label="Show" className="flex flex-wrap">
          {THREAD_GROUPS.map(g => (
            <button key={g.id} type="button" role="radio" aria-checked={group === g.id} onClick={() => { setGroup(g.id); setLimit(PAGE); }}
              className={cx('min-h-9 px-2.5 border -ml-px first:ml-0 font-mono text-[11px] normal-case tracking-normal cursor-pointer',
                group === g.id ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>
              {g.label} <span className="text-muted">{counts[g.id]}</span>
            </button>
          ))}
        </span>
      </h3>


      {shown.length ? (
        <ol className="m-0 p-0 list-none flex flex-col gap-3">
          {days.map(g => (
            <li key={g.day} className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] text-muted uppercase tracking-[0.08em] border-b border-line pb-1">{fmtDay(g.day)}</span>
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5">{g.rows.map(e => <Entry key={e.id} e={e} />)}</ul>
            </li>
          ))}
        </ol>
      ) : <span className="text-[13px] text-muted">{group === 'all' ? 'Nothing logged on this item yet.' : 'Nothing of this kind yet.'}</span>}

      {hidden > 0 && (
        <button type="button" onClick={() => setLimit(l => l + PAGE)}
          className="self-start bg-transparent border-0 p-0 font-mono text-[12px] text-muted cursor-pointer hover:text-text-2">
          Show {Math.min(PAGE, hidden)} older · {hidden} more
        </button>
      )}

      {children}
    </section>
  );
}
