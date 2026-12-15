// The assistant's own look into the database: one SELECT at a time. Two separate protections, and the first is the real one:
// the statement runs inside a READ ONLY transaction (see server-tools.ts), so the database itself refuses any change; and the
// text is checked here first, for a clear answer to the model and to keep secrets (password hashes, device keys) out of reach.

/** Columns that are secrets, not information. Never named in a query, never returned. */
export const SECRET_COLUMNS = ["passwordHash", "apiKeyHash", "commPassword"] as const;
/** The tables holding them: their columns must be listed by name, so a "*" can never carry a secret out. */
const TABLES_WITH_SECRETS = ["User", "Device", "BiometricDeviceSettings"];
/** Other people's conversations with the assistant stay their own. */
export const HIDDEN_TABLES = ["AssistantMessage", "_prisma_migrations"] as const;

const MAX_SQL = 8000;
const word = (names: readonly string[]) => new RegExp(`(?<![A-Za-z0-9_])(${names.join("|")})(?![A-Za-z0-9_])`, "i");
const SECRET = word(SECRET_COLUMNS);
const HIDDEN = word(HIDDEN_TABLES);
const WITH_SECRETS = word(TABLES_WITH_SECRETS);
const SYSTEM_SCHEMAS = /(?<![A-Za-z0-9_])(information_schema|performance_schema|mysql|sys)`?\s*\./i;
const FORBIDDEN = /\b(into|procedure|handler|load_file|sleep|benchmark|get_lock|release_lock|release_all_locks|is_used_lock|is_free_lock|master_pos_wait|master_gtid_wait|nextval|setval|lastval)\b|\bnext\s+value\b|\bfor\s+update\b|\block\s+in\s+share\b/i;

/** The statement without the content of its quoted texts, so a word inside a text is not taken for a command. */
const withoutTexts = (sql: string) => sql.replace(/'(?:[^'\\]|\\[\s\S]|'')*'|"(?:[^"\\]|\\[\s\S]|"")*"/g, "''");

/** The statement ready to run, or why it is refused. */
export function checkSelect(input: unknown): { ok: true; sql: string } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  if (typeof input !== "string" || !input.trim()) return no("Give one SELECT statement in `sql`.");
  if (input.length > MAX_SQL) return no("The statement is too long.");
  const sql = input.trim().replace(/;\s*$/, "");
  const bare = withoutTexts(sql);
  if (!/^(select|with)\b/i.test(bare)) return no("Only reading is possible: the statement must start with SELECT or WITH.");
  if (bare.includes(";")) return no("One statement at a time.");
  if (/\/\*|--|#/.test(bare)) return no("Comments are not allowed in the statement.");
  if (bare.includes("@")) return no("Variables are not allowed.");
  if (FORBIDDEN.test(bare)) return no("Only a plain read is possible (no INTO, locks, sleeping or file functions).");
  if (SYSTEM_SCHEMAS.test(bare)) return no("Only the system's own tables can be read. Use database_schema for their columns.");
  if (SECRET.test(sql)) return no("That column is a secret (a password or device key) and is never readable.");
  if (HIDDEN.test(bare)) return no("That table is not readable.");
  if (WITH_SECRETS.test(bare) && bare.replace(/count\(\s*\*\s*\)/gi, "").includes("*")) return no("This table holds secrets: name the columns you need instead of using *.");
  return { ok: true, sql };
}

/** A database value as plain JSON: whole days as yyyy-MM-dd, big and decimal numbers as numbers. */
export function plainValue(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Date) return v.toISOString().replace(/T00:00:00\.000Z$/, "");
  if (v instanceof Uint8Array) return "[binary]";
  const s = String(v);
  // Prisma's Decimal prints as its number; JSON columns arrive as objects
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s.startsWith("[object") || Array.isArray(v) ? JSON.stringify(v) : s;
}

export function toTable(rows: Record<string, unknown>[]): { columns: string[]; rows: (string | number | boolean | null)[][] } {
  const columns = rows.length ? Object.keys(rows[0]) : [];
  return { columns, rows: rows.map((r) => columns.map((c) => plainValue(r[c]))) };
}
