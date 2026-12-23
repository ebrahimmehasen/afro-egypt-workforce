import { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// The assistant's own connection to the database (owner, 23 Dec 2026). Every statement the model writes runs here, as
// the database account in ASSISTANT_DATABASE_URL, which holds SELECT and nothing else (scripts/assistant-db-user.mjs):
// whatever the text says, the database refuses to add, change or delete anything, and the secret columns are not even
// readable. The READ ONLY transaction in server-tools.ts stays as a second, independent lock.

const globalForReadDb = globalThis as unknown as { assistantReadDb?: PrismaClient };

/** Is the assistant on its own read-only account (true), or still on the app's account with the READ ONLY lock alone? */
export const hasOwnReadAccount = () => Boolean(process.env.ASSISTANT_DATABASE_URL);

export function assistantReadDb(): PrismaClient {
  const url = process.env.ASSISTANT_DATABASE_URL;
  // the app's client carries a write hook (live refresh) on top; only plain reads go through it here
  if (!url) return prisma as unknown as PrismaClient;
  globalForReadDb.assistantReadDb ??= new PrismaClient({ datasources: { db: { url } } });
  return globalForReadDb.assistantReadDb;
}
