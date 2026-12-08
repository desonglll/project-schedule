import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useContextMenuStore } from '@/store/useContextMenuStore';

const VIEWPORT_MARGIN = 10;

export function AppContextMenu() {
  const open = useContextMenuStore((state) => state.open);
  const x = useContextMenuStore((state) => state.x);
  const y = useContextMenuStore((state) => state.y);
  const header = useContextMenuStore((state) => state.header);
  const items = useContextMenuStore((state) => state.items);
  const closeMenu = useContextMenuStore((state) => state.closeMenu);

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    if (!el || typeof window === 'undefined') {
      setPos({ left: x, top: y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, x), maxLeft);
    const top = Math.min(Math.max(VIEWPORT_MARGIN, y), maxTop);
    setPos({ left, top });
  }, [open, x, y]);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        return;
      }
      closeMenu();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
      }
    };
    const handleDismiss = () => closeMenu();

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [closeMenu, open]);

  if (!open || items.length === 0) {
    return null;
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
      className="surface-floating animate-popover-enter fixed z-[60] min-w-[216px] max-w-[280px] rounded-[var(--radius-card)] border border-line py-1.5 shadow-[var(--shadow-floating)]"
    >
      {header && (
        <div className="truncate border-b border-line/70 px-3 pb-1.5 pt-1 text-[11px] font-medium text-ink-muted">
          {header}
        </div>
      )}
      {items.map((item) => (
        <div key={item.id}>
          {item.dividerBefore && <div className="my-1 border-t border-line/70" />}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu();
              item.onSelect();
            }}
            className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12.5px] transition-colors ${
              item.danger
                ? 'text-overdue-fg hover:bg-overdue-bg'
                : 'text-ink-primary hover:bg-surface-hover'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.hint && (
              <span className="shrink-0 font-mono text-[10.5px] text-ink-muted">{item.hint}</span>
            )}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
