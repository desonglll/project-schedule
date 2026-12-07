import {
  addDaysToIsoDate,
  addMinutesFromNow,
  combineLocalDateAndTime,
  type DomainLocale,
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

const WEEKDAYS_BY_LOCALE: Record<DomainLocale, readonly string[]> = {
  en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
  'zh-CN': ['一', '二', '三', '四', '五', '六', '日'],
  ja: ['月', '火', '水', '木', '金', '土', '日'],
};

export const CALENDAR_WEEKDAYS = WEEKDAYS_BY_LOCALE.en;

export function getCalendarWeekdays(locale: DomainLocale = 'en'): readonly string[] {
  return WEEKDAYS_BY_LOCALE[locale] ?? WEEKDAYS_BY_LOCALE.en;
}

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

export function getDayPeriodLabel(hours: number, locale: DomainLocale = 'en'): string {
  if (locale === 'zh-CN') {
    if (hours < 6) return '凌晨';
    if (hours < 12) return '上午';
    if (hours === 12) return '中午';
    if (hours < 18) return '下午';
    return '今晚';
  }
  if (locale === 'ja') {
    if (hours < 6) return '深夜';
    if (hours < 12) return '午前';
    if (hours < 18) return '午後';
    return '今夜';
  }
  if (hours < 6) return 'Late';
  if (hours < 12) return 'Morning';
  if (hours < 18) return 'Afternoon';
  return 'Evening';
}

function formatMinutesAheadLabel(diffMinutes: number, locale: DomainLocale): string {
  if (diffMinutes < 60) {
    if (locale === 'zh-CN') return `${diffMinutes} 分钟后`;
    if (locale === 'ja') return `${diffMinutes} 分後`;
    return `in ${diffMinutes}m`;
  }
  const halfHours = Math.round((diffMinutes / 60) * 2) / 2;
  if (locale === 'zh-CN') return `${halfHours} 小时后`;
  if (locale === 'ja') return `${halfHours} 時間後`;
  return `in ${halfHours}h`;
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
export function buildUpcomingClockPresets(
  now: Date = new Date(),
  locale: DomainLocale = 'en',
): QuickDateTimePreset[] {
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
    const label =
      locale === 'en' ? `Today ${timeText}` : `${getDayPeriodLabel(hours, locale)} ${timeText}`;
    presets.push({
      id: `clock-${hours}-${minutes}`,
      label,
      iso,
      sublabel: formatMinutesAheadLabel(total - nowMinutes, locale),
      group: 'upcoming',
    });
  }

  if (presets.length < 4 && nowMinutes < 23 * 60 + 45) {
    const endOfDayIso = combineLocalDateAndTime(todayIso, 23, 59);
    presets.push({
      id: 'clock-today-end',
      label: locale === 'zh-CN' ? '今晚 23:59' : locale === 'ja' ? '今夜 23:59' : 'Tonight 23:59',
      iso: endOfDayIso,
      sublabel: formatMinutesAheadLabel(23 * 60 + 59 - nowMinutes, locale),
      group: 'upcoming',
    });
  }

  const tomorrowSub = locale === 'zh-CN' ? '明天上午' : locale === 'ja' ? '明朝' : 'Tomorrow';
  const tomorrowPrefix = locale === 'zh-CN' ? '明早' : locale === 'ja' ? '明朝' : 'Tmrw';

  const fallbackTomorrowSlots = [
    { hours: 9, minutes: 30, time: '09:30' },
    { hours: 10, minutes: 0, time: '10:00' },
    { hours: 10, minutes: 30, time: '10:30' },
    { hours: 11, minutes: 0, time: '11:00' },
  ];

  for (const slot of fallbackTomorrowSlots) {
    if (presets.length >= 4) {
      break;
    }
    presets.push({
      id: `clock-tomorrow-${slot.hours}-${slot.minutes}`,
      label: `${tomorrowPrefix} ${slot.time}`,
      iso: combineLocalDateAndTime(tomorrowIso, slot.hours, slot.minutes),
      sublabel: tomorrowSub,
      group: 'upcoming',
    });
  }

  return presets.slice(0, 4);
}

export function buildQuickDateTimePresets(
  now: Date = new Date(),
  locale: DomainLocale = 'en',
): QuickDateTimePreset[] {
  const todayIso = formatLocalIsoDate(now);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const inThreeDaysIso = addDaysToIsoDate(todayIso, 3);
  const nextMondayIso = getNextMondayIso(todayIso);

  const upcomingPresets = buildUpcomingClockPresets(now, locale);

  const in1h = addMinutesFromNow(60, now);
  const in2h = addMinutesFromNow(120, now);
  const in4h = addMinutesFromNow(240, now);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const tonightHour = currentMinutes < 17 * 60 + 30 ? 18 : currentMinutes < 20 * 60 + 30 ? 21 : 23;
  const tonightMin = tonightHour === 23 ? 59 : 0;
  const tonightIso = combineLocalDateAndTime(todayIso, tonightHour, tonightMin);

  const formatTime = (iso: string) => extractLocalDateTimeParts(iso).timeLabel ?? '';
  const formatMonthDay = (iso: string) => {
    const parts = extractLocalDateTimeParts(iso);
    const { month, day } = parseIsoDateParts(parts.dateIso);
    return `${month}/${day}`;
  };

  const labels =
    locale === 'zh-CN'
      ? {
          h1: '+1 小时',
          h2: '+2 小时',
          h4: '+4 小时',
          tonight: tonightHour === 18 ? '下班前' : '今晚',
          today: '今天',
          tomorrow: '明天',
          allDay: '全天',
          in3d: '3 天后',
          nextMon: '下周一',
        }
      : locale === 'ja'
        ? {
            h1: '+1 時間',
            h2: '+2 時間',
            h4: '+4 時間',
            tonight: tonightHour === 18 ? '退勤前' : '今夜',
            today: '今日',
            tomorrow: '明日',
            allDay: '終日',
            in3d: '3 日後',
            nextMon: '来週月曜',
          }
        : {
            h1: '+1h',
            h2: '+2h',
            h4: '+4h',
            tonight: tonightHour === 18 ? 'EOD' : 'Tonight',
            today: 'Today',
            tomorrow: 'Tomorrow',
            allDay: 'All day',
            in3d: 'In 3d',
            nextMon: 'Next Mon',
          };

  return [
    ...upcomingPresets,
    { id: 'in-1h', label: labels.h1, iso: in1h, sublabel: formatTime(in1h), group: 'relative' },
    { id: 'in-2h', label: labels.h2, iso: in2h, sublabel: formatTime(in2h), group: 'relative' },
    { id: 'in-4h', label: labels.h4, iso: in4h, sublabel: formatTime(in4h), group: 'relative' },
    {
      id: 'tonight',
      label: labels.tonight,
      iso: tonightIso,
      sublabel: formatTime(tonightIso),
      group: 'relative',
    },
    {
      id: 'today-date-only',
      label: labels.today,
      iso: todayIso,
      sublabel: labels.allDay,
      group: 'milestone',
    },
    {
      id: 'tomorrow-date-only',
      label: labels.tomorrow,
      iso: tomorrowIso,
      sublabel: labels.allDay,
      group: 'milestone',
    },
    {
      id: 'in-3d',
      label: labels.in3d,
      iso: inThreeDaysIso,
      sublabel: formatMonthDay(inThreeDaysIso),
      group: 'milestone',
    },
    {
      id: 'next-monday',
      label: labels.nextMon,
      iso: nextMondayIso,
      sublabel: formatMonthDay(nextMondayIso),
      group: 'milestone',
    },
  ];
}
