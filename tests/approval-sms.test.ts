import { describe, expect, it } from "vitest";
import { DEFAULT_APPROVAL_SMS, planApprovalSms, renderApprovalSms, isApprovalSmsEvent } from "@/lib/sms/approval";

describe("approval SMS", () => {
  const vars = { name: "أحمد", type: "سنوية", from: "2026-12-03", to: "2026-12-05" };
  it("fills the placeholders and leaves unknown ones as written", () => {
    expect(renderApprovalSms("{name}: {type} {from} {to} {nope}", vars)).toBe("أحمد: سنوية 2026-12-03 2026-12-05 {nope}");
  });
  it("sends nothing when there is no template, it is switched off, or the employee has no usable phone", () => {
    expect(planApprovalSms(null, "01012345678", vars)).toEqual({ action: "skip", reason: "no_template" });
    expect(planApprovalSms({ body: "x", enabled: false }, "01012345678", vars)).toEqual({ action: "skip", reason: "template_off" });
    expect(planApprovalSms({ body: "x", enabled: true }, "abc", vars)).toEqual({ action: "skip", reason: "no_phone" });
    expect(planApprovalSms({ body: "x", enabled: true }, null, vars)).toEqual({ action: "skip", reason: "no_phone" });
  });
  it("plans one logged message when on and the phone is usable", () => {
    expect(planApprovalSms({ body: DEFAULT_APPROVAL_SMS.leave_approved, enabled: true }, "0101 234 5678", vars)).toEqual({
      action: "log",
      body: "أحمد، تمت الموافقة على طلب (سنوية) من 2026-12-03 إلى 2026-12-05.",
      phone: "01012345678",
    });
  });
  it("knows its event keys", () => {
    expect(isApprovalSmsEvent("leave_approved")).toBe(true);
    expect(isApprovalSmsEvent("leave_deleted")).toBe(false);
  });
});
