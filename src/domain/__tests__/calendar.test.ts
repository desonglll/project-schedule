import { describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  buildQuickDatePresets,
  getNextMondayIso,
  shiftCalendarMonth,
} from '@/domain/calendar';

describe('calendar domain helpers', () => {
  it('builds a 42-cell Monday-first calendar grid accurately', () => {
    // 2026-12-01 is Tuesday -> 1 leading day (2026-11-30 Monday)
    const grid = buildMonthGrid(2026, 12);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ iso: '2026-11-30', day: 30, inCurrentMonth: false });
    expect(grid[1]).toEqual({ iso: '2026-12-01', day: 1, inCurrentMonth: true });
    expect(grid[31]).toEqual({ iso: '2026-12-31', day: 31, inCurrentMonth: true });
    expect(grid[32]).toEqual({ iso: '2027-01-01', day: 1, inCurrentMonth: false });
  });

  it('computes next Monday correctly across week boundaries', () => {
    // 2026-12-07 is Monday -> next Monday is 2026-12-14
    expect(getNextMondayIso('2026-12-07')).toBe('2026-12-14');
    // 2026-12-13 is Sunday -> next Monday is 2026-12-14
    expect(getNextMondayIso('2026-12-13')).toBe('2026-12-14');
    // 2026-12-10 is Thursday -> next Monday is 2026-12-14
    expect(getNextMondayIso('2026-12-10')).toBe('2026-12-14');
  });

  it('shifts months across year boundaries and builds presets', () => {
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });

    const presets = buildQuickDatePresets('2026-12-07');
    expect(presets.map((p) => p.iso)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-10',
      '2026-12-14',
    ]);
  });
});
