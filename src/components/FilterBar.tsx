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
    <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
      <div
        role="tablist"
        aria-label={t.filters.ariaLabel}
        className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto md:w-auto"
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
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1.5 text-[var(--text-caption)] transition-all sm:py-1 ${
                active
                  ? 'bg-surface font-medium text-ink-primary shadow-[var(--shadow-card)] ring-1 ring-line/80'
                  : 'text-ink-muted hover:bg-surface-hover/70 hover:text-ink-primary'
              }`}
            >
              <span className="whitespace-nowrap">{t.filters.labels[value]}</span>
              <span
                className={`text-[var(--text-micro)] tabular-nums ${
                  active ? 'text-ink-secondary' : 'text-ink-muted/75'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <label className="group/search relative flex min-w-0 flex-1 items-center md:w-48 md:flex-initial">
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
            className="h-8 w-full rounded-[var(--radius-control)] border border-transparent bg-surface-subtle/80 pl-8 pr-7 text-base text-ink-primary placeholder:text-ink-muted/85 transition-all hover:bg-surface-hover/75 focus:border-line-strong focus:bg-surface focus:outline-none sm:text-[var(--text-caption)]"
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
            <kbd className="pointer-events-none absolute right-2 hidden rounded border border-line bg-surface/80 px-1 py-px font-mono text-[var(--text-micro)] leading-tight text-ink-muted group-focus-within/search:hidden md:inline-block">
              /
            </kbd>
          )}
        </label>

        {counts.done > 0 && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[var(--text-caption)] text-ink-muted transition-colors hover:bg-overdue-bg/80 hover:text-overdue-fg active:scale-[0.98]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">{t.filters.clearCompleted}</span>
          </button>
        )}
      </div>
    </div>
  );
}
