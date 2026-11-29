import { NextRequest, NextResponse } from "next/server";
import { isApplyOnlyHost } from "@/lib/apply-host-gate";
import { isLandingHost } from "@/lib/landing-host";
import { HONEYPOT_FIELD, RECRUITMENT_LIMITS as L } from "@/lib/recruitment/config";
import { clientIp } from "@/lib/recruitment/rate-limit";
import { allowCvExtract, cvAiEnabled, extractCvFields, CV_AI_LIMITS } from "@/lib/recruitment/cv-extract";
import { submitApplication, type SubmittedFile } from "@/lib/recruitment/submit";

// THE public submit endpoint (with the /apply page): no login, no session, nothing read from the HR system. It answers with a
// status and an error code only: no id, no echo of what was sent. Everything else under /api stays behind its own checks.

const reply = (body: Record<string, unknown>, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  // refuse an oversize body before reading any of it
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > L.maxRequestBytes) return reply({ error: "tooLarge" }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return reply({ error: "invalid" }, 400);
  }

  // CV autofill (default OFF): the same public endpoint, so the apply-only host allow-list does not change. It reads one
  // file and returns suggestions only; nothing is stored and nothing is submitted.
  if (form.get("__mode") === "extract") {
    if (!cvAiEnabled()) return reply({ ok: false, reason: "disabled" }, 200);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > CV_AI_LIMITS.maxBytes) return reply({ ok: false, reason: "bad_file" }, 200);
    const extractIp = clientIp(req.headers, { trustOnlyCloudflare: isApplyOnlyHost(req.headers.get("host")) || isLandingHost(req.headers.get("host")) });
    if (!allowCvExtract(extractIp)) return reply({ ok: false, reason: "rate_limited" }, 200);
    const result = await extractCvFields({ mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
    return reply(result.ok ? { ok: true, fields: result.fields } : { ok: false, reason: result.reason }, 200);
  }

  const values: Record<string, string> = {};
  const files: SubmittedFile[] = [];
  let total = 0;
  for (const [key, entry] of form.entries()) {
    if (typeof entry === "string") {
      if (key !== HONEYPOT_FIELD) values[key] = entry;
    } else {
      // a request without a Content-Length is still held to the same total
      total += entry.size;
      if (total > L.maxRequestBytes) return reply({ error: "tooLarge" }, 413);
      if (entry.size > 0 || entry.name) files.push({ fieldKey: key, name: entry.name, type: entry.type, bytes: new Uint8Array(await entry.arrayBuffer()) });
    }
  }

  const ip = clientIp(req.headers, { trustOnlyCloudflare: isApplyOnlyHost(req.headers.get("host")) || isLandingHost(req.headers.get("host")) });
  const result = await submitApplication({ values, files, honeypot: String(form.get(HONEYPOT_FIELD) ?? ""), ip });
  if (!result.ok) return reply({ error: result.error, fields: result.fields }, result.status);
  return reply({ ok: true }, 200);
}
