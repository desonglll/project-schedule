import { describe, expect, it } from 'vitest';
import { UNASSIGNED_PROJECT_FILTER } from '@/domain/project';
import {
  buildUrlSearchForUiViewState,
  type PersistedUiViewState,
  parseUiViewStateFromSearch,
} from '../uiViewState';

const defaultState: PersistedUiViewState = {
  selectedProject: null,
  viewMode: 'schedule',
  filter: 'all',
  searchQuery: '',
  expandedTaskId: null,
  completedExpanded: true,
  collapsedWorkItems: {},
};

describe('uiViewState URL serialization and parsing', () => {
  it('omits default values to keep the URL clean while preserving unrelated params', () => {
    expect(buildUrlSearchForUiViewState('', defaultState)).toBe('');
    expect(buildUrlSearchForUiViewState('?url=https%3A%2F%2Fapi.example.com', defaultState)).toBe(
      '?url=https%3A%2F%2Fapi.example.com',
    );
  });

  it('round-trips project, viewMode, filter, searchQuery, and expandedTaskId through URL search', () => {
    const search = buildUrlSearchForUiViewState('?url=https://api.example.com', {
      selectedProject: 'MinuteX',
      viewMode: 'board',
      filter: 'in_review',
      searchQuery: 'audio',
      expandedTaskId: 'task-42',
    });

    const params = new URLSearchParams(search);
    expect(params.get('url')).toBe('https://api.example.com');
    expect(params.get('project')).toBe('MinuteX');
    expect(params.get('view')).toBe('board');
    expect(params.get('filter')).toBe('in_review');
    expect(params.get('q')).toBe('audio');
    expect(params.get('task')).toBe('task-42');

    const parsed = parseUiViewStateFromSearch(search, defaultState);
    expect(parsed.hasExplicitParams).toBe(true);
    expect(parsed.state.selectedProject).toBe('MinuteX');
    expect(parsed.state.viewMode).toBe('board');
    expect(parsed.state.filter).toBe('in_review');
    expect(parsed.state.searchQuery).toBe('audio');
    expect(parsed.state.expandedTaskId).toBe('task-42');
  });

  it('encodes and decodes unassigned project filter cleanly', () => {
    const search = buildUrlSearchForUiViewState('', {
      selectedProject: UNASSIGNED_PROJECT_FILTER,
      viewMode: 'grouped',
      filter: 'blocked',
      searchQuery: '',
      expandedTaskId: null,
    });
    expect(search).toBe('?project=unassigned&view=grouped&filter=blocked');

    const parsed = parseUiViewStateFromSearch(search, defaultState);
    expect(parsed.state.selectedProject).toBe(UNASSIGNED_PROJECT_FILTER);
    expect(parsed.state.viewMode).toBe('grouped');
    expect(parsed.state.filter).toBe('blocked');
  });

  it('falls back to stored state when URL has no view params', () => {
    const stored: PersistedUiViewState = {
      ...defaultState,
      selectedProject: 'Payments',
      viewMode: 'board',
      filter: 'in_progress',
      searchQuery: 'webhook',
    };
    const parsed = parseUiViewStateFromSearch('?url=https://api.example.com', stored);
    expect(parsed.hasExplicitParams).toBe(false);
    expect(parsed.state).toEqual(stored);
  });
});
