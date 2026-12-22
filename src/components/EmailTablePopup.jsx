// "Email" pop-up: open actions as an email-friendly table to copy and paste
// into a new email or an existing chain (Outlook / Gmail). Nothing is sent
// from the Hub. Used by the Suppliers lens and the Actions tracker.
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Copy, Mail } from 'lucide-react';
import { Button, cx, useToast } from './ui/index.js';
import { useStored } from '../pages/brief/shared.jsx';
import { EMAIL_COLUMNS, buildEmailTable, copyRich, ukDate } from '../lib/emailTable.js';

const DEFAULT_COLS = 'ref,item,title,raised,due,status';
const FIXED = new Set(['ref', 'title']); // always in the table: the ref is how rows get referred to in replies

/**
 * rows: { project, ref, item, title, party, raised, due, nextAction }
 * heading: who it's for (company / ball in court), shown in the pop-up and the title bar
 * email: optional address for "New email"
 * contactName: optional, for the greeting
 * showParty: start with the "With" column on (mixed companies)
 * intro: optional greeting/intro text (defaults to the supplier wording)
 */
export function EmailTablePopup({ rows, today, heading, email, contactName, showParty, intro: introText, label = 'Email', extra, onClose }) {
  const toast = useToast();
  const dialog = useRef(null);
  const [colsStored, setColsStored] = useStored('hub.emailTable.cols', DEFAULT_COLS);
  const [barOn, setBarOn] = useStored('hub.emailTable.bar', '1');
  const [wrapOn, setWrapOn] = useStored('hub.emailTable.wrap', '');
  const first = (contactName || '').trim().split(/\s+/)[0];
  const [intro, setIntro] = useState(introText || `${first ? `Hi ${first},` : 'Hi,'}\n\nPlease see below the items currently open with ${heading}. Could you come back to us on each by the date shown, or let us know if anything has already been sent over.`);
  const [outro, setOutro] = useState('Kind regards,\nGreig');

  const columns = useMemo(() => {
    const set = new Set(String(colsStored || DEFAULT_COLS).split(',').filter(Boolean));
    if (showParty) set.add('party');
    FIXED.forEach(k => set.add(k));
    return EMAIL_COLUMNS.map(c => c.key).filter(k => set.has(k));
  }, [colsStored, showParty]);
  const toggleCol = k => {
    if (FIXED.has(k)) return;
    const set = new Set(String(colsStored || DEFAULT_COLS).split(',').filter(Boolean));
    if (columns.includes(k)) set.delete(k); else set.add(k);
    setColsStored([...set].join(','));
  };

  const wrap = wrapOn === '1';
  const { html, text } = useMemo(() => buildEmailTable({
    rows, columns, today,
    title: barOn === '1' ? `Open items — ${heading}` : '',
    intro: wrap ? intro : '', outro: wrap ? outro : '',
  }), [rows, columns, today, barOn, heading, wrap, intro, outro]);
  const subject = `${heading} — open items · ${ukDate(today)}`;

  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    dialog.current?.focus();
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const copy = async plain => {
    const ok = plain
      ? await navigator.clipboard?.writeText(text).then(() => true, () => false)
      : await copyRich(html, text);
    toast.show(ok ? (plain ? 'Copied as plain text' : 'Copied — paste it into your email') : 'Copy blocked by the browser: select the table and copy it by hand', ok ? {} : { tone: 'danger' });
  };
  const copySubject = () => navigator.clipboard?.writeText(subject).then(() => toast.show('Subject copied'), () => toast.show('Copy blocked by the browser', { tone: 'danger' }));

  const chip = on => cx('min-h-9 px-3 border text-[12px] cursor-pointer', on ? 'bg-surface-hi border-accent text-accent' : 'bg-transparent border-line-strong text-text-2 hover:text-text');
  const ta = 'w-full px-3 py-2 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent resize-y';

  return (
    <div className="fixed inset-0 z-50 bg-ground/80 flex items-stretch sm:items-center justify-center sm:p-6" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${label} for ${heading}`} className="bg-surface border border-line-strong w-full max-w-[980px] h-full sm:h-auto sm:max-h-[90vh] flex flex-col outline-none">
        <div className="flex items-center gap-3 px-4 min-h-14 border-b border-line">
          <h2 className="m-0 text-[16px] font-semibold truncate">{label} · {heading}</h2>{extra}
          <span className="font-mono text-[12px] text-muted shrink-0">{rows.length} open</span>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto min-h-11 min-w-11 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer"><X size={18} /></button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-line">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted mr-1">Columns</span>
          {EMAIL_COLUMNS.map(c => <button key={c.key} type="button" aria-pressed={columns.includes(c.key)} onClick={() => toggleCol(c.key)} className={chip(columns.includes(c.key))} disabled={FIXED.has(c.key)}>{c.label}</button>)}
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
          {rows.length
            ? <div className="text-[#1f2933]" dangerouslySetInnerHTML={{ __html: html }} />
            : <p className="m-0 text-[14px] text-[#5f6b7a]">Nothing open to send.</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-line">
          <button type="button" onClick={copySubject} className="min-h-11 px-2 bg-transparent border-0 font-mono text-[12px] text-muted hover:text-text-2 cursor-pointer text-left truncate max-w-full" title="Copy subject">Subject: {subject}</button>
          <span className="ml-auto flex flex-wrap gap-2">
            {email && <a href={`mailto:${email}?subject=${encodeURIComponent(subject)}`} className="min-h-11 px-4 inline-flex items-center gap-2 border border-line-strong text-text no-underline font-mono text-[13px] uppercase tracking-[0.08em] hover:bg-surface-hi"><Mail size={14} aria-hidden="true" /> New email</a>}
            <Button variant="secondary" onClick={() => copy(true)} disabled={!rows.length}>Plain text</Button>
            <Button onClick={() => copy(false)} disabled={!rows.length}><Copy size={14} aria-hidden="true" /> Copy table</Button>
          </span>
        </div>
      </div>
    </div>
  );
}
