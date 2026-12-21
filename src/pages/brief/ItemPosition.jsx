// Everything the Item Status rule looks at for one item: the item's own trigger
// fields, its RFIs, its variations and its drawings. Fields the Hub can write are
// editable (saved on change); the rest are shown read-only. Worked out in the
// browser from the snapshots with the same rules as the automation
// (hub-core/item-status.js → netlify/functions/_statusRules.js).
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Badge, useToast, cx } from '../../components/ui/index.js';
import { useUpdateRecord } from '../../hooks/hub.js';
import { latestSubmission } from '../../../netlify/functions/_statusRules.js';
import { statusModel, linked, bare, TONE, PAUSE_TYPES, PLAN_KEY } from './statusModel.js';
import { Sel, DateIn, Mini, Check } from './controls.jsx';
import { fmtDay } from './shared.jsx';

export const St = ({ v }) => (v ? <Badge tone={TONE[v] || 'muted'} className="py-1">{v}</Badge> : <span className="font-mono text-[12px] text-muted">blank</span>);
export const Move = ({ from, to }) => (from === to ? <St v={to} /> : <span className="inline-flex items-center gap-2"><St v={from} /><ArrowRight size={13} className="text-muted" aria-hidden="true" /><St v={to} /></span>);
const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-text no-underline hover:underline">{children}</a>;
const Lbl = ({ children }) => <span className="font-mono text-[11px] text-muted">{children}</span>;

// ── Saving ─────────────────────────────────────────────────────────────────
function useSave(db) {
  const update = useUpdateRecord(db);
  const qc = useQueryClient();
  const toast = useToast();
  return (id, set) => update.mutate({ id, set }, {
    onSuccess: () => qc.invalidateQueries({ queryKey: PLAN_KEY }),
    onError: e => toast.show(`Not saved: ${e.message}`, { tone: 'danger' }),
  });
}

/** One line, always visible: where the item's RFIs, variations and drawings stand. */
export function PositionSummary({ itemId, d, className }) {
  const m = statusModel(d);
  const it = m.items.get(bare(itemId));
  const l = linked(d, m, itemId);
  const stops = l.openRfis.filter(r => r.stopsWork).length;
  const held = l.openVcs.filter(l.vcHold).length;
  const counts = {};
  for (const x of l.dws) counts[x.status || 'No status'] = (counts[x.status || 'No status'] || 0) + 1;
  const part = (label, text, tone) => <span><span className="text-muted">{label}</span> <span className={tone}>{text}</span></span>;
  return (
    <span className={cx('flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px]', className)}>
      {it && part('Rule', it.locked ? `${it.current || 'blank'} (locked)` : it.proposed === it.current ? it.proposed : `${it.current || 'blank'} → ${it.proposed}`, it.proposed === 'Blocked' ? 'text-danger' : 'text-text-2')}
      {part('RFIs', l.openRfis.length ? `${l.openRfis.length} open${stops ? ` · ${stops} stop work` : ''}` : 'none', stops ? 'text-danger' : 'text-text-2')}
      {part('Variations', l.openVcs.length ? `${l.openVcs.length} open${held ? ` · ${held} holding` : ''}` : 'none', held ? 'text-danger' : 'text-text-2')}
      {part('Drawings', l.dws.length ? Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ') : 'none', 'text-text-2')}
    </span>
  );
}

function Section({ title, empty, children }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="m-0 section-label text-[11px] font-normal">{title}</h4>
      {empty ? <span className="text-[13px] text-muted">None</span> : children}
    </section>
  );
}

function RfiLine({ r, holding, lookups, t }) {
  const save = useSave('rfis');
  return (
    <li data-row={r.id} className={cx('flex flex-col gap-1 pl-3 border-l-2', holding ? 'border-danger' : 'border-line')}>
      <span className="text-[14px]">
        <Ext href={r.url}>{`RFI-${String(r.number ?? '?').padStart(3, '0')} ${r.title || ''}`}</Ext>{' '}
        {holding && <Badge tone="danger">Holding</Badge>}
        <span className="font-mono text-[12px] text-muted">{[r.tbcBy && `TBC ${r.tbcBy}`, r.raised && `raised ${fmtDay(r.raised)}`, r.due && `due ${fmtDay(r.due)}`].filter(Boolean).map(x => ` · ${x}`).join('')}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Sel label="RFI status" value={r.status} onChange={v => save(r.id, { status: v || null })} blank="No status" options={lookups.rfiStatuses || []} />
        <Check label="Stops work" checked={r.stopsWork} onChange={v => save(r.id, { stopsWork: v })} />
        <Lbl>Responded</Lbl>
        <DateIn label="Date responded" value={r.responded} onChange={v => save(r.id, { responded: v || null })} />
        {!r.responded && <Mini onClick={() => save(r.id, { responded: t })}>Today</Mini>}
      </span>
    </li>
  );
}

function VcLine({ v, holding, lookups, t }) {
  const save = useSave('variations');
  const byType = PAUSE_TYPES.has(v.type);
  const pauses = v.pauseOverride === 'Pauses' || (!v.pauseOverride && byType);
  return (
    <li data-row={v.id} className={cx('flex flex-col gap-1 pl-3 border-l-2', holding ? 'border-danger' : 'border-line')}>
      <span className="text-[14px]">
        <Ext href={v.url}>{[v.code, v.title].filter(Boolean).join(' ') || 'Untitled variation'}</Ext>{' '}
        {holding ? <Badge tone="danger">Holding</Badge> : <Badge tone={pauses ? 'accent' : 'muted'}>{pauses ? 'Pauses (not active)' : 'Logged only · doesn’t take the item’s ball in court'}</Badge>}
        <span className="font-mono text-[12px] text-muted">{[v.type || 'No type', v.bic && `BIC ${v.bic}`].filter(Boolean).map(x => ` · ${x}`).join('')}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Sel label="Variation status" value={v.status} onChange={x => save(v.id, { status: x || null })} blank="No status" options={lookups.vcStatuses || []} />
        <Sel label="Pause override" value={v.pauseOverride} onChange={x => save(v.id, { pauseOverride: x || null })}
          blank={v.type ? `By type: ${byType ? 'pauses' : 'doesn’t pause'}` : 'By type (no type)'} options={lookups.vcPause || ['Pauses', 'Does not pause']} />
        <Lbl>Sits with</Lbl><Sel label="Variation sits with (TBC by)" value={(v.tbcBy || [])[0] || ''} onChange={x => save(v.id, { tbcBy: x ? [x] : [] })} blank="Sits with…" options={lookups.vcTbcBy || []} />
        <Lbl>Requested</Lbl><DateIn label="Change request date" value={v.requested} onChange={x => save(v.id, { requested: x || null })} />
        <Lbl>Decided</Lbl><DateIn label="Decision date" value={v.decision} onChange={x => save(v.id, { decision: x || null })} />
        {!v.decision && <Mini onClick={() => save(v.id, { decision: t })}>Today</Mini>}
      </span>
    </li>
  );
}

// Withdraw an obsolete drawing: today's date + a reason on the drawing schedule. It then
// drops out of item counts, stages, programme dates and DT lists (reinstate from the list).
function Withdraw({ x, t, onSave }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  if (!open) return <Mini onClick={() => setOpen(true)}>Withdraw</Mini>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <input autoFocus value={why} onChange={e => setWhy(e.target.value)} placeholder="Reason (e.g. superseded by 34420)" aria-label={`Reason for withdrawing ${x.title || 'drawing'}`}
        onKeyDown={e => { if (e.key === 'Enter') { onSave({ withdrawn: t, withdrawnReason: why.trim() || null }); setOpen(false); } if (e.key === 'Escape') setOpen(false); }}
        className="min-h-9 w-[240px] px-2 bg-ground border border-line-strong text-[13px] outline-none focus:border-accent" />
      <Mini onClick={() => { onSave({ withdrawn: t, withdrawnReason: why.trim() || null }); setOpen(false); }}>Confirm</Mini>
      <Mini onClick={() => setOpen(false)}>Cancel</Mini>
    </span>
  );
}

// ── Drawings: one card per sheet, grouped by programme track ───────────────
// Laid out like Actions & notes: a tag and the number on the first line, the
// controls and the stage history on the second, the status border on the left.
const STAGE_TAG = s => (s ? String(s).split(' - ')[0] : '');
const BORDER = { danger: 'border-danger', ok: 'border-ok', info: 'border-accent' };
const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
function stageHistory(x) {
  const out = [];
  const fmtDay = dm;
  for (const [k, lab] of [['s4', 'S4'], ['s5', 'S5']]) {
    const st = x[k] || {};
    if (st.submitted) out.push(`${lab} ${fmtDay(st.submitted)}${st.status ? ` → ${st.status} ${fmtDay(st.statusDate)}` : ' · awaiting'}`);
    else if (st.status) out.push(`${lab} ${st.status}`);
  }
  if (x.c01?.submitted || x.c01?.signOff) out.push(`A4.5 ${x.c01.submitted ? fmtDay(x.c01.submitted) : ''}${x.c01.signOff ? ` → signed ${fmtDay(x.c01.signOff)}` : x.c01.submitted ? ' · awaiting' : ''}`.trim());
  if (x.prd?.scheduled || x.prd?.status) out.push(`PRD ${[x.prd.scheduled && fmtDay(x.prd.scheduled), x.prd.status].filter(Boolean).join(' · ')}`);
  return out;
}

function DrawingCards({ dws, ruled, subsOf, dtOptions, assignDt, t, saveDwg }) {
  const groups = new Map();
  for (const x of [...dws].sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric: true }))) {
    const k = x.track || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  }
  const named = groups.size > 1 || [...groups.keys()][0];
  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([track, rows]) => (
        <div key={track || 'main'} className="flex flex-col gap-2">
          {named && (
            <span className="flex items-center gap-2 font-mono text-[12px] text-text-2 border-b border-line pb-1">
              <span className="font-medium text-text">{track || 'Main track'}</span><span className="text-muted">{rows.length}</span>
            </span>
          )}
          <ul className="m-0 p-0 list-none flex flex-col gap-3">
            {rows.map(x => {
              const r = ruled.get(bare(x.id));
              const last = latestSubmission((subsOf.get(bare(x.id)) || []).map(s => ({ ...s, created: s.createdAt })));
              const tag = [STAGE_TAG(x.stage), x.rev].filter(Boolean).join(' ');
              const hist = stageHistory(x);
              return (
                <li key={x.id} data-row={x.id} className={cx('flex flex-col gap-1.5 pl-3 border-l-2', BORDER[TONE[x.status]] || 'border-line')}>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={cx('shrink-0 min-h-7 px-2 inline-flex items-center border font-mono text-[11px]', tag ? 'border-accent text-accent' : 'border-line-strong text-muted')}>{tag || 'Not issued'}</span>
                    <span className="font-mono text-[13px] whitespace-nowrap"><Ext href={x.url}>{x.title || 'No number'}</Ext></span>
                    {x.title1 && <span className="min-w-0 truncate text-[13px] text-text-2" title={x.name || x.title1}>{x.title1}</span>}
                    <span className="ml-auto flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-muted" title="Latest submission in Drawing Flow">{last ? `${[last.stage, last.status, last.grade].filter(Boolean).join(' ')}${last.blocked ? ' · BLOCKED' : ''}` : 'No submissions'}</span>
                      {r && !x.lockStatus ? <Move from={x.status} to={r.proposed} /> : <St v={x.status} />}
                      {x.lockStatus && <Badge tone="muted">Locked</Badge>}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-muted">
                    <span className="w-[200px]"><Sel label={`DT for ${x.title || 'drawing'}`} value={x.dtIds?.[0] || ''} onChange={v => assignDt(x, v)} blank="DT…" options={dtOptions} className="w-full" /></span>
                    <span className="min-w-0 text-text-2">{hist.length ? hist.join('  ·  ') : 'Not submitted yet'}</span>
                    <span className="ml-auto"><Withdraw x={x} t={t} onSave={set => saveDwg(x.id, set)} /></span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The full position, with trigger fields. */
// parts: which sections to show — 'status', 'rfis', 'vcs', 'drawings' (default all)
export function ItemPosition({ itemId, d, lookups = {}, parts = ['status', 'rfis', 'vcs', 'drawings'] }) {
  const show = k => parts.includes(k);
  const m = statusModel(d);
  const save = useSave('tasks');
  const saveDwg = useSave('drawings');
  const toast = useToast();
  const t = d.today;
  const row = d.all.tasks.find(x => bare(x.id) === bare(itemId));
  const it = m.items.get(bare(itemId));
  const l = linked(d, m, itemId);
  const ruled = new Map((m.drawingsOf.get(bare(itemId)) || []).map(x => [x.id, x]));
  const closedRfis = l.rfis.length - l.openRfis.length, decidedVcs = l.vcs.length - l.openVcs.length;
  if (!row) return null;
  const dtOptions = (d.dts || []).map(x => ({ value: x.id, label: x.name }));
  // A drawing's DT. The item keeps the DT who started it; if it has none yet,
  // the first DT given a drawing becomes the item's DT too.
  const assignDt = (x, v) => {
    saveDwg(x.id, { dtId: v || null });
    if (v && !row.dtIds?.length) { save(row.id, { dtId: v }); toast.show(`${d.personName(v) || 'DT'} set on ${x.title || 'the drawing'} and as the item's DT`); }
  };
  return (
    <div className="flex flex-col gap-4 py-1">
      {show('status') && <Section title="Item status">
        <span className="flex flex-wrap items-center gap-2 text-[13px]">
          {it && <Move from={it.current} to={it.locked ? it.current : it.proposed} />}
          <span className="text-muted">{it?.reason}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Lbl>DT started</Lbl><DateIn label="1st DT start (actual)" value={row.dt?.s4StartAct} onChange={v => save(row.id, { s4StartAct: v || null })} />
          <Lbl>WO raised</Lbl><DateIn label="WO raised" value={row.dates?.woRaised} onChange={v => save(row.id, { woRaised: v || null })} />
          {!row.dates?.woRaised && <Mini onClick={() => save(row.id, { woRaised: t })}>Today</Mini>}
          <Check label="Lock Status" checked={row.lockStatus} onChange={v => save(row.id, { lockStatus: v })} />
        </span>
      </Section>}
      {show('rfis') && <Section title={`RFIs${closedRfis ? ` · ${closedRfis} closed not shown` : ''}`} empty={!l.openRfis.length}>
        <ul className="m-0 p-0 list-none flex flex-col gap-2">{l.openRfis.map(r => <RfiLine key={r.id} r={r} holding={l.rfiHold(r)} lookups={lookups} t={t} />)}</ul>
      </Section>}
      {show('vcs') && <Section title={`Variations${decidedVcs ? ` · ${decidedVcs} decided not shown` : ''}`} empty={!l.openVcs.length}>
        <ul className="m-0 p-0 list-none flex flex-col gap-2">{l.openVcs.map(v => <VcLine key={v.id} v={v} holding={l.vcHold(v)} lookups={lookups} t={t} />)}</ul>
      </Section>}
      {show('drawings') && <Section title="Drawings · status set by Drawing Flow" empty={!l.dws.length}>
        <DrawingCards dws={l.dws.filter(x => !x.withdrawn)} ruled={ruled} subsOf={m.subsOf} dtOptions={dtOptions} assignDt={assignDt} t={t} saveDwg={saveDwg} />
        {l.dws.some(x => x.withdrawn) && (
          <details className="mt-1">
            <summary className="cursor-pointer font-mono text-[12px] text-muted">{l.dws.filter(x => x.withdrawn).length} withdrawn (left out of counts and programme dates)</summary>
            <ul className="m-0 mt-2 p-0 list-none flex flex-col gap-2">
              {l.dws.filter(x => x.withdrawn).map(x => (
                <li key={x.id} data-row={x.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-3 border-l-2 border-line text-[13px] text-muted">
                  <span className="line-through"><Ext href={x.url}>{x.title || 'No number'}</Ext></span>
                  <Badge tone="muted">Withdrawn {fmtDay(x.withdrawn)}</Badge>
                  {x.withdrawnReason && <span className="text-[12px]">{x.withdrawnReason}</span>}
                  <span className="ml-auto"><Mini onClick={() => saveDwg(x.id, { withdrawn: null, withdrawnReason: null })}>Reinstate</Mini></span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Section>}
    </div>
  );
}
