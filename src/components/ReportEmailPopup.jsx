// "Email" pop-out for reports (meeting agenda, weekly report): the same frame as
// the DT / tracker email (EmailTablePopup): pick what goes in, title bar and
// greeting toggles, the table on white as it will arrive, Copy table. Nothing
// is sent from the Hub.
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Copy } from 'lucide-react';
import { Button, cx, useToast } from './ui/index.js';
import { useStored } from '../pages/brief/shared.jsx';
import { copyRich } from '../lib/emailTable.js';

/**
 * heading: what it is (shown in the pop-out header); subject: email subject
 * sections: [{ key, title, rows }] the report can include, in order
 * build({ only, bar, summary, intro, outro }) → { html, text }
 * storeKey: remembers the section, bar and greeting choices per report type
 * hasSummary: offer the summary paragraph toggle; intro: default greeting
 */
export function ReportEmailPopup({ heading, subject, sections, build, storeKey, hasSummary, intro: introText = 'Hi all,\n\nPlease see below.', onClose }) {
  const toast = useToast();
  const dialog = useRef(null);
  const [offStored, setOffStored] = useStored(`hub.${storeKey}.off`, '');
  const [barOn, setBarOn] = useStored(`hub.${storeKey}.bar`, '1');
  const [sumOn, setSumOn] = useStored(`hub.${storeKey}.summary`, '1');
  const [wrapOn, setWrapOn] = useStored(`hub.${storeKey}.wrap`, '');
  const [intro, setIntro] = useState(introText);
  const [outro, setOutro] = useState('Kind regards,\nGreig');

  const off = useMemo(() => new Set(String(offStored || '').split(',').filter(Boolean)), [offStored]);
  const only = useMemo(() => sections.map(s => s.key).filter(k => !off.has(k)), [sections, off]);
  const toggle = k => { const n = new Set(off); if (n.has(k)) n.delete(k); else n.add(k); setOffStored([...n].join(',')); };
  const wrap = wrapOn === '1';
  const { html, text } = useMemo(() => build({ only, bar: barOn === '1', summary: sumOn === '1', intro: wrap ? intro : '', outro: wrap ? outro : '' }),
    [build, only, barOn, sumOn, wrap, intro, outro]);
  const rows = sections.filter(s => only.includes(s.key)).reduce((n, s) => n + s.rows.length, 0);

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
  const copySubject = () => navigator.clipboard?.writeText(subject).then(() => toast.show('Subject copied'), () => toast.show('Copy blocked by the browser', { tone: 'danger' }));
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.show('Pop-up blocked: allow pop-ups to print', { tone: 'danger' }); return; }
    w.document.write(`<!doctype html><html><head><title>${subject.replace(/</g, '')}</title><style>@page{margin:14mm}body{margin:0;background:#fff}</style></head><body>${html}</body></html>`);
    w.document.close(); w.focus(); w.print();
  };

  const chip = on => cx('min-h-9 px-3 border text-[12px] cursor-pointer', on ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-text-2 hover:text-text');
  const ta = 'w-full px-3 py-2 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent resize-y';

  return (
    <div className="fixed inset-0 z-[1500] bg-ground/80 flex items-stretch sm:items-center justify-center sm:p-6" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Email · ${heading}`} className="bg-surface border border-line-strong w-full max-w-[980px] h-full sm:h-auto sm:max-h-[90vh] flex flex-col outline-none">
        <div className="flex items-center gap-3 px-4 min-h-14 border-b border-line">
          <h2 className="m-0 text-[16px] font-semibold truncate">Email · {heading}</h2>
          <span className="font-mono text-[12px] text-muted shrink-0">{only.length} section{only.length === 1 ? '' : 's'} · {rows} row{rows === 1 ? '' : 's'}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto min-h-11 min-w-11 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer"><X size={18} /></button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-line">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mr-1">Sections</span>
          {sections.map(s => <button key={s.key} type="button" aria-pressed={!off.has(s.key)} onClick={() => toggle(s.key)} className={chip(!off.has(s.key))}>{s.title} · {s.rows.length}</button>)}
          <span className="mx-1 w-px h-6 bg-line" />
          <button type="button" aria-pressed={barOn === '1'} onClick={() => setBarOn(barOn === '1' ? '' : '1')} className={chip(barOn === '1')}>Title bar</button>
          {hasSummary && <button type="button" aria-pressed={sumOn === '1'} onClick={() => setSumOn(sumOn === '1' ? '' : '1')} className={chip(sumOn === '1')}>Summary</button>}
          <button type="button" aria-pressed={wrap} onClick={() => setWrapOn(wrap ? '' : '1')} className={chip(wrap)}>Greeting &amp; sign-off</button>
        </div>

        {wrap && (
          <div className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2 px-4 py-2 border-b border-line">
            <textarea aria-label="Greeting and intro" rows={3} value={intro} onChange={e => setIntro(e.target.value)} className={ta} />
            <textarea aria-label="Sign-off" rows={3} value={outro} onChange={e => setOutro(e.target.value)} className={ta} />
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-auto bg-white p-4">
          <div className="text-[#1f2933]" dangerouslySetInnerHTML={{ __html: html }} />
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-line">
          <button type="button" onClick={copySubject} className="min-h-11 px-2 bg-transparent border-0 font-mono text-[12px] text-muted hover:text-text-2 cursor-pointer text-left truncate max-w-full" title="Copy subject">Subject: {subject}</button>
          <span className="ml-auto flex flex-wrap gap-2">
            <Button variant="secondary" onClick={print}>Print</Button>
            <Button variant="secondary" onClick={() => copy(true)}>Plain text</Button>
            <Button onClick={() => copy(false)}><Copy size={14} aria-hidden="true" /> Copy table</Button>
          </span>
        </div>
      </div>
    </div>
  );
}
