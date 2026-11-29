import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import { AudienceEmployee, normalizePhone, resolveAudience, STARTER_SMS_TEMPLATES, MAX_SMS_BODY } from "@/lib/sms/audience";
import { smsProviderState } from "@/lib/sms/config";

const emp = (o: Partial<AudienceEmployee> & { id: string }): AudienceEmployee => ({ name: o.id, phone: "01012345678", departmentId: "d1", categoryId: "c1", status: "active", ...o });

describe("sms: audience", () => {
  const all = [emp({ id: "a" }), emp({ id: "b", departmentId: "d2", categoryId: "c2" }), emp({ id: "c", phone: null }), emp({ id: "t", status: "terminated" }), emp({ id: "dup", phone: "01012345678" })];
  it("all: everyone not terminated with a phone; duplicates of a number counted once; missing phone listed", () => {
    const r = resolveAudience("all", "", all);
    expect(r.recipients.map((x) => x.id)).toEqual(["a"]);
    expect(r.withoutPhone.map((x) => x.id)).toEqual(["c"]);
  });
  it("department, category and employee pick exactly theirs", () => {
    const e = [emp({ id: "a", phone: "01011111111" }), emp({ id: "b", phone: "01022222222", departmentId: "d2", categoryId: "c2" })];
    expect(resolveAudience("department", "d2", e).recipients.map((x) => x.id)).toEqual(["b"]);
    expect(resolveAudience("category", "c1", e).recipients.map((x) => x.id)).toEqual(["a"]);
    expect(resolveAudience("employee", "b", e).recipients.map((x) => x.id)).toEqual(["b"]);
  });
  it("a non-all audience without a reference reaches nobody; a terminated employee is never reached", () => {
    expect(resolveAudience("department", "", all).recipients).toEqual([]);
    expect(resolveAudience("employee", "t", all).recipients).toEqual([]);
  });
  it("phone normalisation", () => {
    expect(normalizePhone("010 1234-5678")).toBe("01012345678");
    expect(normalizePhone("+20 10 1234 5678")).toBe("+201012345678");
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
  it("starter templates fit the length limit", () => {
    for (const t of STARTER_SMS_TEMPLATES) expect(t.body.length).toBeLessThanOrEqual(MAX_SMS_BODY);
  });
});

describe("sms: provider state (nothing is wired, so nothing can send)", () => {
  it("no provider: off", () => expect(smsProviderState({}).configured).toBe(false));
  it("naming a provider and enabling it still sends nothing while no provider is wired in this build", () => {
    expect(smsProviderState({ SMS_PROVIDER: "twilio", SMS_ENABLED: "true" })).toMatchObject({ configured: false, reason: "no_provider" });
  });
});

let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
const { saveSmsTemplate, deleteSmsTemplate, addStarterSmsTemplates, sendSms } = await import("@/lib/actions/sms");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.smsTemplate.count()) >= 0;
} catch {
  hasDb = false;
}
const TAG = "ZZ-SMSTEST";
const user = (over: Partial<User>): User => ({ id: "U-sms", name: `${TAG}-actor`, email: "s@x", role: "admin", permissions: [], ...over });
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe.skipIf(!hasDb)("sms: actions (database)", () => {
  beforeEach(async () => {
    session = user({});
    await prisma.smsMessage.deleteMany({ where: { createdBy: `${TAG}-actor` } });
    await prisma.smsTemplate.deleteMany({ where: { title: { startsWith: TAG } } });
  });
  afterAll(async () => {
    await prisma.smsMessage.deleteMany({ where: { createdBy: `${TAG}-actor` } });
    await prisma.smsTemplate.deleteMany({ where: { title: { startsWith: TAG } } });
    await prisma.$disconnect();
  });
  it("a template saves, edits and deletes", async () => {
    expect((await saveSmsTemplate({}, fd({ title: `${TAG} one`, body: "hello" }))).success).toBe(true);
    const t = await prisma.smsTemplate.findFirstOrThrow({ where: { title: `${TAG} one` } });
    expect((await saveSmsTemplate({}, fd({ id: t.id, title: `${TAG} two`, body: "bye" }))).success).toBe(true);
    expect((await prisma.smsTemplate.findUniqueOrThrow({ where: { id: t.id } })).body).toBe("bye");
    expect((await deleteSmsTemplate({}, fd({ id: t.id }))).success).toBe(true);
    expect(await prisma.smsTemplate.count({ where: { id: t.id } })).toBe(0);
  });
  it("a caller without the employees grant is refused everywhere", async () => {
    session = user({ role: "hr", permissions: [] });
    expect((await saveSmsTemplate({}, fd({ title: `${TAG} x`, body: "b" }))).error).toBeTruthy();
    expect((await sendSms({}, fd({ audience: "all", body: "b" }))).error).toBeTruthy();
    expect((await addStarterSmsTemplates({}, fd({}))).error).toBeTruthy();
    expect(await prisma.smsMessage.count({ where: { createdBy: `${TAG}-actor` } })).toBe(0);
  });
  it("sending with no provider records a 'not_sent' log row and calls nothing", async () => {
    const withPhone = await prisma.employee.findFirst({ where: { deletedAt: null, status: { not: "terminated" }, phone: { not: null } } });
    if (!withPhone) return;
    const r = await sendSms({}, fd({ audience: "employee", ref: withPhone.id, body: "Official holiday notice" }));
    expect(r.success).toBeFalsy();
    expect(r.error).toBeTruthy();
    const row = await prisma.smsMessage.findFirstOrThrow({ where: { createdBy: `${TAG}-actor` } });
    expect(row.status).toBe("not_sent");
    expect(row.audience).toBe("employee");
  });
  it("validation: bad audience, empty body, missing reference", async () => {
    expect((await sendSms({}, fd({ audience: "nope", body: "x" }))).error).toBeTruthy();
    expect((await sendSms({}, fd({ audience: "all", body: "  " }))).error).toBeTruthy();
    expect((await sendSms({}, fd({ audience: "department", body: "x" }))).error).toBeTruthy();
    expect(await prisma.smsMessage.count({ where: { createdBy: `${TAG}-actor` } })).toBe(0);
  });
});
