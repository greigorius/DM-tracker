// A report (meeting agenda, weekly report) on screen: one table per section,
// in the Hub's style. Every row that belongs to an item opens that item's panel
// at the place to change it (blocker, programme, drawings, the action itself).
import { ArrowUpRight } from 'lucide-react';
import { Card, cx } from '../../components/ui/index.js';
import { cellText } from '../../../hub-core/report.js';

const TONE = { red: 'text-danger', muted: 'text-muted', ok: 'text-ok', amber: 'text-accent' };
const WHERE = { blockers: 'blocker', programme: 'programme', drawings: 'drawings', rfis: 'RFIs & variations', actions: 'actions' };

function Cell({ c, col }) {
  const o = typeof c === 'object' && c ? c : { text: c };
  return (
    <td className={cx('px-3 py-2.5 align-top', col.nowrap && 'whitespace-nowrap font-mono text-[13px]', col.right && 'text-right', TONE[o.tone], o.bold && 'font-semibold')}>
      {cellText(c) || '—'}
    </td>
  );
}

export function ReportView({ sections, onOpen, openRow, empty = 'Nothing to show.' }) {
  if (!sections.length) return <Card className="p-5 text-[14px] text-muted">{empty}</Card>;
  return (
    <div className="flex flex-col gap-4">
      {sections.map((s, i) => (
        <Card key={s.key} id={`sec-${s.key}`} className="scroll-mt-[calc(var(--hub-top,0px)+16px)]">
          <h2 className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 border-b border-line">
            <span className="font-mono text-[12px] font-medium uppercase tracking-[0.12em] text-text-2">{i + 1}. {s.title}</span>
            <span className="font-mono text-[12px] text-muted">{s.rows.length}{s.note ? ` · ${s.note}` : ''}</span>
          </h2>
          <div className="max-lg:overflow-x-auto">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="text-left font-mono text-[11px] uppercase tracking-[0.08em] text-muted border-b border-line">
                  {s.columns.map((c, j) => <th key={j} style={{ width: c.w }} className={cx('px-3 py-2 font-normal', c.right && 'text-right')}>{c.label}</th>)}
                  <th className="w-10" aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r, j) => {
                  const go = r.itemId ? () => onOpen(r) : null;
                  const on = openRow && r.itemId === openRow.item && (r.focus || '') === openRow.focus && (r.rowId || '') === openRow.row;
                  return (
                    <tr key={j} onClick={go || undefined} tabIndex={go ? 0 : undefined} onKeyDown={go ? e => { if (e.key === 'Enter') go(); } : undefined}
                      title={go ? `Open the item at its ${WHERE[r.focus] || 'panel'}` : undefined}
                      className={cx('group border-b border-line last:border-b-0', go && 'cursor-pointer hover:bg-surface-hi focus-visible:bg-surface-hi outline-none', on && 'bg-surface-hi')}>
                      {s.columns.map((c, k) => <Cell key={k} c={r.cells[k]} col={c} />)}
                      <td className="px-2 py-2.5 text-muted">{go && <ArrowUpRight size={14} className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}

/** Left-hand list of sections with counts; jumps to the section. */
export function SectionNav({ label, sections, empty }) {
  return (
    <nav aria-label="Sections" className="flex flex-col gap-1 lg:sticky lg:top-[calc(var(--hub-top,0px)+16px)]">
      <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mb-1">{label}</span>
      {sections.length ? sections.map((x, i) => (
        <a key={x.key} href={`#sec-${x.key}`} onClick={e => { e.preventDefault(); document.getElementById(`sec-${x.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
          className="flex justify-between gap-2 text-[13px] text-text-2 no-underline border-b border-line py-1.5 hover:text-text">
          <span>{i + 1}. {x.title}</span><span className="font-mono text-muted">{x.rows.length}</span>
        </a>
      )) : <span className="text-[13px] text-muted">{empty}</span>}
    </nav>
  );
}
