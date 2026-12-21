// Scheduled: refresh Triage › Positions each weekday morning, before the day starts, for every
// project that has been run at least once (so only projects in use cost anything).
import { getHubStore } from '../../hub-core/store.js';
import { getSnapshots } from '../../hub-core/read.js';
import { KEY, startPositions } from '../../hub-core/positions.js';

export default async () => {
  if (!process.env.ANTHROPIC_API_KEY) return;
  const store = await getHubStore();
  const projects = (await getSnapshots(['projects'])).projects?.rows || [];
  for (const p of projects) {
    if (p.archived) continue;
    const doc = await store.getJSON(KEY(p.id));
    if (!doc?.generatedAt) continue;
    try { await startPositions(p.id); console.log('[positions-morning] started', p.title); }
    catch (err) { console.error('[positions-morning]', p.title, err.message); }
  }
};

// 06:17 UTC Monday to Friday (06:17 London in winter, 07:17 in summer)
export const config = { schedule: '17 6 * * 1-5' };
