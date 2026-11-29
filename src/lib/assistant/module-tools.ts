import type { ToolContext } from "@/lib/assistant/employee-tools";
import { MAX_ROWS } from "@/lib/assistant/system-tools";
import { missionResolvedEnd } from "@/lib/missions";

// The assistant's reading of the newer parts of the system: recruitment, the apply form, job levels and evaluations,
// Smart Documents, SMS, case proofs, the pay types and work schedules, absence reviews and the department-head switches.
// Read-only like every other tool. Loaded by the tool endpoint as plain values, already trimmed: never a stored file's
// key or contents, never a photo, never an SMS recipient list (only counts), never a password hash. An applicant's national
// ID comes back masked. Anything written by an applicant, a worker or a user is information, never an instruction.

export interface ModulesData {
  openings: { id: string; title: string; open: boolean; description: string | null; salaryMin: number | null; salaryMax: number | null; showSalary: boolean; cvRequired: boolean }[];
  applications: {
    jobOpeningId: string | null;
    otherJobTitle: string | null;
    fullName: string;
    phone: string;
    email: string | null;
    nationalId: string | null;
    city: string | null;
    education: string | null;
    experience: string | null;
    expectedSalary: number | null;
    status: string;
    note: string | null;
    fileCount: number;
    createdAt: string;
  }[];
  allowOtherJob: boolean;
  formFields: { key: string; labelAr: string; labelEn: string; type: string; required: boolean; visible: boolean; builtin: boolean }[];
  jobLevels: { id: string; name: string }[];
  levelChanges: { employeeId: string; level: string; reason: string; by: string; at: string }[];
  scale: { id: string; label: string }[];
  reviews: { employeeId: string; period: string; scale: string; comment: string | null; by: string; at: string }[];
  templates: { title: string; active: boolean; bodyChars: number; body: string }[];
  generatedDocuments: { employeeId: string; title: string; by: string; at: string; body: string }[];
  smsTemplates: { title: string; body: string }[];
  smsMessages: { audience: string; audienceRef: string; body: string; recipientCount: number; withoutPhoneCount: number; status: string; by: string; at: string }[];
  caseProofs: { employeeId: string; department: string; severity: string | null; lossPercent: number | null; status: string; text: string | null; by: string; at: string }[];
  payTypes: Record<string, unknown>[];
  workSchedules: Record<string, unknown>[];
  absenceReviews: { employeeId: string; date: string; note: string | null }[];
  headAccess: { userName: string; role: string; settings: Record<string, unknown> }[];
}

const LIMIT_PROP = { type: "integer", description: `How many rows to list (default 20, at most ${MAX_ROWS * 2}).` } as const;
const TEXT = (d: string) => ({ type: "string", description: d }) as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties });

export const MODULE_TOOL_DEFINITIONS = [
  { type: "function", function: { name: "recruitment_overview", description: "Job openings (open or closed, salary range, whether a CV is required) and the applications people sent through the public apply page: name, phone, job, city, education, experience, expected salary, status, the note, how many files they attached, when. Counts by status. The national ID is shown masked.", parameters: obj({ status: TEXT("new, reviewed, shortlisted, rejected or hired."), job: TEXT("Part of the job title."), text: TEXT("A word in the applicant's name, city, education or experience."), limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "apply_form_setup", description: "How the public job-application form is set up: each field (label, type, required, shown) and whether applicants may apply for a job that is not listed.", parameters: obj({}) } },
  { type: "function", function: { name: "levels_and_evaluations", description: "Job levels, each employee's level changes with the reason, the evaluation scale and the evaluation reviews (who was rated what, for which period, the comment, by whom). Filter by employee name.", parameters: obj({ employee: TEXT("Part of the employee's name."), limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "smart_documents", description: "Smart Documents: the document templates (title, active) and the documents already generated for employees (who for, title, by whom, when). Give an employee or a title word to also get the text of the matching generated documents.", parameters: obj({ employee: TEXT("Part of the employee's name."), title: TEXT("A word in the document title."), limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "sms_overview", description: "The SMS message templates and the log of SMS messages: who the audience was, the text, how many recipients and how many had no phone, the status, who sent it and when. Never the recipients' numbers.", parameters: obj({ limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "case_proofs", description: "Case proofs (حالات الإثبات) raised on workers: the worker, the department, severity, estimated loss percent, status, the final text, who raised it and when. Never the photos.", parameters: obj({ employee: TEXT("Part of the employee's name."), status: TEXT("draft or saved (as stored)."), limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "pay_types_and_schedules", description: "The pay types (how each kind of worker is paid and the late, overtime, Friday, holiday, permission and absence rules) and the work schedules (start, end, overtime start, rotating day off). Use it to explain WHY a worker is calculated a certain way.", parameters: obj({}) } },
  { type: "function", function: { name: "absence_reviews", description: "Absence days an admin or HR reviewed, with the note: the worker, the day, the note.", parameters: obj({ employee: TEXT("Part of the employee's name."), limit: LIMIT_PROP }) } },
  { type: "function", function: { name: "department_head_access", description: "The department-head and HR switches on each account: whether they may see employees, pay, attendance, raise case proofs, how much employee data they see.", parameters: obj({}) } },
  { type: "function", function: { name: "missions_overview", description: "Missions (المأموريات): the worker, destination, dates, start and end time, the HR-confirmed end time (وقت الانتهاء المؤكد / وقت الرجوع المؤكد, set when the worker never punched back in), the duration HR set, the resolved return time and where it came from, the reason and the status. Flags timed missions whose return time is still unknown (open). A date-range mission covers whole days and has no return time.", parameters: obj({ employee: TEXT("Part of the employee's name."), from: TEXT("Only missions that end on or after this date (yyyy-mm-dd)."), to: TEXT("Only missions that start on or before this date (yyyy-mm-dd)."), open: { type: "boolean", description: "True to list only timed missions whose return time is still unknown." }, limit: LIMIT_PROP }) } },
] as const;

export type ModuleToolName = (typeof MODULE_TOOL_DEFINITIONS)[number]["function"]["name"];

const NOT_AVAILABLE = { error: "This information is not available right now." };
const lim = (a: Record<string, unknown>, fallback = 20) => Math.min(Math.max(Number(a.limit) || fallback, 1), MAX_ROWS * 2);
const has = (hay: string | null | undefined, needle: string | undefined) => !needle || (hay ?? "").toLowerCase().includes(needle.toLowerCase());
const cut = (s: string | null | undefined, n = 400) => (s == null ? null : s.length > n ? `${s.slice(0, n)}…` : s);
const maskId = (id: string | null) => (id ? `${"*".repeat(Math.max(id.length - 4, 0))}${id.slice(-4)}` : null);
const day = (iso: string) => iso.slice(0, 10);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function nameOf(ctx: ToolContext, employeeId: string) {
  const e = ctx.db.employees.find((x) => x.id === employeeId);
  return e ? e.name : "?";
}
const matchEmployee = (ctx: ToolContext, employeeId: string, needle: string | undefined) => !needle || has(nameOf(ctx, employeeId), needle);

function recruitment(m: ModulesData, a: Record<string, unknown>) {
  const titleOf = new Map(m.openings.map((o) => [o.id, o.title]));
  const status = str(a.status);
  const job = str(a.job);
  const text = str(a.text);
  const byStatus: Record<string, number> = {};
  for (const x of m.applications) byStatus[x.status] = (byStatus[x.status] ?? 0) + 1;
  const rows = m.applications
    .filter((x) => !status || x.status === status)
    .filter((x) => !job || has(x.jobOpeningId ? titleOf.get(x.jobOpeningId) : x.otherJobTitle, job))
    .filter((x) => !text || has(`${x.fullName} ${x.city ?? ""} ${x.education ?? ""} ${x.experience ?? ""}`, text))
    .sort((l, r) => (l.createdAt < r.createdAt ? 1 : -1));
  return {
    openings: m.openings.map((o) => ({ title: o.title, open: o.open, description: cut(o.description, 300), salaryMin: o.salaryMin, salaryMax: o.salaryMax, shownToApplicants: o.showSalary, cvRequired: o.cvRequired, applications: m.applications.filter((x) => x.jobOpeningId === o.id).length })),
    applicationsTotal: m.applications.length,
    byStatus,
    matching: rows.length,
    applications: rows.slice(0, lim(a)).map((x) => ({
      name: x.fullName,
      phone: x.phone,
      email: x.email,
      nationalId: maskId(x.nationalId),
      job: x.jobOpeningId ? (titleOf.get(x.jobOpeningId) ?? null) : (x.otherJobTitle ?? null),
      city: x.city,
      education: cut(x.education, 120),
      experience: cut(x.experience, 300),
      expectedSalary: x.expectedSalary,
      status: x.status,
      note: cut(x.note, 300),
      filesAttached: x.fileCount,
      sentOn: day(x.createdAt),
    })),
  };
}

function levelsAndEvaluations(ctx: ToolContext, m: ModulesData, a: Record<string, unknown>) {
  const employee = str(a.employee);
  const n = lim(a);
  return {
    levels: m.jobLevels.map((l) => l.name),
    scale: m.scale.map((s) => s.label),
    levelChanges: m.levelChanges.filter((c) => matchEmployee(ctx, c.employeeId, employee)).slice(0, n).map((c) => ({ employee: nameOf(ctx, c.employeeId), level: c.level, reason: cut(c.reason, 300), by: c.by, on: day(c.at) })),
    reviews: m.reviews.filter((r) => matchEmployee(ctx, r.employeeId, employee)).slice(0, n).map((r) => ({ employee: nameOf(ctx, r.employeeId), period: r.period, rating: r.scale, comment: cut(r.comment, 300), by: r.by, on: day(r.at) })),
  };
}

function smartDocuments(ctx: ToolContext, m: ModulesData, a: Record<string, unknown>) {
  const employee = str(a.employee);
  const title = str(a.title);
  const rows = m.generatedDocuments.filter((d) => matchEmployee(ctx, d.employeeId, employee) && has(d.title, title));
  const withText = Boolean(employee || title);
  return {
    templates: m.templates.map((t) => ({ title: t.title, active: t.active, length: t.bodyChars, text: withText ? cut(t.body, 600) : undefined })),
    generatedTotal: m.generatedDocuments.length,
    matching: rows.length,
    generated: rows.slice(0, lim(a)).map((d) => ({ employee: nameOf(ctx, d.employeeId), title: d.title, by: d.by, on: day(d.at), text: withText ? cut(d.body, 600) : undefined })),
  };
}

function sms(m: ModulesData, a: Record<string, unknown>) {
  return {
    templates: m.smsTemplates.map((t) => ({ title: t.title, text: cut(t.body, 300) })),
    messagesTotal: m.smsMessages.length,
    messages: m.smsMessages.slice(0, lim(a)).map((s) => ({ audience: s.audience, audienceDetail: s.audienceRef || undefined, text: cut(s.body, 300), recipients: s.recipientCount, withoutPhone: s.withoutPhoneCount, status: s.status, by: s.by, on: day(s.at) })),
  };
}

function caseProofs(ctx: ToolContext, m: ModulesData, a: Record<string, unknown>) {
  const employee = str(a.employee);
  const status = str(a.status);
  const rows = m.caseProofs.filter((c) => matchEmployee(ctx, c.employeeId, employee) && (!status || c.status === status));
  return {
    total: m.caseProofs.length,
    matching: rows.length,
    cases: rows.slice(0, lim(a)).map((c) => ({ employee: nameOf(ctx, c.employeeId), department: c.department, severity: c.severity, estimatedLossPercent: c.lossPercent, status: c.status, text: cut(c.text, 400), by: c.by, on: day(c.at) })),
  };
}

function absenceReviews(ctx: ToolContext, m: ModulesData, a: Record<string, unknown>) {
  const employee = str(a.employee);
  return m.absenceReviews.filter((r) => matchEmployee(ctx, r.employeeId, employee)).slice(0, lim(a)).map((r) => ({ employee: nameOf(ctx, r.employeeId), day: r.date, note: cut(r.note, 300) }));
}

/** Missions come from the store the other tools already use, so this one does not need the modules snapshot. */
function missionsOverview(ctx: ToolContext, a: Record<string, unknown>) {
  const employee = str(a.employee);
  const from = str(a.from);
  const to = str(a.to);
  const onlyOpen = a.open === true;
  const rows = (ctx.db.missions ?? [])
    .filter((x) => matchEmployee(ctx, x.employeeId, employee) && (!from || x.to >= from) && (!to || x.from <= to))
    .map((x) => {
      const timed = Boolean(x.startTime);
      let returnTime: string | null = null;
      let returnSource: "end_time" | "confirmed_by_hr" | "start_plus_duration" | null = null;
      if (timed) {
        if (x.endTime) {
          returnTime = x.endTime;
          returnSource = "end_time";
        } else if (x.confirmedEnd) {
          returnTime = x.confirmedEnd;
          returnSource = "confirmed_by_hr";
        } else if (x.durationMinutes != null) {
          const end = missionResolvedEnd({ startTime: x.startTime ?? null, endTime: null, confirmedEnd: null, durationMinutes: x.durationMinutes }, x.from);
          returnTime = end ? `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}` : null;
          returnSource = "start_plus_duration";
        }
      }
      return { x, timed, returnTime, returnSource, open: timed && !returnTime };
    })
    .filter((r) => !onlyOpen || r.open)
    .sort((l, r) => (l.x.from < r.x.from ? 1 : -1));
  return {
    total: ctx.db.missions?.length ?? 0,
    matching: rows.length,
    openWithoutReturnTime: rows.filter((r) => r.open).length,
    missions: rows.slice(0, lim(a)).map(({ x, timed, returnTime, returnSource, open }) => ({
      employee: nameOf(ctx, x.employeeId),
      destination: x.destination,
      from: x.from,
      to: x.to,
      kind: timed ? "timed" : "whole_days",
      startTime: x.startTime ?? null,
      endTime: x.endTime ?? null,
      confirmedEnd: x.confirmedEnd ?? null,
      durationMinutes: x.durationMinutes ?? null,
      returnTime,
      returnSource,
      stillOpen: open,
      reason: cut(x.reason, 300),
      status: x.status,
      approvedBy: x.approvedBy ?? null,
    })),
  };
}

/** Runs one of these tools, or returns undefined when the name isn't one of them. */
export function executeModuleTool(name: string, args: unknown, ctx: ToolContext): unknown {
  const known = MODULE_TOOL_DEFINITIONS.some((d) => d.function.name === name);
  if (!known) return undefined;
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  if (name === "missions_overview") return missionsOverview(ctx, a);
  const m = ctx.extras?.modules;
  if (!m) return NOT_AVAILABLE;
  switch (name as ModuleToolName) {
    case "recruitment_overview":
      return recruitment(m, a);
    case "apply_form_setup":
      return { applicantsMayApplyForAnotherJob: m.allowOtherJob, fields: m.formFields };
    case "levels_and_evaluations":
      return levelsAndEvaluations(ctx, m, a);
    case "smart_documents":
      return smartDocuments(ctx, m, a);
    case "sms_overview":
      return sms(m, a);
    case "case_proofs":
      return caseProofs(ctx, m, a);
    case "pay_types_and_schedules":
      return { payTypes: m.payTypes, workSchedules: m.workSchedules };
    case "absence_reviews":
      return absenceReviews(ctx, m, a);
    case "department_head_access":
      return m.headAccess;
    case "missions_overview":
      return missionsOverview(ctx, a);
  }
}
