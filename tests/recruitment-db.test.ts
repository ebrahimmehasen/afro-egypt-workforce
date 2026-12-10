import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { readFile, unlink, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import { ar } from "@/lib/i18n/dictionaries/ar";

/**
 * The public application form and what HR does with it, on real rows of the disposable TEST database (skipped anywhere
 * else: tests never use the production database, see tests/setup/db-guard.ts). The public submit: valid, missing fields,
 * bad type, oversize, honeypot, rate limit, a closed job, a hidden field, a custom question, salary shown only when HR says.
 * The internal side: only the admin and HR with the employees grant may edit jobs, the form, an application, or download a file.
 */
let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));

const { submitApplication } = await import("@/lib/recruitment/submit");
const { resetSubmissionLimits } = await import("@/lib/recruitment/rate-limit");
const { loadOpenJobs, loadFormConfig } = await import("@/lib/recruitment/data");
const { APPLICATION_STORAGE_ROOT } = await import("@/lib/recruitment/files");
const { RECRUITMENT_LIMITS: L } = await import("@/lib/recruitment/config");
const { updateApplication, saveJob, saveFormField, addFormQuestion, removeFormQuestion, moveFormField } = await import("@/lib/actions/recruitment");
const { GET: downloadDocument } = await import("@/app/api/applications/[id]/documents/[docId]/route");
const { POST: submitRoute } = await import("@/app/api/apply/route");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.jobOpening.count()) >= 0 && (await prisma.formField.count()) >= 0;
} catch {
  hasDb = false;
}

const TAG = "ZZ-RECRUIT";
const ACTOR = `${TAG}-actor`;
const user = (over: Partial<User>): User => ({ id: "U-rec", name: ACTOR, email: "r@x", role: "admin", permissions: [], ...over });
const admin = () => user({ role: "admin" });
const hrWithGrant = () => user({ role: "hr", permissions: ["employees"] });

const pdf = (extra = 10) => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, ...new Array(extra).fill(0x41)]);
const base = { fullName: "Hossam Ali", phone: "01012345678", education: "Diploma", nationalId: "29801011234567", birthDate: "1998-01-01", city: "Cairo" };
let phoneSeq = 0;
/** a fresh phone per call, so the duplicate-submission guard (same phone, same job, one day) never hides an ordinary test */
const freshPhone = () => `0100${String(1000000 + phoneSeq++)}`;
const submit = (jobId: string, values: Record<string, string> = {}, files: { fieldKey: string; name: string; type: string; bytes: Uint8Array }[] = [], over: { honeypot?: string; ip?: string } = {}) =>
  submitApplication({
    values: { job: jobId, ...base, phone: freshPhone(), ...values },
    // the CV is required by default: every ordinary submit carries one, unless a test passes its own
    files: files.some((f) => f.fieldKey === "cv") ? files : [{ fieldKey: "cv", name: "cv.pdf", type: "application/pdf", bytes: pdf() }, ...files],
    ip: over.ip ?? "203.0.113.7",
    honeypot: over.honeypot,
  });

let openJob = "";
let closedJob = "";
let salaryHiddenJob = "";
let salaryShownJob = "";
const storedKeys = new Set<string>();

async function cleanup() {
  const jobs = await prisma.jobOpening.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } });
  const docs = await prisma.applicationDocument.findMany({ where: { application: { jobOpeningId: { in: jobs.map((j) => j.id) } } } });
  for (const d of docs) storedKeys.add(d.storageKey);
  await prisma.jobApplication.deleteMany({ where: { jobOpeningId: { in: jobs.map((j) => j.id) } } });
  await prisma.jobOpening.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.formField.deleteMany({});
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
  for (const key of storedKeys) await unlink(path.join(APPLICATION_STORAGE_ROOT, key)).catch(() => undefined);
}

beforeAll(async () => {
  if (!hasDb) return;
  await cleanup();
  const mk = (title: string, over: Record<string, unknown>) => prisma.jobOpening.create({ data: { title: `${TAG} ${title}`, ...over } }).then((j) => j.id);
  openJob = await mk("open", { open: true });
  closedJob = await mk("closed", { open: false });
  salaryHiddenJob = await mk("salary hidden", { open: true, salaryMin: 5000, salaryMax: 7000, showSalary: false });
  salaryShownJob = await mk("salary shown", { open: true, salaryMin: 5000, salaryMax: 7000, showSalary: true });
});

afterAll(async () => {
  if (hasDb) await cleanup();
  await prisma.$disconnect();
});

beforeEach(() => {
  resetSubmissionLimits();
  session = null;
});

const applications = (jobId: string) => prisma.jobApplication.findMany({ where: { jobOpeningId: jobId }, include: { documents: true } });

describe.skipIf(!hasDb)("the public submit", () => {
  it("stores a valid application with its certificate: a random key under the private root, never the visitor's name", async () => {
    const r = await submit(openJob, { email: "h@x.com", city: "Cairo" }, [{ fieldKey: "certificates", name: "../../my cert <1>.pdf", type: "application/pdf", bytes: pdf() }]);
    expect(r).toEqual({ ok: true, stored: true });
    const [app] = await applications(openJob);
    expect(app).toMatchObject({ fullName: "Hossam Ali", email: "h@x.com", status: "new", education: "Diploma" });
    expect(app.documents).toHaveLength(2); // the CV and the certificate
    const doc = app.documents.find((x) => x.fieldKey === "certificates")!;
    expect(doc).toMatchObject({ mimeType: "application/pdf", fieldKey: "certificates", size: pdf().length });
    expect(doc.fileName).not.toMatch(/[\\/<>]/);
    expect(doc.storageKey).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(doc.storageKey).not.toContain("cert");
    expect(existsSync(path.join(APPLICATION_STORAGE_ROOT, doc.storageKey))).toBe(true);
    expect(APPLICATION_STORAGE_ROOT.split(path.sep)).not.toContain("public");
    expect(await readFile(path.join(APPLICATION_STORAGE_ROOT, doc.storageKey))).toEqual(Buffer.from(pdf()));
  });

  it("creates no employee, user or login: one application row, and nothing else of that name", async () => {
    const name = "ZZ Applicant Probe";
    const apps = (await applications(openJob)).length;
    expect(await submit(openJob, { fullName: name, email: "probe@zz-recruit.example" })).toMatchObject({ ok: true });
    expect((await applications(openJob)).length).toBe(apps + 1);
    expect(await prisma.employee.count({ where: { name } })).toBe(0);
    expect(await prisma.user.count({ where: { OR: [{ name }, { email: "probe@zz-recruit.example" }] } })).toBe(0);
  });

  it("refuses missing required fields, and stores nothing", async () => {
    const count = (await applications(openJob)).length;
    const r = await submitApplication({ values: { job: openJob }, files: [], ip: "203.0.113.8" });
    expect(r).toMatchObject({ ok: false, status: 400, error: "invalid" });
    expect(!r.ok && r.fields).toMatchObject({ fullName: "required", phone: "required", education: "required" });
    expect((await applications(openJob)).length).toBe(count);
  });

  it("refuses a file that is not a pdf, jpg or png, and one that only claims to be: nothing stored, nothing on disk", async () => {
    const count = (await applications(openJob)).length;
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);
    expect(await submit(openJob, {}, [{ fieldKey: "certificates", name: "x.exe", type: "application/x-msdownload", bytes: exe }])).toMatchObject({ ok: false, status: 415, error: "fileType" });
    expect(await submit(openJob, {}, [{ fieldKey: "certificates", name: "x.pdf", type: "application/pdf", bytes: exe }])).toMatchObject({ ok: false, status: 415, error: "fileType" });
    expect((await applications(openJob)).length).toBe(count);
  });

  it("refuses an oversize file", async () => {
    const big = pdf(L.maxFileBytes);
    expect(await submit(openJob, {}, [{ fieldKey: "certificates", name: "big.pdf", type: "application/pdf", bytes: big }])).toMatchObject({ ok: false, status: 413, error: "fileSize" });
  });

  it("refuses too many files", async () => {
    const files = Array.from({ length: L.maxFiles + 1 }, (_, i) => ({ fieldKey: "certificates", name: `${i}.pdf`, type: "application/pdf", bytes: pdf() }));
    expect(await submit(openJob, {}, files)).toMatchObject({ ok: false, error: "tooManyFiles" });
  });

  it("the honeypot: a filled hidden field looks like success but stores nothing", async () => {
    const count = (await applications(openJob)).length;
    expect(await submit(openJob, {}, [], { honeypot: "http://spam.example" })).toEqual({ ok: true, stored: false });
    expect((await applications(openJob)).length).toBe(count);
  });

  it("the rate limit: one address gets a few, then 429; another address is unaffected", async () => {
    for (let i = 0; i < L.perIpLimit; i++) expect(await submit(openJob, {}, [], { ip: "198.51.100.1" })).toMatchObject({ ok: true });
    expect(await submit(openJob, {}, [], { ip: "198.51.100.1" })).toMatchObject({ ok: false, status: 429, error: "rateLimited" });
    expect(await submit(openJob, {}, [], { ip: "198.51.100.2" })).toMatchObject({ ok: true });
  });

  it("a closed job, or one that does not exist, cannot receive an application (and answers the same)", async () => {
    const closed = await submit(closedJob);
    const missing = await submit("no-such-job");
    expect(closed).toMatchObject({ ok: false, status: 422, error: "jobClosed" });
    expect(missing).toEqual(closed);
    expect(await applications(closedJob)).toEqual([]);
  });

  it("the route: an oversize body is refused before it is read, and an ordinary post works with no session at all", async () => {
    const huge = new Request("http://localhost/api/apply", { method: "POST", headers: { "content-length": String(L.maxRequestBytes + 1), "content-type": "multipart/form-data; boundary=x" }, body: "x" });
    expect((await submitRoute(huge as never)).status).toBe(413);

    const form = new FormData();
    form.set("job", openJob);
    for (const [k, v] of Object.entries(base)) form.set(k, v);
    form.set("cv", new Blob([pdf()], { type: "application/pdf" }), "cv.pdf");
    form.set("certificates", new Blob([pdf()], { type: "application/pdf" }), "cert.pdf");
    const res = await submitRoute(new Request("http://localhost/api/apply", { method: "POST", body: form, headers: { "x-forwarded-for": "192.0.2.50" } }) as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true }); // no id, no echo
  });
});

describe.skipIf(!hasDb)("a form HR has customised", () => {
  it("a hidden default field is rejected by the server, even if the browser posts it", async () => {
    await saveFieldAs(admin(), { key: "email", labelAr: "بريد", labelEn: "Email", visible: "", required: "" });
    const r = await submit(openJob, { email: "h@x.com" });
    expect(r).toMatchObject({ ok: false, error: "invalid" });
    expect(!r.ok && r.fields).toEqual({ email: "hiddenField" });
    expect(await submit(openJob)).toMatchObject({ ok: true }); // and the form still works without it
  });

  it("a custom required question is enforced, validated and stored with the application, shown with its labels", async () => {
    session = admin();
    const f = new FormData();
    f.set("labelAr", "عندك خبرة في المصانع؟");
    f.set("labelEn", "Factory experience?");
    f.set("type", "select");
    f.set("required", "on");
    f.set("optionsText", "نعم | Yes\nلا | No");
    expect(await addFormQuestion({}, f)).toMatchObject({ success: true });
    const question = (await loadFormConfig()).find((x) => x.custom)!;
    expect(question).toMatchObject({ type: "select", required: true, visible: true });

    expect(await submit(openJob)).toMatchObject({ ok: false, fields: { [question.key]: "required" } });
    expect(await submit(openJob, { [question.key]: "zzz" })).toMatchObject({ ok: false, fields: { [question.key]: "invalid" } });
    expect(await submit(openJob, { [question.key]: question.options[0].value }, [], { ip: "192.0.2.77" })).toMatchObject({ ok: true });
    const stored = (await applications(openJob)).find((a) => Array.isArray(a.answers) && a.answers.length > 0)!;
    expect(stored.answers).toEqual([{ key: question.key, labelAr: "عندك خبرة في المصانع؟", labelEn: "Factory experience?", value: "نعم" }]);

    // removing the question later leaves the stored answer (with its snapshot labels) alone
    expect(await removeFormQuestion(question.key)).toMatchObject({ success: true });
    expect((await loadFormConfig()).some((x) => x.key === question.key)).toBe(false);
    expect((await prisma.jobApplication.findUnique({ where: { id: stored.id } }))!.answers).toEqual(stored.answers);
  });
});

async function saveFieldAs(who: User, fields: Record<string, string>) {
  session = who;
  const f = new FormData();
  // like the real form: the field keeps the place it already has
  f.set("sortOrder", String((await loadFormConfig()).find((x) => x.key === fields.key)?.sortOrder ?? 0));
  for (const [k, v] of Object.entries(fields)) if (v !== "") f.set(k, v);
  return saveFormField({}, f);
}

describe.skipIf(!hasDb)("what the public sees of a job", () => {
  it("shows the salary only where HR switched it on, and only the range", async () => {
    const jobs = await loadOpenJobs();
    const find = (id: string) => jobs.find((j) => j.id === id)!;
    expect(find(salaryHiddenJob).salary).toBeNull();
    expect(find(salaryShownJob).salary).toEqual({ min: 5000, max: 7000 });
  });

  it("lists open jobs only, and exposes nothing but id, title, description and the salary", async () => {
    const jobs = await loadOpenJobs();
    expect(jobs.some((j) => j.id === closedJob)).toBe(false);
    expect(jobs.some((j) => j.id === openJob)).toBe(true);
    for (const j of jobs) expect(Object.keys(j).sort()).toEqual(["cvRequired", "description", "id", "salary", "title"]);
  });
});

describe.skipIf(!hasDb)("who may change jobs, the form and applications", () => {
  const jobForm = (title: string) => {
    const f = new FormData();
    f.set("title", title);
    f.set("open", "on");
    f.set("salaryMin", "4000");
    f.set("salaryMax", "9000");
    return f;
  };

  it("anonymous, an employee, a supervisor and HR without the grant are all refused, and nothing is written", async () => {
    const before = await prisma.jobOpening.count({ where: { title: { startsWith: `${TAG} blocked` } } });
    for (const who of [null, user({ role: "employee" }), user({ role: "supervisor", permissions: ["employees"] }), user({ role: "hr", permissions: ["leaves"] }), user({ role: "hr", permissions: [] }), user({ role: "staff", permissions: ["employees"] })]) {
      session = who;
      expect(await saveJob({}, jobForm(`${TAG} blocked`)), String(who?.role)).toEqual({ error: ar.validation.notAllowed });
      expect(await saveFormField({}, new FormData())).toEqual({ error: ar.validation.notAllowed });
      expect(await addFormQuestion({}, new FormData())).toEqual({ error: ar.validation.notAllowed });
      expect(await removeFormQuestion("q_abcd1234")).toEqual({ error: ar.validation.notAllowed });
      expect(await moveFormField("email", "up")).toEqual({ error: ar.validation.notAllowed });
      expect(await updateApplication({}, new FormData())).toEqual({ error: ar.validation.notAllowed });
    }
    expect(await prisma.jobOpening.count({ where: { title: { startsWith: `${TAG} blocked` } } })).toBe(before);
  });

  it("the admin and HR with the employees grant may add a job, with an audit entry", async () => {
    for (const who of [admin(), hrWithGrant()]) {
      session = who;
      expect(await saveJob({}, jobForm(`${TAG} made by ${who.role}`))).toMatchObject({ success: true });
    }
    expect(await prisma.jobOpening.count({ where: { title: { startsWith: `${TAG} made by` } } })).toBe(2);
    expect(await prisma.auditLogEntry.count({ where: { userName: ACTOR, action: ar.auditActions.createJob } })).toBe(2);
  });

  it("a job's salary range must be in order", async () => {
    session = admin();
    const f = jobForm(`${TAG} bad range`);
    f.set("salaryMin", "9000");
    f.set("salaryMax", "4000");
    expect(await saveJob({}, f)).toMatchObject({ error: ar.recruitment.admin.jobs.salaryOrder });
  });

  it("the core fields cannot be hidden, made optional or removed, whatever is posted", async () => {
    for (const key of ["job", "fullName", "phone"]) {
      expect(await saveFieldAs(admin(), { key, labelAr: "تسمية", labelEn: "Label", visible: "", required: "" })).toMatchObject({ success: true });
      expect((await loadFormConfig()).find((f) => f.key === key)).toMatchObject({ visible: true, required: true, builtin: true, labelEn: "Label" });
      expect(await removeFormQuestion(key)).toEqual({ error: ar.validation.notAllowed });
      expect(await prisma.formField.findUnique({ where: { key } })).toMatchObject({ visible: true, required: true, builtin: true });
    }
    expect(await removeFormQuestion("email")).toEqual({ error: ar.validation.notAllowed }); // a default is hidden, never deleted
  });

  it("a field can be relabelled, made required and moved; the order is rewritten", async () => {
    expect(await saveFieldAs(hrWithGrant(), { key: "city", labelAr: "المحافظة", labelEn: "Governorate", visible: "on", required: "on" })).toMatchObject({ success: true });
    expect((await loadFormConfig()).find((f) => f.key === "city")).toMatchObject({ labelAr: "المحافظة", labelEn: "Governorate", required: true });
    const before = (await loadFormConfig()).map((f) => f.key);
    session = admin();
    expect(await moveFormField("city", "up")).toMatchObject({ success: true });
    const after = (await loadFormConfig()).map((f) => f.key);
    expect(after.indexOf("city")).toBe(before.indexOf("city") - 1);
    expect(after.filter((k) => k !== "city" && k !== before[before.indexOf("city") - 1])).toEqual(before.filter((k) => k !== "city" && k !== before[before.indexOf("city") - 1]));
  });

  it("changing an application's status and note is audited, and only for admin or HR with the grant", async () => {
    const [app] = await applications(openJob);
    session = user({ role: "supervisor", permissions: ["employees"] });
    const f = new FormData();
    f.set("id", app.id);
    f.set("status", "shortlisted");
    f.set("note", "good candidate");
    expect(await updateApplication({}, f)).toEqual({ error: ar.validation.notAllowed });
    expect((await prisma.jobApplication.findUnique({ where: { id: app.id } }))!.status).toBe("new");

    session = hrWithGrant();
    expect(await updateApplication({}, f)).toMatchObject({ success: true });
    expect(await prisma.jobApplication.findUnique({ where: { id: app.id } })).toMatchObject({ status: "shortlisted", note: "good candidate" });
    expect(await prisma.auditLogEntry.count({ where: { userName: ACTOR, action: ar.auditActions.updateApplication } })).toBe(1);

    f.set("status", "employed-already");
    expect(await updateApplication({}, f)).toEqual({ error: ar.validation.invalidData });
  });
});

describe.skipIf(!hasDb)("the certificate download", () => {
  let appId = "";
  let docId = "";
  let imageDocId = "";
  let wordDocId = "";
  const jpg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(10).fill(0x00)]);
  const docx = () => new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(10).fill(0x00)]);

  beforeAll(async () => {
    await mkdir(APPLICATION_STORAGE_ROOT, { recursive: true });
    const key = `${TAG}-fixture.pdf`;
    const imageKey = `${TAG}-fixture.jpg`;
    const wordKey = `${TAG}-fixture.docx`;
    for (const k of [key, imageKey, wordKey]) storedKeys.add(k);
    await writeFile(path.join(APPLICATION_STORAGE_ROOT, key), pdf());
    await writeFile(path.join(APPLICATION_STORAGE_ROOT, imageKey), jpg());
    await writeFile(path.join(APPLICATION_STORAGE_ROOT, wordKey), docx());
    const app = await prisma.jobApplication.create({
      data: {
        jobOpeningId: openJob,
        fullName: "Download Test",
        phone: "01000000000",
        education: "x",
        documents: {
          create: [
            { fieldKey: "certificates", fileName: "شهادة.pdf", storageKey: key, mimeType: "application/pdf", size: pdf().length },
            { fieldKey: "certificates", fileName: "صورة.jpg", storageKey: imageKey, mimeType: "image/jpeg", size: jpg().length },
            { fieldKey: "certificates", fileName: "سيرة.docx", storageKey: wordKey, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: docx().length },
          ],
        },
      },
      include: { documents: true },
    });
    appId = app.id;
    docId = app.documents.find((d) => d.mimeType === "application/pdf")!.id;
    imageDocId = app.documents.find((d) => d.mimeType === "image/jpeg")!.id;
    wordDocId = app.documents.find((d) => d.mimeType.includes("word"))!.id;
  });
  const get = (id = appId, doc = docId, view = false) =>
    downloadDocument(new Request(`http://localhost/x${view ? "?view=1" : ""}`) as never, { params: Promise.resolve({ id, docId: doc }) });

  it("anonymous: 401; an employee, a supervisor, HR without the grant: 403 — in both the default and the view mode", async () => {
    for (const view of [false, true]) {
      session = null;
      expect((await get(appId, docId, view)).status).toBe(401);
      for (const who of [user({ role: "employee" }), user({ role: "supervisor", permissions: ["employees"] }), user({ role: "hr", permissions: ["leaves"] })]) {
        session = who;
        expect((await get(appId, docId, view)).status, `${who.role} view=${view}`).toBe(403);
      }
    }
  });

  it("admin and HR with the grant get the file as a download, with a fixed type and no sniffing", async () => {
    for (const who of [admin(), hrWithGrant()]) {
      session = who;
      const res = await get();
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
      expect(res.headers.get("content-security-policy")).not.toContain("frame-ancestors");
      expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from(pdf()));
    }
  });

  it("?view=1 on an image: inline, still under the sandbox CSP (an <img> renders fine under it)", async () => {
    session = admin();
    const res = await get(appId, imageDocId, true);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from(jpg()));
  });

  it("?view=1 on a PDF: inline, WITHOUT the sandbox CSP (that header is what disables the browser's PDF viewer; the employee-document route has never sent it)", async () => {
    session = admin();
    const res = await get(appId, docId, true);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBeNull();
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from(pdf()));
  });

  it("the PDF still downloads normally without ?view=1", async () => {
    session = admin();
    const res = await get(appId, docId, false);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
  });

  it("?view=1 on a Word file (allow-listed for download, not for inline): refused, never silently downloaded", async () => {
    session = admin();
    const res = await get(appId, wordDocId, true);
    expect(res.status).toBe(400);
  });

  it("the Word file still downloads normally without ?view=1", async () => {
    session = admin();
    const res = await get(appId, wordDocId, false);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
  });

  it("a document id under another application, or an unknown one, is not served", async () => {
    session = admin();
    const other = (await applications(openJob)).find((a) => a.id !== appId)!;
    expect((await get(other.id, docId)).status).toBe(404);
    expect((await get(appId, "nope")).status).toBe(404);
  });
});

describe.skipIf(!hasDb)("another job, the CV and duplicates", () => {
  const docx = () => new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(20).fill(1)]);
  beforeAll(async () => { await prisma.formField.deleteMany({}); });
  const otherApps = (title: string) => prisma.jobApplication.findMany({ where: { jobOpeningId: null, otherJobTitle: title } });

  it("'another job' is refused while the switch is off, accepted and stored with no job id once it is on", async () => {
    resetSubmissionLimits();
    await prisma.recruitmentSettings.deleteMany({});
    expect(await submit(openJob, { job: "__other__", otherJobTitle: "ZZ Driver" })).toMatchObject({ ok: false });
    await prisma.recruitmentSettings.create({ data: { id: "singleton", allowOtherJob: true } });
    try {
      expect(await submit(openJob, { job: "__other__", otherJobTitle: "ZZ Driver" })).toEqual({ ok: true, stored: true });
      const [row] = await otherApps("ZZ Driver");
      expect(row.jobOpeningId).toBeNull();
      expect(await submit(openJob, { job: "__other__" })).toMatchObject({ ok: false, error: "invalid" });
    } finally {
      await prisma.jobApplication.deleteMany({ where: { jobOpeningId: null, otherJobTitle: "ZZ Driver" } });
      await prisma.recruitmentSettings.deleteMany({});
    }
  });

  it("a CV is required by default, a Word CV is accepted, a renamed file is not", async () => {
    resetSubmissionLimits();
    const noCv = await submitApplication({ values: { job: openJob, ...base, phone: freshPhone() }, files: [], ip: "203.0.113.50" });
    expect(noCv).toMatchObject({ ok: false, error: "invalid", fields: { cv: "required" } });
    const word = await submit(openJob, {}, [{ fieldKey: "cv", name: "cv.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: docx() }], { ip: "203.0.113.51" });
    expect(word).toEqual({ ok: true, stored: true });
    const fake = await submit(openJob, {}, [{ fieldKey: "cv", name: "cv.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: pdf() }], { ip: "203.0.113.52" });
    expect(fake).toMatchObject({ ok: false, status: 415 });
  });

  it("the same phone applying for the same job twice in a day is one application", async () => {
    resetSubmissionLimits();
    const phone = freshPhone();
    const before = (await applications(openJob)).filter((a) => a.phone === phone).length;
    const first = await submit(openJob, { phone });
    expect(first).toEqual({ ok: true, stored: true });
    expect(await submit(openJob, { phone })).toEqual({ ok: true, stored: false });
    expect((await applications(openJob)).filter((a) => a.phone === phone).length).toBe(before + 1);
  });
});

describe.skipIf(!hasDb)("CV required per job", () => {
  let optionalCvJob = "";
  beforeAll(async () => {
    await prisma.formField.deleteMany({});
    optionalCvJob = (await prisma.jobOpening.create({ data: { title: `${TAG} cv optional`, open: true, cvRequired: false } })).id;
  });
  const noCv = (jobId: string) => submitApplication({ values: { job: jobId, ...base, phone: freshPhone() }, files: [], ip: "203.0.113.60" });

  it("a job defaults to CV required, and an application without one is refused", async () => {
    resetSubmissionLimits();
    expect((await prisma.jobOpening.findUniqueOrThrow({ where: { id: openJob } })).cvRequired).toBe(true);
    expect(await noCv(openJob)).toMatchObject({ ok: false, error: "invalid", fields: { cv: "required" } });
  });

  it("a job with the CV optional accepts an application without one, and still takes one when sent", async () => {
    resetSubmissionLimits();
    expect(await noCv(optionalCvJob)).toEqual({ ok: true, stored: true });
    expect(await submit(optionalCvJob, {}, [{ fieldKey: "cv", name: "cv.pdf", type: "application/pdf", bytes: pdf() }], { ip: "203.0.113.61" })).toEqual({ ok: true, stored: true });
  });

  it("National ID, date of birth and address are required by default", async () => {
    resetSubmissionLimits();
    const r = await submitApplication({ values: { job: optionalCvJob, fullName: "Hossam Ali", phone: freshPhone(), education: "Diploma" }, files: [], ip: "203.0.113.62" });
    expect(r).toMatchObject({ ok: false, error: "invalid", fields: { nationalId: "required", birthDate: "required", city: "required" } });
  });
});

describe.skipIf(!hasDb)("a new job from the applications page", () => {
  const form = (title: string, over: Record<string, string> = {}) => {
    const f = new FormData();
    f.set("title", title);
    for (const [k, v] of Object.entries({ open: "on", ...over })) f.set(k, v);
    return f;
  };
  const jobs = ar.recruitment.admin.jobs;

  it("a valid job is created, listed in the admin list and, while open, on the public apply form", async () => {
    session = hrWithGrant();
    expect(await saveJob({}, form(`${TAG} new open`, { description: "وصف", salaryMin: "5000", salaryMax: "7000" }))).toMatchObject({ success: true });
    const row = await prisma.jobOpening.findFirstOrThrow({ where: { title: `${TAG} new open` } });
    expect(row.open).toBe(true);
    expect(row.cvRequired).toBe(false); // the checkbox was not posted
    expect((await loadOpenJobs()).map((j) => j.title)).toContain(`${TAG} new open`);
    expect((await prisma.jobOpening.findMany()).map((j) => j.title)).toContain(`${TAG} new open`);
  });

  it("a closed job is saved but is not on the public form, and cannot receive an application", async () => {
    session = admin();
    const f = new FormData();
    f.set("title", `${TAG} new closed`);
    expect(await saveJob({}, f)).toMatchObject({ success: true });
    const row = await prisma.jobOpening.findFirstOrThrow({ where: { title: `${TAG} new closed` } });
    expect(row.open).toBe(false);
    expect((await loadOpenJobs()).map((j) => j.title)).not.toContain(`${TAG} new closed`);
  });

  it("an empty or one-letter title is refused with the Arabic message, and nothing is written", async () => {
    session = admin();
    const before = await prisma.jobOpening.count();
    for (const title of ["", "   ", "x"]) {
      expect(await saveJob({}, form(title))).toEqual({ error: jobs.titleRequired, fields: ["title"] });
    }
    expect(await prisma.jobOpening.count()).toBe(before);
  });

  it("a duplicate title is refused whatever the case or spacing, a different title is fine, and editing a job to its own title is fine", async () => {
    session = admin();
    await saveJob({}, form(`${TAG} Dup Job`));
    const before = await prisma.jobOpening.count();
    expect(await saveJob({}, form(`  ${TAG}   dup JOB `))).toEqual({ error: jobs.duplicateTitle, fields: ["title"] });
    expect(await prisma.jobOpening.count()).toBe(before);
    expect(await saveJob({}, form(`${TAG} Dup Job 2`))).toMatchObject({ success: true });
    const row = await prisma.jobOpening.findFirstOrThrow({ where: { title: `${TAG} Dup Job` } });
    const edit = form(`${TAG} Dup Job`, { description: "changed" });
    edit.set("id", row.id);
    expect(await saveJob({}, edit)).toMatchObject({ success: true });
    const clash = form(`${TAG} dup job 2`);
    clash.set("id", row.id);
    expect(await saveJob({}, clash)).toEqual({ error: jobs.duplicateTitle, fields: ["title"] });
  });

  it("users without the recruitment permission are refused with the usual message", async () => {
    for (const who of [null, user({ role: "employee" }), user({ role: "supervisor", permissions: ["employees"] }), user({ role: "hr", permissions: [] })]) {
      session = who;
      expect(await saveJob({}, form(`${TAG} nope`))).toEqual({ error: ar.validation.notAllowed });
    }
    expect(await prisma.jobOpening.count({ where: { title: `${TAG} nope` } })).toBe(0);
  });

  it("the applications page offers the new-job dialog", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/(app)/employees/applications/page.tsx", "utf8")).toMatch(/<JobDialog \/>/);
    expect(ar.recruitment.admin.jobs.add).toBe("وظيفة جديدة");
  });
});
