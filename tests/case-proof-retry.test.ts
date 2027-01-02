import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import type { DraftResult } from "@/lib/case-proof/ai-draft";
import { ar } from "@/lib/i18n/dictionaries/ar";

/** "Try again" when the AI could not describe the photos, and the written record of what went wrong. The AI is mocked. */
let session: User | null = null;
let ai: DraftResult = { ok: false, reason: "auth" };
let calls = 0;

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/case-proof/ai-draft", async (original) => ({
  ...(await original<typeof import("@/lib/case-proof/ai-draft")>()),
  requestCaseSetDraft: async () => {
    calls++;
    return ai;
  },
}));

// the record goes to a folder of this test's own, never the real storage
const dir = mkdtempSync(path.join(os.tmpdir(), "ai-incidents-"));
const file = path.join(dir, "deep", "incidents.jsonl");
vi.mock("@/lib/case-proof/ai-incidents", async (original) => {
  const real = await original<typeof import("@/lib/case-proof/ai-incidents")>();
  return { ...real, recordAiOutcome: (t: never, id: string, r: DraftResult, f = file) => real.recordAiOutcome(t, id, r, f) };
});

const { recordAiOutcome } = await import("@/lib/case-proof/ai-incidents");
const { retryCaseProofDraft } = await import("@/lib/actions/case-proof");
const { CASE_PROOF_STORAGE_ROOT } = await import("@/lib/case-proof/files");
const { POST: upload } = await import("@/app/api/case-proof/route");
const { requestCaseDraft } = await vi.importActual<typeof import("@/lib/case-proof/ai-draft")>("@/lib/case-proof/ai-draft");

const lines = () => {
  try {
    return readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  } catch {
    return [];
  }
};

afterEach(() => rmSync(path.dirname(file), { recursive: true, force: true }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the record", () => {
  it("writes the reason, its cause and what to check; a success only after a retry", async () => {
    await recordAiOutcome("upload", "c1", { ok: true, text: "secret description" });
    await recordAiOutcome("upload", "c1", { ok: false, reason: "auth", detail: "Not logged in" });
    await recordAiOutcome("retry", "c1", { ok: true, text: "secret description" });
    expect(lines()).toMatchObject([
      { trigger: "upload", caseId: "c1", ok: false, reason: "auth", detail: "Not logged in", cause: expect.stringContaining("signed out"), suggestedFix: expect.any(String) },
      { trigger: "retry", caseId: "c1", ok: true },
    ]);
    expect(readFileSync(file, "utf8")).not.toContain("secret description");
  });

  it("never throws when the file cannot be written", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordAiOutcome("retry", "c1", { ok: false, reason: "timeout" }, path.join(dir, "x\0y", "f"))).resolves.toBeUndefined();
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it("keeps the service's error text, but never a bad answer's text", async () => {
    const ask = (code: string) =>
      requestCaseDraft({
        image: { mime: "image/png", bytes: new Uint8Array([1]) },
        context: { department: "d", uploader: "u", locale: "ar" },
        env: { ASSISTANT_BRIDGE_SECRET: "test" },
        fetchImpl: (async () => new Response(JSON.stringify({ ok: false, code, message: "the text" }), { status: 502 })) as typeof fetch,
      });
    expect(await ask("auth")).toEqual({ ok: false, reason: "auth", detail: "the text" });
    expect(await ask("bad_response")).toEqual({ ok: false, reason: "bad_response" });
  });
});

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.caseProof.count()) >= 0;
} catch {
  hasDb = false;
}
const TAG = "ZZ-CPR";
const ACTOR = `${TAG} actor`;
let dept = "";
let emp = "";
const mk = (id: string, over: Partial<User>): User => ({ id: `${TAG}-${id}`, name: ACTOR, email: `${TAG}${id}@x`, role: "admin", permissions: [], ...over });

async function cleanup() {
  const photos = await prisma.caseProofPhoto.findMany({ where: { caseProof: { createdByName: ACTOR } } });
  for (const p of photos) rmSync(path.join(CASE_PROOF_STORAGE_ROOT, path.basename(p.photoKey)), { force: true });
  await prisma.caseProof.deleteMany({ where: { createdByName: ACTOR } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
  await prisma.employee.deleteMany({ where: { employeeNumber: { startsWith: TAG } } });
  await prisma.department.deleteMany({ where: { name: { startsWith: TAG } } });
}

describe.skipIf(!hasDb)("try again", () => {
  beforeAll(async () => {
    await cleanup();
    const shift = await prisma.shift.findFirstOrThrow();
    dept = (await prisma.department.create({ data: { name: `${TAG} A` } })).id;
    emp = (await prisma.employee.create({ data: { employeeNumber: `${TAG}-A`, name: `${TAG} A`, departmentId: dept, jobTitle: "x", hireDate: new Date("2018-01-01"), shiftId: shift.id, basicSalary: 6000 } })).id;
  });
  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });
  beforeEach(() => {
    ai = { ok: false, reason: "auth" };
    calls = 0;
  });

  async function newCase(who: User) {
    session = who;
    const form = new FormData();
    form.append("employeeId", emp);
    form.append("photo", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]) as BlobPart], "p.png", { type: "image/png" }));
    return ((await (await upload(new Request("http://localhost/api/case-proof", { method: "POST", body: form }) as never)).json()) as { id: string }).id;
  }

  it("a failed retry says why, records it, and leaves the case as it was; a later one stores the draft", async () => {
    const id = await newCase(mk("admin", {}));
    const failed = await retryCaseProofDraft(id);
    expect(failed.error).toContain(ar.caseProof.aiFailures.auth);
    expect(lines().map((l) => l.trigger)).toEqual(["upload", "retry"]);
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ aiDraft: null, aiGenerated: false, status: "draft" });

    ai = { ok: true, text: "AI: a cracked carton." };
    expect(await retryCaseProofDraft(id)).toEqual({ draft: "AI: a cracked carton." });
    expect(await prisma.caseProof.findUnique({ where: { id } })).toMatchObject({ aiDraft: "AI: a cracked carton.", aiGenerated: true, finalText: null });
    expect(lines().at(-1)).toMatchObject({ trigger: "retry", ok: true });

    // a failure after that never wipes the good draft
    ai = { ok: false, reason: "timeout" };
    await retryCaseProofDraft(id);
    expect((await prisma.caseProof.findUnique({ where: { id } }))!.aiDraft).toBe("AI: a cracked carton.");
  });

  it("is refused for a department head, whose case hides the AI, without asking the AI", async () => {
    const id = await newCase(mk("sup", { role: "supervisor", departmentIds: [dept], permissions: ["attendance"] }));
    calls = 0;
    expect(await retryCaseProofDraft(id)).toEqual({ error: ar.validation.notAllowed });
    expect(calls).toBe(0);
  });
});
