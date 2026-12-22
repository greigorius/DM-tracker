// Background function (15-minute limit): one Triage › Positions run for a project.
// Started by POST /api/positions/run (hub-core/positions.js startPositions) and by positions-morning.
import { runPositions } from '../../hub-core/positions.js';

export default async req => {
  const key = process.env.HUB_SYNC_KEY;
  if (key && req.headers.get('x-hub-sync-key') !== key) return new Response('forbidden', { status: 403 });
  let projectId = null;
  try { projectId = (await req.json()).projectId; } catch { /* no body */ }
  if (!projectId) return new Response('projectId needed', { status: 400 });
  try {
    const doc = await runPositions(projectId);
    console.log('[positions-background]', projectId, `${doc.items.length} items, ${doc.meetings.length} meetings`, JSON.stringify(doc.usage));
  } catch (err) { console.error('[positions-background]', projectId, err.message); }
};
