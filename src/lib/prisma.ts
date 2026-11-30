import { PrismaClient } from "@prisma/client";
import { notifyDataChanged } from "@/lib/events";
import { retryTransient } from "@/lib/db-retry";

// Reads only: a repeated write might land twice.
const READ_OPERATIONS = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);

const MUTATING_OPERATIONS = new Set([
  "create", "createMany", "createManyAndReturn",
  "update", "updateMany", "updateManyAndReturn",
  "upsert", "delete", "deleteMany",
]);

/**
 * Wraps every model operation (including ones run inside `$transaction`) so
 * any write anywhere in the app — a server action, the /api/punch device
 * endpoint, a background recalculation — broadcasts a single "something
 * changed" signal (see src/lib/events.ts + src/app/api/events/route.ts),
 * which live-refreshes every open page via src/components/shared/live-refresh.tsx.
 * A write inside a transaction that later rolls back still fires this signal
 * (fired per-statement, not after commit) — acceptable for a "nice to have"
 * refresh hint, not something correctness depends on.
 */
function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          // a read that failed only because the connection hiccuped (restart, dropped connection, full pool) gets two more tries
          const result = READ_OPERATIONS.has(operation) ? await retryTransient(() => query(args)) : await query(args);
          if (MUTATING_OPERATIONS.has(operation)) notifyDataChanged();
          return result;
        },
      },
    },
  });
}

type ExtendedPrismaClient = ReturnType<typeof createClient>;

/**
 * `Prisma.TransactionClient` (the type Prisma generates for a `$transaction`
 * callback) doesn't structurally match an *extended* client's transaction
 * callback — derive the real type from `prisma` itself instead. Use this
 * everywhere a function takes a transaction handle (e.g. audit.ts).
 */
export type TransactionClient = Parameters<Parameters<ExtendedPrismaClient["$transaction"]>[0]>[0];

// One PrismaClient (one connection pool) per process: across dev hot reloads, and in production too, where this module
// is compiled into several server bundles (the other shared state here lives on globalThis for the same reason).
const globalForPrisma = globalThis as unknown as { prisma?: ExtendedPrismaClient };

export const prisma = (globalForPrisma.prisma ??= createClient());
