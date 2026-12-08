import { ChevronRight, Layers, Pencil, Plus, Share2, Sparkles } from 'lucide-react';
import { type FormEvent, type MouseEvent, type ReactNode, useEffect, useRef } from 'react';
import type { MilestoneSkillConfig } from '@/domain/skill';
import { useI18n } from '@/i18n/useI18n';

export interface WorkItemCardProps {
  name: string;
  total: number;
  done: number;
  hasVisibleTasks: boolean;
  collapsed: boolean;
  isQuickAdding: boolean;
  quickAddDraft: string;
  skillConfig?: MilestoneSkillConfig;
  onToggleCollapse: () => void;
  onToggleQuickAdd: () => void;
  onQuickAddDraftChange: (value: string) => void;
  onQuickAddCancel: () => void;
  onQuickAddSubmit: (event: FormEvent) => void;
  onOpenSkills: () => void;
  onShare?: () => void;
  onOpenManage: (event: MouseEvent<HTMLButtonElement>) => void;
  onHeaderContextMenu?: (event: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}

export function WorkItemCard({
  name,
  total,
  done,
  hasVisibleTasks,
  collapsed,
  isQuickAdding,
  quickAddDraft,
  skillConfig,
  onToggleCollapse,
  onToggleQuickAdd,
  onQuickAddDraftChange,
  onQuickAddCancel,
  onQuickAddSubmit,
  onOpenSkills,
  onShare,
  onOpenManage,
  onHeaderContextMenu,
  children,
}: WorkItemCardProps) {
  const { t } = useI18n();
  const quickAddInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isQuickAdding) {
      quickAddInputRef.current?.focus();
    }
  }, [isQuickAdding]);

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const allDone = total > 0 && done === total;

  return (
    <section
      aria-label={name}
      className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-col gap-2 border-b border-line/65 bg-surface-subtle/45 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between md:px-4">
        <div className="flex min-w-0 flex-1 items-start justify-between gap-2 sm:items-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            onContextMenu={onHeaderContextMenu}
            aria-expanded={!collapsed}
            className="flex min-w-0 flex-1 items-start gap-2 text-left sm:items-center"
          >
            <ChevronRight
              className={`mt-1 h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200 ease-[var(--ease-spring)] sm:mt-0 ${
                collapsed ? '' : 'rotate-90'
              }`}
            />
            <Layers className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-secondary sm:mt-0" />
            <span
              className={`line-clamp-2 break-words text-[var(--text-body)] font-semibold sm:line-clamp-none sm:truncate ${
                allDone ? 'text-ink-muted' : 'text-ink-primary'
              }`}
            >
              {name}
            </span>
          </button>

          <span
            className={`mt-0.5 shrink-0 text-[var(--text-micro)] font-medium tabular-nums sm:hidden ${
              allDone ? 'text-done-fg' : 'text-ink-muted'
            }`}
          >
            {done}/{total}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pl-5 sm:flex-nowrap sm:justify-end sm:pl-0">
          <div className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-surface-hover sm:w-14"
            >
              <span
                className={`block h-full rounded-full transition-[width] duration-200 ${
                  allDone ? 'bg-done-fg' : 'bg-ink-primary/65'
                }`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span
              className={`hidden text-[var(--text-micro)] font-medium tabular-nums sm:inline ${
                allDone ? 'text-done-fg' : 'text-ink-muted'
              }`}
            >
              {done}/{total}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onToggleQuickAdd}
              title={t.workItems.quickAddButton}
              aria-label={t.workItems.quickAddButton}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary sm:h-6 sm:px-1.5"
            >
              <Plus className="h-3 w-3 shrink-0" />
              <span>{t.workItems.quickAddButton}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSkills}
              title={t.skills.configureAria(name)}
              aria-label={t.skills.configureAria(name)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] transition-colors sm:h-6 sm:px-1.5 ${
                skillConfig
                  ? 'border border-accent/25 bg-surface font-medium text-ink-primary hover:border-accent/50'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
              }`}
            >
              <Sparkles
                className={`h-3 w-3 shrink-0 ${skillConfig ? 'text-accent' : 'text-ink-muted'}`}
              />
              {skillConfig ? (
                <span className="max-w-[96px] truncate font-mono text-[10px] sm:max-w-[110px]">
                  {skillConfig.skills.length > 0
                    ? skillConfig.skills.length === 1
                      ? skillConfig.skills[0]?.name
                      : `${skillConfig.skills[0]?.name} +${skillConfig.skills.length - 1}`
                    : 'rules'}
                </span>
              ) : (
                <span className="hidden sm:inline">{t.skills.buttonLabel}</span>
              )}
            </button>

            {onShare && (
              <button
                type="button"
                onClick={onShare}
                title={t.contextMenu.shareMilestone}
                aria-label={t.contextMenu.shareMilestone}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary sm:h-6 sm:w-6"
              >
                <Share2 className="h-3 w-3" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenManage}
              title={t.workItems.manageAria}
              aria-label={t.workItems.manageAria}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary sm:h-6 sm:w-6"
            >
              <Pencil className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {!collapsed && (
        <div>
          {hasVisibleTasks ? (
            children
          ) : !isQuickAdding ? (
            <div className="flex items-center justify-between gap-2 px-4 py-3 text-[var(--text-caption)] text-ink-muted">
              <span>{t.workItems.emptyCardHint}</span>
              <button
                type="button"
                onClick={onToggleQuickAdd}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[var(--text-micro)] font-medium text-ink-secondary hover:text-ink-primary"
              >
                <Plus className="h-3 w-3" />
                <span>{t.workItems.quickAddButton}</span>
              </button>
            </div>
          ) : null}

          {isQuickAdding && (
            <form
              onSubmit={onQuickAddSubmit}
              className="flex items-center gap-2 border-t border-line/60 bg-surface-subtle/30 px-4 py-2"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <input
                ref={quickAddInputRef}
                type="text"
                value={quickAddDraft}
                onChange={(event) => onQuickAddDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    onQuickAddCancel();
                  }
                }}
                placeholder={t.workItems.quickAddPlaceholder}
                className="h-7 min-w-0 flex-1 bg-transparent text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/75 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickAddDraft.trim()}
                className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-2.5 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
              >
                {t.composer.add}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
