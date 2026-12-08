import { CalendarClock, Kanban, Layers, ListChecks, Search, X } from 'lucide-react';
import type { RefObject } from 'react';
import type { ScheduleTask, TaskFilter } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import type { TaskViewMode } from '@/store/useProjectStore';
import { QuickShareMenu } from './QuickShareMenu';

export type FilterCounts = Record<TaskFilter, number>;

interface FilterBarProps {
  filter: TaskFilter;
  counts: FilterCounts;
  viewMode: TaskViewMode;
  selectionMode: boolean;
  searchQuery: string;
  scopedTasks: readonly ScheduleTask[];
  scopeLabel?: string;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onFilterChange: (filter: TaskFilter) => void;
  onViewModeChange: (mode: TaskViewMode) => void;
  onToggleSelectionMode: () => void;
  onSearchChange: (query: string) => void;
}

const PRIMARY_FILTERS: readonly TaskFilter[] = ['all', 'active', 'done'];

export function FilterBar({
  filter,
  counts,
  viewMode,
  selectionMode,
  searchQuery,
  scopedTasks,
  scopeLabel,
  searchInputRef,
  onFilterChange,
  onViewModeChange,
  onToggleSelectionMode,
  onSearchChange,
}: FilterBarProps) {
  const { t } = useI18n();
  const effectiveTab: TaskFilter =
    filter === 'in_progress' || filter === 'blocked' || filter === 'in_review' || filter === 'todo'
      ? 'active'
      : filter;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 border-b border-line pb-2.5">
      <div
        role="tablist"
        aria-label={t.filters.ariaLabel}
        className="flex shrink-0 items-center gap-0.5"
      >
        {PRIMARY_FILTERS.map((value) => {
          const active = effectiveTab === value;
          const count = counts[value];
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onFilterChange(value)}
              className={`relative inline-flex shrink-0 items-center justify-center gap-1 px-2 py-1.5 text-[var(--text-caption)] transition-colors ${
                active ? 'font-medium text-ink-primary' : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <span className="whitespace-nowrap">{t.filters.labels[value]}</span>
              <span
                className={`rounded-full px-1.5 text-[var(--text-micro)] tabular-nums transition-colors ${
                  active ? 'bg-surface-hover font-medium text-ink-primary' : 'text-ink-muted/80'
                }`}
              >
                {count}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-ink-primary"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">
        <QuickShareMenu scopedTasks={scopedTasks} scopeLabel={scopeLabel} />

        <button
          type="button"
          aria-pressed={selectionMode}
          onClick={onToggleSelectionMode}
          className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] border px-2 text-[var(--text-micro)] font-medium transition-colors ${
            selectionMode
              ? 'border-ink-primary bg-ink-primary text-canvas'
              : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
          }`}
        >
          <ListChecks className="h-3.5 w-3.5 shrink-0" />
          <span>{selectionMode ? t.bulk.toggleSelectExit : t.bulk.toggleSelect}</span>
        </button>

        <fieldset
          aria-label={t.workItems.viewToggleAria}
          className="inline-flex h-8 shrink-0 items-center rounded-[var(--radius-control)] border border-line bg-surface-subtle/80 p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'schedule'}
            onClick={() => onViewModeChange('schedule')}
            className={`inline-flex h-full shrink-0 items-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2 text-[var(--text-micro)] font-medium transition-colors ${
              viewMode === 'schedule'
                ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <CalendarClock className="h-3 w-3 shrink-0" />
            <span>{t.workItems.viewSchedule}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'grouped'}
            onClick={() => onViewModeChange('grouped')}
            className={`inline-flex h-full shrink-0 items-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2 text-[var(--text-micro)] font-medium transition-colors ${
              viewMode === 'grouped'
                ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Layers className="h-3 w-3 shrink-0" />
            <span>{t.workItems.viewGrouped}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'board'}
            onClick={() => onViewModeChange('board')}
            className={`inline-flex h-full shrink-0 items-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2 text-[var(--text-micro)] font-medium transition-colors ${
              viewMode === 'board'
                ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Kanban className="h-3 w-3 shrink-0" />
            <span>{t.workItems.viewBoard}</span>
          </button>
        </fieldset>

        <label className="group/search relative flex min-w-[128px] max-w-full flex-1 items-center sm:max-w-[188px]">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted transition-colors group-focus-within/search:text-ink-secondary" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onSearchChange('');
                event.currentTarget.blur();
              }
            }}
            placeholder={t.filters.searchPlaceholder}
            aria-label={t.filters.searchAria}
            className="h-8 w-full min-w-0 rounded-[var(--radius-control)] border border-line/75 bg-surface-subtle/85 pl-8 pr-7 text-base text-ink-primary placeholder:text-ink-muted/85 transition-colors hover:border-line-strong hover:bg-surface-hover/70 focus:border-line-strong focus:bg-surface focus:outline-none sm:text-[var(--text-caption)]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t.filters.clearSearchAria}
              className="absolute right-2 text-ink-muted transition-colors hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2 hidden rounded border border-line bg-surface/80 px-1 py-px font-mono text-[var(--text-micro)] leading-tight text-ink-muted group-focus-within/search:hidden sm:inline-block">
              /
            </kbd>
          )}
        </label>
      </div>
    </div>
  );
}
