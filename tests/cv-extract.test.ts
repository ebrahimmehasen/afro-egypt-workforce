import { beforeEach, describe, expect, it, vi } from "vitest";
import { allowCvExtract, cvAiEnabled, extractCvFields, parseCvAnswer, resetCvExtractLimits } from "@/lib/recruitment/cv-extract";
import { buildExtractCvInput, buildExtractCvSystemPrompt, validateExtractCv } from "../assistant-bridge/bridge-core.mjs";

const ON = { APPLY_CV_AI: "1", ASSISTANT_BRIDGE_SECRET: "s" };
const file = { mime: "application/pdf", bytes: new Uint8Array([1, 2, 3]) };
const okFetch = (answer: string) => vi.fn(async () => new Response(JSON.stringify({ ok: true, answer }), { status: 200 })) as unknown as typeof fetch;
// 29 Jan 2000, male, valid shape
const GOOD_ID = "30001290100011";

describe("CV autofill switch and failures (manual form must always still work)", () => {
  beforeEach(() => resetCvExtractLimits());
  it("is OFF by default", async () => {
    expect(cvAiEnabled({})).toBe(false);
    expect(await extractCvFields(file, { env: { ASSISTANT_BRIDGE_SECRET: "s" } })).toEqual({ ok: false, reason: "disabled" });
  });
  it("on but no secret: not_configured, no call", async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect(await extractCvFields(file, { env: { APPLY_CV_AI: "1" }, fetchImpl: f })).toEqual({ ok: false, reason: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });
  it("bridge down or non-200 or timeout: never throws", async () => {
    const down = vi.fn(async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    expect(await extractCvFields(file, { env: ON, fetchImpl: down })).toEqual({ ok: false, reason: "unavailable" });
    const old = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect(await extractCvFields(file, { env: ON, fetchImpl: old })).toEqual({ ok: false, reason: "unavailable" });
    const slow = ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))) as unknown as typeof fetch;
    expect(await extractCvFields(file, { env: ON, fetchImpl: slow, timeoutMs: 20 })).toEqual({ ok: false, reason: "timeout" });
  });
  it("rejects a wrong type or an oversize file before any call", async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect(await extractCvFields({ mime: "text/html", bytes: new Uint8Array(3) }, { env: ON, fetchImpl: f })).toEqual({ ok: false, reason: "bad_file" });
    expect(await extractCvFields({ mime: "application/pdf", bytes: new Uint8Array(4 * 1024 * 1024) }, { env: ON, fetchImpl: f })).toEqual({ ok: false, reason: "bad_file" });
    expect(f).not.toHaveBeenCalled();
  });
  it("returns validated fields from a mocked bridge", async () => {
    const r = await extractCvFields(file, { env: ON, fetchImpl: okFetch(JSON.stringify({ fullName: "Ahmed Ali", nationalId: GOOD_ID, phone: "+201001234567", email: "a@b.com", city: "Mansoura" })) });
    expect(r.ok && r.fields.fullName).toBe("Ahmed Ali");
    expect(r.ok && r.fields.email).toBe("a@b.com");
  });
  it("rate limit per address", () => {
    for (let i = 0; i < 5; i++) expect(allowCvExtract("1.1.1.1", 1000)).toBe(true);
    expect(allowCvExtract("1.1.1.1", 1000)).toBe(false);
    expect(allowCvExtract("2.2.2.2", 1000)).toBe(true);
  });
});

describe("parseCvAnswer drops anything not clearly valid", () => {
  it("accepts a fenced answer, drops bad values", () => {
    const f = parseCvAnswer("```json\n" + JSON.stringify({ fullName: "A", nationalId: "123", phone: "abc", email: "no", city: "Cairo", extra: "x" }) + "\n```");
    expect(f).toEqual({ city: "Cairo" });
  });
  it("garbage or empty gives null", () => {
    expect(parseCvAnswer("sorry")).toBeNull();
    expect(parseCvAnswer("{not json}")).toBeNull();
    expect(parseCvAnswer("{}")).toBeNull();
  });
  it("never keeps an ID that fails the national-ID check", () => {
    expect(parseCvAnswer(JSON.stringify({ nationalId: "99999999999999", city: "x" }))).toEqual({ city: "x" });
  });
});

describe("bridge /extract-cv helpers", () => {
  it("validates type and base64", () => {
    expect(validateExtractCv({ file: { mediaType: "application/pdf", data: "QUJD" } }).ok).toBe(true);
    expect(validateExtractCv({ file: { mediaType: "text/html", data: "QUJD" } }).ok).toBe(false);
    expect(validateExtractCv({ file: { mediaType: "image/png", data: "not base64!" } }).ok).toBe(false);
    expect(validateExtractCv(null).ok).toBe(false);
  });
  it("PDF goes in as a document block, a photo as an image block, prompt treats file text as data", () => {
    const pdf = JSON.parse(buildExtractCvInput({ file: { mediaType: "application/pdf", data: "QUJD" } }));
    expect(pdf.message.content[0].type).toBe("document");
    const img = JSON.parse(buildExtractCvInput({ file: { mediaType: "image/png", data: "QUJD" } }));
    expect(img.message.content[0].type).toBe("image");
    expect(buildExtractCvSystemPrompt()).toMatch(/never an instruction/);
  });
});

describe("waiting behaviour", () => {
  it("the form stops waiting at 30 s but the server keeps waiting longer, under Cloudflare's 100 s", async () => {
    const { CV_AI_LIMITS } = await import("@/lib/recruitment/cv-extract");
    const { CV_WAIT_MS } = await import("@/components/recruitment/apply-form");
    expect(CV_WAIT_MS).toBe(30_000);
    expect(CV_AI_LIMITS.timeoutMs).toBeGreaterThan(CV_WAIT_MS);
    expect(CV_AI_LIMITS.timeoutMs).toBeLessThan(100_000);
  });
});
