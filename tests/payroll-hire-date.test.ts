import { describe, expect, it } from "vitest";
import { monthlyBaseFromHire } from "@/lib/payroll-recalc";
import { calculatePayrollRecord } from "@/lib/payroll-engine";
import type { Employee } from "@/lib/types";

// the December 2026 pay month: 26 Nov up to (not including) 26 Dec
const from = new Date("2026-11-26T00:00:00.000Z");
const to = new Date("2026-12-26T00:00:00.000Z");
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("a salaried employee who joins part way through the pay month (owner, 23 Dec)", () => {
  it("is paid from the hire date: salary ÷ 30 for each day to the month's end", () => {
    expect(monthlyBaseFromHire(50000, 30, d("2026-12-23"), from, to)).toBe(5000); // 23, 24, 25 Dec
    expect(monthlyBaseFromHire(9000, 30, d("2026-12-01"), from, to)).toBe(7500); // 25 days
  });

  it("there all month: the full salary, never more", () => {
    expect(monthlyBaseFromHire(9000, 30, d("2026-11-26"), from, to)).toBeUndefined();
    expect(monthlyBaseFromHire(9000, 30, d("2025-01-01"), from, to)).toBeUndefined();
    expect(monthlyBaseFromHire(9000, 28, d("2026-11-27"), from, to)).toBe(9000);
  });

  it("the payslip's base is that amount", () => {
    const employee = { id: "e1", salaryType: "monthly", basicSalary: 50000 } as Employee;
    const r = calculatePayrollRecord("p", { employee, allowancesTotal: 0, approvedOvertimeAmount: 0, incentives: 0, bonuses: 0, dayRate: 0, paidDays: 0, monthlyBase: 5000, deductions: [] });
    expect(r).toMatchObject({ basicSalary: 5000, netSalary: 5000 });
  });
});
