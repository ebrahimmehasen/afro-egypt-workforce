// The SMS an employee gets after a decision about their own request. Pure: the templates are rows an admin edits on
// /settings (each one a switch, off by default), and the text only carries {placeholders}. No sending happens here.

export const APPROVAL_SMS_EVENTS = ["leave_approved", "leave_rejected", "overtime_approved", "overtime_rejected"] as const;
export type ApprovalSmsEvent = (typeof APPROVAL_SMS_EVENTS)[number];

export const isApprovalSmsEvent = (v: string): v is ApprovalSmsEvent => (APPROVAL_SMS_EVENTS as readonly string[]).includes(v);

/** Placeholders a template may use; anything else is left as written. */
export const APPROVAL_SMS_PLACEHOLDERS = ["name", "type", "from", "to", "hours", "by"] as const;

/** Shown in Settings until an admin saves their own wording (never used to send while the row is off). */
export const DEFAULT_APPROVAL_SMS: Record<ApprovalSmsEvent, string> = {
  leave_approved: "{name}، تمت الموافقة على طلب ({type}) من {from} إلى {to}.",
  leave_rejected: "{name}، تم رفض طلب ({type}) من {from} إلى {to}.",
  overtime_approved: "{name}، تمت الموافقة على الإضافي ({hours} ساعة).",
  overtime_rejected: "{name}، تم رفض طلب الإضافي ({hours} ساعة).",
};

export const MAX_APPROVAL_SMS = 320;

export function renderApprovalSms(body: string, vars: Partial<Record<(typeof APPROVAL_SMS_PLACEHOLDERS)[number], string | number>>): string {
  return body.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars && vars[key as keyof typeof vars] != null ? String(vars[key as keyof typeof vars]) : whole)).slice(0, MAX_APPROVAL_SMS);
}

export type ApprovalSmsPlan = { action: "skip"; reason: "template_off" | "no_template" | "no_phone" } | { action: "log"; body: string; phone: string };

/** Decides what to do after a decision: nothing (no template, switched off, employee without a usable phone) or one message. */
export function planApprovalSms(
  template: { body: string; enabled: boolean } | null | undefined,
  phone: string | null | undefined,
  vars: Parameters<typeof renderApprovalSms>[1],
): ApprovalSmsPlan {
  if (!template) return { action: "skip", reason: "no_template" };
  if (!template.enabled) return { action: "skip", reason: "template_off" };
  const digits = (phone ?? "").replace(/[\s\-()]/g, "");
  if (!/^\+?\d{8,15}$/.test(digits)) return { action: "skip", reason: "no_phone" };
  return { action: "log", body: renderApprovalSms(template.body, vars), phone: digits };
}
