// Side peek: a panel that slides in from the right over the page, for the
// detail behind a summary. Esc, the close button or a click on the dimmed page
// closes it. Full width on a phone.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export function SidePeek({ title, count, subtitle, onClose, wide = false, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const back = document.activeElement;
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
      back?.focus?.();
    };
  }, [onClose]);

  // Inside .hub so the Hub's base styles apply
  const host = document.querySelector('.hub') || document.body;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/55" onClick={onClose} aria-hidden="true" />
      <aside ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className={`relative h-full w-full ${wide ? 'sm:w-[min(1180px,94vw)]' : 'sm:w-[min(760px,92vw)]'} bg-ground border-l border-line-strong flex flex-col outline-none`}>
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line">
          <span className="flex flex-col gap-1 min-w-0">
            {subtitle && <span className="font-mono text-[12px] text-muted truncate">{subtitle}</span>}
            <h2 className="m-0 text-[18px] font-semibold leading-tight">
              {title}{count != null && <span className="font-mono text-[14px] font-normal text-muted"> · {count}</span>}
            </h2>
          </span>
          <button type="button" onClick={onClose} aria-label="Close"
            className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center border border-line-strong bg-transparent text-text-2 hover:bg-surface-hi cursor-pointer">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">{children}</div>
      </aside>
    </div>,
    host,
  );
}
