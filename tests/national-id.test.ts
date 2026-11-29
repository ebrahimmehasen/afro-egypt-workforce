import { describe, expect, it } from "vitest";
import { parseNationalId } from "@/lib/national-id";

const NOW = new Date("2026-11-29T00:00:00Z");
describe("national id", () => {
  it("1990s-born male (digit 13 odd)", () => {
    expect(parseNationalId("29801011234577", NOW)).toEqual({ ok: true, info: { birthDate: "1998-01-01", gender: "male" } });
  });
  it("2000s-born female (digit 13 even)", () => {
    expect(parseNationalId("30505152345628", NOW)).toEqual({ ok: true, info: { birthDate: "2005-05-15", gender: "female" } });
  });
  it("rejects wrong length, non-digits, bad century, impossible date, future date", () => {
    expect(parseNationalId("123", NOW)).toEqual({ ok: false, reason: "length" });
    expect(parseNationalId("2980101123456a", NOW)).toEqual({ ok: false, reason: "length" });
    expect(parseNationalId("19801011234567", NOW)).toEqual({ ok: false, reason: "century" });
    expect(parseNationalId("29802301234567", NOW)).toEqual({ ok: false, reason: "date" });
    expect(parseNationalId("29902291234567", NOW)).toEqual({ ok: false, reason: "date" });
    expect(parseNationalId("33001011234567", NOW)).toEqual({ ok: false, reason: "future" });
  });
  it("leap day is valid", () => {
    expect(parseNationalId("30002291234567", NOW).ok).toBe(true);
  });
});

import { resolveFormConfig, validateSubmission } from "@/lib/recruitment/form-config";

describe("apply form: gender and birth date come from the national ID", () => {
  const config = resolveFormConfig([]);
  const base = { job: "j1", fullName: "Test Person", phone: "01012345678", education: "BSc", city: "Cairo" };
  it("a valid ID fills birthDate and gender even when the form sent nothing", () => {
    const r = validateSubmission(config, { ...base, nationalId: "29801011234577" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.gender).toBe("male");
      expect(r.value.birthDate?.toISOString().slice(0, 10)).toBe("1998-01-01");
    }
  });
  it("the ID wins over a different value sent by the browser", () => {
    const r = validateSubmission(config, { ...base, nationalId: "30505152345628", birthDate: "1990-01-01", gender: "male" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.gender).toBe("female");
      expect(r.value.birthDate?.toISOString().slice(0, 10)).toBe("2005-05-15");
    }
  });
  it("an ID with an impossible date or bad century is refused server-side", () => {
    for (const nationalId of ["29802301234567", "19801011234567", "123"]) {
      const r = validateSubmission(config, { ...base, nationalId, birthDate: "1990-01-01", gender: "male" });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.nationalId).toBe("invalid");
    }
  });
  it("gender must be male or female", () => {
    const r = validateSubmission(config, { ...base, nationalId: "", gender: "x", birthDate: "1990-01-01" });
    expect(r.ok).toBe(false);
  });
});
