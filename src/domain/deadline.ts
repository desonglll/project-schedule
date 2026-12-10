export type DeadlineUrgency = 'overdue' | 'today' | 'soon' | 'upcoming';
export type DomainLocale = 'en' | 'zh-CN' | 'ja';

export interface DeadlineMeta {
  urgency: DeadlineUrgency;
  hasTime: boolean;
  diffMs: number;
  daysDiff: number;
  relativeLabel: string;
  shortDateLabel: string;
  timeLabel: string | null;
  compactLabel: string;
}

export interface LocalDateTimeParts {
  dateIso: string;
  hasTime: boolean;
  hours: number;
  minutes: number;
  timeLabel: string | null;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const RELATIVE_DURATION_PATTERN = /^\+?(\d+(?:\.\d+)?)\s*(m|min|mins|h|hr|hrs|d|day|days|w)$/i;
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function hasDeadlineTime(deadline: string): boolean {
  return !ISO_DATE_PATTERN.test(deadline.trim());
}

export function formatLocalIsoDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatLocalIsoDateTime(date: Date = new Date()): string {
  const datePart = formatLocalIsoDate(date);
  const timePart = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offsetHours = pad2(Math.floor(absOffset / 60));
  const offsetMins = pad2(absOffset % 60);
  return `${datePart}T${timePart}${sign}${offsetHours}:${offsetMins}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [year = 2026, month = 1, day = 1] = isoDate.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

export function combineLocalDateAndTime(dateIso: string, hours: number, minutes: number): string {
  if (!isValidIsoDate(dateIso)) {
    throw new Error('Invalid date format; expected YYYY-MM-DD');
  }
  if (!Number.isInteger(hours) || hours < 0 || hours > 23) {
    throw new Error('Hours must be an integer between 0 and 23');
  }
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    throw new Error('Minutes must be an integer between 0 and 59');
  }
  const [year = 2026, month = 1, day = 1] = dateIso.split('-').map(Number);
  const date = new Date(year, month - 1, day, hours, minutes, 0, 0);
  return formatLocalIsoDateTime(date);
}

export function addMinutesFromNow(minutes: number, now: Date = new Date()): string {
  const target = new Date(now.getTime() + minutes * MS_PER_MINUTE);
  target.setSeconds(0, 0);
  return formatLocalIsoDateTime(target);
}

/**
 * Parses and normalizes flexible deadline strings:
 * - Date-only (no specific time): "2026-12-09" -> preserved as "2026-12-09"
 * - Relative days/weeks: "+3d", "+1w" -> date-only "YYYY-MM-DD"
 * - Relative minutes/hours: "+30m", "+2h", "+1.5h" -> exact RFC 3339 local datetime
 * - Local datetime: "2026-12-09T18:00" or "2026-12-09 18:00" -> exact RFC 3339 local datetime
 * - Full ISO 8601 with timezone: "2026-12-09T18:00:00+08:00" or "2026-12-09T10:00:00Z"
 */
export function normalizeDeadlineInput(input: string, now: Date = new Date()): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Deadline cannot be empty');
  }

  const relativeMatch = RELATIVE_DURATION_PATTERN.exec(trimmed);
  if (relativeMatch) {
    const amount = Number(relativeMatch[1]);
    const unit = (relativeMatch[2] ?? '').toLowerCase();
    if (amount <= 0) {
      throw new Error('Relative deadline duration must be greater than 0');
    }
    if (unit.startsWith('d')) {
      return addDaysToIsoDate(formatLocalIsoDate(now), Math.round(amount));
    }
    if (unit === 'w') {
      return addDaysToIsoDate(formatLocalIsoDate(now), Math.round(amount * 7));
    }
    const minutes = unit.startsWith('m') ? Math.round(amount) : Math.round(amount * 60);
    if (minutes <= 0) {
      throw new Error('Relative deadline duration must be greater than 0');
    }
    return addMinutesFromNow(minutes, now);
  }

  if (ISO_DATE_PATTERN.test(trimmed)) {
    if (!isValidIsoDate(trimmed)) {
      throw new Error('Invalid deadline date');
    }
    return trimmed;
  }

  const localMatch = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (localMatch) {
    const dateIso = `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}`;
    const hours = Number(localMatch[4]);
    const minutes = Number(localMatch[5]);
    const seconds = Number(localMatch[6] ?? '0');
    if (!isValidIsoDate(dateIso) || hours > 23 || minutes > 59 || seconds > 59) {
      throw new Error('Invalid deadline date/time');
    }
    const [year = 2026, month = 1, day = 1] = dateIso.split('-').map(Number);
    return formatLocalIsoDateTime(new Date(year, month - 1, day, hours, minutes, seconds, 0));
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    return formatLocalIsoDateTime(new Date(parsedMs));
  }

  throw new Error(
    'Invalid deadline format; expected YYYY-MM-DD, ISO datetime (2026-12-08T18:00), or relative duration (+2h, +30m, +3d)',
  );
}

export function isValidDeadline(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (ISO_DATE_PATTERN.test(trimmed)) {
    return isValidIsoDate(trimmed);
  }
  const localMatch = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (localMatch) {
    const dateIso = `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}`;
    const hours = Number(localMatch[4]);
    const minutes = Number(localMatch[5]);
    const seconds = Number(localMatch[6] ?? '0');
    return isValidIsoDate(dateIso) && hours <= 23 && minutes <= 59 && seconds <= 59;
  }
  // Require ISO-like date prefix for zoned timestamps so bare numbers like "1" don't pass
  if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(trimmed)) {
    return false;
  }
  return !Number.isNaN(Date.parse(trimmed));
}

export function parseDeadlineMs(deadline: string): number {
  const trimmed = deadline.trim();
  if (ISO_DATE_PATTERN.test(trimmed)) {
    const [year = 2026, month = 1, day = 1] = trimmed.split('-').map(Number);
    return new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
  }
  const localMatch = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hours = Number(localMatch[4]);
    const minutes = Number(localMatch[5]);
    const seconds = Number(localMatch[6] ?? '0');
    return new Date(year, month - 1, day, hours, minutes, seconds, 0).getTime();
  }
  return Date.parse(trimmed);
}

export function compareDeadlines(a: string, b: string): number {
  const msA = parseDeadlineMs(a);
  const msB = parseDeadlineMs(b);
  const aInvalid = Number.isNaN(msA);
  const bInvalid = Number.isNaN(msB);
  if (aInvalid && bInvalid) return a.localeCompare(b);
  if (aInvalid) return 1;
  if (bInvalid) return -1;
  return msA - msB;
}

export function extractLocalDateTimeParts(deadline: string): LocalDateTimeParts {
  if (!hasDeadlineTime(deadline)) {
    return {
      dateIso: deadline.trim(),
      hasTime: false,
      hours: 18,
      minutes: 0,
      timeLabel: null,
    };
  }
  const date = new Date(parseDeadlineMs(deadline));
  const hours = date.getHours();
  const minutes = date.getMinutes();
  return {
    dateIso: formatLocalIsoDate(date),
    hasTime: true,
    hours,
    minutes,
    timeLabel: `${pad2(hours)}:${pad2(minutes)}`,
  };
}

function toCalendarDayEpoch(isoDate: string): number {
  const [year = 2026, month = 1, day = 1] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function formatShortCalendarDate(
  year: number,
  month: number,
  day: number,
  nowYear: number,
  daysDiff: number,
  locale: DomainLocale,
): string {
  if (daysDiff === 0) {
    if (locale === 'zh-CN') return '今天';
    if (locale === 'ja') return '今日';
    return 'Today';
  }
  if (daysDiff === 1) {
    if (locale === 'zh-CN') return '明天';
    if (locale === 'ja') return '明日';
    return 'Tomorrow';
  }
  if (daysDiff === -1) {
    if (locale === 'zh-CN') return '昨天';
    if (locale === 'ja') return '昨日';
    return 'Yesterday';
  }
  if (locale === 'zh-CN') {
    return year === nowYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;
  }
  if (locale === 'ja') {
    return year === nowYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year !== nowYear ? { year: 'numeric' } : {}),
  }).format(new Date(year, month - 1, day));
}

function formatRelativeLabel(
  kind:
    | 'overdue_min'
    | 'overdue_hour'
    | 'overdue_day'
    | 'in_min'
    | 'in_hour'
    | 'due_today'
    | 'due_tomorrow'
    | 'in_day',
  amount: number,
  locale: DomainLocale,
): string {
  if (locale === 'zh-CN') {
    switch (kind) {
      case 'overdue_min':
        return `已逾期 ${amount} 分钟`;
      case 'overdue_hour':
        return `已逾期 ${amount} 小时`;
      case 'overdue_day':
        return `已逾期 ${amount} 天`;
      case 'in_min':
        return `${amount} 分钟后`;
      case 'in_hour':
        return `${amount} 小时后`;
      case 'due_today':
        return '今天截止';
      case 'due_tomorrow':
        return '明天截止';
      case 'in_day':
        return `${amount} 天后`;
    }
  }
  if (locale === 'ja') {
    switch (kind) {
      case 'overdue_min':
        return `${amount} 分超過`;
      case 'overdue_hour':
        return `${amount} 時間超過`;
      case 'overdue_day':
        return `${amount} 日超過`;
      case 'in_min':
        return `${amount} 分後`;
      case 'in_hour':
        return `${amount} 時間後`;
      case 'due_today':
        return '今日締切';
      case 'due_tomorrow':
        return '明日締切';
      case 'in_day':
        return `${amount} 日後`;
    }
  }
  switch (kind) {
    case 'overdue_min':
      return `${amount}m overdue`;
    case 'overdue_hour':
      return `${amount}h overdue`;
    case 'overdue_day':
      return `${amount}d overdue`;
    case 'in_min':
      return `in ${amount}m`;
    case 'in_hour':
      return `in ${amount}h`;
    case 'due_today':
      return 'Due today';
    case 'due_tomorrow':
      return 'Due tomorrow';
    case 'in_day':
      return `in ${amount}d`;
  }
}

export function describeDeadline(
  deadline: string,
  now: Date = new Date(),
  locale: DomainLocale = 'en',
): DeadlineMeta {
  const withTime = hasDeadlineTime(deadline);
  const targetMs = parseDeadlineMs(deadline);
  const nowMs = now.getTime();
  const diffMs = targetMs - nowMs;

  const targetDate = new Date(targetMs);
  const targetIsoDate = withTime ? formatLocalIsoDate(targetDate) : deadline.trim();
  const todayIsoDate = formatLocalIsoDate(now);
  const daysDiff = Math.round(
    (toCalendarDayEpoch(targetIsoDate) - toCalendarDayEpoch(todayIsoDate)) / MS_PER_DAY,
  );

  const [year = 2026, month = 1, day = 1] = targetIsoDate.split('-').map(Number);
  const shortDateLabel = formatShortCalendarDate(
    year,
    month,
    day,
    now.getFullYear(),
    daysDiff,
    locale,
  );

  if (!withTime) {
    let urgency: DeadlineUrgency;
    let relativeLabel: string;
    if (daysDiff < 0) {
      urgency = 'overdue';
      relativeLabel = formatRelativeLabel('overdue_day', Math.abs(daysDiff), locale);
    } else if (daysDiff === 0) {
      urgency = 'today';
      relativeLabel = formatRelativeLabel('due_today', 0, locale);
    } else if (daysDiff === 1) {
      urgency = 'soon';
      relativeLabel = formatRelativeLabel('due_tomorrow', 1, locale);
    } else if (daysDiff <= 3) {
      urgency = 'soon';
      relativeLabel = formatRelativeLabel('in_day', daysDiff, locale);
    } else {
      urgency = 'upcoming';
      relativeLabel = formatRelativeLabel('in_day', daysDiff, locale);
    }

    return {
      urgency,
      hasTime: false,
      diffMs,
      daysDiff,
      relativeLabel,
      shortDateLabel,
      timeLabel: null,
      compactLabel: shortDateLabel,
    };
  }

  const timeLabel = `${pad2(targetDate.getHours())}:${pad2(targetDate.getMinutes())}`;
  const compactLabel = `${shortDateLabel} ${timeLabel}`;

  if (diffMs < 0) {
    const overdueMs = Math.abs(diffMs);
    let relativeLabel: string;
    if (overdueMs < MS_PER_HOUR) {
      const mins = Math.max(1, Math.floor(overdueMs / MS_PER_MINUTE));
      relativeLabel = formatRelativeLabel('overdue_min', mins, locale);
    } else if (overdueMs < MS_PER_DAY) {
      const hours = Math.floor(overdueMs / MS_PER_HOUR);
      relativeLabel = formatRelativeLabel('overdue_hour', hours, locale);
    } else {
      const days = Math.max(1, Math.floor(overdueMs / MS_PER_DAY));
      relativeLabel = formatRelativeLabel('overdue_day', days, locale);
    }
    return {
      urgency: 'overdue',
      hasTime: true,
      diffMs,
      daysDiff,
      relativeLabel,
      shortDateLabel,
      timeLabel,
      compactLabel,
    };
  }

  if (diffMs < MS_PER_HOUR) {
    const mins = Math.max(1, Math.ceil(diffMs / MS_PER_MINUTE));
    if (mins < 60) {
      return {
        urgency: 'today',
        hasTime: true,
        diffMs,
        daysDiff,
        relativeLabel: formatRelativeLabel('in_min', mins, locale),
        shortDateLabel,
        timeLabel,
        compactLabel,
      };
    }
  }

  if (diffMs < 12 * MS_PER_HOUR && (daysDiff === 0 || diffMs < 6 * MS_PER_HOUR)) {
    const hours = Math.max(1, Math.round(diffMs / MS_PER_HOUR));
    return {
      urgency: 'today',
      hasTime: true,
      diffMs,
      daysDiff,
      relativeLabel: formatRelativeLabel('in_hour', hours, locale),
      shortDateLabel,
      timeLabel,
      compactLabel,
    };
  }

  if (daysDiff === 0) {
    return {
      urgency: 'today',
      hasTime: true,
      diffMs,
      daysDiff,
      relativeLabel: formatRelativeLabel('due_today', 0, locale),
      shortDateLabel,
      timeLabel,
      compactLabel,
    };
  }

  if (daysDiff === 1) {
    return {
      urgency: 'soon',
      hasTime: true,
      diffMs,
      daysDiff,
      relativeLabel: formatRelativeLabel('due_tomorrow', 1, locale),
      shortDateLabel,
      timeLabel,
      compactLabel,
    };
  }

  if (daysDiff <= 3) {
    return {
      urgency: 'soon',
      hasTime: true,
      diffMs,
      daysDiff,
      relativeLabel: formatRelativeLabel('in_day', daysDiff, locale),
      shortDateLabel,
      timeLabel,
      compactLabel,
    };
  }

  return {
    urgency: 'upcoming',
    hasTime: true,
    diffMs,
    daysDiff,
    relativeLabel: formatRelativeLabel('in_day', daysDiff, locale),
    shortDateLabel,
    timeLabel,
    compactLabel,
  };
}
