import { type RefObject, useEffect, useRef, useState } from 'react';

const DRAG_THRESHOLD_PX = 8;

const BLOCKED_START_SELECTOR =
  'button, input, textarea, select, a, label, [contenteditable="true"], [role="dialog"], [role="menu"], [data-drag-handle="true"], [data-no-marquee="true"], .ProseMirror';

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface UseMarqueeSelectOptions {
  containerRef: RefObject<HTMLElement | null>;
  disabled?: boolean;
  existingSelectedIds: ReadonlySet<string>;
  onMarqueeSelectionChange: (nextIds: Set<string>) => void;
}

function rectsIntersect(a: MarqueeRect, b: DOMRect): boolean {
  const aRight = a.left + a.width;
  const aBottom = a.top + a.height;
  return a.left < b.right && aRight > b.left && a.top < b.bottom && aBottom > b.top;
}

/**
 * Desktop rubber-band box selection (框选) across all rendered task elements
 * carrying `[data-task-card-id]`. Works seamlessly in Schedule, Milestone, and
 * Kanban views while ignoring interactive controls, text inputs, and touch pointers.
 */
export function useMarqueeSelect({
  containerRef,
  disabled = false,
  existingSelectedIds,
  onMarqueeSelectionChange,
}: UseMarqueeSelectOptions): { marqueeRect: MarqueeRect | null } {
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const existingRef = useRef(existingSelectedIds);
  existingRef.current = existingSelectedIds;
  const callbackRef = useRef(onMarqueeSelectionChange);
  callbackRef.current = onMarqueeSelectionChange;

  useEffect(() => {
    if (disabled) {
      setMarqueeRect(null);
      return;
    }

    let startX = 0;
    let startY = 0;
    let additive = false;
    let baseSelection = new Set<string>();
    let active = false;
    let tracking = false;

    const cleanup = () => {
      tracking = false;
      if (active) {
        active = false;
        setMarqueeRect(null);
        document.body.style.userSelect = '';
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', cleanup);
    };

    const computeSelection = (rect: MarqueeRect) => {
      const root = containerRef.current;
      if (!root) return;
      const cards = root.querySelectorAll<HTMLElement>('[data-task-card-id]');
      const next = additive ? new Set(baseSelection) : new Set<string>();
      for (const el of cards) {
        const id = el.dataset.taskCardId;
        if (!id) continue;
        const box = el.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        if (rectsIntersect(rect, box)) {
          next.add(id);
        }
      }
      callbackRef.current(next);
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!tracking) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;

      if (!active) {
        if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
          return;
        }
        active = true;
        document.body.style.userSelect = 'none';
        window.getSelection()?.removeAllRanges();
      }

      const rect: MarqueeRect = {
        left: Math.min(startX, event.clientX),
        top: Math.min(startY, event.clientY),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarqueeRect(rect);
      computeSelection(rect);
    };

    const handleMouseUp = () => {
      cleanup();
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        !window.matchMedia('(pointer: fine)').matches
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (!target) return;
      const root = containerRef.current;
      if (!root?.contains(target)) return;
      if (target.closest(BLOCKED_START_SELECTOR)) return;

      startX = event.clientX;
      startY = event.clientY;
      additive = event.metaKey || event.ctrlKey || event.shiftKey;
      baseSelection = new Set(existingRef.current);
      active = false;
      tracking = true;

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      window.addEventListener('blur', cleanup);
    };

    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      cleanup();
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [containerRef, disabled]);

  return { marqueeRect };
}
