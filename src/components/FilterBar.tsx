import { CalendarClock, Kanban, Layers, ListChecks, Search, X } from 'lucide-react';
import type { RefObject } from 'react';
import type { ScheduleTask, TaskFilter } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp } from '@/native/capacitor';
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
  now: Date;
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
  now,
  scopeLabel,
  searchInputRef,
  onFilterChange,
  onViewModeChange,
  onToggleSelectionMode,
  onSearchChange,
}: FilterBarProps) {
  const { t } = useI18n();
  const iosNative = isIosNativeApp();
  const isSubStatusFilter =
    filter === 'in_progress' || filter === 'blocked' || filter === 'in_review' || filter === 'todo';
  const effectiveTab: TaskFilter = isSubStatusFilter ? 'active' : filter;

  return (
    <div
      data-no-marquee="true"
      className="flex flex-col gap-2.5 border-b border-line pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3 sm:gap-y-2.5 sm:pb-2.5"
    >
      {/* Primary navigation: View Switcher + contextual Status Filter tabs */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
        {!iosNative && (
          <fieldset
            aria-label={t.workItems.viewToggleAria}
            className="grid h-9 w-full grid-cols-3 items-center rounded-[var(--radius-control)] border border-line bg-surface-subtle/80 p-0.5 sm:inline-flex sm:h-8 sm:w-auto sm:shrink-0"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'schedule'}
              onClick={() => onViewModeChange('schedule')}
              className={`inline-flex h-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2.5 text-[12px] font-medium transition-colors sm:shrink-0 sm:text-[var(--text-micro)] ${
                viewMode === 'schedule'
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
              <span className="truncate">{t.workItems.viewSchedule}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'grouped'}
              onClick={() => onViewModeChange('grouped')}
              className={`inline-flex h-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2.5 text-[12px] font-medium transition-colors sm:shrink-0 sm:text-[var(--text-micro)] ${
                viewMode === 'grouped'
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
              <span className="truncate">{t.workItems.viewGrouped}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'board'}
              onClick={() => onViewModeChange('board')}
              className={`inline-flex h-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-2.5 text-[12px] font-medium transition-colors sm:shrink-0 sm:text-[var(--text-micro)] ${
                viewMode === 'board'
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <Kanban className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
              <span className="truncate">{t.workItems.viewBoard}</span>
            </button>
          </fieldset>
        )}

        {viewMode !== 'board' && (
          <>
            {!iosNative && (
              <span className="hidden h-4 w-px bg-line sm:inline-block" aria-hidden="true" />
            )}
            <div
              role="tablist"
              aria-label={t.filters.ariaLabel}
              className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto sm:shrink-0 sm:overflow-visible"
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
                      active
                        ? 'font-medium text-ink-primary'
                        : 'text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    <span className="whitespace-nowrap">{t.filters.labels[value]}</span>
                    <span
                      className={`rounded-full px-1.5 text-[var(--text-micro)] tabular-nums transition-colors ${
                        active
                          ? 'bg-surface-hover font-medium text-ink-primary'
                          : 'text-ink-muted/80'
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
              {isSubStatusFilter && (
                <button
                  type="button"
                  onClick={() => onFilterChange('active')}
                  className="ml-1 inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border border-line-strong bg-surface-subtle px-2 text-[11px] font-medium text-ink-primary transition-colors hover:bg-surface-hover"
                >
                  <span>{t.status[filter]}</span>
                  <X className="h-3 w-3 text-ink-muted" />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Trailing controls: Search + QuickShare + Multi-select */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap sm:justify-end sm:gap-1.5">
        <label className="group/search relative flex min-w-0 flex-1 items-center sm:w-[176px] sm:flex-initial">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-ink-muted transition-colors group-focus-within/search:text-ink-secondary sm:left-2.5" />
          <input
            ref={searchInputRef}
            type={iosNative ? 'search' : 'text'}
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
            className={`h-9 w-full min-w-0 border border-line/75 bg-surface-subtle/85 pl-8 pr-7 text-base text-ink-primary placeholder:text-ink-muted/85 transition-colors hover:border-line-strong hover:bg-surface-hover/70 focus:border-line-strong focus:bg-surface focus:outline-none sm:h-8 sm:text-[var(--text-caption)] ${
              iosNative ? 'rounded-full pl-9' : 'rounded-[var(--radius-control)]'
            }`}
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

        <div className="flex shrink-0 items-center gap-1.5">
          <QuickShareMenu scopedTasks={scopedTasks} now={now} scopeLabel={scopeLabel} />
          <button
            type="button"
            aria-pressed={selectionMode}
            onClick={onToggleSelectionMode}
            className={`inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] border px-2.5 text-[var(--text-micro)] font-medium transition-colors sm:h-8 sm:px-2 ${
              selectionMode
                ? 'border-ink-primary bg-ink-primary text-canvas'
                : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5 shrink-0" />
            <span>{selectionMode ? t.bulk.toggleSelectExit : t.bulk.toggleSelect}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
