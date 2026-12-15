import crypto from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FILE_TYPES } from "@/lib/assistant/file-types";

// Server-only. Files the assistant made for an admin (Excel, Word, PDF, pictures, text). Kept on disk outside `public/`, in a
// folder per account, and read back only by /api/assistant/files/<id> for that same signed-in account. They are copies of
// what was asked for, never a record of the system: clearing the conversation deletes them.

const ROOT = path.join(process.cwd(), "storage", "uploads", "assistant");
const UID = /^[A-Za-z0-9_-]{1,64}$/;
const FILE_ID = /^[A-Za-z0-9_-]{22}$/;

const userDir = (uid: string) => {
  if (!UID.test(uid)) throw new Error("bad account id");
  return path.join(ROOT, uid);
};

/** A file name safe on Windows and in a header; the extension is always the real one. */
export function cleanFileName(name: unknown, ext: string): string {
  const base = (typeof name === "string" ? name : "")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*‪-‮⁦-⁩]+/g, " ")
    .replace(new RegExp(`\\.${ext}$`, "i"), "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 80);
  return `${base || "file"}.${ext}`;
}

/** Stores one file for one account and returns the id that downloads it. */
export async function saveGeneratedFile(uid: string, name: string, bytes: Uint8Array): Promise<string> {
  const dir = userDir(uid);
  await mkdir(dir, { recursive: true });
  const id = crypto.randomBytes(16).toString("base64url");
  await writeFile(path.join(dir, `${id}.bin`), bytes);
  await writeFile(path.join(dir, `${id}.json`), JSON.stringify({ name }));
  return id;
}

/** The file, only from this account's own folder; null when there is none. */
export async function readGeneratedFile(uid: string, id: string): Promise<{ name: string; mime: string; bytes: Buffer } | null> {
  if (!FILE_ID.test(id)) return null;
  try {
    const dir = userDir(uid);
    const { name } = JSON.parse(await readFile(path.join(dir, `${id}.json`), "utf8")) as { name: string };
    const mime = FILE_TYPES[name.split(".").pop() ?? ""];
    return mime ? { name, mime, bytes: await readFile(path.join(dir, `${id}.bin`)) } : null;
  } catch {
    return null;
  }
}

export async function deleteGeneratedFiles(uid: string): Promise<void> {
  await rm(userDir(uid), { recursive: true, force: true });
}
