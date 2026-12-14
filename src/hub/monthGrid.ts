/**
 * Pure calendar math for the Appointments month view. Works on Central
 * "YYYY-MM-DD" day keys (see centralDateKey in ./time), so no time zone
 * conversion happens here.
 */

export interface MonthRef {
  year: number;
  /** 1–12 */
  month: number;
}

export interface GridDay {
  key: string;
  day: number;
  inMonth: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export const dayKey = (year: number, month: number, day: number) => {
  const d = new Date(Date.UTC(year, month - 1, day));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export function monthOfKey(key: string): MonthRef {
  const [year, month] = key.split('-').map(Number);
  return { year, month };
}

export function shiftMonth({ year, month }: MonthRef, delta: number): MonthRef {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Sunday-first weeks covering the whole month, padded with neighbouring days (5 or 6 rows). */
export function monthGrid({ year, month }: MonthRef): GridDay[] {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const out: GridDay[] = [];
  for (let i = 0; i < cells; i++) {
    const d = new Date(Date.UTC(year, month - 1, 1 - firstWeekday + i));
    out.push({
      key: dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()),
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() + 1 === month,
    });
  }
  return out;
}

export function monthLabel({ year, month }: MonthRef) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** "2:00 PM" → "2p", "11:30 AM" → "11:30a" for the small day chips. */
export function compactTime(formatted: string) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([AP])M$/i.exec(formatted.trim());
  if (!m) return formatted;
  return `${m[1]}${m[2] && m[2] !== '00' ? `:${m[2]}` : ''}${m[3].toLowerCase()}`;
}
