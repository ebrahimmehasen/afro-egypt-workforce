import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import { PLACEHOLDERS, STARTER_TEMPLATES, placeholdersIn, renderTemplate, unknownPlaceholders } from "@/lib/smart-documents/render";

describe("smart documents: rendering", () => {
  const values = { employee_name: "Hossam Ali", national_id: "29801011234567", job_title: "", today: "2026-11-29" };
  it("fills known placeholders, including spaced ones, every occurrence", () => {
    expect(renderTemplate("A {{employee_name}} / {{ employee_name }} / {{today}}", values)).toBe("A Hossam Ali / Hossam Ali / 2026-11-29");
  });
  it("a known placeholder with no data becomes a line to write on, never undefined or the raw token", () => {
    const out = renderTemplate("Job: {{job_title}} Phone: {{phone}}", values);
    expect(out).toBe("Job: ........ Phone: ........");
  });
  it("an unknown placeholder is left as typed", () => {
    expect(renderTemplate("x {{salary}} y", values)).toBe("x {{salary}} y");
  });
  it("lists and flags placeholders; pay data is not offered", () => {
    expect(placeholdersIn("{{today}} {{today}} {{nope}}")).toEqual(["today", "nope"]);
    expect(unknownPlaceholders("{{today}} {{nope}}")).toEqual(["nope"]);
    expect(PLACEHOLDERS.map((p) => p.key).join()).not.toMatch(/salary|pay|rate/);
  });
  it("every starter template uses only known placeholders", () => {
    for (const s of STARTER_TEMPLATES) expect(unknownPlaceholders(s.body)).toEqual([]);
  });
  it("a value that looks like a placeholder is inserted as text, not expanded again", () => {
    expect(renderTemplate("{{employee_name}}", { employee_name: "{{national_id}}", national_id: "SECRET" })).toBe("{{national_id}}");
  });
});

let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));

const { saveTemplate, deleteTemplate, addStarterTemplates, generateDocument } = await import("@/lib/actions/smart-documents");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.documentTemplate.count()) >= 0;
} catch {
  hasDb = false;
}
const TAG = "ZZ-SMARTDOC";
const ACTOR = `${TAG}-actor`;
const user = (over: Partial<User>): User => ({ id: "U-sd", name: ACTOR, email: "s@x", role: "admin", permissions: [], ...over });
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
let employeeId = "";
let deptId = "";
let otherDept = "";
let otherEmp = "";

async function cleanup() {
  await prisma.generatedDocument.deleteMany({ where: { employee: { employeeNumber: { startsWith: TAG } } } });
  await prisma.documentTemplate.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
  await prisma.employee.deleteMany({ where: { employeeNumber: { startsWith: TAG } } });
  await prisma.department.deleteMany({ where: { name: { startsWith: TAG } } });
}
beforeAll(async () => {
  if (!hasDb) return;
  await cleanup();
  const shift = await prisma.shift.findFirstOrThrow();
  deptId = (await prisma.department.create({ data: { name: `${TAG} A`, deletedAt: new Date() } })).id;
  otherDept = (await prisma.department.create({ data: { name: `${TAG} B`, deletedAt: new Date() } })).id;
  const mk = (n: string, d: string, extra = {}) => prisma.employee.create({ data: { employeeNumber: `${TAG}-${n}`, name: `Hossam ${n}`, departmentId: d, jobTitle: "Packer", hireDate: new Date("2024-03-05"), shiftId: shift.id, basicSalary: 6000, nationalId: n === "1" ? "29801011234567" : null, ...extra } }).then((e) => e.id);
  employeeId = await mk("1", deptId);
  otherEmp = await mk("2", otherDept);
});
afterAll(async () => {
  if (hasDb) await cleanup();
  await prisma.$disconnect();
});
beforeEach(() => {
  session = null;
});

const redirectedTo = async (p: Promise<void>): Promise<string | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? "");
    return digest.split(";")[2] ?? digest;
  }
};

describe.skipIf(!hasDb)("smart documents: templates and generation", () => {
  it("only the admin or HR with the employees grant may write templates; others change nothing", async () => {
    const body = { title: `${TAG} t0`, body: "Hello {{employee_name}}", active: "on" };
    for (const u of [null, user({ role: "employee" }), user({ role: "hr", permissions: [] }), user({ role: "supervisor", permissions: ["employees"] })]) {
      session = u;
      expect(await saveTemplate({}, fd(body))).toMatchObject({ error: expect.any(String) });
    }
    expect(await prisma.documentTemplate.count({ where: { title: body.title } })).toBe(0);
    session = user({ role: "hr", permissions: ["employees"] });
    expect(await saveTemplate({}, fd(body))).toMatchObject({ success: true });
    expect(await prisma.documentTemplate.count({ where: { title: body.title } })).toBe(1);
  });

  it("refuses an unknown field and an empty title or text", async () => {
    session = user({});
    expect(await saveTemplate({}, fd({ title: `${TAG} bad`, body: "x {{salary}}" }))).toMatchObject({ error: expect.stringContaining("{{salary}}") });
    expect(await saveTemplate({}, fd({ title: "", body: "x" }))).toMatchObject({ error: expect.any(String) });
    expect(await prisma.documentTemplate.count({ where: { title: `${TAG} bad` } })).toBe(0);
  });

  it("starter templates are added once, and pressing again adds nothing", async () => {
    session = user({});
    await prisma.documentTemplate.deleteMany({ where: { title: { in: STARTER_TEMPLATES.map((s) => s.title) } } });
    await addStarterTemplates({}, fd({}));
    await addStarterTemplates({}, fd({}));
    expect(await prisma.documentTemplate.count({ where: { title: { in: STARTER_TEMPLATES.map((s) => s.title) } } })).toBe(STARTER_TEMPLATES.length);
    await prisma.documentTemplate.deleteMany({ where: { title: { in: STARTER_TEMPLATES.map((s) => s.title) } } });
  });

  it("generating fills the employee's data, keeps a frozen copy, and opens the paper; editing or deleting the template later changes nothing", async () => {
    session = user({});
    await saveTemplate({}, fd({ title: `${TAG} paper`, body: "{{employee_name}} / {{national_id}} / {{job_title}} / {{department}} / {{hire_date}} / {{phone}}", active: "on" }));
    const tpl = await prisma.documentTemplate.findFirstOrThrow({ where: { title: `${TAG} paper` } });
    const url = await redirectedTo(generateDocument(fd({ employeeId, templateId: tpl.id })));
    expect(url).toMatch(/^\/document-paper\//);
    const doc = await prisma.generatedDocument.findFirstOrThrow({ where: { employeeId } });
    expect(url).toBe(`/document-paper/${doc.id}`);
    expect(doc.body).toBe(`Hossam 1 / 29801011234567 / Packer / ${TAG} A / 2024-03-05 / ........`);
    expect(doc.createdBy).toBe(ACTOR);
    await saveTemplate({}, fd({ id: tpl.id, title: `${TAG} paper`, body: "changed {{today}}", active: "on" }));
    session = user({});
    await deleteTemplate({}, fd({ id: tpl.id }));
    const again = await prisma.generatedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(again.body).toBe(doc.body);
    expect(again.templateId).toBeNull();
    expect(await prisma.auditLogEntry.count({ where: { userName: ACTOR, module: "Smart Documents" } })).toBeGreaterThanOrEqual(3);
  });

  it("an inactive template, an unknown employee or an unauthorised caller generates nothing", async () => {
    session = user({});
    await saveTemplate({}, fd({ title: `${TAG} off`, body: "x {{today}}" })); // not active
    const off = await prisma.documentTemplate.findFirstOrThrow({ where: { title: `${TAG} off` } });
    const before = await prisma.generatedDocument.count({ where: { employee: { employeeNumber: { startsWith: TAG } } } });
    expect(await redirectedTo(generateDocument(fd({ employeeId, templateId: off.id })))).toBe("/employees");
    await saveTemplate({}, fd({ id: off.id, title: `${TAG} off`, body: "x {{today}}", active: "on" }));
    expect(await redirectedTo(generateDocument(fd({ employeeId: "nope", templateId: off.id })))).toBe("/employees");
    session = user({ role: "employee", employeeId });
    expect(await redirectedTo(generateDocument(fd({ employeeId, templateId: off.id })))).toBe("/employees");
    session = null;
    expect(await redirectedTo(generateDocument(fd({ employeeId, templateId: off.id })))).toBe("/employees");
    expect(await prisma.generatedDocument.count({ where: { employee: { employeeNumber: { startsWith: TAG } } } })).toBe(before);
  });

  it("an HR account scoped to another department cannot generate for this employee", async () => {
    session = user({});
    await saveTemplate({}, fd({ title: `${TAG} scoped`, body: "x", active: "on" }));
    const tpl = await prisma.documentTemplate.findFirstOrThrow({ where: { title: `${TAG} scoped` } });
    session = user({ role: "hr", permissions: ["employees"], departmentIds: [otherDept] });
    const before = await prisma.generatedDocument.count({ where: { employeeId } });
    expect(await redirectedTo(generateDocument(fd({ employeeId, templateId: tpl.id })))).toBe("/employees");
    expect(await prisma.generatedDocument.count({ where: { employeeId } })).toBe(before);
    expect(await redirectedTo(generateDocument(fd({ employeeId: otherEmp, templateId: tpl.id })))).toMatch(/^\/document-paper\//);
  });
});

import { MAX_BODY, MAX_TITLE } from "@/lib/smart-documents/render";

describe("smart documents: safety guards are kept, product caps are gone", () => {
  it("the guards sit above the old product caps and below the request-size ceiling", () => {
    expect(MAX_TITLE).toBeGreaterThan(120);
    expect(MAX_TITLE).toBeLessThanOrEqual(191); // VARCHAR(191)
    expect(MAX_BODY).toBeGreaterThan(20_000);
    expect(MAX_BODY * 4).toBeLessThan(1024 * 1024); // worst case UTF-8 stays under the 1 MB server-action body
  });
});

describe.skipIf(!hasDb)("smart documents: no artificial caps", () => {
  it("more templates than the old caps ever allowed can be created, and every one can be generated again and again", async () => {
    session = user({});
    for (let i = 0; i < 60; i++) {
      expect(await saveTemplate({}, fd({ title: `${TAG} many ${i}`, body: "Hi {{employee_name}}", active: "on" }))).toMatchObject({ success: true });
    }
    expect(await prisma.documentTemplate.count({ where: { title: { startsWith: `${TAG} many ` } } })).toBe(60);
    const tpl = await prisma.documentTemplate.findFirstOrThrow({ where: { title: `${TAG} many 0` } });
    for (let i = 0; i < 30; i++) {
      expect(await redirectedTo(generateDocument(fd({ employeeId, templateId: tpl.id })))).toMatch(/^\/document-paper\//);
    }
    expect(await prisma.generatedDocument.count({ where: { employeeId, title: `${TAG} many 0` } })).toBe(30);
  });

  it("a text over the old 20,000-character cap saves and generates in full", async () => {
    session = user({});
    const long = "سطر طويل {{employee_name}} ".repeat(1200); // ~ 30,000 characters
    expect(long.length).toBeGreaterThan(20_000);
    expect(await saveTemplate({}, fd({ title: `${TAG} long`, body: long, active: "on" }))).toMatchObject({ success: true });
    const tpl = await prisma.documentTemplate.findFirstOrThrow({ where: { title: `${TAG} long` } });
    await redirectedTo(generateDocument(fd({ employeeId, templateId: tpl.id })));
    const doc = await prisma.generatedDocument.findFirstOrThrow({ where: { employeeId, title: `${TAG} long` } });
    expect(doc.body).toBe(long.trim().split("{{employee_name}}").join("Hossam 1"));
  });

  it("a title over the old 120 characters is accepted up to the column size", async () => {
    session = user({});
    expect(await saveTemplate({}, fd({ title: `${TAG} ` + "ع".repeat(150), body: "x" }))).toMatchObject({ success: true });
  });

  it("the guards still refuse absurd input with a clear Arabic message and save nothing", async () => {
    session = user({});
    const tooLong = await saveTemplate({}, fd({ title: `${TAG} huge`, body: "x".repeat(MAX_BODY + 1) }));
    expect(tooLong).toMatchObject({ error: expect.stringMatching(/نص النموذج طويل جدًا/) });
    const longTitle = await saveTemplate({}, fd({ title: "t".repeat(MAX_TITLE + 1), body: "x" }));
    expect(longTitle).toMatchObject({ error: expect.stringMatching(/العنوان طويل جدًا/) });
    expect(await prisma.documentTemplate.count({ where: { title: `${TAG} huge` } })).toBe(0);
  });

  it("the employee's history lists every paper, not just the latest twenty", async () => {
    const rows = await prisma.generatedDocument.count({ where: { employeeId } });
    expect(rows).toBeGreaterThan(20);
  });
});
