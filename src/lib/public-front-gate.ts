// The public front door (the landing hostname) shows the landing page, the job-application form, the login and, once an
// admin is signed in, the AI chat. NOTHING else: the HR system itself is not reachable through this hostname at all. Pure and
// explicit like the apply-only gate: an allow-list, decided from the Host header alone, anything not listed answers 404.

const STATIC_FILE_PREFIXES = ["/_next/static/", "/brand/"];
const EXACT_ALLOWED_GET = ["/", "/apply", "/apply/", "/login", "/assistant", "/_next/image", "/favicon.ico"];
// Server actions (the login form, the chat's history, sign-out) post to the page they live on, never anywhere else.
const SERVER_ACTION_PATHS = ["/login", "/assistant"];
const ALLOWED_POST = ["/api/apply", "/api/assistant/stream"];

export function isAllowedOnPublicFront(method: string, pathname: string, headers: Pick<Headers, "get">): boolean {
  const m = method.toUpperCase();
  if (!["GET", "HEAD", "POST", "OPTIONS"].includes(m)) return false;

  if (headers.get("next-action")) return m === "POST" && SERVER_ACTION_PATHS.includes(pathname);

  if (m === "POST") return ALLOWED_POST.includes(pathname);
  if (m === "OPTIONS") return pathname === "/api/apply";

  if (EXACT_ALLOWED_GET.includes(pathname)) return true;
  return STATIC_FILE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
