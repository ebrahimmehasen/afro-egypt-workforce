/**
 * The assistant's own database account: SELECT and nothing else (owner, 23 Dec 2026). Run by the deploy right after
 * `prisma migrate deploy` (and by hand once), with the app's DATABASE_URL (an account that may manage users) and
 * ASSISTANT_DATABASE_URL (the assistant's account: its name and password are taken from there). Safe to run again:
 * it brings the grants in line with the tables as they are now, so a table added by a migration becomes readable.
 *
 * What the account can never read: the assistant's own conversations and the migrations table, and the secret
 * columns (password hashes, device keys) — on the tables that hold them it gets the other columns one by one.
 * It never prints a password or a connection string.
 */
import { PrismaClient } from "@prisma/client";

// compared in lower case: MariaDB on Windows (lower_case_table_names=1) stores "AssistantMessage" as "assistantmessage"
const HIDDEN_TABLES = new Set(["assistantmessage", "_prisma_migrations"]);
const SECRET_COLUMNS = new Set(["passwordHash", "apiKeyHash", "commPassword"]);
const NAME = /^[A-Za-z0-9_]+$/;

function target() {
  const raw = process.env.ASSISTANT_DATABASE_URL;
  if (!raw) throw new Error("ASSISTANT_DATABASE_URL is not set.");
  const u = new URL(raw);
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  const database = u.pathname.replace(/^\//, "");
  if (!NAME.test(user) || !NAME.test(database) || password.length < 16) throw new Error("ASSISTANT_DATABASE_URL needs a plain user name, the database name and a password of 16+ characters.");
  const host = ["localhost", "127.0.0.1", "::1"].includes(u.hostname) ? "localhost" : null;
  if (!host) throw new Error("The assistant's account is local only: ASSISTANT_DATABASE_URL must point at localhost.");
  return { user, password, database, host };
}

const q = (name) => `\`${name.replace(/`/g, "``")}\``;
const lit = (s) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

async function main() {
  const t = target();
  const prisma = new PrismaClient();
  try {
    const [{ db }] = await prisma.$queryRawUnsafe("SELECT DATABASE() AS db");
    if (db !== t.database) throw new Error("ASSISTANT_DATABASE_URL names another database than the app's.");
    // An account that can create users but not grant (the app's own "afro") could still REVOKE below and then fail
    // to grant, leaving the assistant with no access at all (it happened on the 23 Dec 2026 deploy). Touch nothing
    // unless this account may grant.
    const mine = (await prisma.$queryRawUnsafe("SHOW GRANTS")).map((r) => String(Object.values(r)[0]));
    if (!mine.some((g) => /WITH GRANT OPTION/i.test(g))) {
      console.log("this database account cannot grant: the assistant account was left as it is (run this with an account that can).");
      return;
    }
    const account = `${lit(t.user)}@${lit(t.host)}`;
    await prisma.$executeRawUnsafe(`CREATE USER IF NOT EXISTS ${account} IDENTIFIED BY ${lit(t.password)}`);
    await prisma.$executeRawUnsafe(`ALTER USER ${account} IDENTIFIED BY ${lit(t.password)}`);
    // start from nothing, then give back reading only
    await prisma.$executeRawUnsafe(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM ${account}`);

    const columns = await prisma.$queryRawUnsafe(
      "SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION",
    );
    const byTable = new Map();
    for (const { t: table, c } of columns) byTable.set(table, [...(byTable.get(table) ?? []), c]);

    let tables = 0;
    for (const [table, cols] of byTable) {
      if (HIDDEN_TABLES.has(table.toLowerCase())) continue;
      const open = cols.filter((c) => !SECRET_COLUMNS.has(c));
      if (open.length === cols.length) await prisma.$executeRawUnsafe(`GRANT SELECT ON ${q(t.database)}.${q(table)} TO ${account}`);
      else await prisma.$executeRawUnsafe(`GRANT SELECT (${open.map(q).join(", ")}) ON ${q(t.database)}.${q(table)} TO ${account}`);
      tables++;
    }
    console.log(`assistant database account ready: read-only on ${tables} tables`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e).replace(/mysql:\/\/\S+/g, "***"));
  process.exit(1);
});
