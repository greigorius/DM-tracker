// An item's next stage issue from Programme Dates: { date: DT delivery, sub: submission, stage, track }
// or null. Worked out in the browser from the snapshots, once per item, for due-date suggestions.
import { useMemo } from 'react';
import { useSnapshots, useBootstrap } from './hub.js';
import { programmeContext } from '../../hub-core/programme/item-forecast.js';
import { datesItemViews } from '../../hub-core/programme/dates-view.js';
import { nextDtDelivery } from '../../hub-core/due-dates.js';
import { londonToday } from '../../hub-core/derive.js';

const DBS = ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'clients', 'team', 'submissions', 'programme', 'activity'];

export function useNextDelivery() {
  const { data, isPending } = useSnapshots(DBS);
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const ctx = useMemo(() => (isPending ? null : programmeContext(data)), [data, isPending]);
  const tasks = useMemo(() => new Map(data.tasks.map(t => [t.id, t])), [data.tasks]);
  const fn = useMemo(() => id => {
    if (!ctx || !id || !tasks.get(id)) return null;
    try { return nextDtDelivery(datesItemViews(ctx, [tasks.get(id)], today)); } catch { return null; }
  }, [ctx, tasks, today]);
  return { nextOf: fn, today };
}
