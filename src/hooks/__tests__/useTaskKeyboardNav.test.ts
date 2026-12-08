import { describe, expect, it } from 'vitest';
import {
  FILTER_SHORTCUT_MAP,
  pickNextSelectionAfterDelete,
  stepSelectionId,
} from '../useTaskKeyboardNav';

describe('useTaskKeyboardNav helpers', () => {
  it('steps selection down and up cleanly across ordered ids', () => {
    const ids = ['a', 'b', 'c'];
    expect(stepSelectionId(ids, null, 1)).toBe('a');
    expect(stepSelectionId(ids, null, -1)).toBe('c');
    expect(stepSelectionId(ids, 'a', 1)).toBe('b');
    expect(stepSelectionId(ids, 'c', 1)).toBe('c');
    expect(stepSelectionId(ids, 'a', -1)).toBe('a');
    expect(stepSelectionId(ids, 'missing', 1)).toBe('a');
    expect(stepSelectionId([], null, 1)).toBeNull();
  });

  it('picks next neighbor when deleting selected task', () => {
    const ids = ['a', 'b', 'c'];
    expect(pickNextSelectionAfterDelete(ids, 'a')).toBe('b');
    expect(pickNextSelectionAfterDelete(ids, 'b')).toBe('c');
    expect(pickNextSelectionAfterDelete(ids, 'c')).toBe('b');
    expect(pickNextSelectionAfterDelete(['only'], 'only')).toBeNull();
  });

  it('maps 1-5 number keys to filter tabs', () => {
    expect(FILTER_SHORTCUT_MAP['1']).toBe('all');
    expect(FILTER_SHORTCUT_MAP['2']).toBe('active');
    expect(FILTER_SHORTCUT_MAP['3']).toBe('in_progress');
    expect(FILTER_SHORTCUT_MAP['4']).toBe('todo');
    expect(FILTER_SHORTCUT_MAP['5']).toBe('done');
  });
});
