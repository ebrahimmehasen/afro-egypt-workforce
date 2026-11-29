// Who a message is for. Pure: the page and the action both load the employees, this decides who is reached.

export type AudienceKind = "all" | "department" | "category" | "employee";
export const AUDIENCE_KINDS: readonly AudienceKind[] = ["all", "department", "category", "employee"];

export interface AudienceEmployee {
  id: string;
  name: string;
  phone: string | null;
  departmentId: string;
  /** the pay type: the employee's category */
  categoryId: string | null;
  status: "active" | "on_leave" | "terminated";
}

export interface ResolvedAudience {
  recipients: { id: string; name: string; phone: string }[];
  /** in the audience but with no usable phone number */
  withoutPhone: { id: string; name: string }[];
}

export function isAudienceKind(v: string): v is AudienceKind {
  return (AUDIENCE_KINDS as readonly string[]).includes(v);
}

export function normalizePhone(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[\s\-()]/g, "");
  return /^\+?\d{8,15}$/.test(digits) ? digits : null;
}

/** Terminated employees are never messaged. "employee" needs an id, department/category need theirs; "all" ignores it. */
export function resolveAudience(kind: AudienceKind, ref: string, employees: AudienceEmployee[]): ResolvedAudience {
  const inAudience = employees.filter((e) => {
    if (e.status === "terminated") return false;
    if (kind === "all") return true;
    if (!ref) return false;
    if (kind === "department") return e.departmentId === ref;
    if (kind === "category") return e.categoryId === ref;
    return e.id === ref;
  });
  const recipients: ResolvedAudience["recipients"] = [];
  const withoutPhone: ResolvedAudience["withoutPhone"] = [];
  const seen = new Set<string>();
  for (const e of inAudience) {
    const phone = normalizePhone(e.phone);
    if (!phone) withoutPhone.push({ id: e.id, name: e.name });
    else if (!seen.has(phone)) {
      seen.add(phone);
      recipients.push({ id: e.id, name: e.name, phone });
    }
  }
  return { recipients, withoutPhone };
}

export const MAX_SMS_BODY = 640;
export const STARTER_SMS_TEMPLATES: { title: string; body: string }[] = [
  { title: "إجازة رسمية", body: "تنويه من الإدارة: يوم الإجازة الرسمية القادمة لا يوجد عمل. كل عام وأنتم بخير." },
  { title: "تذكير بالحضور", body: "تذكير: الالتزام بمواعيد الحضور والانصراف. شكرًا لتعاونكم." },
  { title: "تنويه عام", body: "تنويه من الإدارة: برجاء مراجعة الإدارة بخصوص ورقة مطلوبة في ملفك." },
];
