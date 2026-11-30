/**
 * A read that failed only because the database connection hiccuped (the server restarted, a connection was dropped,
 * the pool was briefly full) is worth one more try; anything else (a bad query, a missing variable, a constraint) is not.
 * Only ever used for READ operations: a write that may or may not have landed is never repeated.
 */
const TRANSIENT_CODES = new Set([
  "P1001", // can't reach the database server
  "P1002", // the database server timed out
  "P1008", // operation timed out
  "P1017", // the server closed the connection
  "P2024", // timed out fetching a connection from the pool
]);

const TRANSIENT_MESSAGE = /can't reach database server|connection (was )?(refused|reset|closed)|server has closed the connection|ECONNRESET|ECONNREFUSED|ETIMEDOUT|timed out fetching a new connection/i;

export function isTransientDbError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as { code?: unknown; errorCode?: unknown; message?: unknown };
  for (const c of [err.code, err.errorCode]) if (typeof c === "string" && TRANSIENT_CODES.has(c)) return true;
  // "Environment variable not found: DATABASE_URL" is also an initialization error, and no retry will fix it
  return TRANSIENT_MESSAGE.test(String(err.message ?? ""));
}

/**
 * For the interactive transactions that loop over many rows (the attendance postings, the payroll calculation).
 * Prisma's defaults (2s to get a connection, 5s to finish) are too tight for them on this server: they failed with
 * "Unable to start a transaction in the given time" (P2028). Same reasoning as the options in audit.ts.
 */
export const LONG_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

const sleep =(ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retryTransient<T>(run: () => Promise<T>, delaysMs: number[] = [150, 500]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (attempt >= delaysMs.length || !isTransientDbError(e)) throw e;
      await sleep(delaysMs[attempt]);
    }
  }
}
