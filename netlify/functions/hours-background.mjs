// Background function (15-minute limit): copies a project's timesheet entries into the Hub store
// for Reports › Time. Started by POST /api/hours/refresh (hub-core/hours.js startHours).
import { runHours } from '../../hub-core/hours.js';

export default async req => {
  const key = process.env.HUB_SYNC_KEY;
  if (key && req.headers.get('x-hub-sync-key') !== key) return new Response('forbidden', { status: 403 });
  let body = {};
  try { body = await req.json(); } catch { /* no body */ }
  if (!body.projectId) return new Response('projectId needed', { status: 400 });
  try {
    const doc = await runHours(body.projectId, { full: !!body.full });
    console.log('[hours-background]', body.projectId, `${doc.rows.length} entries`);
  } catch (err) { console.error('[hours-background]', body.projectId, err.message); }
};
