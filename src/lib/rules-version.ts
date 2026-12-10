// Which version of the pay rules a pay month is calculated under. A month's `rulesVersion` is null for every period
// that existed before the Thursday-overtime rule (legacy: calculated exactly as it always was) and 2 for periods opened
// after it, so changing a rule never reaches back into a month someone already worked through.

import { payPeriodOf } from "@/lib/pay-rules";

export const LEGACY_RULES_VERSION = 1;
/** Stamped on every pay period opened from now on. */
export const CURRENT_RULES_VERSION = 2;

export interface PeriodVersion {
  year: number;
  month: number;
  rulesVersion: number | null;
}

/** The rules version of a period row: null (a period from before versions existed) is legacy. */
export function versionOf(period: Pick<PeriodVersion, "rulesVersion">): number {
  return period.rulesVersion ?? LEGACY_RULES_VERSION;
}

/**
 * The version a calendar day is calculated under: that of the pay month it falls in. A day whose pay month has not
 * been opened yet will be opened under the current rules, so it uses them.
 */
export function rulesVersionForDay(day: string, periods: readonly PeriodVersion[], startDay: number): number {
  const { year, month } = payPeriodOf(day, startDay);
  const period = periods.find((p) => p.year === year && p.month === month);
  return period ? versionOf(period) : CURRENT_RULES_VERSION;
}
