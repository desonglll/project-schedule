import { AlertTriangle, Download, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeConfirm, triggerHaptic } from '@/native/capacitor';

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  /** When set, user must type this phrase (case-insensitive) before confirming. */
  requiredPhrase?: string;
  /** Optional one-click safety action (e.g. export JSON backup before wiping). */
  backupAction?: {
    label: string;
    onClick: () => void;
  };
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  requiredPhrase,
  backupAction,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  const normalizedPhrase = requiredPhrase?.trim();
  const phraseMatched =
    !normalizedPhrase || typed.trim().toLowerCase() === normalizedPhrase.toLowerCase();
  const useNativeIosAlert = isIosNativeApp() && !normalizedPhrase && !backupAction;
  const nativeTriggeredRef = useRef(false);

  useEffect(() => {
    if (!useNativeIosAlert || nativeTriggeredRef.current) {
      return;
    }
    nativeTriggeredRef.current = true;
    void (async () => {
      const confirmed = await showNativeConfirm({
        title,
        message: description,
        okButtonTitle: confirmLabel,
        cancelButtonTitle: cancelLabel ?? t.confirm.cancel,
      });
      if (confirmed) {
        triggerHaptic(tone === 'danger' ? 'warning' : 'success');
        onConfirm();
      }
      onClose();
    })();
  }, [
    cancelLabel,
    confirmLabel,
    description,
    onClose,
    onConfirm,
    t.confirm.cancel,
    title,
    tone,
    useNativeIosAlert,
  ]);

  useEffect(() => {
    if (useNativeIosAlert) {
      return;
    }
    if (normalizedPhrase) {
      inputRef.current?.focus();
    } else {
      cancelBtnRef.current?.focus();
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [normalizedPhrase, onClose, useNativeIosAlert]);

  if (useNativeIosAlert) {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!phraseMatched) {
      return;
    }
    onConfirm();
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={t.confirm.closeAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <form
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={handleSubmit}
        className="animate-sheet-enter relative z-10 flex w-full flex-col overflow-hidden rounded-t-[20px] border border-line bg-surface shadow-[var(--shadow-floating)] sm:max-w-[440px] sm:rounded-[var(--radius-card)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                tone === 'danger'
                  ? 'bg-overdue-bg text-overdue-fg'
                  : 'bg-surface-subtle text-ink-secondary'
              }`}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-[var(--text-body)] font-semibold text-ink-primary">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.confirm.closeAria}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <p className="text-[var(--text-caption)] leading-relaxed text-ink-secondary">
            {description}
          </p>

          {backupAction && (
            <button
              type="button"
              onClick={() => {
                backupAction.onClick();
                setBackedUp(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
            >
              <Download className="h-3.5 w-3.5 text-ink-secondary" />
              <span>{backedUp ? t.confirm.backupDone : backupAction.label}</span>
            </button>
          )}

          {normalizedPhrase && (
            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-line bg-canvas/55 p-3">
              <label
                htmlFor="confirm-phrase-input"
                className="block text-[var(--text-micro)] text-ink-secondary"
              >
                {t.confirm.typePhrasePrompt(normalizedPhrase)}
              </label>
              <input
                id="confirm-phrase-input"
                ref={inputRef}
                type="text"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={normalizedPhrase}
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-surface px-2.5 font-mono text-[13px] text-ink-primary placeholder:text-ink-muted/60 focus:border-line-strong focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-line bg-surface px-3 text-[var(--text-caption)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
          >
            {cancelLabel ?? t.confirm.cancel}
          </button>
          <button
            type="submit"
            disabled={!phraseMatched}
            className={`inline-flex h-8 items-center rounded-[var(--radius-control)] px-3.5 text-[var(--text-caption)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              tone === 'danger'
                ? 'bg-overdue-fg text-on-semantic hover:opacity-90'
                : 'bg-accent text-accent-fg hover:bg-accent-hover'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
