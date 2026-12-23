import { describe, expect, it } from "vitest";
import { computeDayPay, THURSDAY_AS_PERMISSION_FROM, type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { hasLeaveNotice } from "@/lib/leave-balance";
import { employeesInScope, scopedSnapshot, seesPay, type Scope } from "@/lib/scope";
import type { Employee } from "@/lib/types";
import type { Store } from "@/lib/store";

const at = (date: string, time: string) => new Date(`${date}T${time}`);

// daily workers (owner, 23 Dec): 08:00-19:30, Thursday rule on with Thursday's end at 16:30
const schedule = { start: "08:00", end: "19:30", overtimeStart: "19:30" };
const pay = { basicSalary: 0, dailyRate: 440 }; // 11 paid hours a day after the break: 40 an hour
const daily: PayTypeRules = { ...FALLBACK_PAY_TYPES.daily, thursdayRuleEnabled: true, thursdayWorkEnd: "16:30", thursdayLeaveAsPermission: true };
const day = (date: string, out: string, rules: PayTypeRules = daily) =>
  computeDayPay({ date, kind: "workday", schedule, rules, pay, actualIn: at(date, "07:55:00"), actualOut: at(date, out), hasPermission: false });
const item = (p: ReturnType<typeof computeDayPay>, kind: string) => p.items.find((i) => i.kind === kind);

describe("Thursday as a normal day for daily workers", () => {
  const THU = "2026-12-17";

  it("starts with the December 2026 pay month", () => expect(THURSDAY_AS_PERMISSION_FROM).toBe("2026-11-26"));

  it("leaving at 16:40 costs the missed time hour for hour, as a permission, and pays no Thursday time", () => {
    const p = day(THU, "16:40:00");
    expect(item(p, "permission")).toMatchObject({ minutes: 170, multiplier: daily.permissionMultiplier, amount: 113 }); // 170 min × 40/h
    expect(item(p, "unauthorized_exit")).toBeUndefined();
    expect(item(p, "thursday_extra")).toBeUndefined();
  });

  it("staying to 19:30 is a normal day: nothing taken, nothing added", () => expect(day(THU, "19:30:00").items).toEqual([]));

  it("staying past 19:30 is overtime under the usual 30-minute rule", () => {
    expect(item(day(THU, "19:50:00"), "overtime")).toBeUndefined();
    expect(item(day(THU, "20:01:00"), "overtime")).toMatchObject({ minutes: 31 });
  });

  it("leaving before Thursday's end: the time before 16:30 is leaving without permission, the rest a permission", () => {
    const p = day(THU, "15:00:00");
    expect(item(p, "unauthorized_exit")).toMatchObject({ minutes: 90 });
    expect(item(p, "permission")).toMatchObject({ minutes: 180 });
  });

  it("a Thursday before the December pay month keeps the old Thursday rule", () => {
    const p = day("2026-11-19", "17:10:00");
    expect(item(p, "permission")).toBeUndefined();
    expect(item(p, "thursday_extra")).toMatchObject({ minutes: 40 });
  });
});

describe("Thursday time counts like overtime: nothing under 30 minutes, then all of it", () => {
  const oldRule: PayTypeRules = { ...daily, thursdayLeaveAsPermission: false };
  it("from the November 2026 pay month", () => {
    expect(item(day("2026-11-05", "16:45:00", oldRule), "thursday_extra")).toBeUndefined();
    expect(item(day("2026-11-05", "17:01:00", oldRule), "thursday_extra")).toMatchObject({ minutes: 31 });
  });
  it("October keeps every minute, as it was paid", () => expect(item(day("2026-10-22", "16:45:00", oldRule), "thursday_extra")).toMatchObject({ minutes: 15 }));
});

describe("«يوم بيوم» needs 48 hours' notice, like annual leave", () => {
  it("is in time two full days before, and too late the day before", () => {
    expect(hasLeaveNotice("2026-12-26", at("2026-12-23", "23:00:00"), 48)).toBe(true);
    expect(hasLeaveNotice("2026-12-26", at("2026-12-24", "10:00:00"), 48)).toBe(false);
  });
  it("counts from the day it was first filed when it is edited", () =>
    expect(hasLeaveNotice("2026-12-26", at("2026-12-25", "10:00:00"), 48, at("2026-12-20", "10:00:00"))).toBe(true));
});

describe("workers' pay never reaches a supervisor without the pay switch", () => {
  const worker = { id: "e1", departmentId: "d1", basicSalary: 9000, dailyRate: 400, allowances: 500 } as Employee;
  const head: Scope = { all: false, ids: new Set(["e1"]), flags: { pay: false, attendance: true } };
  const headWithPay: Scope = { ...head, flags: { pay: true, attendance: true } };

  it("the employee list comes without salary, day rate or allowances", () => {
    expect(seesPay(head)).toBe(false);
    expect(employeesInScope(head, [worker])[0]).toMatchObject({ id: "e1", basicSalary: 0, dailyRate: undefined, allowances: 0 });
  });

  it("nor through the snapshot's employees or allowances", () => {
    const db = { employees: [worker], allowances: [{ employeeId: "e1", amount: 500 }], payrollRecords: [{ employeeId: "e1" }] } as unknown as Store;
    const s = scopedSnapshot(head, { ...db, dailyAttendance: [], leaves: [], missions: [], overtime: [], deductions: [], employeeDocuments: [], employeeAcknowledgments: [] } as Store);
    expect(s.employees[0].basicSalary).toBe(0);
    expect(s.allowances).toEqual([]);
    expect(s.payrollRecords).toEqual([]);
  });

  it("with the switch on, or for anyone else, nothing changes", () => {
    expect(employeesInScope(headWithPay, [worker])[0].basicSalary).toBe(9000);
    expect(employeesInScope({ all: true }, [worker])[0].basicSalary).toBe(9000);
  });
});
