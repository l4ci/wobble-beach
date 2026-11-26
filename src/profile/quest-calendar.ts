/** Gregorian civil arithmetic, independent of host zone and Date globals. */
export function civilDay(year: number, month: number, day: number): number {
  year -= month <= 2 ? 1 : 0;
  const era = Math.floor(year / 400);
  const y = year - era * 400;
  const m = month + (month > 2 ? -3 : 9);
  return era * 146097 + y * 365 + Math.floor(y / 4) - Math.floor(y / 100)
    + Math.floor((153 * m + 2) / 5) + day - 1 - 719468;
}

export function dayKey(day: number): string {
  const z = day + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  let y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  y += m <= 2 ? 1 : 0;
  return `${y.toString().padStart(4, '0')}-${m.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
}

function zonedDay(now: number, formatter: Intl.DateTimeFormat): number {
  const parts = formatter.formatToParts(now);
  const value = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return civilDay(value('year'), value('month'), value('day'));
}

function boundary(now: number, formatter: Intl.DateTimeFormat, target: number): number {
  let lo = now;
  let hi = now + 9 * 86400000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (zonedDay(mid, formatter) >= target) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hi;
}

export function calendarAt(now: number, zone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  const day = zonedDay(now, formatter);
  const weekday = ((day + 3) % 7 + 7) % 7;
  const monday = day - weekday;
  return {
    day: dayKey(day),
    week: dayKey(monday),
    remainingDates: 7 - weekday,
    nextDaily: boundary(now, formatter, day + 1),
    nextWeekly: boundary(now, formatter, monday + 7),
  };
}

/** Rounded up to minutes, omitting only leading zero units. Labels come from the caller's language; no clock is read here. */
export function questCountdown(remainingMs: number, period: 'daily' | 'weekly', units: Readonly<{ day: string; hour: string; minute: string }>): { text: string; urgent: boolean } {
  const ms = Math.max(0, remainingMs);
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  const text = [days > 0 ? `${days}${units.day}` : '', days > 0 || hours > 0 ? `${hours}${units.hour}` : '', `${minutes % 60}${units.minute}`].filter(Boolean).join(' ');
  return { text, urgent: ms <= (period === 'daily' ? 3 : 24) * 3600000 };
}
