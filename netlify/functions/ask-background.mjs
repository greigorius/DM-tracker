// Background function (15-minute limit): one Ask box answer. Started by POST /api/ask (hub-core/ask.js).
import { runAsk } from '../../hub-core/ask.js';

export default async req => {
  const key = process.env.HUB_SYNC_KEY;
  if (key && req.headers.get('x-hub-sync-key') !== key) return new Response('forbidden', { status: 403 });
  let id = null;
  try { id = (await req.json()).id; } catch { /* no body */ }
  if (!id) return new Response('id needed', { status: 400 });
  const job = await runAsk(id);
  console.log('[ask-background]', id, job?.status, job?.error || '', JSON.stringify(job?.usage || {}));
};
