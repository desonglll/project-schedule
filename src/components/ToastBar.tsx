import { CheckCircle2, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ToastNotice } from '@/store/useTaskStore';

interface ToastBarProps {
  toast: ToastNotice | null;
  onUndo: () => void;
  onDismiss: () => void;
}

export function ToastBar({ toast, onUndo, onDismiss }: ToastBarProps) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!toast || paused) {
      return;
    }
    const duration = toast.canUndo ? 4800 : 2800;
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
      className="animate-toast-enter fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-[var(--radius-pill)] bg-accent px-4 py-2 text-[var(--text-caption)] text-white shadow-[var(--shadow-floating)]"
    >
      {toast.tone === 'success' && (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
      )}
      <span className="truncate">{toast.message}</span>

      {toast.canUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-pill)] bg-white/14 px-2.5 py-0.5 font-medium text-white transition-colors hover:bg-white/24 active:scale-[0.97]"
        >
          <RotateCcw className="h-3 w-3" />
          撤销
        </button>
      )}

      <button
        type="button"
        onClick={onDismiss}
        aria-label="关闭提示"
        className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/12 hover:text-white"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
