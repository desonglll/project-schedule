import { UNASSIGNED_PROJECT_FILTER } from '@/domain/project';
import type { TaskFilter } from '@/domain/task';
import { isTaskFilter } from '@/domain/validators';

export type PersistedViewMode = 'schedule' | 'grouped' | 'board';

export interface PersistedUiViewState {
  selectedProject: string | null;
  viewMode: PersistedViewMode;
  filter: TaskFilter;
  searchQuery: string;
  expandedTaskId: string | null;
  completedExpanded: boolean;
  collapsedWorkItems: Record<string, boolean>;
}

const UI_VIEW_STATE_STORAGE_KEY = 'project-schedule:ui-view-state:v1';
const LEGACY_VIEW_MODE_STORAGE_KEY = 'project-schedule:view-mode:v1';
const URL_UNASSIGNED_VALUE = 'unassigned';

const URL_PARAM_KEYS = ['project', 'view', 'filter', 'q', 'task'] as const;

export function isPersistedViewMode(value: unknown): value is PersistedViewMode {
  return value === 'schedule' || value === 'grouped' || value === 'board';
}

function encodeProjectParam(project: string | null): string | null {
  if (project === null) return null;
  if (project === UNASSIGNED_PROJECT_FILTER) return URL_UNASSIGNED_VALUE;
  const trimmed = project.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function decodeProjectParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === URL_UNASSIGNED_VALUE || trimmed === UNASSIGNED_PROJECT_FILTER) {
    return UNASSIGNED_PROJECT_FILTER;
  }
  return trimmed;
}

function sanitizeCollapsedMap(input: unknown): Record<string, boolean> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const out: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'boolean' && value) {
      out[key] = true;
    }
  }
  return out;
}

export function loadStoredUiViewState(fallbackFilter: TaskFilter = 'all'): PersistedUiViewState {
  const defaults: PersistedUiViewState = {
    selectedProject: null,
    viewMode: 'schedule',
    filter: fallbackFilter,
    searchQuery: '',
    expandedTaskId: null,
    completedExpanded: true,
    collapsedWorkItems: {},
  };

  if (typeof window === 'undefined') {
    return defaults;
  }

  try {
    const raw = window.localStorage.getItem(UI_VIEW_STATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return {
          selectedProject:
            typeof parsed.selectedProject === 'string' && parsed.selectedProject.trim()
              ? parsed.selectedProject
              : null,
          viewMode: isPersistedViewMode(parsed.viewMode) ? parsed.viewMode : defaults.viewMode,
          filter: isTaskFilter(parsed.filter) ? parsed.filter : defaults.filter,
          searchQuery: typeof parsed.searchQuery === 'string' ? parsed.searchQuery : '',
          expandedTaskId:
            typeof parsed.expandedTaskId === 'string' && parsed.expandedTaskId.trim()
              ? parsed.expandedTaskId
              : null,
          completedExpanded:
            typeof parsed.completedExpanded === 'boolean' ? parsed.completedExpanded : true,
          collapsedWorkItems: sanitizeCollapsedMap(parsed.collapsedWorkItems),
        };
      }
    }

    const legacyViewMode = window.localStorage.getItem(LEGACY_VIEW_MODE_STORAGE_KEY);
    if (isPersistedViewMode(legacyViewMode)) {
      return { ...defaults, viewMode: legacyViewMode };
    }
  } catch {
    // Ignore storage read/parse errors
  }

  return defaults;
}

export function saveStoredUiViewState(patch: Partial<PersistedUiViewState>): PersistedUiViewState {
  const current = loadStoredUiViewState();
  const next: PersistedUiViewState = {
    selectedProject:
      patch.selectedProject !== undefined ? patch.selectedProject : current.selectedProject,
    viewMode: patch.viewMode !== undefined ? patch.viewMode : current.viewMode,
    filter: patch.filter !== undefined ? patch.filter : current.filter,
    searchQuery: patch.searchQuery !== undefined ? patch.searchQuery : current.searchQuery,
    expandedTaskId:
      patch.expandedTaskId !== undefined ? patch.expandedTaskId : current.expandedTaskId,
    completedExpanded:
      patch.completedExpanded !== undefined ? patch.completedExpanded : current.completedExpanded,
    collapsedWorkItems:
      patch.collapsedWorkItems !== undefined
        ? sanitizeCollapsedMap(patch.collapsedWorkItems)
        : current.collapsedWorkItems,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UI_VIEW_STATE_STORAGE_KEY, JSON.stringify(next));
      window.localStorage.setItem(LEGACY_VIEW_MODE_STORAGE_KEY, next.viewMode);
    } catch {
      // Ignore storage quota errors
    }
  }

  return next;
}

export function parseUiViewStateFromSearch(
  search: string,
  fallback: PersistedUiViewState,
): { state: PersistedUiViewState; hasExplicitParams: boolean } {
  const params = new URLSearchParams(search);
  const hasExplicitParams = URL_PARAM_KEYS.some((key) => params.has(key));
  if (!hasExplicitParams) {
    return { state: fallback, hasExplicitParams: false };
  }

  const rawProject = params.get('project');
  const rawView = params.get('view');
  const rawFilter = params.get('filter');
  const rawQuery = params.get('q');
  const rawTask = params.get('task');

  return {
    hasExplicitParams: true,
    state: {
      ...fallback,
      selectedProject: decodeProjectParam(rawProject),
      viewMode: isPersistedViewMode(rawView) ? rawView : 'schedule',
      filter: isTaskFilter(rawFilter) ? rawFilter : 'all',
      searchQuery: rawQuery ?? '',
      expandedTaskId: rawTask?.trim() ? rawTask.trim() : null,
    },
  };
}

export function loadInitialUiViewState(fallbackFilter: TaskFilter = 'all'): PersistedUiViewState {
  const stored = loadStoredUiViewState(fallbackFilter);
  if (typeof window === 'undefined') {
    return stored;
  }
  return parseUiViewStateFromSearch(window.location.search, stored).state;
}

export function buildUrlSearchForUiViewState(
  currentSearch: string,
  state: Pick<
    PersistedUiViewState,
    'selectedProject' | 'viewMode' | 'filter' | 'searchQuery' | 'expandedTaskId'
  >,
): string {
  const params = new URLSearchParams(currentSearch);
  for (const key of URL_PARAM_KEYS) {
    params.delete(key);
  }

  const encodedProject = encodeProjectParam(state.selectedProject);
  if (encodedProject) {
    params.set('project', encodedProject);
  }
  if (state.viewMode !== 'schedule') {
    params.set('view', state.viewMode);
  }
  if (state.filter !== 'all') {
    params.set('filter', state.filter);
  }
  if (state.searchQuery.trim()) {
    params.set('q', state.searchQuery);
  }
  if (state.expandedTaskId) {
    params.set('task', state.expandedTaskId);
  }

  const next = params.toString();
  return next ? `?${next}` : '';
}

export function syncUiViewStateToUrl(
  state: Pick<
    PersistedUiViewState,
    'selectedProject' | 'viewMode' | 'filter' | 'searchQuery' | 'expandedTaskId'
  >,
): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) {
    return;
  }
  const nextSearch = buildUrlSearchForUiViewState(window.location.search, state);
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    try {
      window.history.replaceState(window.history.state, '', nextUrl);
    } catch {
      // Ignore restricted history API errors
    }
  }
}
