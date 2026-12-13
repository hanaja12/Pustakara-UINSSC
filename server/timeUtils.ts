import type { DayOperationalConfig, OperationalStatus } from '../src/types.ts';

export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

const WEEKDAY_NAMES_ID: Record<number, string> = {
  0: 'Minggu',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
};

const WEEKDAY_MAP_EN: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export const DEFAULT_OPERATIONAL_HOURS: DayOperationalConfig[] = [
  { dayIndex: 1, dayName: 'Senin', isOpen: true, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 2, dayName: 'Selasa', isOpen: true, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 3, dayName: 'Rabu', isOpen: true, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 4, dayName: 'Kamis', isOpen: true, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 5, dayName: 'Jumat', isOpen: true, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 6, dayName: 'Sabtu', isOpen: false, openTime: '08:00', closeTime: '16:00' },
  { dayIndex: 0, dayName: 'Minggu', isOpen: false, openTime: '08:00', closeTime: '16:00' },
];

export interface JakartaParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIndex: number;
  weekdayNameId: string;
  isoDate: string; // YYYY-MM-DD
  timeStr: string; // HH.MM WIB
}

export function getJakartaParts(date: Date = new Date()): JakartaParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';

  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));
  const second = Number(get('second'));
  const weekdayShort = get('weekday');
  const weekdayIndex = WEEKDAY_MAP_EN[weekdayShort] ?? 1;

  const pad = (n: number) => String(n).padStart(2, '0');
  const isoDate = `${year}-${pad(month)}-${pad(day)}`;
  const timeStr = `${pad(hour)}.${pad(minute)} WIB`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekdayIndex,
    weekdayNameId: WEEKDAY_NAMES_ID[weekdayIndex] || 'Senin',
    isoDate,
    timeStr,
  };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((x) => Number(x));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export function evaluateOperationalStatus(
  hours: DayOperationalConfig[],
  date: Date = new Date()
): OperationalStatus {
  const parts = getJakartaParts(date);
  const todayCfg = hours.find((h) => h.dayIndex === parts.weekdayIndex) || {
    dayIndex: parts.weekdayIndex,
    dayName: parts.weekdayNameId,
    isOpen: false,
    openTime: '08:00',
    closeTime: '16:00',
  };

  const formattedDate = formatJakartaDateId(date.toISOString());

  if (!todayCfg.isOpen) {
    return {
      isOpenNow: false,
      jakartaTimeStr: parts.timeStr,
      jakartaDateStr: formattedDate,
      currentDayName: parts.weekdayNameId,
      todayHoursLabel: 'Tutup',
      reason: `Perpustakaan tutup pada hari ${parts.weekdayNameId}. Pengajuan peminjaman hanya dilayani pada hari operasional pukul 08.00–16.00 WIB.`,
    };
  }

  const nowMinutes = parts.hour * 60 + parts.minute;
  const openMinutes = parseMinutes(todayCfg.openTime);
  const closeMinutes = parseMinutes(todayCfg.closeTime);
  const hoursLabel = `${todayCfg.openTime.replace(':', '.')}–${todayCfg.closeTime.replace(':', '.')} WIB`;

  if (nowMinutes < openMinutes) {
    return {
      isOpenNow: false,
      jakartaTimeStr: parts.timeStr,
      jakartaDateStr: formattedDate,
      currentDayName: parts.weekdayNameId,
      todayHoursLabel: hoursLabel,
      reason: `Layanan pengajuan peminjaman belum dibuka. Jam operasional hari ${parts.weekdayNameId} dimulai pukul ${todayCfg.openTime.replace(':', '.')} WIB.`,
    };
  }

  if (nowMinutes >= closeMinutes) {
    return {
      isOpenNow: false,
      jakartaTimeStr: parts.timeStr,
      jakartaDateStr: formattedDate,
      currentDayName: parts.weekdayNameId,
      todayHoursLabel: hoursLabel,
      reason: `Layanan pengajuan peminjaman telah ditutup untuk hari ini (batas pukul ${todayCfg.closeTime.replace(':', '.')} WIB). Silakan ajukan pada hari operasional berikutnya.`,
    };
  }

  return {
    isOpenNow: true,
    jakartaTimeStr: parts.timeStr,
    jakartaDateStr: formattedDate,
    currentDayName: parts.weekdayNameId,
    todayHoursLabel: hoursLabel,
    reason: `Layanan pengajuan peminjaman sedang buka (${hoursLabel}).`,
  };
}

export function calculateDueDate(
  borrowedAt: Date,
  durationDays = 7,
  cutoffTime = '16:00'
): string {
  const parts = getJakartaParts(borrowedAt);
  const targetUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + durationDays));
  const dayOfWeek = targetUtc.getUTCDay();

  // If due date falls on Saturday (6) or Sunday (0), shift to next Monday 16:00 WIB
  if (dayOfWeek === 6) {
    targetUtc.setUTCDate(targetUtc.getUTCDate() + 2);
  } else if (dayOfWeek === 0) {
    targetUtc.setUTCDate(targetUtc.getUTCDate() + 1);
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const y = targetUtc.getUTCFullYear();
  const m = pad(targetUtc.getUTCMonth() + 1);
  const d = pad(targetUtc.getUTCDate());
  const [cutH, cutM] = cutoffTime.split(':');
  const hh = pad(Number(cutH) || 16);
  const mm = pad(Number(cutM) || 0);

  // Jakarta is fixed UTC+07:00
  const jakartaIso = `${y}-${m}-${d}T${hh}:${mm}:00+07:00`;
  return new Date(jakartaIso).toISOString();
}

export function calculateFine(
  dueAtIso: string | null,
  endAtDate: Date,
  bookCount: number,
  finePerBookPerDay = 1000
): { daysLate: number; fineAmount: number } {
  if (!dueAtIso || bookCount <= 0) {
    return { daysLate: 0, fineAmount: 0 };
  }
  const dueMs = Date.parse(dueAtIso);
  const endMs = endAtDate.getTime();
  if (Number.isNaN(dueMs) || endMs <= dueMs) {
    return { daysLate: 0, fineAmount: 0 };
  }
  const daysLate = Math.max(1, Math.ceil((endMs - dueMs) / (24 * 60 * 60 * 1000)));
  return {
    daysLate,
    fineAmount: daysLate * bookCount * finePerBookPerDay,
  };
}

export function calendarDaysUntilDue(todayIsoDate: string, dueAtIso: string): number {
  const dueParts = getJakartaParts(new Date(dueAtIso));
  const [ty, tm, td] = todayIsoDate.split('-').map(Number);
  const [dy, dm, dd] = dueParts.isoDate.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  return Math.round((dueUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

export function formatJakartaDateId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: JAKARTA_TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatJakartaDateTimeId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  const d = new Intl.DateTimeFormat('id-ID', {
    timeZone: JAKARTA_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const parts = getJakartaParts(date);
  return `${d}, ${parts.timeStr}`;
}
