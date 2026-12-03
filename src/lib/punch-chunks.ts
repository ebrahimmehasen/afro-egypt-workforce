/** The first screen shows only the latest days; every "show older" step adds this many more. */
export const PUNCH_FIRST_DAYS = 3;
export const PUNCH_CHUNK_DAYS = 30;

/** The first slice of a newest-first list (what the profile page renders right away). */
export function firstPunchDays<T>(all: readonly T[]): T[] {
  return all.slice(0, PUNCH_FIRST_DAYS);
}

/**
 * One older chunk of a newest-first list. `offset` counts the days already on screen; anything that is not a
 * non-negative whole number counts as 0. `hasMore` says whether another chunk exists after this one.
 */
export function punchChunk<T>(all: readonly T[], offset: number): { slice: T[]; hasMore: boolean } {
  const n = Math.floor(Number(offset));
  const start = Number.isFinite(n) && n > 0 ? n : 0;
  const slice = all.slice(start, start + PUNCH_CHUNK_DAYS);
  return { slice, hasMore: all.length > start + slice.length };
}
