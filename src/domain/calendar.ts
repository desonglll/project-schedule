import { addDaysToIsoDate } from './deadline';

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

export interface QuickDatePreset {
  label: string;
  iso: string;
  sublabel: string;
}

const WEEKDAY_LABELS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
export const CALENDAR_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export function parseIsoDateParts(iso: string): { year: number; month: number; day: number } {
  const [year = 2026, month = 1, day = 1] = iso.split('-').map(Number);
  return { year, month, day };
}

export function formatIsoDateParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getWeekdayLabel(iso: string): string {
  const { year, month, day } = parseIsoDateParts(iso);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return WEEKDAY_LABELS_SHORT[weekday] ?? '';
}

export function getNextMondayIso(todayIso: string): string {
  const { year, month, day } = parseIsoDateParts(todayIso);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  // Sunday(0) -> +1 day; Monday(1) -> +7 days; Tuesday(2) -> +6 days...
  const offset = weekday === 0 ? 1 : 8 - weekday;
  return addDaysToIsoDate(todayIso, offset);
}

export function shiftCalendarMonth(
  year: number,
  month: number,
  delta: -1 | 1,
): { year: number; month: number } {
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
  };
}

/**
 * Builds a Monday-first 42-cell (6-week) calendar grid for the given year & 1-based month.
 */
export function buildMonthGrid(year: number, month: number): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const jsWeekday = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
  const leadingDays = (jsWeekday + 6) % 7; // 0=Mon..6=Sun

  const startEpoch = Date.UTC(year, month - 1, 1 - leadingDays);
  const cells: CalendarCell[] = [];

  for (let index = 0; index < 42; index += 1) {
    const current = new Date(startEpoch + index * 24 * 60 * 60 * 1000);
    const cellYear = current.getUTCFullYear();
    const cellMonth = current.getUTCMonth() + 1;
    const cellDay = current.getUTCDate();
    cells.push({
      iso: formatIsoDateParts(cellYear, cellMonth, cellDay),
      day: cellDay,
      inCurrentMonth: cellYear === year && cellMonth === month,
    });
  }

  return cells;
}

export function buildQuickDatePresets(todayIso: string): QuickDatePreset[] {
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const inThreeDaysIso = addDaysToIsoDate(todayIso, 3);
  const nextMondayIso = getNextMondayIso(todayIso);

  const formatSub = (iso: string) => {
    const { month, day } = parseIsoDateParts(iso);
    return `${month}/${day} ${getWeekdayLabel(iso)}`;
  };

  return [
    { label: '今天', iso: todayIso, sublabel: formatSub(todayIso) },
    { label: '明天', iso: tomorrowIso, sublabel: formatSub(tomorrowIso) },
    { label: '3 天后', iso: inThreeDaysIso, sublabel: formatSub(inThreeDaysIso) },
    { label: '下周一', iso: nextMondayIso, sublabel: formatSub(nextMondayIso) },
  ];
}
