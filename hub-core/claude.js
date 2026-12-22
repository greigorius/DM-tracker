// Calling Claude (Anthropic Messages API) from the Hub: Triage › Positions and the Ask box.
// Answers come back as JSON in a given shape (structured output) over a streamed response.
// Needs ANTHROPIC_API_KEY; the model is ANTHROPIC_MODEL, default Sonnet 5.5.

// A streamed Messages response, put back together: { content: [{type:'text', text}], stop_reason, usage, model }
export async function readStream(res) {
  const out = { content: [], stop_reason: null, usage: {}, model: null, error: null };
  const handle = ev => {
    if (ev.type === 'message_start') { out.model = ev.message?.model; Object.assign(out.usage, ev.message?.usage || {}); }
    else if (ev.type === 'content_block_start') out.content[ev.index] = { type: ev.content_block?.type, text: ev.content_block?.text || '' };
    else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { (out.content[ev.index] ||= { type: 'text', text: '' }).text += ev.delta.text; }
    else if (ev.type === 'message_delta') { out.stop_reason = ev.delta?.stop_reason ?? out.stop_reason; Object.assign(out.usage, ev.usage || {}); }
    else if (ev.type === 'error') out.error = ev.error || { message: 'stream error' };
  };
  const dec = new TextDecoder(); let buf = '';
  const lines = chunk => { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line.startsWith('data:')) { try { handle(JSON.parse(line.slice(5))); } catch { /* keep-alive */ } } } };
  if (res.body?.getReader) { const r = res.body.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; lines(dec.decode(value, { stream: true })); } }
  else lines(await res.text());
  lines('\n');
  out.content = out.content.filter(Boolean);
  return out;
}


// Structured outputs want every object closed: no properties beyond the ones listed
export const strictSchema = node => {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (!node || typeof node !== 'object') return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strictSchema(v)]));
  if (out.type === 'object' && out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
};

const fail = (msg, status = 502) => Object.assign(new Error(msg), { status });

// One request, one JSON answer in `schema`. Thinking counts towards maxTokens.
export async function claudeJSON({ system, user, schema, effort = 'low', maxTokens = 16000, messages }, { fetchImpl = fetch, key = process.env.ANTHROPIC_API_KEY, model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' } = {}) {
  if (!key) throw fail('Add ANTHROPIC_API_KEY on Netlify first (Site configuration › Environment variables).', 503);
  const res = await fetchImpl(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model, max_tokens: maxTokens, system, stream: true,
      output_config: { effort, format: { type: 'json_schema', schema: strictSchema(schema) } },
      messages: messages || [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw fail(`Claude: ${e.error?.message || res.status}`); }
  const j = await readStream(res);
  if (j.error) throw fail(`Claude: ${j.error.message || 'stream error'}`);
  if (j.stop_reason === 'max_tokens') throw fail('Claude ran out of room for the answer; try again');
  let out = null;
  try { out = JSON.parse((j.content || []).filter(c => c.type === 'text').map(c => c.text).join('')); } catch { /* not JSON */ }
  if (!out) throw fail('Claude gave no answer');
  return { out, usage: j.usage || null, model: j.model || model };
}
