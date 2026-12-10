import {
  type TouchEvent as ReactTouchEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { triggerHaptic } from '@/native/capacitor';

const DEFAULT_DELAY_MS = 420;
const DEFAULT_MOVE_THRESHOLD_PX = 10;
const CLICK_SUPPRESS_WINDOW_MS = 650;

const IGNORED_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [data-drag-handle="true"], [data-no-long-press="true"]';

interface UseLongPressMultiSelectOptions {
  /** Whether long-press should trigger (typically true when not editing and not already in multi-select mode). */
  enabled: boolean;
  delayMs?: number;
  moveThresholdPx?: number;
  onLongPress: () => void;
}

export interface LongPressMultiSelectBindings {
  isPressing: boolean;
  shouldSuppressClick: () => boolean;
  touchHandlers: {
    onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
    onTouchMove: (event: ReactTouchEvent<HTMLElement>) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

/**
 * Native-feel mobile long-press gesture hook for entering multi-select mode.
 * Automatically cancels on scroll (>10px movement), ignores editable/drag handles,
 * provides subtle haptic feedback when supported, and suppresses the trailing
 * synthetic click/contextmenu fired immediately after finger release.
 */
export function useLongPressMultiSelect({
  enabled,
  delayMs = DEFAULT_DELAY_MS,
  moveThresholdPx = DEFAULT_MOVE_THRESHOLD_PX,
  onLongPress,
}: UseLongPressMultiSelectOptions): LongPressMultiSelectBindings {
  const [isPressing, setIsPressing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef<boolean>(false);
  const suppressClickUntilRef = useRef<number>(0);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
    setIsPressing(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      cancel();
    }
  }, [cancel, enabled]);

  useEffect(() => cancel, [cancel]);

  const onTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      if (!enabled || event.touches.length !== 1) {
        cancel();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest(IGNORED_SELECTOR)) return;

      const touch = event.touches[0];
      if (!touch) return;

      cancel();
      triggeredRef.current = false;
      startPointRef.current = { x: touch.clientX, y: touch.clientY };
      setIsPressing(true);

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        startPointRef.current = null;
        triggeredRef.current = true;
        setIsPressing(false);
        suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_WINDOW_MS;
        triggerHaptic('medium');
        callbackRef.current();
      }, delayMs);
    },
    [cancel, delayMs, enabled],
  );

  const onTouchMove = useCallback(
    (event: ReactTouchEvent<HTMLElement>) => {
      if (!startPointRef.current) return;
      const touch = event.touches[0];
      if (!touch) {
        cancel();
        return;
      }
      const dx = touch.clientX - startPointRef.current.x;
      const dy = touch.clientY - startPointRef.current.y;
      if (dx * dx + dy * dy > moveThresholdPx * moveThresholdPx) {
        cancel();
      }
    },
    [cancel, moveThresholdPx],
  );

  const onTouchEnd = useCallback(() => {
    if (triggeredRef.current) {
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_WINDOW_MS;
      triggeredRef.current = false;
    }
    cancel();
  }, [cancel]);

  const onTouchCancel = useCallback(() => {
    if (triggeredRef.current) {
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_WINDOW_MS;
      triggeredRef.current = false;
    }
    cancel();
  }, [cancel]);

  const shouldSuppressClick = useCallback(() => {
    return Date.now() < suppressClickUntilRef.current;
  }, []);

  return {
    isPressing,
    shouldSuppressClick,
    touchHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
  };
}
