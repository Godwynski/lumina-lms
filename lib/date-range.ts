const libraryDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** The library's (Manila) calendar date of a moment, as YYYY-MM-DD. Today when no moment is given. */
export function libraryDate(value: string | number | Date = new Date()): string {
  return libraryDay.format(new Date(value));
}

/** True when the timestamp's Manila calendar date is within [from, to] (YYYY-MM-DD, either may be empty). */
export function isWithinManilaDateRange(iso: string | null | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!iso || Number.isNaN(Date.parse(iso))) return false;
  const day = libraryDate(iso);
  return (!from || day >= from) && (!to || day <= to);
}

/** A YYYY-MM-DD date moved by a number of days. */
export function shiftDay(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** One-click date ranges up to today. */
export function quickDateRanges() {
  const today = libraryDate();
  return [
    { label: 'Today', startDate: today, endDate: today },
    { label: 'Last 7 days', startDate: shiftDay(today, -6), endDate: today },
    { label: 'This month', startDate: `${today.slice(0, 8)}01`, endDate: today },
  ];
}
