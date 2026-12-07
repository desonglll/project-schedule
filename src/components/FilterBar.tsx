import { Search, Trash2, X } from 'lucide-react';
import type { RefObject } from 'react';
import type { TaskFilter } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';

export type FilterCounts = Record<TaskFilter, number>;

interface FilterBarProps {
  filter: TaskFilter;
  counts: FilterCounts;
  searchQuery: string;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onFilterChange: (filter: TaskFilter) => void;
  onSearchChange: (query: string) => void;
  onClearCompleted: () => void;
}

const FILTER_VALUES: readonly TaskFilter[] = ['all', 'active', 'in_progress', 'todo', 'done'];

export function FilterBar({
  filter,
  counts,
  searchQuery,
  searchInputRef,
  onFilterChange,
  onSearchChange,
  onClearCompleted,
}: FilterBarProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div
        role="tablist"
        aria-label={t.filters.ariaLabel}
        className="no-scrollbar flex w-full items-center gap-0.5 overflow-x-auto rounded-[var(--radius-control)] border border-line bg-surface-subtle p-1 sm:inline-flex sm:w-fit sm:p-0.5"
      >
        {FILTER_VALUES.map((value) => {
          const active = filter === value;
          const count = counts[value];
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onFilterChange(value)}
              className={`inline-flex flex-1 shrink-0 items-center justify-center gap-1 rounded-[6px] px-2.5 py-1.5 text-[var(--text-caption)] font-medium transition-all sm:flex-initial sm:gap-1.5 sm:py-1 ${
                active
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <span className="whitespace-nowrap">{t.filters.labels[value]}</span>
              <span
                className={`text-[var(--text-micro)] tabular-nums ${
                  active ? 'text-ink-secondary' : 'text-ink-muted'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <label className="relative flex flex-1 items-center sm:w-52 sm:flex-initial">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted" />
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
            className="h-9 w-full rounded-[var(--radius-control)] border border-line bg-surface pl-8 pr-7 text-base text-ink-primary placeholder:text-ink-muted transition-colors focus:border-line-strong focus:outline-none sm:h-8 sm:text-[var(--text-caption)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t.filters.clearSearchAria}
              className="absolute right-2 text-ink-muted transition-colors hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </label>

        {counts.done > 0 && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[var(--text-caption)] text-ink-secondary transition-colors hover:border-overdue-line hover:bg-overdue-bg hover:text-overdue-fg active:scale-[0.98] sm:h-8"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">{t.filters.clearCompleted}</span>
          </button>
        )}
      </div>
    </div>
  );
}
