import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDb } from "@/lib/data";
import { getDictionary } from "@/lib/i18n";
import { today } from "@/lib/today";
import { dayStr } from "@/lib/serialize";
import type { AdminExtras } from "@/lib/assistant/admin-tools";
import type { ModulesData } from "@/lib/assistant/module-tools";

/** How many of the latest absence charges the assistant snapshot reads; hitting it is reported to the assistant. */
const ABSENCE_DEDUCTION_CAP = 400;
import { saveDraft } from "@/lib/assistant/drafts";
import { runServerTool } from "@/lib/assistant/server-tools";
import { handleToolRequest } from "@/lib/assistant/tool-endpoint";
import type { Store } from "@/lib/store";

// Not a page and not for browsers: the assistant's tool process calls this with a short-lived signed token (see
// tool-token.ts). It sits under /api, which the middleware leaves alone, so it does its own checking.
export const dynamic = "force-dynamic";

/** Room for the text of a whole document the assistant writes (make_file). */
const MAX_BODY_BYTES = 2_000_000;
const STORE_CACHE_MS = 20_000;

// One question makes several tool calls in a row; they share a read of the database for a few seconds.
let cached: { at: number; db: Promise<Store> } | null = null;
function loadStore(): Promise<Store> {
  if (!cached || Date.now() - cached.at > STORE_CACHE_MS) {
    const db = getDb();
    const entry = { at: Date.now(), db };
    cached = entry;
    db.catch(() => {
      if (cached === entry) cached = null;
    });
  }
  return cached.db;
}


const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const iso = (d: Date | null) => d?.toISOString() ?? null;

// The admin pages' own reading, trimmed to the latest rows and to plain values (never a password hash, a device
// key or the device's communication password).
async function readExtras(): Promise<AdminExtras> {
  const [changeRequests, workRequests, auditLog, users, holidays, devices, biometric] = await Promise.all([
    prisma.changeRequest.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.workRequest.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.auditLogEntry.findMany({ orderBy: { timestamp: "desc" }, take: 300 }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.holiday.findMany({ orderBy: { from: "desc" }, take: 60 }),
    prisma.device.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.biometricDeviceSettings.findFirst(),
  ]);
  return {
    changeRequests: changeRequests.map((r) => ({
      requestedBy: r.requestedBy,
      module: r.module,
      actionLabel: r.actionLabel,
      summary: r.summary,
      payload: r.payload,
      status: r.status,
      direct: r.direct,
      reviewedBy: r.reviewedBy,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: iso(r.reviewedAt),
    })),
    workRequests: workRequests.map((r) => ({
      type: r.type,
      date: dayStr(r.date),
      fromTime: r.fromTime,
      toTime: r.toTime,
      details: r.details,
      employeeIds: asStrings(r.employeeIds),
      status: r.status,
      requestedBy: r.requestedBy,
      decidedBy: r.decidedBy,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
    })),
    auditLog: auditLog.map((e) => ({ userName: e.userName, action: e.action, module: e.module, oldValue: e.oldValue, newValue: e.newValue, reason: e.reason, timestamp: e.timestamp.toISOString() })),
    users: users.map((u) => ({
      name: u.name,
      email: u.email,
      role: u.role,
      active: u.active,
      permissions: asStrings(u.permissions),
      directEdit: u.directEdit,
      employeeId: u.employeeId,
      departmentIds: asStrings(u.departmentIds),
      lastLoginAt: iso(u.lastLoginAt),
      createdAt: u.createdAt.toISOString(),
    })),
    holidays: holidays.map((h) => ({ name: h.name, from: dayStr(h.from), to: dayStr(h.to) })),
    devices: devices.map((d) => ({ name: d.name, location: d.location, active: d.active })),
    biometric: biometric ? { ip: biometric.ip, port: biometric.port } : null,
    modules: await readModules(),
  };
}

// The newer modules, as plain values for the assistant's read-only tools. Never file keys or contents, photos, SMS recipient
// lists or password hashes; the latest rows only.
async function readModules(): Promise<ModulesData> {
  const [openings, applications, settings, fields, levels, changes, scale, reviews, templates, generated, smsTemplates, smsMessages, caseProofs, payTypes, schedules, absence, absenceDeds, users] = await Promise.all([
    prisma.jobOpening.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.jobApplication.findMany({ orderBy: { createdAt: "desc" }, take: 300, include: { documents: { select: { id: true, fileName: true, fieldKey: true }, orderBy: { createdAt: "asc" } } } }),
    prisma.recruitmentSettings.findFirst(),
    prisma.formField.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.jobLevel.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" } }),
    prisma.employeeLevelChange.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { jobLevel: true } }),
    prisma.evaluationScaleItem.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" } }),
    prisma.evaluationReview.findMany({ orderBy: { createdAt: "desc" }, take: 300, include: { scaleItem: true } }),
    prisma.documentTemplate.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.generatedDocument.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.smsTemplate.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.smsMessage.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { audience: true, audienceRef: true, body: true, recipientCount: true, withoutPhoneCount: true, status: true, createdBy: true, createdAt: true } }),
    prisma.caseProof.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { department: true } }),
    prisma.payType.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" } }),
    prisma.workSchedule.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" } }),
    prisma.absenceReview.findMany({ orderBy: { date: "desc" }, take: 200 }),
    prisma.deduction.findMany({ where: { type: "absence" }, orderBy: { date: "desc" }, take: ABSENCE_DEDUCTION_CAP, select: { employeeId: true, date: true, amount: true, reason: true, autoGenerated: true, voidedAt: true, editedAt: true } }),
    prisma.user.findMany({ where: { NOT: { role: "admin" } }, select: { name: true, role: true, headAccess: true } }),
  ]);
  const plain = <T extends Record<string, unknown>>(row: T): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (k === "id" || k === "deletedAt" || k === "createdAt" || k === "updatedAt" || k === "code") continue;
      out[k] = v instanceof Date ? v.toISOString() : v;
    }
    return out;
  };
  return {
    openings: openings.map((o) => ({ id: o.id, title: o.title, open: o.open, description: o.description, salaryMin: o.salaryMin, salaryMax: o.salaryMax, showSalary: o.showSalary, cvRequired: o.cvRequired })),
    applications: applications.map((x) => ({ id: x.id, jobOpeningId: x.jobOpeningId, otherJobTitle: x.otherJobTitle, fullName: x.fullName, phone: x.phone, email: x.email, nationalId: x.nationalId, city: x.city, education: x.education, experience: x.experience, expectedSalary: x.expectedSalary, status: x.status, note: x.note, files: x.documents.map((d) => ({ id: d.id, name: d.fileName, field: d.fieldKey })), createdAt: x.createdAt.toISOString() })),
    allowOtherJob: settings?.allowOtherJob ?? false,
    cvAiSummary: settings?.cvAiSummary ?? false,
    formFields: fields.map((f) => ({ key: f.key, labelAr: f.labelAr, labelEn: f.labelEn, type: f.type, required: f.required, visible: f.visible, builtin: f.builtin })),
    jobLevels: levels.map((l) => ({ id: l.id, name: l.name })),
    levelChanges: changes.map((c) => ({ employeeId: c.employeeId, level: c.jobLevel.name, reason: c.reason, by: c.changedByName, at: c.createdAt.toISOString() })),
    scale: scale.map((s) => ({ id: s.id, label: s.label })),
    reviews: reviews.map((r) => ({ employeeId: r.employeeId, period: r.periodLabel, scale: r.scaleItem.label, comment: r.comment, by: r.createdByName, at: r.createdAt.toISOString() })),
    templates: templates.map((t) => ({ title: t.title, active: t.active, bodyChars: t.body.length, body: t.body.slice(0, 1200) })),
    generatedDocuments: generated.map((d) => ({ employeeId: d.employeeId, title: d.title, by: d.createdBy, at: d.createdAt.toISOString(), body: d.body.slice(0, 1200) })),
    smsTemplates: smsTemplates.map((t) => ({ title: t.title, body: t.body })),
    smsMessages: smsMessages.map((s) => ({ audience: s.audience, audienceRef: s.audienceRef, body: s.body, recipientCount: s.recipientCount, withoutPhoneCount: s.withoutPhoneCount, status: s.status, by: s.createdBy, at: s.createdAt.toISOString() })),
    caseProofs: caseProofs.map((c) => ({ employeeId: c.employeeId, department: c.department.name, severity: c.severity, lossPercent: c.estimatedLossPercent, status: c.status, text: c.finalText ?? c.aiDraft, by: c.createdByName, at: c.createdAt.toISOString() })),
    payTypes: payTypes.map((p) => plain(p)),
    workSchedules: schedules.map((w) => plain(w)),
    absenceReviews: absence.map((r) => ({ employeeId: r.employeeId, date: dayStr(r.date), note: r.note })),
    absenceDeductionsTruncated: absenceDeds.length >= ABSENCE_DEDUCTION_CAP,
    absenceDeductionsOldest: absenceDeds.length ? dayStr(absenceDeds[absenceDeds.length - 1].date) : null,
    absenceDeductions: absenceDeds.map((d) => ({ employeeId: d.employeeId, date: dayStr(d.date), amount: d.amount, reason: d.reason, autoGenerated: d.autoGenerated, voided: d.voidedAt != null, edited: d.editedAt != null })),
    headAccess: users.filter((u) => u.headAccess).map((u) => ({ userName: u.name, role: u.role, settings: u.headAccess as Record<string, unknown> })),
  };
}

let cachedExtras: { at: number; value: Promise<AdminExtras> } | null = null;
function loadExtras(): Promise<AdminExtras> {
  if (!cachedExtras || Date.now() - cachedExtras.at > STORE_CACHE_MS) {
    const entry = { at: Date.now(), value: readExtras() };
    cachedExtras = entry;
    entry.value.catch(() => {
      if (cachedExtras === entry) cachedExtras = null;
    });
  }
  return cachedExtras.value;
}

export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  const body = await req.json().catch(() => null);

  const reply = await handleToolRequest(req.headers.get("authorization"), body, {
    loadUser: async (uid) => {
      const row = await prisma.user.findUnique({ where: { id: uid }, select: { role: true, active: true } });
      return row ? { role: row.role, active: row.active } : null;
    },
    loadStore,
    loadExtras,
    saveDraft,
    runServerTool,
    dictionary: getDictionary,
    today,
  });
  return NextResponse.json(reply.json, { status: reply.status });
}
