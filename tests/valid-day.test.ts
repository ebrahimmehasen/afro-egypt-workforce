import { describe, expect, it } from "vitest";
import { validDay } from "@/lib/today";

describe("validDay", () => {
  it("accepts a real day in range", () => expect(validDay("2026-11-25")).toBe("2026-11-25"));
  it("rejects half-typed years", () => {
    for (const v of ["0002-11-25", "0020-11-25", "0202-11-25", "1999-12-31", "2101-01-01"]) expect(validDay(v)).toBeNull();
  });
  it("rejects empty, malformed and impossible dates", () => {
    for (const v of ["", null, undefined, "2026-13-01", "2026-02-30", "2026-1-1", "abc"]) expect(validDay(v as string)).toBeNull();
  });
});
