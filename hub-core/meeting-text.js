// The text of a meeting in the Meetings DB, for the Triage positions run.
//
// Notion's AI meeting notes land in the Meetings DB ("Default home for AI Meeting Notes"). Each row's
// page holds a meeting_notes block whose summary and notes are child blocks (summary_block_id,
// notes_block_id). The SDK's Notion-Version doesn't know that block type, so this reads blocks over
// plain HTTP with the version that does. A page without a meeting_notes block (notes typed by hand)
// is read as it is. The transcript is left out: the summary carries what was decided.

const API = 'https://api.notion.com/v1';
const VERSION = '2026-03-11';
const MAX_CHARS = 12000; // per meeting; the summary of an hour's meeting is well under this

const plain = rt => (rt || []).map(t => t.plain_text ?? t.text?.content ?? '').join('');

export function makeBlockReader({ token = process.env.NOTION_TOKEN, fetchImpl = fetch, base = process.env.NOTION_BASE_URL || API } = {}) {
  return async function children(id) {
    const out = [];
    let cursor;
    do {
      const url = `${base.replace(/\/$/, '')}/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`;
      let res;
      for (let attempt = 0; ; attempt++) {
        res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}`, 'Notion-Version': VERSION } });
        if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise(r => setTimeout(r, 800 * 2 ** attempt)); continue; }
        break;
      }
      if (!res.ok) throw Object.assign(new Error(`Notion ${res.status} reading blocks of ${id}`), { status: res.status });
      const j = await res.json();
      out.push(...(j.results || []));
      cursor = j.has_more ? j.next_cursor : null;
    } while (cursor);
    return out;
  };
}

// Blocks to lines of text: headings, paragraphs, bullets and to-dos ("[ ]" / "[x]"), nested children indented
async function linesOf(children, id, depth = 0, budget = { n: 60 }) {
  const lines = [];
  for (const b of await children(id)) {
    const v = b[b.type] || {};
    const pad = '  '.repeat(depth);
    let t = plain(v.rich_text);
    if (b.type === 'to_do') t = `[${v.checked ? 'x' : ' '}] ${t}`;
    else if (/^heading_/.test(b.type)) t = `## ${t}`;
    else if (b.type === 'bulleted_list_item' || b.type === 'numbered_list_item') t = `- ${t}`;
    else if (b.type === 'divider') t = '';
    if (t.trim()) lines.push(pad + t.replace(/\s*\[\^https?:[^\]]*\]/g, ''));
    if (b.has_children && depth < 3 && b.type !== 'meeting_notes' && budget.n-- > 0) lines.push(...await linesOf(children, b.id, depth + 1, budget));
  }
  return lines;
}

// { text, status } for one Meetings page; text is '' for a meeting with nothing in it yet
export async function meetingText(pageId, { children = makeBlockReader() } = {}) {
  const top = await children(pageId);
  const mn = top.find(b => b.type === 'meeting_notes');
  let lines = [];
  if (mn) {
    const k = mn.meeting_notes?.children || {};
    for (const [label, id] of [['Summary', k.summary_block_id], ['Notes', k.notes_block_id]]) {
      if (!id) continue;
      const l = await linesOf(children, id);
      if (l.some(x => x.trim())) lines.push(`# ${label}`, ...l);
    }
  } else {
    lines = await linesOf(children, pageId);
  }
  const text = lines.join('\n').trim();
  return { text: text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n…(cut)' : text, status: mn?.meeting_notes?.status || null };
}
