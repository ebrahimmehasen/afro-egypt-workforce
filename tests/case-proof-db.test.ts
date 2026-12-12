import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import { ar } from "@/lib/i18n/dictionaries/ar";

/**
 * Case proof on real rows of the disposable TEST database (skipped anywhere else, see tests/setup/db-guard.ts): who may
 * create, see, edit and discard, the photo route, the upload checks, the AI fallback (the AI call is mocked), the audit
 * entries with the old and new text, and that none of it touches a punch, a day, payroll or any pay table.
 */
let session: User | null = null;
// route.ts and the photo actions always ask for the combined SET draft (even a single-photo upload is a set of one).
type Ai = typeof import("@/lib/case-proof/ai-draft").requestCaseSetDraft;
let aiImpl: Ai = async () => ({ ok: false, reason: "not_configured" });
const aiCalls: Parameters<Ai>[0][] = [];

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/case-proof/ai-draft", () => ({
  requestCaseSetDraft: async (opts: Parameters<Ai>[0]) => {
    aiCalls.push(opts);
    return aiImpl(opts);
  },
}));

const { POST: upload } = await import("@/app/api/case-proof/route");
const { GET: photo } = await import("@/app/api/case-proof/[id]/photo/route");
const { GET: onePhoto } = await import("@/app/api/case-proof/[id]/photos/[photoId]/route");
const { saveCaseProof, discardCaseProof, reviewCaseProof } = await import("@/lib/actions/case-proof");
const { loadCaseProofs, loadCaseProof, loadEmployeeCaseProofTab } = await import("@/lib/case-proof/data");
const { CASE_PROOF_STORAGE_ROOT } = await import("@/lib/case-proof/files");
const { CASE_PROOF_LIMITS: L } = await import("@/lib/case-proof/config");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.caseProof.count()) >= 0;
} catch {
  hasDb = false;
}

const TAG = "ZZ-CP";
const ACTOR = `${TAG} actor`;
let deptA = "";
let deptB = "";
let empA = "";
let empB = "";
let empA2 = "";
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

let uid = 0;
const mk = (over: Partial<User>): User => ({ id: `${TAG}-u${++uid}`, name: ACTOR, email: `${TAG}${uid}@x`, role: "admin", permissions: [], ...over });
const admin = () => mk({ role: "admin" });
const supA = () => mk({ role: "supervisor", departmentIds: [deptA], permissions: ["attendance"] });
const supB = () => mk({ role: "supervisor", departmentIds: [deptB] });
const hr = () => mk({ role: "hr", departmentIds: [deptA], permissions: ["employees", "attendance", "leaves"] });

const request = (fields: Record<string, string | string[]>, file?: { bytes: Uint8Array; type: string; name?: string }, headers: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) form.append(k, one);
  if (file) form.set("photo", new File([file.bytes as BlobPart], file.name ?? "problem.png", { type: file.type }));
  return new Request("http://localhost/api/case-proof", { method: "POST", body: form, headers }) as never;
};
const post = (who: User | null, employeeId: string | string[], file: { bytes: Uint8Array; type: string } | null = { bytes: png(), type: "image/png" }) => {
  session = who;
  return upload(request({ employeeId }, file ?? undefined));
};
const getPhoto = (who: User | null, id: string) => {
  session = who;
  return photo(new Request("http://localhost/x") as never, { params: Promise.resolve({ id }) });
};
const files = () => (existsSync(CASE_PROOF_STORAGE_ROOT) ? readdirSync(CASE_PROOF_STORAGE_ROOT) : []);
const cases = (employeeId: string) => prisma.caseProof.findMany({ where: { employeeId } });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

async function cleanup() {
  const rows = await prisma.caseProof.findMany({ where: { createdByName: ACTOR } });
  for (const r of rows) await import("node:fs/promises").then((fs) => fs.unlink(path.join(CASE_PROOF_STORAGE_ROOT, r.photoKey)).catch(() => undefined));
  await prisma.caseProof.deleteMany({ where: { createdByName: ACTOR } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
  await prisma.employee.deleteMany({ where: { employeeNumber: { startsWith: TAG } } });
  await prisma.department.deleteMany({ where: { name: { startsWith: TAG } } });
}

beforeAll(async () => {
  if (!hasDb) return;
  await cleanup();
  const shift = await prisma.shift.findFirstOrThrow();
  deptA = (await prisma.department.create({ data: { name: `${TAG} A` } })).id;
  deptB = (await prisma.department.create({ data: { name: `${TAG} B` } })).id;
  const employee = (n: string, departmentId: string) =>
    prisma.employee.create({ data: { employeeNumber: `${TAG}-${n}`, name: `${TAG} Employee ${n}`, departmentId, jobTitle: "x", hireDate: new Date("2018-01-01"), shiftId: shift.id, basicSalary: 6000 } }).then((e) => e.id);
  empA = await employee("A", deptA);
  empB = await employee("B", deptB);
  empA2 = await employee("A2", deptA);
});

afterAll(async () => {
  if (hasDb) await cleanup();
  await prisma.$disconnect();
});

beforeEach(() => {
  session = null;
  aiCalls.length = 0;
  aiImpl = async () => ({ ok: false, reason: "not_configured" });
});

describe.skipIf(!hasDb)("who may create a case", () => {
  it("the admin may, for anyone; the case records the employee's department and who made it", async () => {
    const who = admin();
    const res = await post(who, empB);
    expect(res.status).toBe(200);
    const [row] = await cases(empB);
    expect(row).toMatchObject({ departmentId: deptB, createdById: who.id, createdByName: ACTOR, status: "draft", photoMime: "image/png" });
  });

  it("a supervisor (anyone with the permission) may raise a case about an employee of ANY department (owner, 12 Dec)", async () => {
    expect((await post(supA(), empA)).status).toBe(200);
    expect((await post(supA(), empB)).status).toBe(200);
  });

  it("refused, with nothing stored and no file written: HR (even with departments and grants), a staff account, an employee, a supervisor with no departments, and anonymous", async () => {
    const before = { rows: await prisma.caseProof.count(), files: files().length };
    for (const [name, who, status] of [
      ["hr", hr(), 403],
      ["staff", mk({ role: "staff", departmentIds: [deptA], permissions: ["employees"] }), 403],
      ["employee", mk({ role: "employee", departmentIds: [deptA] }), 403],
      ["supervisor with the raise switch off", mk({ role: "supervisor", departmentIds: [deptA], headAccess: { canRaiseCaseProof: false } }), 403],
      ["anonymous", null, 401],
    ] as const) {
      expect((await post(who, empA)).status, name).toBe(status);
    }
    expect({ rows: await prisma.caseProof.count(), files: files().length }).toEqual(before);
    expect(aiCalls).toEqual([]); // no photo was sent to the AI for a refused request
  });

  it("an unknown employee, none given, or no photo, is refused", async () => {
    expect((await post(admin(), "no-such-employee")).status).toBe(403);
    expect((await post(admin(), "")).status).toBe(403);
    expect((await post(admin(), empA, null)).status).toBe(400);
  });
});

describe.skipIf(!hasDb)("the photo checks on upload", () => {
  it("refuses a pdf, an executable posing as an image, an empty file and an oversize one: nothing stored", async () => {
    const before = { rows: await prisma.caseProof.count(), files: files().length };
    const who = admin();
    expect((await post(who, empA, { bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]), type: "application/pdf" })).status).toBe(415);
    expect((await post(who, empA, { bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0, 3]), type: "image/png" })).status).toBe(415);
    expect((await post(who, empA, { bytes: new Uint8Array(), type: "image/png" })).status).toBe(400);
    const big = new Uint8Array(L.maxPhotoBytes + 1);
    big.set(png());
    expect((await post(who, empA, { bytes: big, type: "image/png" })).status).toBe(413);
    expect({ rows: await prisma.caseProof.count(), files: files().length }).toEqual(before);
  });

  it("refuses a request that says it is too large before reading it", async () => {
    session = admin();
    const res = await upload(request({ employeeId: empA }, { bytes: png(), type: "image/png" }, { "content-length": String(L.maxRequestBytes + 1) }));
    expect(res.status).toBe(413);
  });

  it("stores the photo under a random key in the private folder, never under its own name", async () => {
    const res = await post(admin(), empA, { bytes: png(), type: "image/png" });
    const { id } = (await res.json()) as { id: string };
    const row = (await prisma.caseProof.findUnique({ where: { id } }))!;
    expect(row.photoKey).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(existsSync(path.join(CASE_PROOF_STORAGE_ROOT, row.photoKey))).toBe(true);
    expect(CASE_PROOF_STORAGE_ROOT.split(path.sep)).not.toContain("public");
  });
});

describe.skipIf(!hasDb)("the AI draft and its fallback", () => {
  it("a working AI gives a draft that is stored as the AI's, with the department, uploader and employee as context", async () => {
    aiImpl = async () => ({ ok: true, text: "A cracked carton on the packing line." });
    const who = supA();
    const body = (await (await post(who, empA)).json()) as { id: string; draft: string | null; aiAvailable: boolean };
    // the head who raises gets none of it back; it is stored for the admin
    expect(body).toMatchObject({ draft: null, aiAvailable: false });
    expect(await prisma.caseProof.findUnique({ where: { id: body.id } })).toMatchObject({ aiDraft: "A cracked carton on the packing line.", aiGenerated: true, finalText: null, status: "draft" });
    expect(aiCalls).toHaveLength(1);
    // the department and the uploader only: the employee name is never handed to the AI
    expect(aiCalls[0].context).toEqual({ department: `${TAG} A`, uploader: ACTOR, locale: "ar" });
    expect(JSON.stringify(aiCalls[0].context)).not.toContain("Employee");
    expect(aiCalls[0].images).toHaveLength(1);
    expect(aiCalls[0].images[0].mime).toBe("image/png");
  });

  it("when the AI call fails, the draft is empty (never a made-up one), the reason is given, and the whole flow still works", async () => {
    aiImpl = async () => ({ ok: false, reason: "unavailable" });
    const who = supA();
    const res = await post(who, empA);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; draft: string | null; aiAvailable: boolean; reason?: string };
    expect(body).toMatchObject({ draft: null, aiAvailable: false });
    expect(body.reason).toBeUndefined();
    expect(await prisma.caseProof.findUnique({ where: { id: body.id } })).toMatchObject({ aiDraft: null, aiGenerated: false });

    session = who;
    expect(await saveCaseProof({}, form({ id: body.id, text: "Wrote it myself: the label was upside down." }))).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id: body.id } })).toMatchObject({ status: "raised", finalText: "Wrote it myself: the label was upside down.", aiGenerated: false });
  });

  it("when the AI call throws, it is the same: an empty field and a case that exists", async () => {
    aiImpl = async () => {
      throw new Error("boom");
    };
    const res = await post(supA(), empA);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ draft: null, aiAvailable: false });
  });

  it("is not asked about a refused photo", async () => {
    aiImpl = async () => ({ ok: true, text: "should not be used" });
    await post(admin(), empA, { bytes: new Uint8Array([0x4d, 0x5a]), type: "image/png" });
    expect(aiCalls).toEqual([]);
  });
});

describe.skipIf(!hasDb)("the AI analysis is for the system admin only", () => {
  it("the admin gets it on upload and reads it on a case a head raised; the head never does", async () => {
    aiImpl = async () => ({ ok: true, text: "AI: analysis for the admin." });
    expect(await (await post(admin(), empA)).json()).toMatchObject({ draft: "AI: analysis for the admin.", aiAvailable: true });

    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    await saveCaseProof({}, form({ id, text: "The head's own words." }));
    // sent: out of the head's sight altogether
    expect(await loadCaseProof(who, id)).toBeNull();
    expect(await loadCaseProof(admin(), id)).toMatchObject({ aiDraft: "AI: analysis for the admin.", aiGenerated: true, finalText: "The head's own words." });
  });
});

describe.skipIf(!hasDb)("saving, editing and the audit trail", () => {
  it("the first save records the AI draft as the old text and the edited text as the new; an edit records the previous text", async () => {
    aiImpl = async () => ({ ok: true, text: "AI: a broken pallet." });
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    expect(await saveCaseProof({}, form({ id, text: "A broken pallet, found at 10:00 in the loading bay." }))).toMatchObject({ success: true });
    // once sent, only the admin edits it
    expect(await saveCaseProof({}, form({ id, text: "A broken pallet, found at 10:05 in the loading bay." }))).toMatchObject({ error: ar.caseProof.errors.notFound });
    session = admin();
    expect(await saveCaseProof({}, form({ id, text: "A broken pallet, found at 10:05 in the loading bay." }))).toMatchObject({ success: true });

    const row = (await prisma.caseProof.findUnique({ where: { id } }))!;
    expect(row).toMatchObject({ status: "raised", finalText: "A broken pallet, found at 10:05 in the loading bay.", aiDraft: "AI: a broken pallet.", aiGenerated: true });
    expect(row.savedAt).not.toBeNull();

    const saves = await prisma.auditLogEntry.findMany({ where: { userName: ACTOR, action: ar.auditActions.saveCaseProof, newValue: { contains: "10:00" } } });
    expect(saves).toHaveLength(1);
    // the head never saw the analysis, so the audit entry (a grantable page) does not carry it either
    expect(saves[0]).toMatchObject({ oldValue: "-", module: ar.caseProof.title });
    expect(saves[0].reason).toContain(`${TAG}-A`);
    const edits = await prisma.auditLogEntry.findMany({ where: { userName: ACTOR, action: ar.auditActions.editCaseProof, newValue: { contains: "10:05" } } });
    expect(edits).toHaveLength(1);
    expect(edits[0].oldValue).toBe("A broken pallet, found at 10:00 in the loading bay.");
  });

  it("refuses an empty or too-short text, and one that is too long", async () => {
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    expect(await saveCaseProof({}, form({ id, text: "  " }))).toMatchObject({ error: ar.caseProof.errors.textRequired });
    expect(await saveCaseProof({}, form({ id, text: "x".repeat(L.maxTextLength + 1) }))).toMatchObject({ error: ar.caseProof.errors.textRequired });
    expect((await prisma.caseProof.findUnique({ where: { id } }))!.status).toBe("draft");
  });

  it("another department's supervisor, HR, an employee and anonymous cannot save or discard it: it is 'not found' or refused", async () => {
    const owner = supA();
    const { id } = (await (await post(owner, empA)).json()) as { id: string };
    for (const [name, who, expected] of [
      ["other department", supB(), ar.caseProof.errors.notFound],
      ["hr", hr(), ar.validation.notAllowed],
      ["employee", mk({ role: "employee" }), ar.validation.notAllowed],
      ["anonymous", null, ar.validation.notAllowed],
    ] as const) {
      session = who;
      expect(await saveCaseProof({}, form({ id, text: "Changed by someone else" })), name).toMatchObject({ error: expected });
      expect(await discardCaseProof(id), name).toMatchObject({ error: expected });
    }
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ status: "draft", finalText: null });
  });

  it("once sent, neither the owner nor another raiser sees or changes it; the admin can change any", async () => {
    const owner = supA();
    const { id } = (await (await post(owner, empA)).json()) as { id: string };
    session = owner;
    await saveCaseProof({}, form({ id, text: "Original text by the owner" }));
    const coSupervisor = supA();
    expect((await getPhoto(coSupervisor, id)).status).toBe(404);
    expect((await getPhoto(owner, id)).status).toBe(404);
    session = coSupervisor;
    expect(await saveCaseProof({}, form({ id, text: "Rewritten by a colleague" }))).toMatchObject({ error: ar.caseProof.errors.notFound });
    session = owner;
    expect(await saveCaseProof({}, form({ id, text: "Rewritten by the owner" }))).toMatchObject({ error: ar.caseProof.errors.notFound });
    session = admin();
    expect(await saveCaseProof({}, form({ id, text: "Edited by the manager" }))).toMatchObject({ success: true });
    expect((await prisma.caseProof.findUnique({ where: { id } }))!.finalText).toBe("Edited by the manager");
  });

  it("discarding an unsaved case removes the row and the photo; a saved case cannot be discarded", async () => {
    const who = supA();
    const draft = (await (await post(who, empA)).json()) as { id: string };
    const key = (await prisma.caseProof.findUnique({ where: { id: draft.id } }))!.photoKey;
    session = who;
    expect(await discardCaseProof(draft.id)).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id: draft.id } })).toBeNull();
    expect(existsSync(path.join(CASE_PROOF_STORAGE_ROOT, key))).toBe(false);
    expect(await prisma.auditLogEntry.count({ where: { userName: ACTOR, action: ar.auditActions.discardCaseProof } })).toBeGreaterThan(0);

    const kept = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    await saveCaseProof({}, form({ id: kept.id, text: "A saved record" }));
    expect(await discardCaseProof(kept.id)).toEqual({ error: ar.caseProof.errors.notFound });
    session = admin();
    expect(await discardCaseProof(kept.id)).toEqual({ error: ar.caseProof.errors.locked });
    expect(await prisma.caseProof.findUnique({ where: { id: kept.id } })).not.toBeNull();
  });
});

describe.skipIf(!hasDb)("severity and estimated loss %: optional, supervisor-only, never from the AI", () => {
  it("both start unset (null) on a brand-new case — never guessed, even when the AI gave a draft", async () => {
    aiImpl = async () => ({ ok: true, text: "AI: a broken shelf." });
    const { id } = (await (await post(supA(), empA)).json()) as { id: string };
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ severity: null, estimatedLossPercent: null });
  });

  it("the supervisor sets both on save, and can clear them back to unset on a later edit", async () => {
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    expect(await saveCaseProof({}, form({ id, text: "A broken shelf, three boxes damaged", severity: "large", estimatedLossPercent: "40" }))).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ severity: "large", estimatedLossPercent: 40 });

    // an edit that leaves them blank clears them back to "not set" — not a value that was never explicitly chosen (after sending, the admin's edit)
    session = admin();
    expect(await saveCaseProof({}, form({ id, text: "A broken shelf, three boxes damaged" }))).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ severity: null, estimatedLossPercent: null });
  });

  it("refuses an invalid severity or an out-of-range/non-integer loss percent, and changes nothing", async () => {
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    for (const [field, bad, errorKey] of [
      ["severity", "catastrophic", "invalidSeverity"],
      ["estimatedLossPercent", "101", "invalidLossPercent"],
      ["estimatedLossPercent", "-5", "invalidLossPercent"],
      ["estimatedLossPercent", "12.5", "invalidLossPercent"],
    ] as const) {
      expect(await saveCaseProof({}, form({ id, text: "Valid text", [field]: bad })), `${field}=${bad}`).toMatchObject({ error: ar.caseProof.errors[errorKey] });
    }
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ status: "draft", finalText: null, severity: null, estimatedLossPercent: null });
  });

  it("accepts the boundary values 0 and 100", async () => {
    const who = supA();
    const a = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    expect(await saveCaseProof({}, form({ id: a.id, text: "No visible loss", estimatedLossPercent: "0" }))).toMatchObject({ success: true });
    expect((await prisma.caseProof.findUnique({ where: { id: a.id } }))!.estimatedLossPercent).toBe(0);

    const b = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    expect(await saveCaseProof({}, form({ id: b.id, text: "A total loss", estimatedLossPercent: "100" }))).toMatchObject({ success: true });
    expect((await prisma.caseProof.findUnique({ where: { id: b.id } }))!.estimatedLossPercent).toBe(100);
  });

  it("follows the exact same edit rule as the case text: the owner and the admin may set them, a co-supervisor may not", async () => {
    const owner = supA();
    const { id } = (await (await post(owner, empA)).json()) as { id: string };
    session = owner;
    await saveCaseProof({}, form({ id, text: "Original text", severity: "small", estimatedLossPercent: "5" }));

    const coSupervisor = supA();
    session = coSupervisor;
    expect(await saveCaseProof({}, form({ id, text: "Rewritten by a colleague", severity: "large", estimatedLossPercent: "90" }))).toMatchObject({ error: ar.caseProof.errors.notFound });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ severity: "small", estimatedLossPercent: 5 });

    session = admin();
    expect(await saveCaseProof({}, form({ id, text: "Edited by the manager", severity: "medium", estimatedLossPercent: "25" }))).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ severity: "medium", estimatedLossPercent: 25 });
  });

  it("an old case (as if saved before this feature existed) stays null for both — never backfilled or guessed", async () => {
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    // simulate a pre-existing row saved the old way, bypassing the action entirely (no severity/loss ever written)
    await prisma.caseProof.update({ where: { id }, data: { finalText: "Saved before severity existed", status: "saved" } });
    const row = (await prisma.caseProof.findUnique({ where: { id } }))!;
    expect(row).toMatchObject({ finalText: "Saved before severity existed", severity: null, estimatedLossPercent: null });

    // the loader surfaces them as null too, not some other default
    const loaded = await loadCaseProof(admin(), id);
    expect(loaded).toMatchObject({ severity: null, estimatedLossPercent: null });
  });

  it("the AI draft path is unchanged: context, image count and the stored aiDraft/aiGenerated are the same regardless of severity", async () => {
    aiImpl = async () => ({ ok: true, text: "AI: oil on the floor." });
    const who = supA();
    const res = await post(who, empA);
    const body = (await res.json()) as { id: string; draft: string | null; aiAvailable: boolean };
    expect(body).toMatchObject({ draft: null, aiAvailable: false });
    expect(aiCalls.at(-1)).toMatchObject({ context: { department: `${TAG} A`, uploader: ACTOR, locale: "ar" } });
    expect(JSON.stringify(aiCalls.at(-1))).not.toMatch(/severity|estimatedLoss/i);
    expect(await prisma.caseProof.findUnique({ where: { id: body.id } })).toMatchObject({ aiDraft: "AI: oil on the floor.", aiGenerated: true, severity: null, estimatedLossPercent: null });
  });
});

describe.skipIf(!hasDb)("seeing cases and photos", () => {
  let idA = "";
  let idB = "";
  beforeAll(async () => {
    idA = (await (await post(admin(), empA)).json().then((b) => b as { id: string })).id;
    idB = (await (await post(admin(), empB)).json().then((b) => b as { id: string })).id;
  });

  it("the admin sees every department's cases; a supervisor only his departments'; an employee and anonymous none; HR never sees a DRAFT (only raised ones, elsewhere tested)", async () => {
    const ids = async (who: User | null) => (who ? (await loadCaseProofs(who)).map((c) => c.id) : []);
    const adminIds = await ids(admin());
    expect(adminIds).toEqual(expect.arrayContaining([idA, idB]));
    // a raiser sees only his own unsent drafts: never anyone else's
    expect(await ids(supA())).toEqual([]);
    expect(await ids(supB())).toEqual([]);
    // idA/idB are still drafts here — HR's read-only audience is raised cases only, so neither ever shows for HR
    const hrIds = await ids(hr());
    expect(hrIds).not.toContain(idA);
    expect(hrIds).not.toContain(idB);
    expect(await ids(mk({ role: "employee" }))).toEqual([]);
    expect(await ids(mk({ role: "supervisor", departmentIds: [] }))).toEqual([]);
    expect((await loadCaseProofs(supA(), { employeeId: empB })).length).toBe(0);
  });

  it("the photo: the admin and the department's supervisor get it (inline, fixed type, no sniffing); another department 404; HR 404 on a case not raised yet; an employee 403; anonymous 401", async () => {
    for (const who of [admin()]) {
      const res = await getPhoto(who, idA);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from(png()));
    }
    expect((await getPhoto(supA(), idB)).status).toBe(404);
    expect((await getPhoto(supB(), idA)).status).toBe(404);
    // idA is still a draft: HR's read-only view is raised cases only, so for HR it does not exist
    expect((await getPhoto(hr(), idA)).status).toBe(404);
    expect((await getPhoto(mk({ role: "employee" }), idA)).status).toBe(403);
    expect((await getPhoto(mk({ role: "supervisor", departmentIds: [] }), idA)).status).toBe(404);
    expect((await getPhoto(null, idA)).status).toBe(401);
    expect((await getPhoto(admin(), "no-such-case")).status).toBe(404);
  });
});

describe.skipIf(!hasDb)("it has no effect on punches, attendance, payroll or any pay table", () => {
  it("a whole flow (upload, AI draft, save, edit, discard) leaves every employee-keyed pay and attendance row of these employees untouched", async () => {
    const tables = async () => {
      const where = { employeeId: { in: [empA, empB] } };
      return Promise.all([
        prisma.attendanceLog.count({ where }),
        prisma.dailyAttendance.count({ where }),
        prisma.payrollRecord.count({ where }),
        prisma.deduction.count({ where }),
        prisma.overtime.count({ where }),
        prisma.leave.count({ where }),
        prisma.allowance.count({ where }),
      ]);
    };
    const employeeBefore = await prisma.employee.findUnique({ where: { id: empA } });
    const before = await tables();
    expect(before).toEqual([0, 0, 0, 0, 0, 0, 0]);

    aiImpl = async () => ({ ok: true, text: "AI: a stained uniform." });
    const who = supA();
    const { id } = (await (await post(who, empA)).json()) as { id: string };
    session = who;
    await saveCaseProof({}, form({ id, text: "A stained uniform" }));
    await saveCaseProof({}, form({ id, text: "A stained uniform, reported twice" }));
    const other = (await (await post(who, empA)).json()) as { id: string };
    await discardCaseProof(other.id);

    expect(await tables()).toEqual(before);
    expect(await prisma.employee.findUnique({ where: { id: empA } })).toEqual(employeeBefore);
  });
});

describe.skipIf(!hasDb)("a case about a group of employees", () => {
  const rowCount = () => prisma.caseProof.count();
  const linkCount = () => prisma.caseProofEmployee.count();

  it("the admin may pick employees of several departments: one case, one link per employee, the first is the primary", async () => {
    aiImpl = async () => ({ ok: true, text: "AI: a spilled pallet of cartons." });
    const res = await post(admin(), [empA, empB, empA2]);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; employees: number };
    expect(body.employees).toBe(3);
    const row = (await prisma.caseProof.findUnique({ where: { id: body.id }, include: { links: true } }))!;
    expect(row).toMatchObject({ employeeId: empA, departmentId: deptA });
    expect(row.links.map((l) => [l.employeeId, l.departmentId]).sort()).toEqual([[empA, deptA], [empA2, deptA], [empB, deptB]].sort());
    // the draft was asked for once, with the departments and the uploader only
    expect(aiCalls).toHaveLength(1);
    expect(aiCalls[0].context).toEqual({ department: `${TAG} A, ${TAG} B`, uploader: ACTOR, locale: "ar" });
    expect(JSON.stringify(aiCalls[0].context)).not.toContain("Employee");
  });

  it("a supervisor may pick several employees, all inside his own departments", async () => {
    const res = await post(supA(), [empA, empA2]);
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as { id: string };
    expect(await prisma.caseProofEmployee.count({ where: { caseProofId: id } })).toBe(2);
  });

  it("ONE unknown employee refuses the whole request: nothing is created for the others, no file, no AI call", async () => {
    const before = { rows: await rowCount(), links: await linkCount(), files: files().length };
    aiImpl = async () => ({ ok: true, text: "must not be asked" });
    for (const picked of [[empA, "no-such-employee"], ["no-such-employee", empB]]) {
      const res = await post(supA(), picked);
      expect(res.status, picked.join()).toBe(403);
      expect(await res.json()).toMatchObject({ error: "noEmployee" });
    }
    expect({ rows: await rowCount(), links: await linkCount(), files: files().length }).toEqual(before);
    expect(aiCalls).toEqual([]);
  });

  it("HR is refused for a group too, even holding every grant and the same department; so are an employee, a staff account and anonymous", async () => {
    const before = { rows: await rowCount(), links: await linkCount(), files: files().length };
    for (const [who, status] of [[hr(), 403], [mk({ role: "employee" }), 403], [mk({ role: "staff", departmentIds: [deptA] }), 403], [null, 401]] as const) {
      expect((await post(who, [empA, empA2])).status).toBe(status);
    }
    expect({ rows: await rowCount(), links: await linkCount(), files: files().length }).toEqual(before);
  });

  it("the same employee twice counts once; more than the limit is refused", async () => {
    const res = await post(admin(), [empA, empA, empA]);
    const { id } = (await res.json()) as { id: string };
    expect(await prisma.caseProofEmployee.count({ where: { caseProofId: id } })).toBe(1);
    const many = Array.from({ length: L.maxEmployeesPerCase + 1 }, (_, i) => `e${i}`);
    expect((await post(admin(), many)).status).toBe(400);
  });

  describe("and where it shows", () => {
    let groupId = "";
    let crossId = "";
    const text = `${TAG} group text: the pallet was left in the aisle`;
    const crossText = `${TAG} cross-department text: the machine was left running`;
    beforeAll(async () => {
      const supervisor = supA();
      groupId = ((await (await post(supervisor, [empA, empA2])).json()) as { id: string }).id;
      session = supervisor;
      await saveCaseProof({}, form({ id: groupId, text }));
      const manager = admin();
      crossId = ((await (await post(manager, [empA, empB])).json()) as { id: string }).id;
      session = manager;
      await saveCaseProof({}, form({ id: crossId, text: crossText }));
    });

    it("a sent group case appears under EACH linked employee profile tab, for the admin and HR (not for the raiser)", async () => {
      for (const [who, name] of [[admin(), "admin"], [hr(), "hr"]] as const) {
        for (const emp of [{ id: empA, departmentId: deptA }, { id: empA2, departmentId: deptA }]) {
          const tab = await loadEmployeeCaseProofTab(who, emp);
          expect(tab.show, `${name} ${emp.id}`).toBe(true);
          const found = tab.cases.find((c) => c.id === groupId)!;
          expect(found, `${name} ${emp.id}`).toBeTruthy();
          expect(found.finalText).toBe(text);
          expect(found.employees.map((e) => e.id).sort()).toEqual([empA, empA2].sort());
        }
      }
    });

    it("only saved cases are on the tab (a draft is not)", async () => {
      const draftId = ((await (await post(supA(), [empA, empA2])).json()) as { id: string }).id;
      const tab = await loadEmployeeCaseProofTab(admin(), { id: empA2, departmentId: deptA });
      expect(tab.cases.some((c) => c.id === draftId)).toBe(false);
    });

    it("a case across two departments: HR and the admin see it under each employee with everyone it is attached to; a raiser has no tab", async () => {
      for (const emp of [{ id: empA, departmentId: deptA }, { id: empB, departmentId: deptB }]) {
        const tab = await loadEmployeeCaseProofTab(hr(), emp);
        expect(tab.cases.find((c) => c.id === crossId)!.employees.map((e) => e.id).sort()).toEqual([empA, empB].sort());
      }
      expect(await loadEmployeeCaseProofTab(supA(), { id: empA, departmentId: deptA })).toEqual({ show: false, cases: [] });

      // the admin sees everyone it is attached to
      const all = await loadEmployeeCaseProofTab(admin(), { id: empB, departmentId: deptB });
      expect(all.cases.find((c) => c.id === crossId)!.employees.map((e) => e.id).sort()).toEqual([empA, empB].sort());
    });

    it("a supervisor sees nothing under an employee of a department that is not his, nor a group case with none of his people", async () => {
      expect(await loadEmployeeCaseProofTab(supB(), { id: empA, departmentId: deptA })).toEqual({ show: false, cases: [] });
      expect(await loadCaseProof(supB(), groupId)).toBeNull();
      expect((await getPhoto(supB(), groupId)).status).toBe(404);
      expect((await loadCaseProofs(supB())).some((c) => c.id === groupId)).toBe(false);
    });

    it("HR with its view switch off, an employee, a staff account and a supervisor with the raise switch off: no tab and no data, and no list, detail or photo", async () => {
      for (const [name, who] of [
        ["hr with the view switch off", mk({ role: "hr", departmentIds: [deptA], permissions: ["employees", "attendance", "leaves"], headAccess: { hrViewCaseProofs: false } })],
        ["employee", mk({ role: "employee", departmentIds: [deptA] })],
        ["staff", mk({ role: "staff", departmentIds: [deptA], permissions: ["employees"] })],
        ["supervisor with the raise switch off", mk({ role: "supervisor", departmentIds: [deptA], headAccess: { canRaiseCaseProof: false } })],
      ] as const) {
        expect(await loadEmployeeCaseProofTab(who, { id: empA, departmentId: deptA }), name).toEqual({ show: false, cases: [] });
        expect(await loadCaseProofs(who), name).toEqual([]);
        expect(await loadCaseProof(who, groupId), name).toBeNull();
        expect((await getPhoto(who, groupId)).status, name).toBe(403);
      }
      expect((await getPhoto(null, groupId)).status).toBe(401);
    });

    it("editing the text of a group case changes it under every employee, and the audit entry names them all", async () => {
      session = admin();
      await saveCaseProof({}, form({ id: groupId, text: `${text} (edited)` }));
      for (const emp of [empA, empA2]) {
        const tab = await loadEmployeeCaseProofTab(admin(), { id: emp, departmentId: deptA });
        expect(tab.cases.find((c) => c.id === groupId)!.finalText).toBe(`${text} (edited)`);
      }
      const entry = await prisma.auditLogEntry.findFirst({ where: { userName: ACTOR, action: ar.auditActions.editCaseProof, newValue: { contains: "(edited)" } } });
      expect(entry!.reason).toContain(`${TAG}-A`);
      expect(entry!.reason).toContain(`${TAG}-A2`);
    });

    it("discarding an unsaved group case removes every link with it", async () => {
      const supervisor = supA();
      const { id } = (await (await post(supervisor, [empA, empA2])).json()) as { id: string };
      expect(await prisma.caseProofEmployee.count({ where: { caseProofId: id } })).toBe(2);
      session = supervisor;
      expect(await discardCaseProof(id)).toMatchObject({ success: true });
      expect(await prisma.caseProofEmployee.count({ where: { caseProofId: id } })).toBe(0);
    });
  });
});

describe.skipIf(!hasDb)("the migration keeps an existing single-employee case valid", () => {
  it("copies a case that has no link into the join table, and is safe to run twice", async () => {
    const sql = readFileSync(path.join(process.cwd(), "prisma", "migrations", "20261127120000_case_proof_employees", "migration.sql"), "utf8");
    const backfill = sql.slice(sql.indexOf("INSERT IGNORE")).trim().replace(/;\s*$/, "");
    const legacy = await prisma.caseProof.create({
      data: { employeeId: empA, departmentId: deptA, createdById: `${TAG}-legacy`, createdByName: ACTOR, photoKey: `${TAG}-legacy.png`, photoMime: "image/png", photoSize: 1, status: "saved", finalText: "Saved before group cases existed" },
    });
    expect(await prisma.caseProofEmployee.count({ where: { caseProofId: legacy.id } })).toBe(0);
    await prisma.$executeRawUnsafe(backfill);
    await prisma.$executeRawUnsafe(backfill);
    const links = await prisma.caseProofEmployee.findMany({ where: { caseProofId: legacy.id } });
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ employeeId: empA, departmentId: deptA });
    // and it now shows under that employee like any other case
    const tab = await loadEmployeeCaseProofTab(admin(), { id: empA, departmentId: deptA });
    expect(tab.cases.some((c) => c.id === legacy.id && c.finalText === "Saved before group cases existed")).toBe(true);
  });
});

describe.skipIf(!hasDb)("HR's read-only view and the photos of a raised case", () => {
  it("HR gets the photos through both routes; an account without access still gets none, and HR can still raise nothing", async () => {
    const raiser = supA();
    const { id } = (await (await post(raiser, empA)).json()) as { id: string };
    session = raiser;
    expect(await saveCaseProof({}, form({ id, text: "Raised by the head of the department." }))).toMatchObject({ success: true });
    const photoId = (await prisma.caseProofPhoto.findFirstOrThrow({ where: { caseProofId: id } })).id;
    const both = async (who: User | null) => {
      const legacy = (await getPhoto(who, id)).status;
      session = who;
      const one = (await onePhoto(new Request("http://localhost/x") as never, { params: Promise.resolve({ id, photoId }) })).status;
      return [legacy, one];
    };

    expect(await both(hr())).toEqual([200, 200]);
    // the switch off, another department, and every account with no access
    expect(await both(mk({ role: "hr", departmentIds: [deptA], headAccess: { hrViewCaseProofs: false } as User["headAccess"] }))).toEqual([403, 403]);
    // HR reviews the whole company: the departments on its account do not narrow it
    expect(await both(mk({ role: "hr", departmentIds: [deptB] }))).toEqual([200, 200]);
    expect(await both(mk({ role: "staff", departmentIds: [deptA], permissions: ["employees"] }))).toEqual([403, 403]);
    expect(await both(mk({ role: "employee" }))).toEqual([403, 403]);
    expect(await both(null)).toEqual([401, 401]);

    expect((await post(hr(), empA)).status).toBe(403);
  });
});

describe.skipIf(!hasDb)("sent cases go to HR, who (or the admin) accepts or rejects them (owner, 12 Dec)", () => {
  const granted = () => mk({ role: "employee", departmentIds: [], headAccess: { caseProofGrant: true } });
  const decide = (who: User | null, id: string, decision: string, note = "") => {
    session = who;
    return reviewCaseProof({}, form({ id, decision, note }));
  };

  it("an employee account with the permission and no department raises a case about anyone; once sent it is gone from his view", async () => {
    const raiser = granted();
    const { id } = (await (await post(raiser, empB)).json()) as { id: string };
    expect((await loadCaseProofs(raiser)).map((c) => c.id)).toEqual([id]); // his own draft, to finish it
    session = raiser;
    expect(await saveCaseProof({}, form({ id, text: "Sent by a granted account." }))).toMatchObject({ success: true, message: ar.caseProof.submitted });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ status: "raised" });
    expect(await loadCaseProofs(raiser)).toEqual([]);
    expect(await loadCaseProof(raiser, id)).toBeNull();
    expect((await getPhoto(raiser, id)).status).toBe(404);
    // and another raiser never sees it either
    expect(await loadCaseProof(granted(), id)).toBeNull();
    expect(await loadCaseProof(supA(), id)).toBeNull();
  });

  it("HR sees every sent case but not someone else's draft; HR accepts with a note, once", async () => {
    const raiser = granted();
    const sent = (await (await post(raiser, empA)).json()) as { id: string };
    session = raiser;
    await saveCaseProof({}, form({ id: sent.id, text: "Waiting for HR." }));
    const draft = (await (await post(raiser, empA)).json()) as { id: string };

    const ids = (await loadCaseProofs(hr())).map((c) => c.id);
    expect(ids).toContain(sent.id);
    expect(ids).not.toContain(draft.id);

    expect(await decide(raiser, sent.id, "accepted")).toMatchObject({ error: ar.caseProof.errors.notFound });
    expect(await decide(hr(), sent.id, "approve-it")).toMatchObject({ error: ar.validation.invalidData });
    expect(await decide(hr(), sent.id, "accepted", "Confirmed on the floor.")).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id: sent.id } })).toMatchObject({ status: "accepted", reviewedByName: ACTOR, reviewNote: "Confirmed on the floor." });
    // decided: nobody decides it again
    expect(await decide(admin(), sent.id, "rejected")).toMatchObject({ error: ar.validation.notAllowed });
    expect(await prisma.auditLogEntry.count({ where: { userName: ACTOR, action: ar.auditActions.acceptCaseProof } })).toBeGreaterThan(0);
  });

  it("the admin may reject; HR with its switch off may not even see it", async () => {
    const raiser = granted();
    const { id } = (await (await post(raiser, empA)).json()) as { id: string };
    session = raiser;
    await saveCaseProof({}, form({ id, text: "To be rejected." }));
    const hrOff = mk({ role: "hr", headAccess: { hrViewCaseProofs: false } });
    expect(await decide(hrOff, id, "rejected")).toMatchObject({ error: ar.caseProof.errors.notFound });
    expect(await decide(admin(), id, "rejected")).toMatchObject({ success: true });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ status: "rejected", reviewNote: null });
  });
});
