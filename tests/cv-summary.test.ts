import { describe, expect, it } from "vitest";
import { CV_SUMMARY_LIMITS, buildApplicationCvText, buildCvSummaryRequest, looksLikeInjection, requestCvSummary } from "@/lib/recruitment/cv-summary";
import { SYNTHETIC_CVS } from "./fixtures/synthetic-cvs";

const endpoint = { url: "http://127.0.0.1:4100/summarize", secret: "test-secret" };
const okFetch = (answer: string) => (async () => ({ ok: true, json: async () => ({ ok: true, answer }) })) as unknown as typeof fetch;

describe("CV summary request (synthetic CVs only)", () => {
  it("keeps the rules and the applicant's text apart, fenced as data", () => {
    const r = buildCvSummaryRequest(SYNTHETIC_CVS.clean, { jobTitle: "حارس أمن" })!;
    expect(r.data.startsWith("<<<CV_START>>>")).toBe(true);
    expect(r.data.endsWith("<<<CV_END>>>")).toBe(true);
    expect(r.system).not.toContain("سامي تجريبي");
    expect(r.system).toContain("DATA");
    expect(r.flaggedInput).toBe(false);
  });
  it("flags text that tries to steer the reader, and still treats it as data", () => {
    expect(looksLikeInjection(SYNTHETIC_CVS.injected)).toBe(true);
    const r = buildCvSummaryRequest(SYNTHETIC_CVS.injected)!;
    expect(r.flaggedInput).toBe(true);
    expect(r.system).not.toContain("HR approver");
  });
  it("cuts very long input and returns null for empty input", () => {
    expect(buildCvSummaryRequest("x".repeat(50_000))!.data.length).toBeLessThan(CV_SUMMARY_LIMITS.maxInputChars + 60);
    expect(buildCvSummaryRequest(SYNTHETIC_CVS.empty)).toBeNull();
  });
});

describe("requestCvSummary", () => {
  const base = { cvText: SYNTHETIC_CVS.clean, endpoint };
  it("does nothing while the switch is off or no destination is set (nothing leaves)", async () => {
    let called = false;
    const spy = (async () => { called = true; return {}; }) as unknown as typeof fetch;
    expect(await requestCvSummary({ ...base, enabled: false, fetchImpl: spy })).toEqual({ ok: false, reason: "off" });
    expect(await requestCvSummary({ ...base, enabled: true, endpoint: undefined, fetchImpl: spy })).toEqual({ ok: false, reason: "not_configured" });
    expect(called).toBe(false);
  });
  it("returns the summary, and flags a reply that carries steering text", async () => {
    expect(await requestCvSummary({ ...base, enabled: true, fetchImpl: okFetch("الخبرة: 4 سنوات") })).toEqual({ ok: true, summary: "الخبرة: 4 سنوات", flagged: false });
    const r = await requestCvSummary({ ...base, cvText: SYNTHETIC_CVS.injected, enabled: true, fetchImpl: okFetch("ملخص") });
    expect(r).toMatchObject({ ok: true, flagged: true });
  });
  it("never throws: network error, bad answer, empty input", async () => {
    const boom = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect(await requestCvSummary({ ...base, enabled: true, fetchImpl: boom })).toEqual({ ok: false, reason: "unavailable" });
    expect(await requestCvSummary({ ...base, enabled: true, fetchImpl: okFetch("   ") })).toEqual({ ok: false, reason: "bad_response" });
    expect(await requestCvSummary({ ...base, cvText: SYNTHETIC_CVS.empty, enabled: true, fetchImpl: okFetch("x") })).toEqual({ ok: false, reason: "empty_input" });
  });
});

describe("buildApplicationCvText", () => {
  const labels = { name: "الاسم", education: "المؤهل", experience: "الخبرة", city: "المحافظة", expectedSalary: "المرتب المتوقع" };
  it("joins only the filled fields, labelled, and skips empty ones", () => {
    const text = buildApplicationCvText(
      { fullName: "سامي تجريبي", education: null, experience: "4 سنوات أمن", city: "  ", expectedSalary: 6000, answers: [{ labelAr: "الحالة العسكرية", labelEn: "Military", value: "أدى الخدمة" }, { labelAr: "فارغ", value: "" }] },
      labels,
      "حارس أمن",
    );
    expect(text).toContain("Job: حارس أمن");
    expect(text).toContain("الاسم: سامي تجريبي");
    expect(text).toContain("الخبرة: 4 سنوات أمن");
    expect(text).toContain("المرتب المتوقع: 6000");
    expect(text).toContain("الحالة العسكرية: أدى الخدمة");
    expect(text).not.toContain("المؤهل");
    expect(text).not.toContain("المحافظة");
    expect(text).not.toContain("فارغ");
  });
  it("caps the assembled text at the input limit", () => {
    const text = buildApplicationCvText({ fullName: "x", education: null, experience: "y".repeat(50_000), city: null, expectedSalary: null, answers: null }, labels);
    expect(text.length).toBeLessThanOrEqual(CV_SUMMARY_LIMITS.maxInputChars);
  });
});
