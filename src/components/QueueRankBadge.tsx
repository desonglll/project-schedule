import { ArrowDown, ArrowUp, ArrowUpToLine, ChevronDown, RotateCcw, X } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/i18n/useI18n';

interface QueueRankBadgeProps {
  rank: number;
  totalQueued: number;
  onJumpToFront: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRelease: () => void;
}

const MENU_WIDTH = 204;
const MENU_ESTIMATED_HEIGHT = 160;
const VIEWPORT_MARGIN = 12;

export function QueueRankBadge({
  rank,
  totalQueued,
  onJumpToFront,
  onMoveUp,
  onMoveDown,
  onRelease,
}: QueueRankBadgeProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="inline-flex shrink-0 items-center overflow-hidden rounded-[var(--radius-pill)] border border-queue-line bg-queue-bg text-queue-fg">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t.queueMenu.badgeTitle}
        className="inline-flex h-5 items-center gap-0.5 pl-2 pr-1 text-[var(--text-micro)] font-semibold tabular-nums transition-colors hover:bg-queue-line/35"
      >
        <span>#{rank + 1}</span>
        <ChevronDown className="h-2.5 w-2.5 opacity-70" />
      </button>

      <button
        type="button"
        onClick={onRelease}
        aria-label={t.queueMenu.releaseAria}
        title={t.queueMenu.releaseTitle}
        className="inline-flex h-5 items-center justify-center border-l border-queue-line/80 px-1 text-queue-fg/75 transition-colors hover:bg-queue-line/45 hover:text-queue-fg"
      >
        <X className="h-2.5 w-2.5" />
      </button>

      {open && (
        <QueueRankMenu
          rank={rank}
          totalQueued={totalQueued}
          triggerRef={triggerRef}
          onJumpToFront={onJumpToFront}
          onMoveUp={onMoveUp}
          onMoveDown={onMoveDown}
          onRelease={onRelease}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

interface QueueRankMenuProps {
  rank: number;
  totalQueued: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onJumpToFront: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRelease: () => void;
  onClose: () => void;
}

function QueueRankMenu({
  rank,
  totalQueued,
  triggerRef,
  onJumpToFront,
  onMoveUp,
  onMoveDown,
  onRelease,
  onClose,
}: QueueRankMenuProps) {
  const { t } = useI18n();
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isFirst = rank === 0;
  const isLast = rank >= totalQueued - 1;

  const updatePosition = useCallback(() => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) {
      setCoords({ top: 0, left: 0 });
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const top =
      spaceBelow >= MENU_ESTIMATED_HEIGHT
        ? rect.bottom + 6
        : Math.max(VIEWPORT_MARGIN, rect.top - MENU_ESTIMATED_HEIGHT - 6);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN),
    );
    setCoords({ top, left });
  }, [triggerRef]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [onClose, triggerRef, updatePosition]);

  if (!coords) {
    return null;
  }

  const runAction = (action: () => void) => {
    onClose();
    action();
  };

  const menuItems = (
    <>
      {totalQueued > 1 && (
        <>
          <button
            type="button"
            role="menuitem"
            disabled={isFirst}
            onClick={() => runAction(onJumpToFront)}
            className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2.5 text-left text-[var(--text-body)] text-ink-primary transition-colors hover:bg-surface-hover disabled:opacity-35 sm:px-2.5 sm:py-1.5 sm:text-[var(--text-caption)]"
          >
            <ArrowUpToLine className="h-4 w-4 text-queue-fg sm:h-3.5 sm:w-3.5" />
            {t.queueMenu.pinTop}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={isFirst}
            onClick={() => runAction(onMoveUp)}
            className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2.5 text-left text-[var(--text-body)] text-ink-primary transition-colors hover:bg-surface-hover disabled:opacity-35 sm:px-2.5 sm:py-1.5 sm:text-[var(--text-caption)]"
          >
            <ArrowUp className="h-4 w-4 text-ink-secondary sm:h-3.5 sm:w-3.5" />
            {t.queueMenu.moveUp}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={isLast}
            onClick={() => runAction(onMoveDown)}
            className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2.5 text-left text-[var(--text-body)] text-ink-primary transition-colors hover:bg-surface-hover disabled:opacity-35 sm:px-2.5 sm:py-1.5 sm:text-[var(--text-caption)]"
          >
            <ArrowDown className="h-4 w-4 text-ink-secondary sm:h-3.5 sm:w-3.5" />
            {t.queueMenu.moveDown}
          </button>
          <div className="my-1 border-t border-line" />
        </>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => runAction(onRelease)}
        className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2.5 text-left text-[var(--text-body)] text-queue-fg transition-colors hover:bg-queue-bg sm:px-2.5 sm:py-1.5 sm:text-[var(--text-caption)]"
      >
        <RotateCcw className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        {t.queueMenu.release}
      </button>
    </>
  );

  if (isMobile) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-end">
        <button
          type="button"
          aria-label={t.queueMenu.closeAria}
          onClick={onClose}
          className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        />
        <div
          ref={menuRef}
          role="menu"
          className="animate-sheet-enter relative z-10 w-full rounded-t-[20px] border-t border-line bg-surface p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-floating)]"
        >
          <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-line-strong" />
          <div className="mb-1.5 px-3 text-[var(--text-caption)] font-medium text-ink-muted">
            {t.queueMenu.sheetHeading(rank + 1)}
          </div>
          {menuItems}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={{ top: coords.top, left: coords.left, width: MENU_WIDTH }}
      className="animate-popover-enter fixed z-50 rounded-[var(--radius-card)] border border-line bg-surface p-1.5 shadow-[var(--shadow-floating)]"
    >
      {menuItems}
    </div>,
    document.body,
  );
}
