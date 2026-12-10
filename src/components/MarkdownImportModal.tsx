import { AlertTriangle, FileText, Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseScheduleFromMarkdown } from '@/domain/markdownSchedule';
import { isTaskQueued } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';

interface MarkdownImportModalProps {
  existingTaskCount: number;
  onImport: (markdown: string, mode: 'append' | 'replace') => number;
  onClose: () => void;
}

export function MarkdownImportModal({
  existingTaskCount,
  onImport,
  onClose,
}: MarkdownImportModalProps) {
  const { t } = useI18n();
  const [markdown, setMarkdown] = useState('');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const previewTasks = useMemo(() => {
    if (!markdown.trim()) {
      return [];
    }
    return parseScheduleFromMarkdown(markdown);
  }, [markdown]);

  const queuedCount = useMemo(
    () => previewTasks.filter((task) => isTaskQueued(task)).length,
    [previewTasks],
  );
  const detailsCount = useMemo(
    () => previewTasks.filter((task) => Boolean(task.details)).length,
    [previewTasks],
  );

  useEffect(() => {
    textareaRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleLoadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    const content = await file.text();
    setMarkdown(content);
  };

  const handleConfirm = () => {
    if (previewTasks.length === 0) {
      return;
    }
    onImport(markdown, mode);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={t.markdownImport.closeAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.markdownImport.title}
        className="animate-sheet-enter relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[20px] border border-line bg-surface shadow-[var(--shadow-floating)] sm:max-w-[560px] sm:rounded-[var(--radius-card)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-ink-secondary" />
            <h2 className="text-[var(--text-body)] font-semibold text-ink-primary">
              {t.markdownImport.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.markdownImport.closeAria}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <p className="text-[var(--text-micro)] leading-relaxed text-ink-secondary">
            {t.markdownImport.description}
          </p>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{t.markdownImport.loadFile}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                onChange={(e) => void handleLoadFile(e)}
                className="hidden"
              />
            </div>

            <textarea
              ref={textareaRef}
              value={markdown}
              onChange={(event) => setMarkdown(event.target.value)}
              placeholder={t.markdownImport.placeholder}
              rows={8}
              className="w-full resize-y rounded-[var(--radius-control)] border border-line bg-surface-subtle p-3 font-mono text-[12px] leading-relaxed text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
            />
          </div>

          <div className="rounded-[var(--radius-control)] border border-line bg-canvas/55 px-3 py-2">
            {previewTasks.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-[var(--text-micro)] font-medium text-ink-primary">
                  {t.markdownImport.previewSummary(previewTasks.length, queuedCount, detailsCount)}
                </div>
                <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-ink-secondary">
                  {previewTasks.slice(0, 6).map((task) => (
                    <li key={task.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate">
                        {task.status === 'done' ? '[x] ' : '[ ] '}
                        {task.title}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                        {task.deadline.slice(0, 16).replace('T', ' ')}
                      </span>
                    </li>
                  ))}
                  {previewTasks.length > 6 && (
                    <li className="text-[10px] text-ink-muted">+{previewTasks.length - 6} more…</li>
                  )}
                </ul>
              </div>
            ) : (
              <p className="text-[var(--text-micro)] text-ink-muted">
                {t.markdownImport.emptyPreview}
              </p>
            )}
          </div>

          <fieldset className="grid grid-cols-2 gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle p-1">
            <legend className="sr-only">{t.markdownImport.title}</legend>
            <button
              type="button"
              aria-pressed={mode === 'append'}
              onClick={() => setMode('append')}
              className={`h-8 rounded-[6px] text-[var(--text-caption)] font-medium transition-colors ${
                mode === 'append'
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {t.markdownImport.modeAppend}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'replace'}
              onClick={() => setMode('replace')}
              className={`h-8 rounded-[6px] text-[var(--text-caption)] font-medium transition-colors ${
                mode === 'replace'
                  ? 'bg-overdue-bg text-overdue-fg shadow-[var(--shadow-card)]'
                  : 'text-ink-secondary hover:text-overdue-fg'
              }`}
            >
              {t.markdownImport.modeReplace}
            </button>
          </fieldset>

          {mode === 'replace' && existingTaskCount > 0 && (
            <div className="flex items-start gap-2 rounded-[var(--radius-control)] border border-overdue-fg/25 bg-overdue-bg/70 px-3 py-2 text-[var(--text-micro)] text-overdue-fg">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t.confirm.markdownReplaceWarning(existingTaskCount, previewTasks.length)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-line bg-surface px-3 text-[var(--text-caption)] text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
          >
            {t.markdownImport.cancel}
          </button>
          <button
            type="button"
            disabled={previewTasks.length === 0}
            onClick={handleConfirm}
            className={`inline-flex h-8 items-center rounded-[var(--radius-control)] px-3.5 text-[var(--text-caption)] font-medium transition-colors disabled:opacity-40 ${
              mode === 'replace'
                ? 'bg-overdue-fg text-on-semantic hover:opacity-90'
                : 'bg-accent text-accent-fg hover:bg-accent-hover'
            }`}
          >
            {t.markdownImport.confirmImport(previewTasks.length)}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
