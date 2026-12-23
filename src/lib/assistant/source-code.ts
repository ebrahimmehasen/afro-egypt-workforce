import { existsSync, realpathSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

// The assistant reads the system's own source code (owner, 23 Dec 2026), so it can explain what a page shows, where
// a figure comes from and why a button is missing, from the code that is live rather than from a guess. Reading only:
// nothing here writes, and every path is held inside the source folder. Secrets never come out: files that hold keys
// or passwords are refused by name, and a line that looks like one is blanked before it is returned.
//
// The folder is a copy of the live commit that the deploy refreshes (deploy.yml, "Sync the source the assistant
// reads"), with a BUILD file naming that commit. On a developer's machine it is the checkout itself.

/** The parts of the project the assistant may read. Everything else (node_modules, storage, tools, the build) is out. */
export const SOURCE_PARTS = ["src", "prisma", "docs", "assistant-bridge"] as const;

const TEXT_FILE = /\.(tsx?|mjs|cjs|jsx?|json|prisma|sql|md|css|ps1|ya?ml)$/i;
/** Files that hold secrets or copies of data, never read whatever their folder. */
const SECRET_FILE = /(^|[\\/])(\.env[^\\/]*|assistant\.env|[^\\/]*\.(pem|key|pfx|p12|crt|cer|bak|dump|sqlite|db)|id_rsa[^\\/]*|[^\\/]*backup[^\\/]*|[^\\/]*secrets?\.(json|ya?ml|txt))$/i;
const SECRET_DIR = /(^|[\\/])(backups?[^\\/]*|secrets|storage|uploads|node_modules|\.next|\.git)([\\/]|$)/i;
/** A line that sets a secret, or a connection string with a password in it. */
const SECRET_LINE = /(mysql|mariadb|postgres(ql)?|mongodb(\+srv)?):\/\/[^\s"'`]*:[^\s"'`@]+@|\b(password|passwd|secret|api[_-]?key|token|private[_-]?key)\b\s*[:=]\s*["'`][^"'`\s]{12,}["'`]|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[A-Z0-9_]*(SECRET|PASSWORD|API_KEY|TOKEN)[A-Z0-9_]*\s*=\s*\S{8,}/i;

const MAX_FILE_BYTES = 400_000;
const MAX_LINES = 400;
const MAX_HITS = 60;
const MAX_FILES_WALKED = 6_000;

/** Where the source is: ASSISTANT_SOURCE_DIR, the deploy's copy next to the live build, or the checkout itself. */
export function sourceRoot(cwd = process.cwd(), env: Record<string, string | undefined> = process.env): string {
  if (env.ASSISTANT_SOURCE_DIR) return path.resolve(env.ASSISTANT_SOURCE_DIR);
  const deployed = path.resolve(cwd, "..", "..", "source-live");
  if (existsSync(path.join(deployed, "src"))) return deployed;
  return path.resolve(cwd);
}

/** A path the assistant gave, as a file inside the source folder, or why it is refused. */
export function resolveSourcePath(root: string, input: unknown): { ok: true; abs: string; rel: string } | { ok: false; error: string } {
  if (typeof input !== "string" || !input.trim()) return { ok: false, error: "Give a path inside the project, such as src/app/(app)/employees/page.tsx." };
  const cleaned = input.trim().replace(/\\/g, "/").replace(/^\.?\//, "");
  if (path.isAbsolute(input.trim()) || /^[a-z]:/i.test(cleaned) || cleaned.split("/").includes("..")) return { ok: false, error: "Only paths inside the project folder can be read." };
  const abs = path.resolve(root, cleaned);
  const rel = path.relative(root, abs).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return { ok: false, error: "Only paths inside the project folder can be read." };
  const top = rel.split("/")[0];
  if (!(SOURCE_PARTS as readonly string[]).includes(top)) return { ok: false, error: `Only these parts of the project can be read: ${SOURCE_PARTS.join(", ")}.` };
  if (SECRET_FILE.test(rel) || SECRET_DIR.test(rel)) return { ok: false, error: "That file holds secrets or data copies (keys, passwords, .env, backups) and is never readable." };
  // a link inside the folder must not lead out of it
  if (existsSync(abs)) {
    const real = realpathSync(abs);
    const realRoot = realpathSync(root);
    const back = path.relative(realRoot, real);
    if (back.startsWith("..") || path.isAbsolute(back)) return { ok: false, error: "Only paths inside the project folder can be read." };
  }
  return { ok: true, abs, rel };
}

/** A line as it may be shown: blanked when it looks like a secret. */
export const safeLine = (line: string) => (SECRET_LINE.test(line) ? "[hidden: this line holds a secret]" : line.length > 400 ? `${line.slice(0, 400)}…` : line);

async function walk(root: string, rel: string, out: string[]): Promise<void> {
  if (out.length >= MAX_FILES_WALKED) return;
  let entries;
  try {
    entries = await readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      if (!SECRET_DIR.test(`${child}/`)) await walk(root, child, out);
    } else if (TEXT_FILE.test(e.name) && !SECRET_FILE.test(child)) out.push(child);
    if (out.length >= MAX_FILES_WALKED) return;
  }
}

/** Every readable file under one part of the project (or all of them). */
export async function sourceFiles(root: string, under?: string): Promise<string[]> {
  const out: string[] = [];
  if (under) {
    const r = resolveSourcePath(root, under);
    if (!r.ok) throw new Error(r.error);
    await walk(root, r.rel, out);
  } else for (const part of SOURCE_PARTS) await walk(root, part, out);
  return out.sort();
}

/** The folders and files directly inside one folder. */
export async function listSource(root: string, dir: unknown): Promise<{ dir: string; folders: string[]; files: string[] }> {
  if (dir === undefined || dir === null || dir === "" || dir === ".") return { dir: ".", folders: [...SOURCE_PARTS], files: [] };
  const r = resolveSourcePath(root, dir);
  if (!r.ok) throw new Error(r.error);
  const entries = await readdir(r.abs, { withFileTypes: true }).catch(() => {
    throw new Error(`There is no folder called ${r.rel}.`);
  });
  const folders: string[] = [];
  const files: string[] = [];
  for (const e of entries) {
    const child = `${r.rel}/${e.name}`;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory() && !SECRET_DIR.test(`${child}/`)) folders.push(e.name);
    else if (e.isFile() && TEXT_FILE.test(e.name) && !SECRET_FILE.test(child)) files.push(e.name);
  }
  return { dir: r.rel, folders: folders.sort(), files: files.sort() };
}

/** Some lines of one file, numbered, with secrets blanked. */
export async function readSource(root: string, file: unknown, from?: unknown, to?: unknown): Promise<{ file: string; lines: string; totalLines: number; shown: string; more?: string }> {
  const r = resolveSourcePath(root, file);
  if (!r.ok) throw new Error(r.error);
  const s = await stat(r.abs).catch(() => null);
  if (!s?.isFile()) throw new Error(`There is no file called ${r.rel}. Use source_search or source_list to find it.`);
  if (!TEXT_FILE.test(r.rel)) throw new Error("Only source and text files can be read.");
  if (s.size > MAX_FILE_BYTES) throw new Error("That file is too big to read whole: search inside it with source_search.");
  const all = (await readFile(r.abs, "utf8")).split(/\r?\n/);
  const start = Math.max(1, Math.floor(Number(from) || 1));
  const end = Math.min(all.length, Math.floor(Number(to) || start + MAX_LINES - 1), start + MAX_LINES - 1);
  const lines = all.slice(start - 1, end).map((l, i) => `${start + i}: ${safeLine(l)}`).join("\n");
  return { file: r.rel, lines, totalLines: all.length, shown: `${start}-${end}`, more: end < all.length ? `Lines ${end + 1}-${all.length} were not shown: ask with from=${end + 1}.` : undefined };
}

/** Where a word or phrase appears in the code: plain text, any case. */
export async function searchSource(root: string, text: unknown, under?: unknown): Promise<{ hits: string[]; more: boolean }> {
  if (typeof text !== "string" || text.trim().length < 2) throw new Error("Give at least two characters to look for.");
  const needle = text.trim().toLowerCase();
  const files = await sourceFiles(root, typeof under === "string" && under.trim() ? under : undefined);
  const hits: string[] = [];
  for (const f of files) {
    let body: string;
    try {
      const s = await stat(path.join(root, f));
      if (s.size > MAX_FILE_BYTES) continue;
      body = await readFile(path.join(root, f), "utf8");
    } catch {
      continue;
    }
    if (!body.toLowerCase().includes(needle)) continue;
    const lines = body.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].toLowerCase().includes(needle)) continue;
      hits.push(`${f}:${i + 1}: ${safeLine(lines[i].trim()).slice(0, 220)}`);
      if (hits.length > MAX_HITS) return { hits: hits.slice(0, MAX_HITS), more: true };
    }
  }
  return { hits, more: false };
}

/** A page's address as its route pattern: groups such as (app) dropped, [id] kept as a placeholder. */
export function routeOfPageFile(rel: string): string {
  const parts = rel.replace(/^src\/app\//, "").split("/").slice(0, -1).filter((p) => !/^\(.*\)$/.test(p) && !p.startsWith("@"));
  return `/${parts.join("/")}`;
}

function routeMatches(pattern: string, url: string): number {
  const p = pattern.split("/").filter(Boolean);
  const u = url.split("/").filter(Boolean);
  if (p.length !== u.length) {
    const catchAll = p.length && /^\[\.\.\..+\]$/.test(p[p.length - 1]);
    if (!catchAll || u.length < p.length - 1) return -1;
  }
  let score = 0;
  for (let i = 0; i < p.length; i++) {
    if (/^\[\.\.\..+\]$/.test(p[i])) return score;
    if (/^\[.+\]$/.test(p[i])) continue;
    if (p[i].toLowerCase() !== (u[i] ?? "").toLowerCase()) return -1;
    score += 2;
  }
  return score;
}

/** The files behind an address: the page itself, its layouts, and the project files it imports. */
export async function findPage(root: string, address: unknown): Promise<{ address: string; route: string; page: string; layouts: string[]; imports: string[]; query?: Record<string, string> } | { address: string; notFound: true; similar: string[] }> {
  if (typeof address !== "string" || !address.trim()) throw new Error("Give the page's address, such as /employees or /requests?tab=advances.");
  let url = address.trim();
  try {
    url = new URL(url, "http://x").pathname + new URL(url, "http://x").search;
  } catch {
    // keep it as written
  }
  const [pathname, search = ""] = url.split("?");
  const pages = (await sourceFiles(root, "src/app")).filter((f) => /\/page\.tsx?$/.test(f));
  let best: { file: string; score: number } | null = null;
  for (const f of pages) {
    const score = routeMatches(routeOfPageFile(f), pathname);
    if (score >= 0 && (!best || score > best.score)) best = { file: f, score };
  }
  if (!best) {
    const words = pathname.split("/").filter(Boolean);
    const similar = pages.map(routeOfPageFile).filter((r) => words.some((w) => r.includes(w))).slice(0, 8);
    return { address: pathname, notFound: true, similar };
  }
  const dir = best.file.split("/").slice(0, -1);
  const layouts: string[] = [];
  for (let i = dir.length; i >= 2; i--) {
    for (const ext of ["tsx", "ts"]) {
      const l = `${dir.slice(0, i).join("/")}/layout.${ext}`;
      if (existsSync(path.join(root, l))) layouts.push(l);
    }
  }
  const body = await readFile(path.join(root, best.file), "utf8");
  const imports = [...body.matchAll(/from\s+["']@\/([^"']+)["']/g)].map((m) => `src/${m[1]}`);
  const query = search ? Object.fromEntries(new URLSearchParams(search)) : undefined;
  return { address: pathname, route: routeOfPageFile(best.file), page: best.file, layouts, imports: [...new Set(imports)], query };
}

/** Which commit the copy is, when the deploy wrote it down. */
export async function sourceVersion(root: string): Promise<string | null> {
  try {
    return (await readFile(path.join(root, "BUILD"), "utf8")).trim().slice(0, 40) || null;
  } catch {
    return null;
  }
}
