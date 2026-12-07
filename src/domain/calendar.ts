import {
  addDaysToIsoDate,
  addMinutesFromNow,
  combineLocalDateAndTime,
  extractLocalDateTimeParts,
  formatLocalIsoDate,
} from './deadline.ts';

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

export interface QuickDateTimePreset {
  id: string;
  label: string;
  iso: string;
  sublabel: string;
  group: 'upcoming' | 'relative' | 'milestone';
}

const WEEKDAY_LABELS_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
export const CALENDAR_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const;
export const QUICK_TIME_SLOTS = [
  { label: '09:30', hours: 9, minutes: 30 },
  { label: '12:00', hours: 12, minutes: 0 },
  { label: '15:00', hours: 15, minutes: 0 },
  { label: '18:00', hours: 18, minutes: 0 },
  { label: '21:00', hours: 21, minutes: 0 },
  { label: '23:59', hours: 23, minutes: 59 },
] as const;

export function parseIsoDateParts(iso: string): { year: number; month: number; day: number } {
  const datePart = iso.slice(0, 10);
  const [year = 2026, month = 1, day = 1] = datePart.split('-').map(Number);
  return { year, month, day };
}

export function formatIsoDateParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getWeekdayLabel(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return WEEKDAY_LABELS_SHORT[weekday] ?? '';
}

export function getDayPeriodLabel(hours: number): string {
  if (hours < 6) {
    return '凌晨';
  }
  if (hours < 12) {
    return '上午';
  }
  if (hours === 12) {
    return '中午';
  }
  if (hours < 18) {
    return '下午';
  }
  return '今晚';
}

function formatMinutesAheadLabel(diffMinutes: number): string {
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟后`;
  }
  const halfHours = Math.round((diffMinutes / 60) * 2) / 2;
  return `${halfHours} 小时后`;
}

export function getNextMondayIso(todayIso: string): string {
  const { year, month, day } = parseIsoDateParts(todayIso);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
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
  const jsWeekday = firstOfMonth.getUTCDay();
  const leadingDays = (jsWeekday + 6) % 7;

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

/**
 * Generates 4 context-aware upcoming clock slots (quarter-hour / half-hour / whole-hour)
 * at least 15 minutes ahead of `now`, gracefully rolling into tomorrow morning near midnight.
 */
export function buildUpcomingClockPresets(now: Date = new Date()): QuickDateTimePreset[] {
  const todayIso = formatLocalIsoDate(now);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const first = Math.ceil((nowMinutes + 15) / 15) * 15;
  const second = Math.floor(first / 30 + 1) * 30;
  const third = second + 30;
  const fourth = third % 60 === 0 ? third + 60 : third + 30;

  const todayCandidateMinutes = [first, second, third, fourth].filter(
    (total) => total <= 23 * 60 + 45,
  );

  const presets: QuickDateTimePreset[] = [];
  for (const total of todayCandidateMinutes) {
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    const timeText = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    const iso = combineLocalDateAndTime(todayIso, hours, minutes);
    presets.push({
      id: `clock-${hours}-${minutes}`,
      label: `${getDayPeriodLabel(hours)} ${timeText}`,
      iso,
      sublabel: formatMinutesAheadLabel(total - nowMinutes),
      group: 'upcoming',
    });
  }

  if (presets.length < 4 && nowMinutes < 23 * 60 + 45) {
    const endOfDayIso = combineLocalDateAndTime(todayIso, 23, 59);
    presets.push({
      id: 'clock-today-end',
      label: '今晚 23:59',
      iso: endOfDayIso,
      sublabel: formatMinutesAheadLabel(23 * 60 + 59 - nowMinutes),
      group: 'upcoming',
    });
  }

  const fallbackTomorrowSlots = [
    { hours: 9, minutes: 30, label: '明早 09:30' },
    { hours: 10, minutes: 0, label: '明早 10:00' },
    { hours: 10, minutes: 30, label: '明早 10:30' },
    { hours: 11, minutes: 0, label: '明早 11:00' },
  ];

  for (const slot of fallbackTomorrowSlots) {
    if (presets.length >= 4) {
      break;
    }
    presets.push({
      id: `clock-tomorrow-${slot.hours}-${slot.minutes}`,
      label: slot.label,
      iso: combineLocalDateAndTime(tomorrowIso, slot.hours, slot.minutes),
      sublabel: '明天上午',
      group: 'upcoming',
    });
  }

  return presets.slice(0, 4);
}

export function buildQuickDateTimePresets(now: Date = new Date()): QuickDateTimePreset[] {
  const todayIso = formatLocalIsoDate(now);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const inThreeDaysIso = addDaysToIsoDate(todayIso, 3);
  const nextMondayIso = getNextMondayIso(todayIso);

  const upcomingPresets = buildUpcomingClockPresets(now);

  const in1h = addMinutesFromNow(60, now);
  const in2h = addMinutesFromNow(120, now);
  const in4h = addMinutesFromNow(240, now);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const tonightHour = currentMinutes < 17 * 60 + 30 ? 18 : currentMinutes < 20 * 60 + 30 ? 21 : 23;
  const tonightMin = tonightHour === 23 ? 59 : 0;
  const tonightIso = combineLocalDateAndTime(todayIso, tonightHour, tonightMin);

  const tomorrowMorningIso = combineLocalDateAndTime(tomorrowIso, 9, 30);
  const tomorrowEveningIso = combineLocalDateAndTime(tomorrowIso, 18, 0);
  const threeDaysIso = combineLocalDateAndTime(inThreeDaysIso, 18, 0);
  const nextMondayMorningIso = combineLocalDateAndTime(nextMondayIso, 10, 0);

  const formatTime = (iso: string) => extractLocalDateTimeParts(iso).timeLabel;
  const formatMonthDay = (iso: string) => {
    const parts = extractLocalDateTimeParts(iso);
    const { month, day } = parseIsoDateParts(parts.dateIso);
    return `${month}/${day}`;
  };

  return [
    ...upcomingPresets,
    {
      id: 'in-1h',
      label: '+1 小时',
      iso: in1h,
      sublabel: formatTime(in1h),
      group: 'relative',
    },
    {
      id: 'in-2h',
      label: '+2 小时',
      iso: in2h,
      sublabel: formatTime(in2h),
      group: 'relative',
    },
    {
      id: 'in-4h',
      label: '+4 小时',
      iso: in4h,
      sublabel: formatTime(in4h),
      group: 'relative',
    },
    {
      id: 'tonight',
      label: tonightHour === 18 ? '下班前' : '今晚',
      iso: tonightIso,
      sublabel: formatTime(tonightIso),
      group: 'relative',
    },
    {
      id: 'tomorrow-morning',
      label: '明早',
      iso: tomorrowMorningIso,
      sublabel: '09:30',
      group: 'milestone',
    },
    {
      id: 'tomorrow-evening',
      label: '明天傍晚',
      iso: tomorrowEveningIso,
      sublabel: '18:00',
      group: 'milestone',
    },
    {
      id: 'in-3d',
      label: '3 天后',
      iso: threeDaysIso,
      sublabel: formatMonthDay(threeDaysIso),
      group: 'milestone',
    },
    {
      id: 'next-monday',
      label: '下周一',
      iso: nextMondayMorningIso,
      sublabel: formatMonthDay(nextMondayMorningIso),
      group: 'milestone',
    },
  ];
}
