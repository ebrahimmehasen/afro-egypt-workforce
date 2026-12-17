// The assistant may point to a page ("open the deductions page") as a link in its answer. A link is only
// followed when it is a path inside this app, to a page that exists, or the https address of a web source; anything else
// shows as plain text.

/** The top-level pages of the app (the folders of src/app/(app)); a test keeps this in step with them. */
export const ASSISTANT_LINK_ROOTS = [
  "attendance",
  "audit-log",
  "biometric-device",
  "bonuses",
  "case-proof",
  "change-requests",
  "dashboard",
  "deductions",
  "departments",
  "employees",
  "evaluation",
  "leaves",
  "missions",
  "notifications",
  "overtime",
  "payroll",
  "permissions",
  "reports",
  "requests",
  "settings",
  "shifts",
  "smart-assistant",
  "users",
  "workforce-cost",
] as const;

const PATH = /^\/[A-Za-z0-9_\-/]*(\?[A-Za-z0-9_\-=&%.]*)?$/;

/** The one ready-made file the assistant may link to: the overtime statement workbook (same route and permission check as the page's button). */
export const ASSISTANT_DOWNLOAD_PATH = "/api/overtime/statement/export";

const DOWNLOAD_PARAMS: Record<string, RegExp> = { month: /^\d{4}-\d{2}$/, from: /^\d{4}-\d{2}-\d{2}$/, to: /^\d{4}-\d{2}-\d{2}$/ };

/** A file the assistant made itself (generated-files.ts). */
const MADE_FILE = /^\/api\/assistant\/files\/[A-Za-z0-9_-]{22}$/;

/** True for a link that downloads a file instead of opening a page: one the assistant made, or the overtime workbook with only a month or a from/to day. */
export function isDownloadHref(href: string): boolean {
  if (MADE_FILE.test(href.trim())) return true;
  const [path, query = "", ...rest] = href.trim().split("?");
  if (path !== ASSISTANT_DOWNLOAD_PATH || rest.length > 0) return false;
  const pairs = query === "" ? [] : query.split("&");
  return pairs.length <= 3 && pairs.every((p) => {
    const [key, value = "", ...extra] = p.split("=");
    return extra.length === 0 && DOWNLOAD_PARAMS[key]?.test(value) === true;
  });
}

/**
 * The address of a web source, or null. Only https, a real public name and no sign-in part; and a short query only, because
 * a text the assistant read on the way (a CV, a web page) must not be able to make it hide company data in a link.
 */
export function safeExternalHref(href: string): string | null {
  try {
    const u = new URL(href.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(u.hostname) || u.hostname.length > 80) return null;
    // measured as read: an Arabic address is several times longer once encoded
    if (u.search.length > 80 || decodeURI(u.pathname).length > 250) return null;
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

/** The href if it is a safe in-app path to a known page, otherwise null. */
export function safeInternalHref(href: string): string | null {
  const h = href.trim();
  if (isDownloadHref(h)) return h;
  if (h.length > 200 || h.startsWith("//") || !PATH.test(h)) return null;
  const root = h.slice(1).split(/[/?]/)[0];
  return (ASSISTANT_LINK_ROOTS as readonly string[]).includes(root) ? h : null;
}
