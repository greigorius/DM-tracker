// Quick add, at the top of every page (above the tabs): the item drill-down's one-line add, for
// anywhere. Pick Note, Action, RFI or Variation, type it, optionally pick the item, Enter adds it.
// With no item it lands in Inbox › Triage to sort later (a variation needs its item). The ball is
// with the DM to start; Triage or the item drill-down set the rest.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSnapshots, useCreateAction, useCreateRfi, useCreateVariation } from '../../hooks/hub.js';
import { isFileableItem } from '../../../hub-core/team.js';
import { useActiveMeeting } from '../../pages/meetings/useMeeting.js';
import { useToast } from './Toast.jsx';
import { cx } from './primitives.jsx';

const KINDS = [
  { id: 'Note', label: 'Note', ph: 'Note (info)…' },
  { id: 'Action', label: 'Action', ph: 'Action…' },
  { id: 'rfi', label: 'RFI', ph: 'RFI question…' },
  { id: 'vc', label: 'Variation', ph: 'Variation description…' },
];
const ctl = 'min-h-11 px-3 bg-ground border border-line-strong text-text text-[14px] outline-none focus:border-accent';
const storedProject = () => { try { return (localStorage.getItem('hub.brief.project') || '').replace(/^"|"$/g, ''); } catch { return ''; } };

export function QuickAddBar() {
  const [kind, setKind] = useState('Note');
  const [text, setText] = useState('');
  const [itemId, setItemId] = useState('');
  const { data: s } = useSnapshots(['tasks', 'projects']);
  const action = useCreateAction(), rfi = useCreateRfi(), vc = useCreateVariation();
  const { id: meetingId } = useActiveMeeting();
  const toast = useToast();
  const nav = useNavigate();

  // Open items on live projects, the current project first
  const groups = useMemo(() => {
    const cur = storedProject();
    const live = s.projects.filter(p => !p.archived && /^in progress$/i.test(p.status || ''));
    return live.map(p => ({ id: p.id, name: p.title, items: s.tasks.filter(t => t.projectId === p.id && isFileableItem(t)).sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true })) }))
      .filter(g => g.items.length).sort((a, b) => (b.id === cur) - (a.id === cur) || a.name.localeCompare(b.name));
  }, [s.tasks, s.projects]);
  const itemName = id => s.tasks.find(t => t.id === id)?.title;

  const k = KINDS.find(x => x.id === kind);
  const needsItem = kind === 'vc' && !itemId;
  const add = () => {
    const t = text.trim();
    if (!t || needsItem) return;
    const m = meetingId ? { meetingId } : {};
    const where = itemId ? itemName(itemId) : null;
    const ok = () => toast.show(where ? `${k.label} added to ${where}` : `${k.label} added to Inbox › Triage`, where ? {} : { action: { label: 'Open', onClick: () => nav('/inbox') } });
    const fail = e => toast.show(`Not added: ${e.message}`, { tone: 'danger' });
    const item = itemId || undefined;
    if (kind === 'rfi') rfi.mutate({ itemId: item, question: t, bic: 'DM', ...m }, { onSuccess: ok, onError: fail });
    else if (kind === 'vc') vc.mutate({ itemId: item, description: t, raisedBy: 'DM', ...m }, { onSuccess: ok, onError: fail });
    else action.mutate({ itemId: item, type: kind, text: t, bic: 'DM', ...m }, { onSuccess: ok, onError: fail });
    setText('');
  };

  return (
    <div className="border-b border-line bg-bar">
      <form className="mx-auto max-w-[1920px] px-4 sm:px-6 py-2 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); add(); }} aria-label="Quick add">
        <span role="radiogroup" aria-label="Add" className="flex">
          {KINDS.map(x => (
            <button key={x.id} type="button" role="radio" aria-checked={kind === x.id} onClick={() => setKind(x.id)}
              className={cx('min-h-11 px-3 border -ml-px first:ml-0 font-mono text-[12px] cursor-pointer whitespace-nowrap', kind === x.id ? 'bg-surface-hi text-accent border-accent relative z-10' : 'bg-transparent text-text-2 border-line-strong')}>
              + {x.label}
            </button>
          ))}
        </span>
        <input type="text" aria-label={k.ph} placeholder={k.ph} value={text} onChange={e => setText(e.target.value)} className={cx(ctl, 'flex-1 min-w-[220px]')} />
        <select aria-label="Item" value={itemId} onChange={e => setItemId(e.target.value)} className={cx(ctl, 'cursor-pointer w-full sm:w-[260px]', !itemId && 'text-muted', needsItem && 'border-accent')}>
          <option value="">{kind === 'vc' ? 'Item (needed)…' : 'Item (or Inbox)…'}</option>
          {groups.map(g => <optgroup key={g.id} label={g.name}>{g.items.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
        </select>
        <button type="submit" disabled={!text.trim() || needsItem} title={needsItem ? 'A variation needs its item' : undefined}
          className="min-h-11 px-4 border border-accent text-accent bg-transparent font-mono text-[12px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40 disabled:cursor-default">Add</button>
      </form>
    </div>
  );
}
