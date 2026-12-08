// Programme Dates (new engine) for the Items page: per-item forecast with a DM draft on
// top, calculated in the browser from the cached snapshots — the same pure code the
// server runs when you Apply (hub-core/programme/item-forecast.js).

import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { keys, useSnapshots, useBootstrap } from './hub.js';
import { programmeContext, itemForecast, movedDates, itemTracks } from '../../hub-core/programme/item-forecast.js';
import { londonToday } from '../../hub-core/derive.js';

export const DATES_DBS = ['tasks', 'drawings', 'variations', 'rfis', 'projects', 'programme', 'activity'];

/** Shared context (one per snapshot set) + a forecast function for any item. */
export function useProgrammeDates() {
  const { data: boot } = useBootstrap();
  const today = boot?.today || londonToday();
  const snaps = useSnapshots(DATES_DBS);
  const ctx = useMemo(() => (snaps.isPending ? null : programmeContext(snaps.data)), [snaps.data, snaps.isPending]);
  return { ctx, today, isPending: snaps.isPending };
}

// The next date still to happen on a forecast: { label, date }
const LABEL = { sub: 'Sub', appr: 'Return', dtStart: 'DT start' };
export function nextDate(stages, today) {
  let best = null;
  for (const s of stages || []) {
    if (s.notRequired || s.noForecast || s.stage === 'Install') continue;
    const f = s.reissue || s;
    const cands = s.stage === 'Production'
      ? [!s.subActual && ['Production', f.sub]]
      : [!s.subActual || s.reissue ? [`${s.stage} ${LABEL.sub}`, f.sub] : null, !s.apprActual || s.reissue ? [`${s.stage} ${s.stage === 'A4.5' || s.stage === 'PRD' ? 'Sign-off' : LABEL.appr}`, f.appr] : null];
    for (const c of cands) if (c && c[1] && c[1] >= today && (!best || c[1] < best.date)) best = { label: c[0], date: c[1] };
  }
  return best;
}

/** One item track: saved forecast, draft forecast and what moved. */
export function useItemForecast(ctx, item, draft, today, track = '') {
  return useMemo(() => {
    if (!ctx || !item) return { has: false };
    const before = itemForecast(ctx, item, { today, track });
    if (!before) return { has: false };
    const dirty = Object.values(draft || {}).some(d => d && Object.keys(d).length);
    const after = dirty ? itemForecast(ctx, item, { draft, today, track }) : before;
    return { has: true, rows: ctx.byItem.get(item.id)?.get(track), before, after, dirty, moved: dirty ? movedDates(before, after) : [] };
  }, [ctx, item, draft, today, track]);
}

/** Every track of an item with its forecast (saved inputs, or the track's draft when given). */
export function trackForecasts(ctx, item, today, draftOf = () => null) {
  if (!ctx || !item) return [];
  return itemTracks(ctx, item.id).map(t => ({ ...t, forecast: t.hasRows ? itemForecast(ctx, item, { today, track: t.track, draft: draftOf(t.track) || {} }) : null }));
}

/** Apply a draft: writes inputs + forecasts, logs the moved dates on the item's activity. */
export function useApplyItemProgramme() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, draft, note, track = '', since }) => api(`/api/programme/dates/items/${itemId}`, { method: 'POST', body: { draft, note, track, since } }),
    onSuccess: ({ rows, activity }) => {
      if (rows?.length) {
        // Upsert: a new track's rows are created by the same call
        const byId = new Map(rows.map(r => [r.id, r]));
        qc.setQueryData(keys.snapshot('programme'), old => old && ({ ...old, rows: [...old.rows.map(r => byId.get(r.id) || r), ...rows.filter(r => !old.rows.some(o => o.id === r.id))] }));
      }
      if (activity) qc.setQueryData(keys.snapshot('activity'), old => old && ({ ...old, rows: [...old.rows.filter(r => r.id !== activity.id), activity] }));
    },
  });
}
