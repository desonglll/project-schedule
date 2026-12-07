import { describe, expect, it } from 'vitest';
import {
  isColorMode,
  isThemeId,
  resolveColorMode,
  THEME_CATALOG,
  THEME_IDS,
} from '@/domain/appearance';

describe('appearance domain rules', () => {
  it('validates all four supported themes and color modes', () => {
    expect(THEME_IDS).toEqual(['notion', 'apple', 'github', 'google']);
    expect(THEME_CATALOG.map((item) => item.id)).toEqual(['notion', 'apple', 'github', 'google']);

    expect(isThemeId('apple')).toBe(true);
    expect(isThemeId('github')).toBe(true);
    expect(isThemeId('unknown')).toBe(false);

    expect(isColorMode('light')).toBe(true);
    expect(isColorMode('dark')).toBe(true);
    expect(isColorMode('system')).toBe(true);
    expect(isColorMode('sepia')).toBe(false);
  });

  it('resolves system color mode against OS preference', () => {
    expect(resolveColorMode('system', true)).toBe('dark');
    expect(resolveColorMode('system', false)).toBe('light');
    expect(resolveColorMode('dark', false)).toBe('dark');
    expect(resolveColorMode('light', true)).toBe('light');
  });
});
