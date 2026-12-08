import { Keyboard, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/i18n/useI18n';

interface ShortcutHelpModalProps {
  onClose: () => void;
}

interface ShortcutItem {
  keys: readonly string[];
  label: string;
}

export function ShortcutHelpModal({ onClose }: ShortcutHelpModalProps) {
  const { t } = useI18n();
  const s = t.shortcuts;

  const groups: { title: string; items: ShortcutItem[] }[] = [
    {
      title: s.groupGlobal,
      items: [
        { keys: ['N'], label: s.newTask },
        { keys: ['/'], label: s.search },
        { keys: ['1', '–', '5'], label: s.switchFilter },
        { keys: ['⌘', 'Z'], label: s.undo },
        { keys: ['?'], label: s.toggleHelp },
      ],
    },
    {
      title: s.groupNavigation,
      items: [
        { keys: ['↑', '↓'], label: s.moveSelection },
        { keys: ['↵'], label: s.toggleExpand },
        { keys: ['Esc'], label: s.clearFocus },
      ],
    },
    {
      title: s.groupTask,
      items: [
        { keys: ['Space'], label: s.toggleComplete },
        { keys: ['S'], label: s.toggleProgress },
        { keys: ['P'], label: s.toggleQueue },
        { keys: ['E'], label: s.renameTask },
        { keys: ['⌫'], label: s.deleteTask },
      ],
    },
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={s.closeAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/40 backdrop-blur-[2px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={s.title}
        className="surface-floating animate-sheet-enter relative z-10 w-full rounded-t-[20px] border border-line px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-[var(--shadow-floating)] sm:max-w-[420px] sm:rounded-[var(--radius-card)] sm:p-5"
      >
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong sm:hidden" />

        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-ink-secondary" />
            <h2 className="text-[var(--text-body)] font-semibold text-ink-primary">{s.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={s.closeAria}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <div className="text-[var(--text-micro)] font-semibold uppercase tracking-[0.04em] text-ink-muted">
                {group.title}
              </div>
              <ul className="divide-y divide-line/60">
                {group.items.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3 py-1.5 text-[var(--text-caption)]"
                  >
                    <span className="text-ink-secondary">{item.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((key) =>
                        key === '–' ? (
                          <span key={key} className="text-[var(--text-micro)] text-ink-muted">
                            –
                          </span>
                        ) : (
                          <kbd
                            key={key}
                            className="inline-flex min-w-[22px] items-center justify-center rounded-[6px] border border-line bg-surface-subtle px-1.5 py-0.5 font-mono text-[var(--text-micro)] font-medium leading-none text-ink-primary shadow-[0_1px_0_var(--color-line)]"
                          >
                            {key}
                          </kbd>
                        ),
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
