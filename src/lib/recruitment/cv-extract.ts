import { parseNationalId } from "@/lib/national-id";
import { takeSlot } from "@/lib/assistant/rate-limit";

// Server-only. The public apply form can read an uploaded CV through the assistant service (assistant-bridge, /extract-cv)
// and pre-fill EMPTY fields. It is OFF unless APPLY_CV_AI is "1" or "true". It NEVER throws: when the switch is off, the
// service is missing, down, slow or answers rubbish, the result says why and the form simply stays manual. Whatever the AI
// returns is validated again here and is only ever a suggestion the applicant can edit; the submit endpoint trusts none of it.

export const CV_AI_LIMITS = {
  maxBytes: 3 * 1024 * 1024,
  /** How long the server waits for the assistant. The form itself stops waiting after ~30 s but keeps the request open so a late answer can still fill EMPTY fields. Under Cloudflare's 100 s limit. */
  timeoutMs: 80_000,
  perIpLimit: 5,
  perIpWindowMs: 10 * 60 * 1000,
  globalLimit: 60,
  globalWindowMs: 60 * 60 * 1000,
  textMax: 200,
};
export const CV_AI_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export type CvFields = Partial<Record<"fullName" | "nationalId" | "phone" | "email" | "city" | "education", string>>;
export type CvFailure = "disabled" | "bad_file" | "rate_limited" | "not_configured" | "unavailable" | "timeout" | "bad_response";
export type CvResult = { ok: true; fields: CvFields } | { ok: false; reason: CvFailure };

export function cvAiEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.APPLY_CV_AI?.trim().toLowerCase();
  return v === "1" || v === "true";
}

const perIp = new Map<string, number[]>();
const global = new Map<string, number[]>();
export function allowCvExtract(ip: string, now: number = Date.now()): boolean {
  if (!takeSlot(global, "all", now, CV_AI_LIMITS.globalLimit, CV_AI_LIMITS.globalWindowMs)) return false;
  return takeSlot(perIp, ip, now, CV_AI_LIMITS.perIpLimit, CV_AI_LIMITS.perIpWindowMs);
}
export function resetCvExtractLimits() {
  perIp.clear();
  global.clear();
}

const clean = (v: unknown, max = CV_AI_LIMITS.textMax) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Turns the model's answer into validated fields. Anything not clearly valid is dropped, never repaired or guessed. */
export function parseCvAnswer(answer: string): CvFields | null {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(m[0]);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: CvFields = {};
  const fullName = clean(r.fullName, 120);
  if (fullName.length >= 3 && !/[0-9@]/.test(fullName)) out.fullName = fullName;
  const nid = clean(r.nationalId, 40).replace(/[\s-]/g, "");
  if (/^\d{14}$/.test(nid) && parseNationalId(nid).ok) out.nationalId = nid;
  const phone = clean(r.phone, 30).replace(/[\s-]/g, "");
  if (/^\+?\d{8,15}$/.test(phone)) out.phone = phone;
  const email = clean(r.email, 120);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) out.email = email;
  const city = clean(r.city);
  if (city) out.city = city;
  const education = clean(r.education);
  if (education) out.education = education;
  return Object.keys(out).length ? out : null;
}

interface Opts {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function extractCvFields(file: { mime: string; bytes: Uint8Array }, opts: Opts = {}): Promise<CvResult> {
  const env = opts.env ?? process.env;
  if (!cvAiEnabled(env)) return { ok: false, reason: "disabled" };
  if (!CV_AI_TYPES.includes(file.mime) || file.bytes.length === 0 || file.bytes.length > CV_AI_LIMITS.maxBytes) return { ok: false, reason: "bad_file" };
  const secret = env.ASSISTANT_BRIDGE_SECRET;
  if (!secret) return { ok: false, reason: "not_configured" };
  const base = (env.ASSISTANT_BRIDGE_URL || "http://127.0.0.1:4100").replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CV_AI_LIMITS.timeoutMs);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${base}/extract-cv`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-bridge-secret": secret },
      body: JSON.stringify({ file: { mediaType: file.mime, data: Buffer.from(file.bytes).toString("base64") } }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: unknown; answer?: unknown } | null;
    if (!res.ok || !json || json.ok !== true || typeof json.answer !== "string") return { ok: false, reason: "unavailable" };
    const fields = parseCvAnswer(json.answer);
    return fields ? { ok: true, fields } : { ok: false, reason: "bad_response" };
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === "AbortError" ? "timeout" : "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}
