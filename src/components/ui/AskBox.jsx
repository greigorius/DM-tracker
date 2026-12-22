// The Ask box, in the header on every page: ask a plain question about the live projects
// ("what's blocking 051?", "what's with the Architect this week?") and Claude answers from the Hub's
// own data (hub-core/ask.js). The answer drops down under the box with links to the items it's
// about; follow-ups carry the last few questions so "and 053?" works. Read only: nothing is saved
// to Notion. Press / anywhere to jump into it.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, X, Loader2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useSnapshots } from '../../hooks/hub.js';

const POLL_MS = 1200;
const projectNow = () => { try { const v = localStorage.getItem('hub.brief.project'); return v ? v.replace(/^"|"$/g, '') : null; } catch { return null; } };

export function AskBox() {
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState([]); // [{ q, id, status, answer, itemIds, error }]
  const [open, setOpen] = useState(false);
  const input = useRef(null), box = useRef(null), panel = useRef(null);
  const { data } = useSnapshots(['tasks']);
  const names = new Map(data.tasks.map(t => [t.id, t.title]));
  const busy = turns.some(t => t.status === 'running');

  // "/" focuses the box (not while typing elsewhere)
  useEffect(() => {
    const onKey = e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target; if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault(); input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Wait for the running answer
  const running = turns.find(t => t.status === 'running' && t.id);
  useEffect(() => {
    if (!running) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const r = await api(`/api/ask/${running.id}`);
        if (stop) return;
        if (r.status !== 'running') setTurns(ts => ts.map(t => (t.id === r.id ? { ...t, ...r } : t)));
        else setTimeout(tick, POLL_MS);
      } catch (e) { if (!stop) setTurns(ts => ts.map(t => (t.id === running.id ? { ...t, status: 'error', error: e.message } : t))); }
    };
    const t = setTimeout(tick, POLL_MS);
    return () => { stop = true; clearTimeout(t); };
  }, [running?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { panel.current?.scrollTo?.({ top: panel.current.scrollHeight, behavior: 'smooth' }); }, [turns]);

  const ask = async e => {
    e?.preventDefault();
    const text = q.trim();
    if (!text || busy) return;
    const history = turns.filter(t => t.status === 'done').slice(-3).map(t => ({ q: t.q, answer: t.answer }));
    const key = Date.now();
    setTurns(ts => [...ts, { key, q: text, status: 'running' }]);
    setQ(''); setOpen(true);
    try {
      const r = await api('/api/ask', { method: 'POST', body: { q: text, projectId: projectNow(), history } });
      setTurns(ts => ts.map(t => (t.key === key ? { ...t, id: r.id } : t)));
    } catch (err) { setTurns(ts => ts.map(t => (t.key === key ? { ...t, status: 'error', error: err.message } : t))); }
  };

  return (
    <div ref={box} className="relative w-full sm:w-[360px] lg:w-[440px] shrink-0 order-last sm:order-none"
      onBlur={e => { if (!box.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <form onSubmit={ask} className="relative">
        <Sparkles size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-accent pointer-events-none" aria-hidden="true" />
        <input ref={input} value={q} onChange={e => setQ(e.target.value)} onFocus={() => turns.length && setOpen(true)}
          onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); } }}
          placeholder={turns.length ? 'Ask a follow-up…' : 'Ask about your projects…  ( / )'} aria-label="Ask about your projects"
          className="w-full min-h-11 pl-9 pr-10 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent" />
        {busy && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted animate-spin" aria-label="Answering" />}
      </form>
      {open && turns.length > 0 && (
        <div ref={panel} tabIndex={-1} className="absolute z-40 left-0 right-0 sm:left-auto sm:w-[min(640px,90vw)] mt-1 bg-surface border border-line-strong shadow-lg max-h-[70vh] overflow-y-auto">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-line sticky top-0 bg-surface">
            <span className="font-mono text-[11px] text-muted">Answers from the Hub's data · nothing is saved</span>
            <button type="button" onClick={() => { setTurns([]); setOpen(false); }} title="Clear" aria-label="Clear the answers"
              className="min-h-9 min-w-9 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer"><X size={15} /></button>
          </div>
          <ol className="m-0 p-0 list-none" aria-live="polite">
            {turns.map(t => (
              <li key={t.key} className="px-3 py-2.5 border-b border-line last:border-b-0 flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-text">{t.q}</span>
                {t.status === 'running' && <span className="text-[13px] text-muted inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Reading the projects…</span>}
                {t.status === 'error' && <span className="text-[13px] text-danger">{t.error}</span>}
                {t.status === 'done' && <p className="m-0 text-[14px] text-text-2 whitespace-pre-line leading-snug">{t.answer}</p>}
                {t.status === 'done' && t.itemIds?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {t.itemIds.map(id => (
                      <Link key={id} to={`/workspace/items?item=${id}`} onClick={() => setOpen(false)}
                        className="min-h-8 px-2 inline-flex items-center border border-line-strong text-[12px] text-text-2 no-underline hover:border-accent hover:text-text">
                        {names.get(id) || 'Open item'}
                      </Link>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
