// The item panel in a wide side peek, opened from Home, the meeting agenda or
// the weekly report without leaving the page. The URL holds ?item= (and
// ?focus= / ?row= to land on the section or record to change), so Back and a
// shared link both work.
import { useCallback, useMemo } from 'react';
import { SidePeek } from '../../components/ui/index.js';
import { useBootstrap } from '../../hooks/hub.js';
import { bicContext } from '../../../hub-core/item-bic.js';
import { ItemPanel } from '../items/ItemPanel.jsx';

/** Read and set ?item / ?focus / ?row on the page's search params. */
export function useItemPeekParams(params, setParams) {
  const item = params.get('item') || '', focus = params.get('focus') || '', row = params.get('row') || '';
  const open = useCallback((itemId, f = '', r = '') => setParams(cur => {
    const n = new URLSearchParams(cur);
    for (const [k, v] of [['item', itemId], ['focus', f], ['row', r]]) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }), [setParams]);
  const close = useCallback(() => open(''), [open]);
  return { item, focus, row, open, close };
}

export function ItemPeek({ peek, hm, subtitle }) {
  const { s, d, dates } = hm;
  const { data: boot } = useBootstrap();
  const bicCtx = useMemo(() => bicContext(d.all), [d.all]);
  const item = peek.item ? d.all.tasks.find(t => t.id === peek.item) : null;
  if (!item) return null;
  return (
    <SidePeek wide title={item.title || 'Item'} subtitle={subtitle} onClose={peek.close}>
      <ItemPanel key={`${item.id}|${peek.focus}|${peek.row}`} item={item} d={d} prog={null} todos={s.todo || []} lookups={boot?.lookups || {}}
        bicCtx={bicCtx} isCoord={false} dates={dates} focus={peek.focus} focusRow={peek.row} />
    </SidePeek>
  );
}
