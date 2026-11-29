import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";

let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
const { setDocumentRotation } = await import("@/lib/actions/employee-documents");
const { toEmployeeDocument } = await import("@/lib/serialize");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.employeeDocument.count()) >= 0;
} catch {
  hasDb = false;
}
const TAG = "ZZ-ROT";
const user = (over: Partial<User>): User => ({ id: "U-rot", name: `${TAG}-actor`, email: "r@x", role: "admin", permissions: [], ...over });

describe.skipIf(!hasDb)("document rotation is saved, and only the display changes", () => {
  let docId = "";
  beforeEach(async () => {
    session = user({});
    await prisma.employeeDocument.deleteMany({ where: { uploadedBy: TAG } });
    const emp = await prisma.employee.findFirstOrThrow({ where: { deletedAt: null } });
    const doc = await prisma.employeeDocument.create({ data: { employeeId: emp.id, type: "national_id_photo", fileUrl: "zz/rot.jpg", fileName: "rot.jpg", mimeType: "image/jpeg", uploadedBy: TAG } });
    docId = doc.id;
  });
  afterAll(async () => {
    await prisma.employeeDocument.deleteMany({ where: { uploadedBy: TAG } });
    await prisma.$disconnect();
  });
  it("a turn is saved and comes back on reload; the stored file fields are untouched", async () => {
    expect((await setDocumentRotation(docId, 90)).success).toBe(true);
    const row = await prisma.employeeDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(row.rotation).toBe(90);
    expect(row.fileUrl).toBe("zz/rot.jpg");
    expect(toEmployeeDocument(row).rotation).toBe(90);
    expect((await setDocumentRotation(docId, 0)).success).toBe(true);
    expect((await prisma.employeeDocument.findUniqueOrThrow({ where: { id: docId } })).rotation).toBe(0);
  });
  it("only 0, 90, 180 and 270 are accepted", async () => {
    for (const bad of [45, -90, 360, 1.5]) expect((await setDocumentRotation(docId, bad)).error).toBeTruthy();
    expect((await prisma.employeeDocument.findUniqueOrThrow({ where: { id: docId } })).rotation).toBe(0);
  });
  it("without the employee-files grant, or signed out, nothing is saved", async () => {
    session = user({ role: "hr", permissions: [] });
    expect((await setDocumentRotation(docId, 180)).error).toBeTruthy();
    session = null;
    expect((await setDocumentRotation(docId, 180)).error).toBeTruthy();
    expect((await prisma.employeeDocument.findUniqueOrThrow({ where: { id: docId } })).rotation).toBe(0);
  });
  it("an unknown document is refused", async () => {
    expect((await setDocumentRotation("nope", 90)).error).toBeTruthy();
  });
});
