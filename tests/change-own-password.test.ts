import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import type { User } from "@/lib/types";
import { ar } from "@/lib/i18n/dictionaries/ar";
import { en } from "@/lib/i18n/dictionaries/en";

/**
 * changeOwnPassword: any signed-in account changes its OWN password by giving the current one. No database: the user
 * row, the session and the audit transaction are stood in for, so the rules themselves are what is tested — who may,
 * what is refused, that only the caller's own row is written and that no password or hash reaches the audit entry.
 */

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

let session: User | null = null;
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));

type Row = { id: string; name: string; email: string; active: boolean; passwordHash: string };
let row: Row | null = null;
const updates: { where: { id: string }; data: { passwordHash: string } }[] = [];
const audits: { module: string; action: string; oldValue?: string; newValue?: string }[] = [];

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async ({ where }: { where: { id: string } }) => (row && row.id === where.id ? row : null) } },
}));
vi.mock("@/lib/audit", () => ({
  recordChange: async (entry: { module: string; action: string }, write: (tx: unknown) => Promise<unknown>) => {
    const result = await write({
      user: {
        update: async (args: { where: { id: string }; data: { passwordHash: string } }) => {
          updates.push(args);
          return args;
        },
      },
    });
    audits.push(entry);
    return result;
  },
}));

const { changeOwnPassword } = await import("@/lib/actions/account");
const { resetLoginLimits, LOGIN_LIMITS } = await import("@/lib/login-limits");

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const sessionFor = (id: string, role: User["role"]): User => ({ id, name: "N", email: `${id}@x.test`, role, permissions: [] });

describe("changeOwnPassword", () => {
  beforeEach(async () => {
    resetLoginLimits();
    updates.length = 0;
    audits.length = 0;
    row = { id: "u1", name: "Hossam", email: "u1@x.test", active: true, passwordHash: await bcrypt.hash("old-password-1", 4) };
    session = sessionFor("u1", "staff");
  });

  it("changes the caller's own password and audits it without the password or its hash", async () => {
    const res = await changeOwnPassword({}, form({ currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(res).toEqual({ success: true, message: ar.users.passwordChanged });
    expect(updates).toHaveLength(1);
    expect(updates[0].where).toEqual({ id: "u1" });
    expect(await bcrypt.compare("new-password-2", updates[0].data.passwordHash)).toBe(true);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain("new-password-2");
    expect(JSON.stringify(audits)).not.toContain(updates[0].data.passwordHash);
  });

  it("works for every role, an admin included", async () => {
    for (const role of ["admin", "hr", "supervisor", "staff", "employee"] as const) {
      session = sessionFor("u1", role);
      updates.length = 0;
      const res = await changeOwnPassword({}, form({ currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
      expect(res.success, role).toBe(true);
      expect(updates, role).toHaveLength(1);
    }
  });

  it("only ever writes the row of the signed-in user, whatever the form says", async () => {
    await changeOwnPassword({}, form({ id: "someone-else", userId: "someone-else", currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(updates.map((u) => u.where.id)).toEqual(["u1"]);
  });

  it("refuses without a session", async () => {
    session = null;
    const res = await changeOwnPassword({}, form({ currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(res.error).toBe(ar.validation.invalidData);
    expect(updates).toHaveLength(0);
  });

  it("refuses a wrong current password", async () => {
    const res = await changeOwnPassword({}, form({ currentPassword: "nope-nope-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(res.error).toBe(ar.users.wrongCurrentPassword);
    expect(res.fields).toEqual(["currentPassword"]);
    expect(updates).toHaveLength(0);
  });

  it("refuses a short new password, a mismatch, an unchanged one and one over bcrypt's 72 bytes", async () => {
    const base = { currentPassword: "old-password-1" };
    expect((await changeOwnPassword({}, form({ ...base, newPassword: "short", confirmPassword: "short" }))).error).toBe(ar.users.passwordTooShort);
    expect((await changeOwnPassword({}, form({ ...base, newPassword: "new-password-2", confirmPassword: "new-password-3" }))).error).toBe(ar.users.passwordsDontMatch);
    expect((await changeOwnPassword({}, form({ ...base, newPassword: "old-password-1", confirmPassword: "old-password-1" }))).error).toBe(ar.users.passwordSameAsCurrent);
    const long = "a".repeat(73);
    expect((await changeOwnPassword({}, form({ ...base, newPassword: long, confirmPassword: long }))).error).toBe(ar.users.passwordTooLong);
    expect(updates).toHaveLength(0);
  });

  it("refuses a disabled account", async () => {
    row = { ...row!, active: false };
    const res = await changeOwnPassword({}, form({ currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(res.error).toBe(ar.validation.invalidData);
    expect(updates).toHaveLength(0);
  });

  it("stops guessing of the current password after the login limit, then even the right one waits", async () => {
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) {
      await changeOwnPassword({}, form({ currentPassword: `wrong-guess-${i}`, newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    }
    const res = await changeOwnPassword({}, form({ currentPassword: "old-password-1", newPassword: "new-password-2", confirmPassword: "new-password-2" }));
    expect(res.error).toBe(ar.users.tooManyAttempts);
    expect(updates).toHaveLength(0);
  });
});

describe("dictionary", () => {
  it("has every change-password text in both languages", () => {
    for (const k of ["changePassword", "currentPassword", "confirmPassword", "passwordChanged", "wrongCurrentPassword", "passwordTooShort", "passwordTooLong", "passwordsDontMatch", "passwordSameAsCurrent", "tooManyAttempts", "auditChangeOwnPassword"] as const) {
      expect(ar.users[k], k).toBeTruthy();
      expect(en.users[k], k).toBeTruthy();
    }
  });
});
