import { CheckCircle2, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n/useI18n';
import type { ToastNotice } from '@/store/useTaskStore';

interface ToastBarProps {
  toast: ToastNotice | null;
  offsetForBulkBar?: boolean;
  onUndo: () => void;
  onDismiss: () => void;
}

export function ToastBar({ toast, offsetForBulkBar = false, onUndo, onDismiss }: ToastBarProps) {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!toast || paused) {
      return;
    }
    const duration = toast.canUndo ? 8000 : 2800;
    const timer = window.setTimeout(onDismiss, duration);
    return () => window.clearTimeout(timer);
  }, [toast, paused, onDismiss]);

  if (!toast) {
    return null;
  }

  return (
    <div
      key={toast.id}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`animate-toast-enter fixed left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2.5 rounded-[var(--radius-pill)] border border-line/20 bg-toast-bg px-4 py-2.5 text-[var(--text-caption)] text-toast-fg shadow-[var(--shadow-floating)] backdrop-blur-md transition-[bottom] duration-200 sm:w-auto sm:justify-start sm:py-2 ${
        offsetForBulkBar
          ? 'bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] sm:bottom-[4.75rem]'
          : 'bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {toast.tone === 'success' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-done-fg" />}
        <span className="truncate">{toast.message}</span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {toast.canUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-pill)] bg-current/14 px-2.5 py-0.5 font-medium text-toast-fg transition-colors hover:bg-current/22 active:scale-[0.97]"
          >
            <RotateCcw className="h-3 w-3" />
            {t.toast.undo}
          </button>
        )}

        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.toast.dismissAria}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
