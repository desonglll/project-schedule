import { describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  buildQuickDateTimePresets,
  buildUpcomingClockPresets,
  getNextMondayIso,
  shiftCalendarMonth,
} from '@/domain/calendar';
import { extractLocalDateTimeParts } from '@/domain/deadline';

describe('calendar domain helpers', () => {
  it('builds a 42-cell Monday-first calendar grid accurately', () => {
    const grid = buildMonthGrid(2026, 12);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ iso: '2026-11-30', day: 30, inCurrentMonth: false });
    expect(grid[1]).toEqual({ iso: '2026-12-01', day: 1, inCurrentMonth: true });
    expect(grid[31]).toEqual({ iso: '2026-12-31', day: 31, inCurrentMonth: true });
    expect(grid[32]).toEqual({ iso: '2027-01-01', day: 1, inCurrentMonth: false });
  });

  it('computes next Monday correctly across week boundaries', () => {
    expect(getNextMondayIso('2026-12-07')).toBe('2026-12-14');
    expect(getNextMondayIso('2026-12-13')).toBe('2026-12-14');
    expect(getNextMondayIso('2026-12-10')).toBe('2026-12-14');
  });

  it('shifts months across year boundaries and builds relative datetime presets', () => {
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });

    const now = new Date(2026, 11, 7, 13, 20, 0); // 2026-12-07 13:20 local
    const presets = buildQuickDateTimePresets(now);
    const in1h = presets.find((p) => p.id === 'in-1h');
    const in2h = presets.find((p) => p.id === 'in-2h');
    const tonight = presets.find((p) => p.id === 'tonight');

    expect(in1h).toBeDefined();
    expect(in2h).toBeDefined();
    expect(tonight).toBeDefined();
    expect(extractLocalDateTimeParts(in1h?.iso ?? '').timeLabel).toBe('14:20');
    expect(extractLocalDateTimeParts(in2h?.iso ?? '').timeLabel).toBe('15:20');
    expect(extractLocalDateTimeParts(tonight?.iso ?? '').timeLabel).toBe('18:00');
  });

  it('builds context-aware upcoming clock slots in English (default) and Chinese', () => {
    // Default English
    const afternoonEn = buildUpcomingClockPresets(new Date(2026, 11, 7, 13, 26, 0));
    expect(afternoonEn.map((p) => p.label)).toEqual([
      'Today 13:45',
      'Today 14:00',
      'Today 14:30',
      'Today 15:00',
    ]);

    // Chinese locale: 13:26 -> 下午 13:45, 下午 14:00, 下午 14:30, 下午 15:00
    const afternoonZh = buildUpcomingClockPresets(new Date(2026, 11, 7, 13, 26, 0), 'zh-CN');
    expect(afternoonZh.map((p) => p.label)).toEqual([
      '下午 13:45',
      '下午 14:00',
      '下午 14:30',
      '下午 15:00',
    ]);

    // 13:00 in zh-CN -> 下午 13:15, 下午 13:30, 下午 14:00, 下午 15:00
    const onTheHour = buildUpcomingClockPresets(new Date(2026, 11, 7, 13, 0, 0), 'zh-CN');
    expect(onTheHour.map((p) => p.label)).toEqual([
      '下午 13:15',
      '下午 13:30',
      '下午 14:00',
      '下午 15:00',
    ]);

    // 23:30 in zh-CN -> 今晚 23:45, 今晚 23:59, 明早 09:30, 明早 10:00
    const lateNight = buildUpcomingClockPresets(new Date(2026, 11, 7, 23, 30, 0), 'zh-CN');
    expect(lateNight.map((p) => p.label)).toEqual([
      '今晚 23:45',
      '今晚 23:59',
      '明早 09:30',
      '明早 10:00',
    ]);

    // 23:40 in English -> Tonight 23:59 + Tmrw slots
    const nearMidnight = buildUpcomingClockPresets(new Date(2026, 11, 7, 23, 40, 0), 'en');
    expect(nearMidnight.map((p) => p.label)).toEqual([
      'Tonight 23:59',
      'Tmrw 09:30',
      'Tmrw 10:00',
      'Tmrw 10:30',
    ]);
  });
});
