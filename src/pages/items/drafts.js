// Unapplied programme drafts, per item track (key `itemId` for the main track,
// `itemId|Track` for another). Kept for the browser session so you can move
// between items while checking a client programme and apply each one when ready.
// Draft = { [stage]: { dtDays, pinSub, ovStart, ovAppr } } (see hub-core/programme/item-forecast.js).
import { useSyncExternalStore } from 'react';

const KEY = 'hub.programmeDrafts';
let drafts = (() => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } })();
const subs = new Set();
const emit = () => {
  try { sessionStorage.setItem(KEY, JSON.stringify(drafts)); } catch { /* ignore */ }
  for (const f of subs) f();
};
const subscribe = f => { subs.add(f); return () => subs.delete(f); };

const clean = d => Object.fromEntries(Object.entries(d || {})
  .map(([s, v]) => [s, Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x !== undefined))])
  .filter(([, v]) => Object.keys(v).length));

export function setDraft(itemId, draft) {
  const c = clean(draft);
  const next = { ...drafts };
  if (Object.keys(c).length) next[itemId] = c; else delete next[itemId];
  drafts = next;
  emit();
}
export const clearDraft = itemId => setDraft(itemId, {});

const EMPTY = {};
export function useDraft(itemId) {
  return useSyncExternalStore(subscribe, () => drafts[itemId] || EMPTY);
}
export const draftKey = (itemId, track = '') => (track ? `${itemId}|${track}` : itemId);
export const hasDraft = (all, itemId) => Object.keys(all).some(k => k === itemId || k.startsWith(`${itemId}|`));
export function useDraftIds() {
  return useSyncExternalStore(subscribe, () => drafts);
}
