// ⚙ Programme settings: the project periods the Programme Dates forecast uses.
// (Writing Adj dates to Notion and the squeeze minimums were retired 11 Dec 2026:
// the forecast is written by the Hub sync, PROGRAMME_FORECAST=on.)
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, cx, useToast } from '../../components/ui/index.js';
import { PERIOD_DEFAULTS, PERIOD_LABELS, PROJECT_PERIOD_KEYS } from '../../../hub-core/programme/schedule.js';
import { useUpdateProgrammeProject } from '../../hooks/programme.js';

// Approval Issue is replaced by DT Days on the S4 row (Items page), so it isn't offered here
const SHOWN = Object.keys(PERIOD_DEFAULTS).filter(k => k !== 'approvalIssue');

function NumberRow({ label, value, placeholder, onChange }) {
  return (
    <label className="flex items-center justify-between gap-3 min-h-11">
      <span className="text-[14px] text-text-2">{label}</span>
      <span className="inline-flex items-center gap-2">
        <input type="number" min="0" inputMode="numeric" value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
          className="w-20 min-h-11 px-3 bg-ground border border-line-strong text-text text-right font-mono text-[14px] outline-none focus:border-accent" />
        <span className="font-mono text-[12px] text-muted w-4">d</span>
      </span>
    </label>
  );
}

export function SettingsPanel({ project, onClose }) {
  const toast = useToast();
  const saveProject = useUpdateProgrammeProject();
  const sched = project?.sched || {};
  const [periods, setPeriods] = useState({});

  const dirty = Object.keys(periods).length > 0;
  const save = () => saveProject.mutate({ id: project.id, periods }, {
    onSuccess: () => { setPeriods({}); toast.show('Periods saved · dates recalculated'); },
    onError: e => toast.show(`Could not save: ${e.message}`, { tone: 'danger' }),
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Programme settings" onClick={e => e.stopPropagation()}
        className="w-full max-w-[460px] h-full overflow-y-auto bg-bar border-l border-line-strong flex flex-col">
        <div className="sticky top-0 bg-bar border-b border-line px-5 min-h-16 flex items-center justify-between gap-3">
          <span className="flex flex-col"><span className="section-label text-[11px]">Programme settings</span><span className="text-[15px] font-semibold">{project?.title || 'All projects'}</span></span>
          <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 inline-flex items-center justify-center bg-transparent border border-line-strong text-text-2 cursor-pointer"><X size={16} /></button>
        </div>

        {project ? (
          <section className="px-5 py-4 flex flex-col gap-1">
            <span className="section-label text-[11px] mb-1">Periods (working days)</span>
            <span className="text-[12px] text-muted mb-2">Blank = default. DT days per stage, pins and overrides are set on the item (Workspace → Items → Programme). Programme dates follow straight away; the sync writes them to Notion.</span>
            {SHOWN.map(k => {
              const key = PROJECT_PERIOD_KEYS[k];
              return <NumberRow key={k} label={PERIOD_LABELS[k]} value={k in periods ? periods[k] : sched[key]} placeholder={String(PERIOD_DEFAULTS[k])} onChange={v => setPeriods(s => ({ ...s, [k]: v }))} />;
            })}
            <div className={cx('sticky bottom-0 bg-bar pt-3 pb-4 flex gap-2', !dirty && 'hidden')}>
              <Button onClick={save} disabled={saveProject.isPending}>{saveProject.isPending ? 'Saving…' : 'Save periods'}</Button>
              <Button variant="secondary" onClick={() => setPeriods({})}>Discard</Button>
            </div>
          </section>
        ) : (
          <p className="px-5 py-4 m-0 text-[14px] text-muted">Pick a project to edit its periods.</p>
        )}
      </aside>
    </div>
  );
}
