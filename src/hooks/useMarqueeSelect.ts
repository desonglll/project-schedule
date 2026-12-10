import { type RefObject, useEffect, useRef, useState } from 'react';

const DRAG_THRESHOLD_PX = 8;

const BLOCKED_START_SELECTOR =
  'button, input, textarea, select, a, label, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [data-drag-handle="true"], [data-no-marquee="true"], .ProseMirror';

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

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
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

    let startPageX = 0;
    let startPageY = 0;
    let additive = false;
    let baseSelection = new Set<string>();
    let lastEmittedSelection: Set<string> | null = null;
    let active = false;
    let tracking = false;

    const suppressTrailingClick = () => {
      const handler = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener('click', handler, { capture: true, once: true });
      window.setTimeout(() => {
        window.removeEventListener('click', handler, { capture: true });
      }, 100);
    };

    const cleanup = (fromMouseUp: boolean = false) => {
      tracking = false;
      if (active) {
        active = false;
        setMarqueeRect(null);
        document.body.style.userSelect = '';
        if (fromMouseUp) {
          suppressTrailingClick();
        }
      }
      lastEmittedSelection = null;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleBlur);
    };

    const handleBlur = () => cleanup(false);

    const computeSelection = (rect: MarqueeRect) => {
      const root = containerRef.current;
      if (!root) return;
      const cards = root.querySelectorAll<HTMLElement>('[data-task-card-id]');
      const next = additive ? new Set(baseSelection) : new Set<string>();
      for (const el of cards) {
        const id = el.dataset.taskCardId;
        if (!id) continue;
        if (el.closest('[inert], [aria-hidden="true"]')) continue;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        if (rectsIntersect(rect, box)) {
          next.add(id);
        }
      }
      if (lastEmittedSelection && setsEqual(lastEmittedSelection, next)) {
        return;
      }
      lastEmittedSelection = next;
      callbackRef.current(next);
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!tracking) return;
      const anchorX = startPageX - window.scrollX;
      const anchorY = startPageY - window.scrollY;
      const dx = event.clientX - anchorX;
      const dy = event.clientY - anchorY;

      if (!active) {
        if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
          return;
        }
        active = true;
        document.body.style.userSelect = 'none';
        window.getSelection()?.removeAllRanges();
      }

      const rect: MarqueeRect = {
        left: Math.min(anchorX, event.clientX),
        top: Math.min(anchorY, event.clientY),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarqueeRect(rect);
      computeSelection(rect);
    };

    const handleMouseUp = () => {
      cleanup(true);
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
      if (document.querySelector('[aria-modal="true"], [role="menu"]')) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (!target) return;
      const root = containerRef.current;
      if (!root?.contains(target)) return;
      if (target.closest(BLOCKED_START_SELECTOR)) return;

      startPageX = event.clientX + window.scrollX;
      startPageY = event.clientY + window.scrollY;
      additive = event.metaKey || event.ctrlKey || event.shiftKey;
      baseSelection = new Set(existingRef.current);
      lastEmittedSelection = null;
      active = false;
      tracking = true;

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      window.addEventListener('blur', handleBlur);
    };

    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      cleanup(false);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [containerRef, disabled]);

  return { marqueeRect };
}
