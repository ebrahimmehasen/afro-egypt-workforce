import fs from "node:fs";
import path from "node:path";

/**
 * Server-only. The logo path that is safe to hand to <Image>: the stored path when it points at a real file under
 * public/brand (or at anything that is not a local brand file), otherwise null, so the page shows the wordmark
 * placeholder instead of asking the image optimiser for a file that is not there.
 */
export function logoOrNull(src: string | null | undefined): string | null {
  const value = (src ?? "").trim();
  if (!value) return null;
  if (!value.startsWith("/brand/")) return value;
  const clean = path.posix.normalize(value.split("?")[0]);
  if (!clean.startsWith("/brand/")) return null;
  return fs.existsSync(path.join(process.cwd(), "public", clean)) ? value : null;
}
