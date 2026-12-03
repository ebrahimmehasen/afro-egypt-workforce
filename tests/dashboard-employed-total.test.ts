import { describe, it, expect } from "vitest";
import { countsAsEmployee } from "@/lib/employee-order";

const now = new Date("2026-12-03T09:00:00.000Z");

describe("dashboard total: who counts as an employee", () => {
  it("counts an active employee", () => {
    expect(countsAsEmployee({ status: "active" }, now)).toBe(true);
  });

  it("counts an employee on leave — they are on the payroll, just away today", () => {
    expect(countsAsEmployee({ status: "on_leave" }, now)).toBe(true);
  });

  it("does not count a terminated employee, however recent", () => {
    expect(countsAsEmployee({ status: "terminated", terminatedAt: "2026-12-02T00:00:00.000Z" }, now)).toBe(false);
  });

  it("does not count a terminated employee archived by hand", () => {
    expect(countsAsEmployee({ status: "terminated", archivedAt: "2026-11-01T00:00:00.000Z" }, now)).toBe(false);
  });

  it("does not count a terminated employee archived by the one-month rule", () => {
    expect(countsAsEmployee({ status: "terminated", terminatedAt: "2026-10-01T00:00:00.000Z" }, now)).toBe(false);
  });

  it("still counts someone not terminated even if an archived date was left behind", () => {
    // archiving only applies to terminated people, so a stray archivedAt never hides an active employee
    expect(countsAsEmployee({ status: "active", archivedAt: "2026-11-01T00:00:00.000Z" }, now)).toBe(true);
  });
});
