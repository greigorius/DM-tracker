// Items page programme editor (Programme Dates DB, new engine).
// Change DT days with the sliders, pin a submission (or production) date so it holds,
// or override a DT start / client return. Everything recalculates live; nothing goes to
// Notion until Apply, which writes the inputs and forecasts and logs the moved dates on
// the item's activity (picked up by the DT copy-table email).
import { useMemo, useState } from 'react';
import { Layers } from 'lucide-react';
import { Pin, PinOff, RotateCcw, X } from 'lucide-react';
import { Badge, cx, useToast } from '../../components/ui/index.js';
import { useItemForecast, useApplyItemProgramme } from '../../hooks/programmeDates.js';
import { useUpdateRecord } from '../../hooks/hub.js';
import { itemTracks, drawingPositions, suggestTracks, itemForecast, pendingReverts, storedForecast, movedDates, cleanTrackName } from '../../../hub-core/programme/item-forecast.js';
import { useDraft, useDraftIds, setDraft, clearDraft, draftKey } from './drafts.js';
import { fmt } from '../../../hub-core/programme/view.js';
import { wdBetween, REISSUE_REASONS } from '../../../hub-core/programme/schedule.js';
import { useUpdateProgrammeItem } from '../../hooks/programme.js';

const ISSUE = new Set(['S4', 'S5', 'A4.5', 'PRD']);
const NAME = { S4: 'Approval issue', S5: 'Revision issue', 'A4.5': 'Construction issue', PRD: 'Production issue', Production: 'Production', Install: 'Install' };
const apprWord = st => (st === 'A4.5' || st === 'PRD' ? 'Sign-off' : 'Return');
// Day sliders run 0–100 in 100-day blocks. The block only changes when you let go:
// release at the top and it opens the next 100 (100 → 200 …), release low in a later
// block and it drops back. Changing the range mid-drag would make the thumb jump.
const SLIDER_BLOCK = 100;
// Block holding a value: 0–100 for 0–99, 100–200 for 100–199 …
const blockMax = v => SLIDER_BLOCK * (Math.floor(Math.max(0, v || 0) / SLIDER_BLOCK) + 1);
function DaysSlider({ value, onChange, label }) {
  const [max, setMax] = useState(() => Math.max(SLIDER_BLOCK, blockMax((value || 0) - 1)));
  // On release: at the top → next block; at the bottom of a later block → previous block
  const settle = e => {
    const v = Number(e.currentTarget.value);
    if (v >= max) setMax(max + SLIDER_BLOCK);
    else if (v <= max - SLIDER_BLOCK && max > SLIDER_BLOCK) setMax(max - SLIDER_BLOCK);
  };
  const min = max - SLIDER_BLOCK;
  return (
    <span className="flex items-center gap-2">
      <input type="range" min={min} max={max} step="1" value={Math.min(max, Math.max(min, value ?? 0))} aria-label={label}
        onChange={e => onChange(Number(e.target.value))} onPointerUp={settle} onKeyUp={settle} onBlur={settle}
        className="flex-1 min-w-0 accent-[var(--color-accent)]" />
      <span className="shrink-0 font-mono text-[10px] text-muted w-[54px] text-right" title="Let go at the top for the next 100 days, at the bottom for the previous 100">{max - SLIDER_BLOCK}–{max}</span>
    </span>
  );
}
const inputCls = 'min-h-9 w-[150px] px-2 bg-ground border border-line-strong text-text font-mono text-[13px] outline-none focus:border-accent';
const iconBtn = 'min-h-9 min-w-9 inline-flex items-center justify-center border bg-transparent cursor-pointer';
const signed = n => (n > 0 ? `+${n}` : `${n}`);

// What the user sees for a stage's driving dates (a reissue replaces the issued dates)
const shown = s => (s?.reissue ? { ...s, ...s.reissue } : s || {});

function Was({ now, was }) {
  if (!was || now === was) return null;
  const d = wdBetween(was, now);
  return <span className={cx('font-mono text-[11px]', d > 0 ? 'text-danger' : 'text-ok')} title={`Saved: ${fmt(was, true)}`}>was {fmt(was)} · {signed(d)}d</span>;
}

// One date line: label, value (input when editable), what kind of date it is, and its controls
function DateLine({ label, value, was, kind, editable, onChange, onClear, cleared, children }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center justify-between gap-2 text-[12px] text-text-2">
        <span>{label}</span>
        <span className={cx('font-mono text-[11px]', kind === 'Actual' ? 'text-ok' : kind === 'Pinned' || kind === 'Fixed' || kind === 'Set' ? 'text-accent' : kind === 'Latest' ? 'text-info' : 'text-muted')}>{kind}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {editable
          ? <input type="date" aria-label={label} value={value || ''} onChange={e => e.target.value && onChange(e.target.value)} className={inputCls} />
          : <span className={cx('font-mono text-[14px] min-h-9 inline-flex items-center', kind === 'Actual' ? 'text-text' : 'text-text-2')}>{value ? fmt(value, true) : '—'}</span>}
        {children}
        {cleared && <button type="button" onClick={onClear} title="Back to automatic" aria-label={`${label}: back to automatic`} className={cx(iconBtn, 'border-line-strong text-muted hover:text-text')}><X size={13} /></button>}
      </span>
      <Was now={value} was={was} />
    </div>
  );
}

function StageEditor({ s, b, row = {}, d = {}, set, today, revert }) {
  if (s.notRequired) {
    return (
      <div className="flex flex-col gap-2 p-4 border-t-[3px] border-t-line bg-surface">
        <span className="font-semibold">{s.stage}</span>
        <span className="font-mono text-[13px] text-muted">Not required</span>
      </div>
    );
  }
  const f = shown(s), fb = shown(b);
  const re = s.reissue || null;                          // back C: the reissue is the open cycle
  const open = (!s.subActual && !s.noForecast) || !!re;  // still to issue (or reissue): everything editable
  const returnOpen = s.subActual && !s.apprActual && !re;
  const daysKey = re ? 'reDtDays' : 'dtDays';
  const daysVal = re ? re.dtDays : s.dtDays, daysSrc = re ? re.dtSource : s.dtSource;
  const daysWas = re ? b?.reissue?.dtDays : b?.dtDays;
  const dtDays = d[daysKey] !== undefined ? d[daysKey] : row[daysKey];
  const pinned = re ? !!re.pinned : !!s.pinned;
  const early = re ? re.early : s.early, drivenBy = re ? re.drivenBy : s.drivenBy;
  const startSet = re ? re.startOverride : s.startOverride || (d.ovStart ?? row.ovStart);
  const apprSet = re ? re.apprOverride : s.apprOverride;
  const tone = s.conflict ? 'danger' : s.startPast ? 'danger' : pinned ? 'accent' : s.subActual && !re ? 'ok' : re ? 'accent' : 'muted';
  const tag = s.noForecast ? 'Past drawing' : re ? `Reissue (${s.reissueReason || `back ${s.grade}`})${pinned ? ' · pinned' : early ? ` · latest for ${drivenBy}` : ''}` : s.subActual ? (s.apprActual ? `Issued · ${s.grade || 'returned'}` : 'Issued · awaiting') : pinned ? 'Pinned' : early ? `Latest for ${drivenBy}` : 'Forecast';
  const startKind = s.subActual && !re ? (s.dtStartAssumed ? 'Assumed' : 'Actual') : startSet ? 'Set' : early || pinned ? 'Latest' : 'Forecast';
  const subKind = s.subActual && !re ? 'Actual' : pinned ? 'Pinned' : early ? 'Latest' : 'Forecast';
  const apprKind = s.apprActual && !re ? 'Actual' : apprSet ? 'Set' : early ? 'Latest' : 'Forecast';

  return (
    <div className={cx('flex flex-col gap-3 p-4 border-t-[3px] bg-surface min-w-0', tone === 'danger' ? 'border-t-danger' : tone === 'accent' ? 'border-t-accent' : tone === 'ok' ? 'border-t-ok' : 'border-t-line-strong')}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="flex flex-col"><span className="font-semibold">{s.stage}</span><span className="text-[11px] text-muted">{NAME[s.stage]}</span></span>
        <span className={cx('text-[12px] text-right', tone === 'danger' ? 'text-danger' : tone === 'accent' ? 'text-accent' : tone === 'ok' ? 'text-ok' : 'text-muted')}>{tag}</span>
      </span>

      {revert && <span className="px-2 py-1 border border-danger/60 text-[12px] text-danger">{revert.title.replace(/^(\[.+?\] )?(S4|S5) /, '')}</span>}

      {/* First issue, when this is a reissue: history only */}
      {re && (
        <span className="flex flex-col gap-0.5 px-2 py-1.5 border-l-2 border-line-strong text-[12px] text-muted">
          <span>Issued {fmt(s.sub, true)} · back {s.grade} {fmt(s.appr, true)}</span>
          {s.dtDays != null && <span>{s.dtDays} WD{s.dtSource === 'actual' ? ' (actual)' : ''}</span>}
        </span>
      )}

      {/* DT days slider (the reissue's own days once a stage is back C) */}
      {open ? (
        <label className="flex flex-col gap-1">
          <span className="flex items-center justify-between gap-2 text-[12px] text-text-2">
            {re ? 'Reissue DT days' : 'DT drawing days'}
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-[14px] text-text">{daysVal ?? '—'} WD</span>
              <span className="font-mono text-[11px] text-muted">{daysSrc === 'entered' ? '' : daysSrc}</span>
              {dtDays != null && <button type="button" onClick={() => set({ [daysKey]: null })} title="Back to the default" aria-label="DT days back to the default" className="bg-transparent border-0 p-0 text-muted cursor-pointer hover:text-text"><RotateCcw size={12} /></button>}
            </span>
          </span>
          <DaysSlider value={daysVal} onChange={v => set({ [daysKey]: v })} label={`${s.stage} ${re ? 'reissue ' : ''}DT drawing days`} />
          {b && daysWas !== daysVal && <span className="font-mono text-[11px] text-accent">was {daysWas ?? '—'} WD</span>}
        </label>
      ) : s.dtDays != null && <span className="flex justify-between text-[12px] text-text-2">DT days<span className="font-mono">{s.dtDays} WD{s.dtSource === 'actual' ? ' (actual)' : ''}</span></span>}

      <DateLine label={re ? 'Reissue DT start' : 'DT start'} value={f.dtStart} was={fb.dtStart} kind={startKind} editable={open}
        onChange={v => set({ ovStart: v })} cleared={open && !!(d.ovStart ?? row.ovStart)} onClear={() => set({ ovStart: null })} />
      <DateLine label="DT delivery" value={f.dtDel} was={fb.dtDel} kind={s.subActual && !re ? 'Actual' : 'Forecast'} />
      <DateLine label={re ? 'Reissue' : 'Submission'} value={f.sub} was={fb.sub} kind={subKind} editable={open} onChange={v => set({ pinSub: v })}>
        {open && (
          <button type="button" onClick={() => set({ pinSub: pinned ? null : f.sub })} aria-pressed={pinned}
            title={pinned ? 'Unpin: let it move with the other dates' : 'Pin: hold this date while you change the others'}
            className={cx(iconBtn, pinned ? 'border-accent text-accent' : 'border-line-strong text-muted hover:text-text')}>
            {pinned ? <Pin size={14} /> : <PinOff size={14} />}
          </button>
        )}
      </DateLine>
      <DateLine label={apprWord(s.stage)} value={f.appr} was={fb.appr} kind={apprKind} editable={open || returnOpen}
        onChange={v => set({ ovAppr: v })} cleared={(open || returnOpen) && !!(d.ovAppr ?? row.ovAppr)} onClear={() => set({ ovAppr: null })} />

      <span className="flex flex-col gap-1 text-[12px]">
        {s.conflict > 0 && <span className="text-danger">{s.conflict} working day{s.conflict === 1 ? '' : 's'} short: earliest achievable {fmt(re ? re.earlySub || re.early?.sub : s.earlySub || s.early?.sub, true)}</span>}
        {!s.conflict && (re ? re.float : s.float) > 0 && <span className="text-ok">{re ? re.float : s.float}d float</span>}
        {s.startPast && <span className="text-danger">DT start {fmt(f.dtStart)} is already in the past</span>}
        {open && f.sub && f.sub < today && <span className="text-danger">Submission date has passed</span>}
        {s.baselineSub && <span className="text-muted">Client {fmt(s.baselineSub, true)}{s.variance != null ? <> · <span className={s.variance > 0 ? 'text-danger' : 'text-ok'}>{signed(s.variance)}d</span></> : null}</span>}
        {(s.notes || []).map(n => <span key={n} className="text-muted">{n}</span>)}
      </span>
    </div>
  );
}

function ProductionEditor({ s, b, row = {}, d = {}, set, today }) {
  const pinned = !!s.pinned;
  const client = row.baseline?.sub;
  const tone = s.conflict ? 'danger' : pinned ? 'accent' : 'muted';
  const packDays = d.dtDays !== undefined ? d.dtDays : row.dtDays;
  return (
    <div className={cx('flex flex-col gap-3 p-4 border-t-[3px] bg-surface min-w-0', s.subActual ? 'border-t-ok' : tone === 'danger' ? 'border-t-danger' : tone === 'accent' ? 'border-t-accent' : 'border-t-line-strong')}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="flex flex-col"><span className="font-semibold">Production</span><span className="text-[11px] text-muted">Sign-off + {s.dtDays} WD pack</span></span>
        <span className={cx('text-[12px]', s.subActual ? 'text-ok' : tone === 'danger' ? 'text-danger' : tone === 'accent' ? 'text-accent' : 'text-muted')}>{s.subActual ? 'Actual' : pinned ? 'Pinned' : 'Forecast'}</span>
      </span>
      {!s.subActual && (
        <label className="flex flex-col gap-1">
          <span className="flex items-center justify-between gap-2 text-[12px] text-text-2">
            Production drawing days
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-[14px] text-text">{s.dtDays ?? '—'} WD</span>
              <span className="font-mono text-[11px] text-muted">{s.dtSource === 'entered' ? '' : s.dtSource}</span>
              {packDays != null && <button type="button" onClick={() => set({ dtDays: null })} title="Back to the default" aria-label="Production drawing days back to the default" className="bg-transparent border-0 p-0 text-muted cursor-pointer hover:text-text"><RotateCcw size={12} /></button>}
            </span>
          </span>
          <DaysSlider value={s.dtDays} onChange={v => set({ dtDays: v })} label="Production drawing days" />
          {b && b.dtDays !== s.dtDays && <span className="font-mono text-[11px] text-accent">was {b.dtDays ?? '—'} WD</span>}
          {pinned && <span className="text-[11px] text-muted">Production is pinned: changing this moves the stages before it</span>}
        </label>
      )}
      <DateLine label="Production start" value={s.sub} was={b?.sub} kind={s.subActual ? 'Actual' : pinned ? 'Pinned' : 'Forecast'} editable={!s.subActual} onChange={v => set({ pinSub: v })}>
        {!s.subActual && (
          <button type="button" onClick={() => set({ pinSub: pinned ? null : s.sub })} aria-pressed={pinned}
            title={pinned ? 'Unpin production' : 'Pin production: earlier stages are worked back from it'}
            className={cx(iconBtn, pinned ? 'border-accent text-accent' : 'border-line-strong text-muted hover:text-text')}>
            {pinned ? <Pin size={14} /> : <PinOff size={14} />}
          </button>
        )}
      </DateLine>
      {!s.subActual && client && client !== s.sub && (
        <button type="button" onClick={() => set({ pinSub: client })} className="min-h-9 px-2 self-start border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer">
          Pin to client date {fmt(client, true)}
        </button>
      )}
      <span className="flex flex-col gap-1 text-[12px]">
        {s.conflict > 0 && <span className="text-danger">{s.conflict} working day{s.conflict === 1 ? '' : 's'} short: earliest {fmt(s.earlySub, true)}</span>}
        {!s.conflict && s.float > 0 && <span className="text-ok">{s.float}d float</span>}
        {client && <span className="text-muted">Client {fmt(client, true)}{s.variance != null ? <> · <span className={s.variance > 0 ? 'text-danger' : 'text-ok'}>{signed(s.variance)}d</span></> : null}</span>}
        {!s.subActual && s.sub && s.sub < today && <span className="text-danger">Production date has passed</span>}
      </span>
    </div>
  );
}

function InstallCard({ s, b }) {
  return (
    <div className="flex flex-col gap-3 p-4 border-t-[3px] border-t-line bg-surface min-w-0">
      <span className="flex items-baseline justify-between gap-2"><span className="font-semibold">Install</span><span className="text-[12px] text-muted">{s.subActual ? 'Actual' : s.override ? 'Set in Notion' : 'Production + 30 WD'}</span></span>
      <DateLine label="Install" value={s.sub} was={b?.sub} kind={s.subActual ? 'Actual' : 'Forecast'} />
    </div>
  );
}

// Problems on the draft that weren't there before (or got worse)
function newProblems(before, after, today) {
  const prev = new Map(before.map(s => [s.stage, s]));
  const out = [];
  for (const s of after) {
    const b = prev.get(s.stage) || {};
    if ((s.conflict || 0) > (b.conflict || 0)) out.push(`${s.stage}: ${s.conflict} working days short`);
    if (s.startPast && !b.startPast) out.push(`${s.stage}: DT start ${fmt(s.dtStart)} is in the past`);
    const f = shown(s);
    if (!s.subActual && f.sub && f.sub < today && !(shown(b).sub < today)) out.push(`${s.stage}: submission ${fmt(f.sub)} is in the past`);
    if (s.variance > 0 && !(b.variance > 0)) out.push(`${s.stage}: now behind the client date by ${s.variance}d`);
  }
  return out;
}

function LaneEditor({ item, ctx, today, fallback, track, drawings }) {
  const key = draftKey(item.id, track);
  const draft = useDraft(key);
  const f = useItemForecast(ctx, item, draft, today, track);
  const apply = useApplyItemProgramme();
  const toast = useToast();
  const [note, setNote] = useState('');

  const rows = useMemo(() => f.rows || {}, [f.rows]);
  const beforeBy = useMemo(() => new Map((f.before || []).map(s => [s.stage, s])), [f.before]);
  const problems = useMemo(() => (f.dirty ? newProblems(f.before, f.after, today) : []), [f.dirty, f.before, f.after, today]);
  // Reverted C grades not yet followed by an Apply, and what has moved since the last Apply
  const reverts = useMemo(() => (ctx ? pendingReverts(ctx, item.id, track) : []), [ctx, item.id, track]);
  const sinceStored = useMemo(() => (reverts.length && f.has ? movedDates(storedForecast(rows), f.after) : []), [reverts.length, f.has, rows, f.after]);
  const revertOf = st => reverts.find(r => r.stage === st);

  if (!f.has && track) {
    const create = () => apply.mutateAsync({ itemId: item.id, track, draft: {}, note: '' })
      .then(() => toast.show(`Lane "${track}" set up`)).catch(e => toast.show(`Not set up: ${e.message}`, { tone: 'danger' }));
    return (
      <div className="flex flex-wrap items-center gap-3 p-4 bg-surface border border-line text-[13px] text-text-2">
        <span>Track “{track}” has {drawings} drawing{drawings === 1 ? '' : 's'} but no programme lane yet.</span>
        <button type="button" onClick={create} disabled={apply.isPending} className="min-h-11 px-4 border border-accent text-accent bg-transparent font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-50">{apply.isPending ? 'Setting up…' : 'Set up lane'}</button>
      </div>
    );
  }
  if (!f.has) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-[13px] text-muted">This item has no Programme Dates rows yet, so it can’t be edited here.{fallback ? ' Old programme shown read-only:' : ''}</span>
        {fallback}
      </div>
    );
  }

  if (f.after?.length && f.after.every(s => s.withdrawn)) {
    return (
      <div className="p-4 bg-surface border border-line text-[13px] text-text-2">
        Lane “{track}” is withdrawn: all its drawings are withdrawn, so it has no programme dates.
      </div>
    );
  }

  // Update one stage's draft. A value equal to what's stored drops out of the draft.
  const setStage = stage => patch => {
    const cur = { ...(draft[stage] || {}) };
    for (const [k, v] of Object.entries(patch)) {
      const stored = rows[stage]?.[k] ?? null;
      if ((v ?? null) === stored) delete cur[k]; else cur[k] = v;
    }
    setDraft(key, { ...draft, [stage]: cur });
  };

  const run = () => apply.mutateAsync({ itemId: item.id, draft, note, track, since: reverts.length ? 'stored' : undefined })
    .then(r => {
      clearDraft(key); setNote('');
      if (r.failed?.length) toast.show(`Partly saved: ${r.failed.map(x => x.stage).join(', ')} not written`, { tone: 'danger' });
      else toast.show(r.moved?.length ? `Programme updated · ${r.moved.length} date${r.moved.length === 1 ? '' : 's'} moved · logged for the DTs` : 'Programme inputs saved');
    })
    .catch(e => toast.show(`Not applied: ${e.message}`, { tone: 'danger' }));

  return (
    <div className="flex flex-col gap-3">
      {track === '' && drawings === 0 && <span className="text-[12px] text-accent">No drawings left on the main track: they’re all on other tracks.</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span>Slide DT days, type a date, or <Pin size={11} className="inline" aria-hidden="true" /> pin a submission so it holds. Changes stay a draft until you apply them.</span>
      </span>
      {reverts.length > 0 && (
        <div className="flex flex-col gap-2 p-4 bg-surface border border-danger/60">
          {reverts.map(r => (
            <span key={r.id} className="flex flex-col gap-1">
              <span className="text-[14px] text-danger font-medium">{r.title.replace(/^\[.+?\] /, '')}</span>
              {r.detail.split('\n').filter(Boolean).map(l => <span key={l} className={cx('text-[12px]', /DT time/.test(l) ? 'text-danger' : 'text-text-2')}>{l}</span>)}
            </span>
          ))}
          {sinceStored.length > 0 ? (
            <span className="flex flex-col gap-1 pt-1 border-t border-line">
              <span className="section-label text-[11px]">Moved since the programme was last applied</span>
              <ul className="m-0 p-0 list-none grid gap-x-6 gap-y-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                {sinceStored.map(m => {
                  const dd = m.from && m.to ? wdBetween(m.from, m.to) : null;
                  return <li key={`${m.stage}-${m.field}`} className="flex justify-between gap-3 text-[13px]"><span className="text-text-2">{m.label}</span><span className="font-mono whitespace-nowrap">{fmt(m.from)} → <b className="text-text">{fmt(m.to)}</b>{dd != null && <span className={cx('ml-1.5', dd > 0 ? 'text-danger' : 'text-ok')}>{signed(dd)}d</span>}</span></li>;
                })}
              </ul>
            </span>
          ) : <span className="text-[12px] text-muted">No dates moved from the programme as last applied.</span>}
          {!f.dirty && (
            <span className="flex flex-wrap items-center gap-2">
              <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Reason (e.g. C withdrawn after meeting 03/12)"
                aria-label="Reason for the revert" className="flex-1 min-w-[240px] min-h-11 px-3 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent" />
              <button type="button" onClick={run} disabled={apply.isPending}
                className="min-h-11 px-4 border border-accent bg-accent text-ground font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-50">{apply.isPending ? 'Applying…' : sinceStored.length ? 'Apply revised programme' : 'Mark as checked'}</button>
            </span>
          )}
        </div>
      )}
      <div className="grid gap-px bg-line border border-line" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        {f.after.map(s => (ISSUE.has(s.stage)
          ? <StageEditor key={s.stage} s={s} b={beforeBy.get(s.stage)} row={rows[s.stage]} d={draft[s.stage]} set={setStage(s.stage)} today={today} revert={revertOf(s.stage)} />
          : s.stage === 'Production'
            ? <ProductionEditor key={s.stage} s={s} b={beforeBy.get(s.stage)} row={rows[s.stage]} d={draft[s.stage]} set={setStage(s.stage)} today={today} />
            : <InstallCard key={s.stage} s={s} b={beforeBy.get(s.stage)} />))}
      </div>

      {f.dirty && (
        <div className="sticky bottom-0 z-10 flex flex-col gap-3 p-4 bg-surface-hi border border-accent">
          <span className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="section-label text-[11px] text-accent">Draft · impact</span>
            <span className="font-mono text-[12px] text-muted">{f.moved.length} date{f.moved.length === 1 ? '' : 's'} move</span>
          </span>
          {f.moved.length > 0 && (
            <ul className="m-0 p-0 list-none grid gap-x-6 gap-y-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {f.moved.map(m => {
                const dd = m.from && m.to ? wdBetween(m.from, m.to) : null;
                return (
                  <li key={`${m.stage}-${m.field}`} className="flex justify-between gap-3 text-[13px]">
                    <span className="text-text-2">{m.label}</span>
                    <span className="font-mono whitespace-nowrap">{fmt(m.from)} → <b className="text-text">{fmt(m.to)}</b>{dd != null && <span className={cx('ml-1.5', dd > 0 ? 'text-danger' : 'text-ok')}>{signed(dd)}d</span>}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {problems.length > 0 && (
            <span className="flex flex-wrap gap-1.5">{problems.map(p => <Badge key={p} tone="danger" className="py-1">{p}</Badge>)}</span>
          )}
          <span className="flex flex-wrap items-center gap-2">
            <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Reason (e.g. TMJ programme 26/11) — goes on the item log"
              aria-label="Reason for the change" className="flex-1 min-w-[240px] min-h-11 px-3 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent" />
            <button type="button" onClick={() => clearDraft(key)} disabled={apply.isPending}
              className="min-h-11 px-4 border border-line-strong bg-transparent text-text-2 font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer hover:bg-surface">Discard</button>
            <button type="button" onClick={run} disabled={apply.isPending}
              className="min-h-11 px-4 border border-accent bg-accent text-ground font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-50">{apply.isPending ? 'Applying…' : 'Apply'}</button>
          </span>
        </div>
      )}
    </div>
  );
}

// ── Tracks: split an item's drawings into lanes with their own programme ─────
function TrackSetup({ item, ctx, onDone }) {
  const positions = useMemo(() => (ctx ? drawingPositions(ctx, item) : []), [ctx, item]);
  const [edits, setEdits] = useState({});
  const save = useUpdateRecord('drawings');
  const toast = useToast();
  const value = d => (edits[d.id] !== undefined ? edits[d.id] : d.track);
  const names = [...new Set(positions.map(d => value(d)).filter(Boolean))].sort();
  const changed = positions.filter(d => (edits[d.id] ?? d.track) !== d.track);
  const suggest = () => { const m = suggestTracks(positions); setEdits(Object.fromEntries(positions.map(d => [d.id, m.get(d.id)]))); };
  const saveAll = async () => {
    let bad = 0;
    for (const d of changed) {
      try { await save.mutateAsync({ id: d.id, set: { track: cleanTrackName(edits[d.id]) } }); } catch { bad++; }
    }
    if (bad) toast.show(`${bad} drawing${bad === 1 ? '' : 's'} not saved`, { tone: 'danger' });
    else { toast.show(`Tracks saved on ${changed.length} drawing${changed.length === 1 ? '' : 's'}`); setEdits({}); onDone?.(); }
  };
  return (
    <div className="flex flex-col gap-3 p-4 bg-surface border border-line-strong">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-text-2">Put drawings that run on their own timeline (a zone, a late addition) on a track. Blank (or "Main") = the main track. Suggest by stage leaves drawings not issued yet on the main track.</span>
        <span className="flex gap-2">
          <button type="button" onClick={suggest} className="min-h-9 px-3 border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi font-mono text-[12px] cursor-pointer">Suggest by stage</button>
          <button type="button" onClick={saveAll} disabled={!changed.length || save.isPending} className="min-h-9 px-3 border border-accent text-accent bg-transparent font-mono text-[12px] cursor-pointer disabled:opacity-40">{save.isPending ? 'Saving…' : `Save ${changed.length || ''}`}</button>
        </span>
      </span>
      <datalist id={`tracks-${item.id}`}>{names.map(n => <option key={n} value={n} />)}</datalist>
      <ul className="m-0 p-0 list-none grid gap-x-4 gap-y-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(440px, 1fr))' }}>
        {positions.map(d => (
          <li key={d.id} className={cx('flex items-center gap-2 text-[13px]', !d.counted && 'opacity-60')}>
            <a href={d.url} target="_blank" rel="noreferrer" className="w-[215px] shrink-0 font-mono text-[12px] text-text no-underline hover:underline truncate [direction:rtl] text-left" title={[d.no, d.title].filter(Boolean).join(' · ')}>{d.no || '—'}</a>
            <span className="w-[120px] shrink-0 text-[12px] text-muted truncate" title={d.pos.status ? `${d.pos.label} ${d.pos.status}` : d.pos.label}>{d.pos.label}{d.pos.status ? ` ${d.pos.status}` : ''}</span>
            <input type="text" list={`tracks-${item.id}`} value={value(d)} placeholder="Main" aria-label={`Track for ${d.no || 'drawing'}`}
              onChange={e => setEdits(x => ({ ...x, [d.id]: e.target.value }))}
              className={cx('flex-1 min-w-0 min-h-9 px-2 bg-ground border text-text text-[13px] outline-none focus:border-accent', value(d) !== d.track ? 'border-accent' : 'border-line-strong')} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// Reissue a stage that came back without a C (e.g. a design change after a B): Reissue Stage +
// Reissue Reason on the item. The forecast plans the reissue from today; the sync clears both
// once that stage has been reissued.
function ReissueControl({ item }) {
  const update = useUpdateProgrammeItem();
  const toast = useToast();
  const stage = item.sched?.reissueStage ?? item.reissueStage ?? '';
  const reason = item.sched?.reissueReason ?? item.reissueReason ?? '';
  const save = set => update.mutate({ id: item.id, set }, { onError: e => toast.show(`Could not save: ${e.message}`, { tone: 'danger' }) });
  const ctl = 'min-h-11 px-2 bg-ground border text-[13px] outline-none focus:border-accent cursor-pointer disabled:opacity-50';
  return (
    <span className="inline-flex items-center gap-1.5" title="Reissue a stage that came back without a C, e.g. after a design change. Planned from today; cleared automatically once reissued.">
      <span className="font-mono text-[12px] text-text-2">Reissue</span>
      <select aria-label="Reissue stage" value={stage} disabled={update.isPending} onChange={e => save({ reissueStage: e.target.value || null })}
        className={cx(ctl, stage ? 'border-accent text-accent' : 'border-line-strong text-text-2')}>
        <option value="">None</option>
        {['S4', 'S5', 'A4.5', 'PRD'].map(x => <option key={x} value={x}>{x}</option>)}
      </select>
      {stage && (
        <select aria-label="Reissue reason" value={reason} disabled={update.isPending} onChange={e => save({ reissueReason: e.target.value || null })}
          className={cx(ctl, 'border-line-strong text-text-2')}>
          <option value="">No reason</option>
          {REISSUE_REASONS.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      )}
    </span>
  );
}

export function ProgrammeEditor({ item, ctx, today, fallback }) {
  const tracks = useMemo(() => (ctx ? itemTracks(ctx, item.id) : []), [ctx, item.id]);
  const drafts = useDraftIds();
  const [sel, setSel] = useState('');
  const [setup, setSetup] = useState(false);
  const track = tracks.some(t => t.track === sel) ? sel : '';
  const cur = tracks.find(t => t.track === track);
  const multi = tracks.length > 1;
  const conflictOf = t => {
    if (!t.hasRows || !ctx) return false;
    const f = itemForecast(ctx, item, { today, track: t.track });
    return (f || []).some(s => s.conflict > 0 || s.startPast);
  };

  return (
    <div className="flex flex-col gap-3">
      <span className="flex flex-wrap items-center gap-2">
        {multi && (
          <span role="tablist" aria-label="Programme tracks" className="flex flex-wrap">
            {tracks.map(t => {
              const on = t.track === track, k = draftKey(item.id, t.track);
              return (
                <button key={t.track || 'main'} type="button" role="tab" aria-selected={on} onClick={() => setSel(t.track)}
                  className={cx('min-h-11 px-3 -ml-px first:ml-0 border inline-flex items-center gap-2 font-mono text-[12px] cursor-pointer', on ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>
                  {t.track || 'Main'}<span className="text-muted">{t.drawings.length}</span>
                  {!t.hasRows && <span className="text-muted">· new</span>}
                  {conflictOf(t) && <span className="w-2 h-2 rounded-full bg-danger" title="Conflict or DT start in the past" />}
                  {drafts[k] && <span className="w-2 h-2 rounded-full bg-accent" title="Unapplied draft" />}
                </button>
              );
            })}
          </span>
        )}
        <button type="button" onClick={() => setSetup(x => !x)} aria-expanded={setup}
          className={cx('min-h-11 px-3 inline-flex items-center gap-2 border font-mono text-[12px] cursor-pointer bg-transparent', setup ? 'border-accent text-accent' : 'border-line-strong text-text-2 hover:bg-surface-hi')}>
          <Layers size={13} aria-hidden="true" /> {multi ? 'Tracks' : 'Split into tracks'}
        </button>
        <ReissueControl item={item} />
      </span>
      {setup && <TrackSetup item={item} ctx={ctx} onDone={() => setSetup(false)} />}
      <LaneEditor key={track || 'main'} item={item} ctx={ctx} today={today} fallback={fallback} track={track} drawings={cur?.drawings.length ?? 0} />
    </div>
  );
}
