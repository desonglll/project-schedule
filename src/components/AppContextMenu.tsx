import { ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type ContextMenuItem, useContextMenuStore } from '@/store/useContextMenuStore';

const VIEWPORT_MARGIN = 10;
const SUBMENU_GAP = 4;

interface SubmenuAnchor {
  id: string;
  rect: DOMRect;
  items: ContextMenuItem[];
}

interface MenuPanelProps {
  items: ContextMenuItem[];
  header?: string;
  anchorX: number;
  anchorY: number;
  /** When set, flips horizontally to the left of parentRect.left if right side overflows */
  parentItemRect?: DOMRect;
  zIndex: number;
  onCloseAll: () => void;
  onPanelMouseEnter?: () => void;
  onPanelMouseLeave?: () => void;
}

function MenuPanel({
  items,
  header,
  anchorX,
  anchorY,
  parentItemRect,
  zIndex,
  onCloseAll,
  onPanelMouseEnter,
  onPanelMouseLeave,
}: MenuPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchorX, top: anchorY });
  const [activeSub, setActiveSub] = useState<SubmenuAnchor | null>(null);

  const clearSubCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleSubClose = () => {
    clearSubCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setActiveSub(null);
    }, 150);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || typeof window === 'undefined') {
      setPos({ left: anchorX, top: anchorY });
      return;
    }
    const rect = el.getBoundingClientRect();
    let left = anchorX;
    if (parentItemRect) {
      const fitsRight =
        parentItemRect.right + SUBMENU_GAP + rect.width <= window.innerWidth - VIEWPORT_MARGIN;
      if (fitsRight) {
        left = parentItemRect.right + SUBMENU_GAP;
      } else {
        left = Math.max(VIEWPORT_MARGIN, parentItemRect.left - rect.width - SUBMENU_GAP);
      }
    } else {
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
      left = Math.min(Math.max(VIEWPORT_MARGIN, anchorX), maxLeft);
    }

    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    const rawTop = parentItemRect ? parentItemRect.top - 6 : anchorY;
    const top = Math.min(Math.max(VIEWPORT_MARGIN, rawTop), maxTop);
    setPos({ left, top });
  }, [anchorX, anchorY, parentItemRect]);

  return (
    <>
      <div
        ref={panelRef}
        role="menu"
        style={{ left: pos.left, top: pos.top, zIndex }}
        onContextMenu={(event) => event.preventDefault()}
        onMouseEnter={() => {
          clearSubCloseTimer();
          onPanelMouseEnter?.();
        }}
        onMouseLeave={() => {
          scheduleSubClose();
          onPanelMouseLeave?.();
        }}
        className="surface-floating animate-popover-enter fixed min-w-[208px] max-w-[280px] rounded-[var(--radius-card)] border border-line py-1.5 shadow-[var(--shadow-floating)]"
      >
        {header && (
          <div className="truncate border-b border-line/70 px-3 pb-1.5 pt-1 text-[11px] font-medium text-ink-muted">
            {header}
          </div>
        )}

        {items.map((item) => {
          const hasSubmenu = Boolean(item.children && item.children.length > 0);
          const isSubOpen = activeSub?.id === item.id;

          return (
            <div key={item.id}>
              {item.dividerBefore && <div className="my-1 border-t border-line/70" />}
              <button
                type="button"
                role="menuitem"
                aria-haspopup={hasSubmenu ? 'menu' : undefined}
                aria-expanded={hasSubmenu ? isSubOpen : undefined}
                onMouseEnter={(event) => {
                  clearSubCloseTimer();
                  if (hasSubmenu && item.children) {
                    setActiveSub({
                      id: item.id,
                      rect: event.currentTarget.getBoundingClientRect(),
                      items: item.children,
                    });
                  } else if (activeSub) {
                    scheduleSubClose();
                  }
                }}
                onClick={(event) => {
                  if (hasSubmenu && item.children) {
                    clearSubCloseTimer();
                    setActiveSub((prev) =>
                      prev?.id === item.id
                        ? null
                        : {
                            id: item.id,
                            rect: event.currentTarget.getBoundingClientRect(),
                            items: item.children ?? [],
                          },
                    );
                    return;
                  }
                  onCloseAll();
                  item.onSelect?.();
                }}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12.5px] transition-colors ${
                  item.danger
                    ? 'text-overdue-fg hover:bg-overdue-bg'
                    : isSubOpen
                      ? 'bg-surface-hover text-ink-primary'
                      : 'text-ink-primary hover:bg-surface-hover'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                  <span className="truncate">{item.label}</span>
                </span>

                {hasSubmenu ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                ) : (
                  item.hint && (
                    <span className="shrink-0 font-mono text-[10.5px] text-ink-muted">
                      {item.hint}
                    </span>
                  )
                )}
              </button>
            </div>
          );
        })}
      </div>

      {activeSub && (
        <MenuPanel
          key={activeSub.id}
          items={activeSub.items}
          anchorX={activeSub.rect.right + SUBMENU_GAP}
          anchorY={activeSub.rect.top}
          parentItemRect={activeSub.rect}
          zIndex={zIndex + 1}
          onCloseAll={onCloseAll}
          onPanelMouseEnter={() => {
            clearSubCloseTimer();
            onPanelMouseEnter?.();
          }}
          onPanelMouseLeave={() => {
            scheduleSubClose();
            onPanelMouseLeave?.();
          }}
        />
      )}
    </>
  );
}

export function AppContextMenu() {
  const open = useContextMenuStore((state) => state.open);
  const x = useContextMenuStore((state) => state.x);
  const y = useContextMenuStore((state) => state.y);
  const header = useContextMenuStore((state) => state.header);
  const items = useContextMenuStore((state) => state.items);
  const closeMenu = useContextMenuStore((state) => state.closeMenu);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) {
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
    <div ref={rootRef}>
      <MenuPanel
        key={`${x}-${y}-${header ?? ''}`}
        items={items}
        header={header}
        anchorX={x}
        anchorY={y}
        zIndex={60}
        onCloseAll={closeMenu}
      />
    </div>,
    document.body,
  );
}
