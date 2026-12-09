// Preview & send the DT summary emails. Renders on the server from the
// snapshot, shows each email as it will arrive, then sends one DT at a time
// through the webhook so every person gets their own result.
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, AlertTriangle, Copy } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Badge, SkeletonRows, cx, useToast } from '../../components/ui/index.js';
import { copyRich } from '../../lib/emailTable.js';
import { api } from '../../lib/api.js';
import { useUpdateRecord } from '../../hooks/hub.js';

// Open DT actions with no Person can't go to anyone: assign them here, then the preview rebuilds.
function Unassigned({ rows, dts, onAssigned }) {
  const update = useUpdateRecord('actions');
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  if (!rows?.length) return null;
  return (
    <div className="px-4 py-3 border-b border-line">
      <p className="m-0 mb-2 text-[13px] text-danger flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {rows.length} DT action{rows.length === 1 ? '' : 's'} with no assignee — they go in nobody’s email.</p>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {rows.map(a => (
          <li key={a.id} className="flex flex-col gap-1">
            <span className="text-[13px] leading-snug">{a.title}{a.item ? <span className="font-mono text-[11px] text-muted"> · {a.item}</span> : null}</span>
            <select aria-label={`Assign ${a.title}`} disabled={busy === a.id} defaultValue="" onChange={e => { const v = e.target.value; if (!v) return; setBusy(a.id); setErr(null); update.mutate({ id: a.id, set: { dtId: v } }, { onSuccess: () => { setBusy(null); onAssigned(); }, onError: x => { setBusy(null); setErr(x.message); } }); }} className="min-h-9 px-2 bg-ground border border-line-strong text-[13px] outline-none focus:border-accent cursor-pointer">
              <option value="">Assign to DT…</option>
              {dts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </li>
        ))}
      </ul>
      {err && <p className="m-0 mt-2 text-[12px] text-danger">Not saved: {err}</p>}
    </div>
  );
}

export function EmailPreview({ dtIds, projectId = '', projectName = '', onClose }) {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['team-email-preview', dtIds?.join(',') || 'all', projectId || 'all'],
    queryFn: () => api('/api/team/email/preview', { method: 'POST', body: { dtIds: dtIds || undefined, projectId: projectId || undefined } }),
    staleTime: 0, gcTime: 0,
  });
  const [ticked, setTicked] = useState(null);
  const [active, setActive] = useState(null);
  const [results, setResults] = useState({});
  const [sending, setSending] = useState(false);
  const dialog = useRef(null);
  const toast = useToast();
  // Copy the tables only (summary, Needs attention, Everything by item) to paste into your own email
  const copyTable = async (e, plain) => {
    const ok = plain
      ? await navigator.clipboard?.writeText(e.tableText).then(() => true, () => false)
      : await copyRich(e.tableHtml, e.tableText);
    toast.show(ok ? `${e.name}: ${plain ? 'copied as plain text' : 'table copied — paste it into your email'}` : 'Copy blocked by the browser: select the table in the preview and copy it by hand', ok ? {} : { tone: 'danger' });
  };
  const copySubject = e => navigator.clipboard?.writeText(e.subject).then(() => toast.show('Subject copied'), () => toast.show('Copy blocked by the browser', { tone: 'danger' }));

  const emails = useMemo(() => data?.emails || [], [data]);
  useEffect(() => {
    if (!data) return;
    setTicked(new Set(emails.filter(e => e.to).map(e => e.dtId)));
    setActive(emails[0]?.dtId || null);
  }, [data, emails]);
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape' && !sending) onClose(); };
    document.addEventListener('keydown', esc);
    dialog.current?.focus();
    return () => document.removeEventListener('keydown', esc);
  }, [onClose, sending]);

  const current = emails.find(e => e.dtId === active);
  const toSend = emails.filter(e => ticked?.has(e.dtId) && e.to && !results[e.dtId]?.ok);
  const toggle = id => setTicked(t => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const send = async () => {
    setSending(true);
    for (const e of toSend) {
      setResults(r => ({ ...r, [e.dtId]: { pending: true } }));
      try {
        const { results: [res] } = await api('/api/team/email/send', { method: 'POST', body: { dtIds: [e.dtId], projectId: projectId || undefined } });
        setResults(r => ({ ...r, [e.dtId]: res }));
      } catch (err) {
        setResults(r => ({ ...r, [e.dtId]: { ok: false, error: err.message } }));
      }
    }
    setSending(false);
  };

  const sentOk = Object.values(results).filter(r => r.ok).length;
  const failed = Object.values(results).filter(r => r.ok === false).length;

  return (
    <div className="fixed inset-0 z-50 bg-ground/80 flex items-stretch sm:items-center justify-center sm:p-6" onPointerDown={e => { if (e.target === e.currentTarget && !sending) onClose(); }}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label="DT emails" className="bg-surface border border-line-strong w-full max-w-[1200px] h-full sm:h-[88vh] flex flex-col outline-none">
        <div className="flex items-center gap-3 px-4 min-h-14 border-b border-line">
          <h2 className="m-0 text-[16px] font-semibold">DT summary emails{projectName ? <span className="font-normal text-muted"> · {projectName} only</span> : null}</h2>
          <span className="font-mono text-[12px] text-muted">All open tasks &amp; actions per DT</span>
          <button type="button" onClick={onClose} disabled={sending} aria-label="Close" className="ml-auto min-h-11 min-w-11 inline-flex items-center justify-center bg-transparent border-0 text-muted hover:text-text cursor-pointer"><X size={18} /></button>
        </div>

        {isPending ? <div className="p-4"><SkeletonRows rows={8} /></div>
          : error ? <p className="m-0 p-4 text-danger text-[14px]">Couldn’t build the preview: {error.message}</p>
          : (
            <div className="flex-1 min-h-0 flex flex-col md:flex-row">
              <div className="md:w-[340px] shrink-0 border-b md:border-b-0 md:border-r border-line overflow-y-auto max-h-[38vh] md:max-h-none">
                {data.configured && data.noEmail.length > 0 && (
                  <p className="m-0 px-4 py-3 border-b border-line text-[13px] text-accent flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> No email on file for {data.noEmail.map(x => x.name).join(', ')} — add it in Triage → Team.</p>
                )}
                <Unassigned rows={data.unassigned} dts={data.dts || []} onAssigned={() => refetch()} />
                {emails.length === 0 && <p className="m-0 px-4 py-3 text-[14px] text-muted">No DT has any open tasks or actions.</p>}
                <ul className="m-0 p-0 list-none">
                  {emails.map(e => {
                    const res = results[e.dtId];
                    return (
                      <li key={e.dtId} className={cx('border-b border-line flex items-center', active === e.dtId && 'bg-surface-hi')}>
                        {data.configured && <label className="pl-4 min-h-14 inline-flex items-center cursor-pointer">
                          <input type="checkbox" aria-label={`Send to ${e.name}`} disabled={!e.to || sending || res?.ok} checked={!!ticked?.has(e.dtId) && !!e.to} onChange={() => toggle(e.dtId)} className="w-5 h-5 accent-accent" />
                        </label>}
                        <button type="button" onClick={() => setActive(e.dtId)} className="flex-1 min-w-0 min-h-14 px-3 py-2 text-left bg-transparent border-0 cursor-pointer text-text">
                          <span className="block text-[14px] truncate">{e.name}</span>
                          <span className="block font-mono text-[11px] text-muted truncate">{data.configured ? `${e.to || 'no email'} · ` : ''}{e.meta.taskCount} task{e.meta.taskCount === 1 ? '' : 's'} · {e.meta.actionCount} action{e.meta.actionCount === 1 ? '' : 's'}{e.meta.overdueCount ? ` · ${e.meta.overdueCount} overdue` : ''}</span>
                        </button>
                        <span className="pr-3">
                          {res?.pending && <Badge tone="info">Sending…</Badge>}
                          {res?.ok && <Badge tone="ok"><Check size={11} className="mr-1" />Sent</Badge>}
                          {res?.ok === false && <Badge tone="danger" className="max-w-[120px] truncate" title={res.error}>Failed</Badge>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {data.skipped.length > 0 && (
                  <p className="m-0 px-4 py-3 font-mono text-[11px] text-muted">Nothing open (skipped): {data.skipped.map(x => x.name).join(', ')}</p>
                )}
              </div>
              <div className="flex-1 min-h-0 flex flex-col">
                {current ? <>
                  <div className="px-4 py-2 border-b border-line font-mono text-[12px] text-text-2">
                    <div>To: {current.to ? `${current.name} <${current.to}>` : data.configured ? <span className="text-danger">no email address</span> : current.name}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => copySubject(current)} title="Copy subject" className="bg-transparent border-0 p-0 font-mono text-[12px] text-text-2 hover:text-text cursor-pointer text-left">Subject: {current.subject}</button>
                      <span className="ml-auto flex gap-2">
                        <Button variant="secondary" onClick={() => copyTable(current, true)}>Plain text</Button>
                        <Button onClick={() => copyTable(current, false)}><Copy size={14} aria-hidden="true" /> Copy table</Button>
                      </span>
                    </div>
                    {results[current.dtId]?.ok === false && <div className="text-danger">Error: {results[current.dtId].error}</div>}
                  </div>
                  <iframe title={`Email to ${current.name}`} srcDoc={data.configured ? current.html : current.tableHtml} sandbox="" className="flex-1 w-full bg-white border-0" />
                </> : <p className="m-0 p-4 text-[14px] text-muted">Pick a DT to see their email.</p>}
              </div>
            </div>
          )}

        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-t border-line">
          <span className="font-mono text-[12px] text-muted">
            {!data?.configured ? 'Pick a DT, then Copy table and paste it into your email'
              : sentOk || failed ? `${sentOk} sent${failed ? ` · ${failed} failed` : ''} · sent from gfdc.dt1@gmail.com via Make` : `${toSend.length} selected · sent from gfdc.dt1@gmail.com via Make`}
          </span>
          <Button variant="secondary" className="ml-auto" onClick={onClose} disabled={sending}>{sentOk || !data?.configured ? 'Close' : 'Cancel'}</Button>
          {data?.configured && <Button onClick={send} disabled={sending || toSend.length === 0}>
            {sending ? 'Sending…' : failed && !toSend.some(e => !results[e.dtId]) ? `Retry ${toSend.length}` : `Send ${toSend.length}`}
          </Button>}
        </div>
      </div>
    </div>
  );
}
