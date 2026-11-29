import { describe, expect, it } from "vitest";
import { absenceCheckDays } from "@/lib/absence-check";

describe("absence notification links to the employee by NUMBER, not the database id", () => {
  const base = { rows: [{ employeeId: "EMP-1001", date: "2026-11-28" }], scope: { all: true } as never, reviewed: new Set<string>() };
  it("carries the employee number the page is keyed by", () => {
    const r = absenceCheckDays({ ...base, employees: [{ id: "EMP-1001", name: "A", employeeNumber: "1001" }] });
    expect(r[0].employeeNumber).toBe("1001");
    expect(r[0].employeeId).toBe("EMP-1001");
  });
  it("falls back to the id only when no number is known", () => {
    const r = absenceCheckDays({ ...base, employees: [{ id: "EMP-1001", name: "A" }] });
    expect(r[0].employeeNumber).toBe("EMP-1001");
  });
});
