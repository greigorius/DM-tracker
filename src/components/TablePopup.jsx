// "Copy table" pop-up for reports (project summary, agendas, time, finishes schedule):
// the report as an email-friendly table to paste into Outlook or Gmail, with
// column toggles, optional title bar and greeting / sign-off. Nothing is sent.
// Same look and controls as EmailTablePopup (DT emails, tracker summaries).
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Copy } from 'lucide-react';
import { Button, cx, useToast } from './ui/index.js';
import { useStored } from '../pages/brief/shared.jsx';
import { buildSectionsTable, copyRich } from '../lib/emailTable.js';

/**
 * sections   see buildSectionsTable
 * label      pop-up heading ("Project summary")
 * heading    what it's about (project name); also the title bar text
 * subtitle   title bar extra (date)
 * storeKey   remembers the column choice per report
 * extra      controls shown beside the column chips (view options)
 * intro      default greeting
 */
export function TablePopup({ sections, label, heading, subtitle, storeKey, extra, intro: introText, onClose }) {
  const toast = useToast();
  const dialog = useRef(null);
  const allCols = useMemo(() => {
    const m = new Map();
    for (const s of sections) for (const c of s.columns) if (!c.fixed && !m.has(c.key)) m.set(c.key, c);
    return [...m.values()];
  }, [sections]);
  const [hidden, setHidden] = useStored(`hub.tablePopup.${storeKey}.hide`, '');
  const [barOn, setBarOn] = useStored(`hub.tablePopup.${storeKey}.bar`, '1');
  const [wrapOn, setWrapOn] = useStored(`hub.tablePopup.${storeKey}.wrap`, '');
  const [intro, setIntro] = useState(introText || 'Hi all,\n\nPlease see below the current position.');
  const [outro, setOutro] = useState('Kind regards,\nGreig');
  const off = new Set(String(hidden || '').split(',').filter(Boolean));
  const show = allCols.map(c => c.key).filter(k => !off.has(k));
  const toggle = k => { const s = new Set(off); if (s.has(k)) s.delete(k); else s.add(k); setHidden([...s].join(',')); };
  const wrap = wrapOn === '1';
  const rows = sections.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.rows.length, 0), 0);

  const { html, text } = buildSectionsTable({
    sections, show, title: barOn === '1' ? `${label} — ${heading}` : '', subtitle,
    intro: wrap ? intro : '', outro: wrap ? outro : '',
  });

  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    dialog.current?.focus();
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const copy = async plain => {
    const ok = plain ? await navigator.clipboard?.writeText(text).then(() => true, () => false) : await copyRich(html, text);
    toast.show(ok ? (plain ? 'Copied as plain text' : 'Copied — paste it into your email') : 'Copy blocked by the browser: select the table and copy it by hand', ok ? {} : { tone: 'danger' });
  };
  const chip = on => cx('min-h-9 px-3 border text-[12px] cursor-pointer', on ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-text-2 hover:text-text');
  const ta = 'w-full px-3 py-2 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent resize-y';

  return (
    <div className="fixed inset-0 z-50 bg-ground/80 flex items-stretch sm:items-center justify-center sm:p-6" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${label} — ${heading}`} className="bg-surface border border-line-strong w-full max-w-[1100px] h-full sm:h-auto sm:max-h-[92vh] flex flex-col outline-none">
        <div className="flex items-center gap-3 px-4 min-h-14 border-b border-line">
          <h2 className="m-0 text-[16px] font-semibold truncate">{label} · {heading}</h2>
          <span className="font-mono text-[12px] text-muted shrink-0">{rows} row{rows === 1 ? '' : 's'}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto min-h-11 min-w-11 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer"><X size={18} /></button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-line">
          {extra}
          {extra && <span className="mx-1 w-px h-6 bg-line" />}
          {allCols.length > 1 && <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mr-1">Columns</span>}
          {allCols.length > 1 && allCols.map(c => <button key={c.key} type="button" aria-pressed={!off.has(c.key)} onClick={() => toggle(c.key)} className={chip(!off.has(c.key))}>{c.label}</button>)}
          <span className="mx-1 w-px h-6 bg-line" />
          <button type="button" aria-pressed={barOn === '1'} onClick={() => setBarOn(barOn === '1' ? '' : '1')} className={chip(barOn === '1')}>Title bar</button>
          <button type="button" aria-pressed={wrap} onClick={() => setWrapOn(wrap ? '' : '1')} className={chip(wrap)}>Greeting &amp; sign-off</button>
        </div>

        {wrap && (
          <div className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2 px-4 py-2 border-b border-line">
            <textarea aria-label="Greeting and intro" rows={3} value={intro} onChange={e => setIntro(e.target.value)} className={ta} />
            <textarea aria-label="Sign-off" rows={3} value={outro} onChange={e => setOutro(e.target.value)} className={ta} />
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-auto bg-white p-4">
          {rows ? <div className="text-[#1f2933]" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="m-0 text-[14px] text-[#5f6b7a]">Nothing to show with these options.</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-line">
          <Button variant="secondary" onClick={() => copy(true)} disabled={!rows}>Plain text</Button>
          <Button onClick={() => copy(false)} disabled={!rows}><Copy size={14} aria-hidden="true" /> Copy table</Button>
        </div>
      </div>
    </div>
  );
}

// Widths are minimums, not fixed: short columns keep their size, and the spare width is shared
// across the columns by how much text they hold (a fixed width left everything squeezed left,
// with the last free-text column taking the rest). Free-text columns get a floor so they read.
const colStyle = c => ({ minWidth: c.width || (c.nowrap ? undefined : 180) });

/** The same sections drawn in the Hub's styles (the page body), so screen and email match. */
export function SectionsView({ sections, show, onRow }) {
  const keep = cols => (show ? cols.filter(c => c.fixed || show.includes(c.key)) : cols);
  const TONE = { red: 'text-danger font-semibold', amber: 'text-accent font-semibold', green: 'text-ok font-semibold' };
  const live = sections.filter(s => s.groups.some(g => g.rows.length) || s.empty);
  if (!live.length) return <p className="m-0 p-4 text-[14px] text-muted">Nothing to show.</p>;
  return (
    <div className="flex flex-col gap-5">
      {live.map((s, si) => {
        const cols = keep(s.columns);
        return (
          <section key={s.heading || si} className="flex flex-col gap-1.5">
            {s.heading && <h3 className="m-0 text-[15px] font-semibold">{s.heading}</h3>}
            {s.note && <p className="m-0 text-[12px] text-muted">{s.note}</p>}
            {s.groups.some(g => g.rows.length) ? (
              <div className="overflow-x-auto border border-line">
                <table className="w-full border-collapse text-[13px]" style={{ tableLayout: 'auto' }}>
                  <thead>
                    <tr className="bg-surface-hi">
                      {cols.map(c => <th key={c.key} style={colStyle(c)} className="text-left font-mono text-[11px] uppercase tracking-[0.06em] text-muted font-normal px-2.5 py-2 border-b border-line">{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {s.groups.filter(g => g.rows.length).map((g, gi) => [
                      g.name ? <tr key={`g${gi}`}><td colSpan={cols.length} className="px-2.5 py-1.5 bg-surface border-b border-line font-semibold text-[13px]">{g.name}{g.count === false ? '' : <span className="ml-2 font-mono text-[11px] text-muted font-normal">{g.rows.length}</span>}</td></tr> : null,
                      ...g.rows.map((r, ri) => (
                        <tr key={`${gi}-${ri}`} onClick={onRow && r._id ? () => onRow(r) : undefined} className={cx('border-b border-line last:border-b-0 align-top', onRow && r._id && 'cursor-pointer hover:bg-surface-hi')}>
                          {cols.map(c => (
                            <td key={c.key} className={cx('px-2.5 py-1.5', c.nowrap ? 'whitespace-nowrap' : 'whitespace-pre-line', c.bold && 'font-semibold', c.muted && 'text-muted', TONE[r._tone?.[c.key]], c.mono && 'font-mono text-[12px]')}>{r[c.key] ?? ''}</td>
                          ))}
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            ) : <p className="m-0 text-[13px] text-muted">{s.empty}</p>}
          </section>
        );
      })}
    </div>
  );
}
