import { describe, expect, it } from "vitest";
import { approvalOpensOn, canApproveOn, dueAutoApproval } from "@/lib/pay-rules";

describe("payroll approval opens at midnight after the pay month ends", () => {
  it("with the 26th start, December's month (26 Nov to 25 Dec) opens on the 26th", () => {
    expect(approvalOpensOn(2026, 12, 26)).toBe("2026-12-26");
  });
  it("day 25 still belongs to the old period: not open on the 25th, open from the start of the 26th", () => {
    expect(canApproveOn("2026-12-25", 2026, 12, 26)).toBe(false);
    expect(canApproveOn("2026-12-26", 2026, 12, 26)).toBe(true);
    expect(canApproveOn("2027-01-05", 2026, 12, 26)).toBe(true);
  });
  it("January crosses the year and February is short", () => {
    expect(approvalOpensOn(2027, 1, 26)).toBe("2027-01-26");
    expect(approvalOpensOn(2027, 2, 26)).toBe("2027-02-26");
  });
  it("calendar-month start (1): opens on the 1st of the next month", () => {
    expect(approvalOpensOn(2026, 11, 1)).toBe("2026-12-01");
  });
});

describe("auto-approve picks the months whose time has come", () => {
  const periods = [
    { id: "old-calculated", year: 2026, month: 11, status: "calculated" }, // 26 Oct - 25 Nov: over
    { id: "current-calculated", year: 2026, month: 12, status: "calculated" }, // 26 Nov - 25 Dec: still running
    { id: "old-approved", year: 2026, month: 10, status: "approved" }, // over but not calculated
    { id: "old-draft", year: 2026, month: 9, status: "draft" }, // never calculated
  ];
  it("on the 25th nothing is due yet", () => {
    expect(dueAutoApproval(periods, "2026-12-25", 26).map((p) => p.id)).toEqual(["old-calculated"]);
  });
  it("from the start of the 26th the just-ended month is due; approved and draft months never are", () => {
    expect(dueAutoApproval(periods, "2026-12-26", 26).map((p) => p.id)).toEqual(["old-calculated", "current-calculated"]);
  });
  it("a month that ends today is not due before midnight", () => {
    expect(canApproveOn("2026-11-25", 2026, 11, 26)).toBe(false);
    expect(dueAutoApproval([{ id: "nov", year: 2026, month: 11, status: "calculated" }], "2026-11-25", 26)).toEqual([]);
  });
  it("year boundary: January 2027's month (26 Dec 2026 - 25 Jan 2027) is due from 26 Jan, still not on 25 Jan", () => {
    const jan = [{ id: "jan", year: 2027, month: 1, status: "calculated" }];
    expect(dueAutoApproval(jan, "2027-01-25", 26)).toEqual([]);
    expect(dueAutoApproval(jan, "2027-01-26", 26).map((p) => p.id)).toEqual(["jan"]);
  });
});
