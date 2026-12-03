// Calendar days are "yyyy-MM-dd" strings in the factory's local time (the server runs on Egypt time).
// Never turn a local-midnight Date into a day with toISOString(): that reads it in UTC, and in
// Egypt (UTC+2/+3) local midnight is still the previous day in UTC — every such day comes out one
// day early.

/** The calendar day a moment falls on, in local time. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The current date as yyyy-MM-dd (local time). */
export function today(): string {
  return localDay(new Date());
}

/** A calendar day `delta` days from `day` — pure date arithmetic, no time zone involved. */
export function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Current year + 1-based month, for "this month" (payroll / monthly KPIs). */
export function currentYearMonth(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/** Earliest / latest calendar year a typed day may have. A date box emits "0002-…" and "0020-…" while a year is typed. */
export const MIN_DAY_YEAR = 2000;
export const MAX_DAY_YEAR = 2100;

/** The day as given when it is a real "yyyy-MM-dd" date inside the supported years, otherwise null. */
export function validDay(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  if (year < MIN_DAY_YEAR || year > MAX_DAY_YEAR) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : value;
}
