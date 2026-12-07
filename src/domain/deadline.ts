export type DeadlineUrgency = 'overdue' | 'today' | 'soon' | 'upcoming';

export interface DeadlineMeta {
  urgency: DeadlineUrgency;
  daysDiff: number;
  relativeLabel: string;
  shortDateLabel: string;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function formatLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = Date.UTC(year ?? 2026, (month ?? 1) - 1, (day ?? 1) + days);
  const next = new Date(utc);
  const nextYear = next.getUTCFullYear();
  const nextMonth = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(next.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

function toUtcDayEpoch(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1);
}

export function describeDeadline(
  deadline: string,
  todayIso: string = formatLocalIsoDate(),
): DeadlineMeta {
  const daysDiff = Math.round((toUtcDayEpoch(deadline) - toUtcDayEpoch(todayIso)) / MS_PER_DAY);
  const [year, month, day] = deadline.split('-').map(Number);
  const [todayYear] = todayIso.split('-').map(Number);

  const shortDateLabel = year === todayYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;

  if (daysDiff < 0) {
    return {
      urgency: 'overdue',
      daysDiff,
      relativeLabel: `已逾期 ${Math.abs(daysDiff)} 天`,
      shortDateLabel,
    };
  }
  if (daysDiff === 0) {
    return {
      urgency: 'today',
      daysDiff,
      relativeLabel: '今天截止',
      shortDateLabel,
    };
  }
  if (daysDiff === 1) {
    return {
      urgency: 'soon',
      daysDiff,
      relativeLabel: '明天截止',
      shortDateLabel,
    };
  }
  if (daysDiff <= 3) {
    return {
      urgency: 'soon',
      daysDiff,
      relativeLabel: `${daysDiff} 天后截止`,
      shortDateLabel,
    };
  }
  return {
    urgency: 'upcoming',
    daysDiff,
    relativeLabel: `${daysDiff} 天后`,
    shortDateLabel,
  };
}
