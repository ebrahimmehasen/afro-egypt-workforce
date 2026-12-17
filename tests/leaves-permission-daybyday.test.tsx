import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ar } from "@/lib/i18n/dictionaries/ar";
import { en } from "@/lib/i18n/dictionaries/en";
import { LocaleProvider } from "@/components/providers/locale-provider";
import { LeavesTable } from "@/components/leaves/leaves-table";
import { LeaveDaysView } from "@/components/leaves/leave-days-view";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { NEW_LEAVE_TYPES, isRetiredLeaveType } from "@/lib/leave-types";
import { leaveDayRows, rowsOfMonth } from "@/lib/leave-day-rows";
import { dayKind } from "@/lib/pay-engine";
import { absenceDaysCharged } from "@/lib/pay-engine";
import { isTimedPermission } from "@/lib/attendance-deductions";
import type { Employee, Leave, User } from "@/lib/types";

/**
 * «الإذن» is no longer filed (the server refuses it, the form and the assistant do not offer it), the rows that already have it
 * keep rendering and counting, and the leaves page has its day-by-day view again. No database: prisma and the session are mocked.
 */
let session: User | null = null;
const created: unknown[] = [];
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    leave: { create: async (a: { data: unknown }) => { created.push(a.data); return a.data; } },
    employee: { findFirst: async () => ({ id: "E1", hireDate: new Date("2020-01-01") }) },
  },
}));

const { createLeave } = await import("@/lib/actions/leaves");
const admin = { id: "U", name: "admin", email: "a@x", role: "admin" } as User;
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
beforeEach(() => { session = admin; created.length = 0; });

describe("«الإذن» is refused for a new request", () => {
  it("createLeave with the removed type answers with the Arabic message and writes nothing", async () => {
    const res = await createLeave({}, form({ employeeId: "E1", type: "permission", from: "2026-12-14", to: "2026-12-14", startTime: "10:00", durationMinutes: "60" }));
    expect(res).toEqual({ error: ar.validation.leaveTypeRetired, fields: ["type"] });
    expect(ar.validation.leaveTypeRetired).toContain("إذن");
    expect(created).toEqual([]);
  });
  it("is refused for a self-service account too, before any other check", async () => {
    session = { id: "U2", name: "emp", email: "e@x", role: "employee", employeeId: "E1", permissions: [] } as User;
    const res = await createLeave({}, form({ employeeId: "E1", type: "permission", from: "2026-12-14", to: "2026-12-14" }));
    expect(res).toMatchObject({ error: ar.validation.leaveTypeRetired });
    expect(created).toEqual([]);
  });
  it("the types that remain still save (sick leave goes straight in as a pending request)", async () => {
    const res = await createLeave({}, form({ employeeId: "E1", type: "sick", from: "2026-12-14", to: "2026-12-15", reason: "" }));
    expect(res).toMatchObject({ success: true });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ employeeId: "E1", type: "sick", status: "pending", startTime: null });
  });
  it("the form offers annual, casual and sick, and not the removed type", () => {
    expect(NEW_LEAVE_TYPES).toEqual(["annual", "casual", "sick", "day_by_day"]);
    expect(isRetiredLeaveType("permission")).toBe(true);
    for (const t of NEW_LEAVE_TYPES) expect(isRetiredLeaveType(t)).toBe(false);
  });
});

describe("an existing record with the removed type is untouched", () => {
  const old: Leave = { id: "LV-OLD", employeeId: "E1", type: "permission", from: "2026-11-03", to: "2026-11-03", reason: "ظرف", status: "approved", approvedBy: "admin", createdAt: "2026-11-02T08:00:00.000Z" };
  const emp = { id: "E1", name: "أحمد علي", employeeNumber: "EMP-1" } as Employee;

  it("still renders in the list with its Arabic label", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider locale="ar" dictionary={ar}>
        <LeavesTable leaves={[old]} employees={[emp]} canApprove={false} canDelete={false} />
      </LocaleProvider>,
    );
    expect(html).toContain("أحمد علي");
    expect(html).toContain(ar.leaveTypes.permission);
    expect(leaveTypeLabel("permission", ar)).toBe("إذن");
  });
  it("still counts where it counts today: costs no pay day, and a timed one is still read by the attendance rules", () => {
    const rules = { permittedAbsenceDays: 1, unpermittedAbsenceDays: 2, leaveNoticeHours: 48 };
    expect(absenceDaysCharged("leave", { type: "permission", createdAt: new Date("2026-11-03T08:00:00Z") }, new Date("2026-11-03T06:00:00Z"), rules)).toBe(0);
    expect(isTimedPermission({ type: "permission", startTime: "10:00", durationMinutes: 30 })).toBe(true);
    expect(isTimedPermission({ type: "permission", startTime: null, durationMinutes: null })).toBe(false);
  });
});

describe("the day-by-day view", () => {
  // Friday (5) is the weekly day off; 9 and 10 Dec are an official holiday
  const kindOf = (d: string) => dayKind(d, [5], [{ from: "2026-12-09", to: "2026-12-10" }]);
  const leave = (over: Record<string, unknown>) => ({ id: "L1", employeeId: "E1", type: "annual", status: "approved", from: "2026-12-02", to: "2026-12-06", ...over });

  it("splits a multi-day leave into its days, in order, without counting the weekly day off inside the range", () => {
    // Wed 2 → Sun 6: Fri 4 is a day off, so it doesn't count
    const rows = leaveDayRows(leave({}), kindOf);
    expect(rows.map((r) => r.date)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(rows.map((r) => r.kind)).toEqual(["workday", "workday", "weekly_off", "workday", "workday"]);
    expect(rows.map((r) => r.counted)).toEqual([true, true, false, true, true]);
    expect(rows.every((r) => r.leaveId === "L1" && r.employeeId === "E1")).toBe(true);
  });
  it("a day off at the edge of the range is listed but not counted", () => {
    const rows = leaveDayRows(leave({ from: "2026-12-03", to: "2026-12-04" }), kindOf); // Thu, Fri
    expect(rows.map((r) => [r.date, r.counted])).toEqual([["2026-12-03", true], ["2026-12-04", false]]);
  });
  it("an official holiday inside the range is listed as a holiday and never counted", () => {
    const rows = leaveDayRows(leave({ from: "2026-12-08", to: "2026-12-11" }), kindOf); // Tue, Wed(h), Thu(h), Fri
    expect(rows.map((r) => [r.date, r.kind, r.counted])).toEqual([
      ["2026-12-08", "workday", true],
      ["2026-12-09", "holiday", false],
      ["2026-12-10", "holiday", false],
      ["2026-12-11", "weekly_off", false],
    ]);
  });
  it("a mission lists its days but never counts one; a single-day leave is one row", () => {
    expect(leaveDayRows(leave({ type: "mission", from: "2026-12-02", to: "2026-12-03" }), kindOf).every((r) => !r.counted)).toBe(true);
    expect(leaveDayRows(leave({ from: "2026-12-14", to: "2026-12-14" }), kindOf)).toHaveLength(1);
  });
  it("the days counted match the balance's own count for the request", async () => {
    const { requestDays } = await import("@/lib/leave-balance");
    const l = leave({ from: "2026-12-01", to: "2026-12-12" });
    expect(leaveDayRows(l, kindOf).filter((r) => r.counted).length).toBe(requestDays("2026-12-01", "2026-12-12", kindOf));
  });
  it("a month view keeps only that month, oldest day first, then by employee", () => {
    const rows = [
      ...leaveDayRows(leave({ id: "A", employeeId: "E2", from: "2026-11-30", to: "2026-12-02" }), kindOf),
      ...leaveDayRows(leave({ id: "B", employeeId: "E1", from: "2026-12-02", to: "2026-12-03" }), kindOf),
    ];
    const dec = rowsOfMonth(rows, "2026-12");
    expect(dec.map((r) => `${r.date}/${r.employeeId}`)).toEqual(["2026-12-01/E2", "2026-12-02/E1", "2026-12-02/E2", "2026-12-03/E1"]);
    expect(rowsOfMonth(rows, "2026-11").map((r) => r.date)).toEqual(["2026-11-30"]);
  });
  it("renders one row per day, with the weekday, the kind of day and the counted total (Arabic and English)", () => {
    const rows = leaveDayRows(leave({ from: "2026-12-03", to: "2026-12-04" }), kindOf);
    const employees = [{ id: "E1", name: "أحمد علي", employeeNumber: "EMP-1" }];
    const html = (loc: "ar" | "en") => renderToStaticMarkup(
      <LocaleProvider locale={loc} dictionary={loc === "ar" ? ar : en}>
        <LeaveDaysView rows={rows} employees={employees} defaultMonth="2026-12" />
      </LocaleProvider>,
    );
    const a = html("ar");
    expect(a.match(/data-testid="leave-day-row"/g)).toHaveLength(2);
    expect(a).toContain("الخميس");
    expect(a).toContain(ar.leaves.dayView.kinds.weekly_off);
    expect(a).toContain("1 يوم محسوب");
    expect(html("en")).toContain("Thursday");
  });
});
