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
