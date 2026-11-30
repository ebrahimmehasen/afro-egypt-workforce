import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { isTransientDbError, retryTransient } from "@/lib/db-retry";

describe("retryTransient", () => {
  it("tries a read again after a dropped connection and returns the result", async () => {
    const run = vi.fn().mockRejectedValueOnce(Object.assign(new Error("Server has closed the connection."), { code: "P1017" })).mockResolvedValue("rows");
    await expect(retryTransient(run, [1, 1])).resolves.toBe("rows");
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("recognises an initialization error that says the server can't be reached, by errorCode or by message", () => {
    expect(isTransientDbError({ name: "PrismaClientInitializationError", errorCode: "P1001", message: "x" })).toBe(true);
    expect(isTransientDbError(new Error("Can't reach database server at `localhost:3306`"))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error("pool"), { code: "P2024" }))).toBe(true);
  });
  it("never retries what a retry cannot fix: a missing variable, a constraint, a bad query, a non-error", async () => {
    expect(isTransientDbError({ name: "PrismaClientInitializationError", message: "Environment variable not found: DATABASE_URL." })).toBe(false);
    expect(isTransientDbError(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
    const run = vi.fn().mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    await expect(retryTransient(run, [1, 1])).rejects.toThrow("Unique");
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("gives up after the delays are used and throws the last error", async () => {
    const run = vi.fn().mockRejectedValue(Object.assign(new Error("closed"), { code: "P1017" }));
    await expect(retryTransient(run, [1, 1])).rejects.toThrow("closed");
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe("the database wiring", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("the long interactive transactions carry explicit maxWait/timeout (the defaults failed with P2028)", () => {
    for (const f of ["src/lib/attendance-deductions.ts", "src/lib/payroll-recalc.ts"]) {
      expect(read(f), f).toContain("LONG_TRANSACTION");
    }
    expect(read("src/lib/audit.ts")).toContain("maxWait");
  });
  it("the PrismaClient is kept on globalThis in production too, and reads go through the retry", () => {
    const src = read("src/lib/prisma.ts");
    expect(src).not.toMatch(/NODE_ENV !== "production"\) globalForPrisma/);
    expect(src).toContain("retryTransient");
  });
  it("there is an error page for the routes and a last-resort one for the root layout", () => {
    expect(existsSync("src/app/error.tsx")).toBe(true);
    expect(existsSync("src/app/global-error.tsx")).toBe(true);
  });
});
