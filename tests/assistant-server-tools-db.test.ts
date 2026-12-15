import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { runSelect, runServerTool } from "@/lib/assistant/server-tools";
import { deleteGeneratedFiles, readGeneratedFile } from "@/lib/assistant/generated-files";
import { autoResolveHandled, bellNotifications, markActioned, rememberFeed, unopenedPendingCount } from "@/lib/notification-store";

let hasDb = false;
try {
  hasDb = (await prisma.user.count()) >= 0;
} catch {
  hasDb = false;
}
const TAG = `AST${Date.now()}`;
const UID = `test-${TAG}`;
const json = async (name: string, args: unknown, uid = UID) => JSON.parse((await runServerTool(uid, name, args))!.result);

describe.skipIf(!hasDb)("the assistant's tools on a real database", () => {
  let userId: string;
  beforeAll(async () => {
    userId = (await prisma.user.create({ data: { name: TAG, email: `${TAG}@example.com`, passwordHash: "top-secret-hash", role: "admin" } })).id;
  });
  afterAll(async () => {
    await prisma.userNotification.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await deleteGeneratedFiles(UID);
    expect(fs.existsSync(path.join(process.cwd(), "storage", "uploads", "assistant", UID))).toBe(false);
  });

  // the text check is skipped on purpose here: the database has to refuse by itself
  it.each([
    ["an update", (id: string) => `UPDATE User SET name='x' WHERE id='${id}'`],
    ["a delete", (id: string) => `DELETE FROM User WHERE id='${id}'`],
    ["a new table", () => "CREATE TABLE zz_should_not_exist (a INT)"],
  ])("the database itself refuses %s", async (_n, sql) => {
    await expect(runSelect(sql(userId), 10)).rejects.toThrow();
    expect((await prisma.user.findUnique({ where: { id: userId } }))?.name).toBe(TAG);
    expect(await prisma.$queryRawUnsafe<unknown[]>("SHOW TABLES LIKE 'zz_should_not_exist'")).toHaveLength(0);
  });

  it("leaves the connection able to write afterwards", async () => {
    await runSelect("SELECT 1", 1);
    for (let i = 0; i < 12; i++) await prisma.user.update({ where: { id: userId }, data: { name: TAG } });
  });

  it("answers a query, and says when there is more than it shows", async () => {
    expect(await json("query_database", { sql: `SELECT name, role FROM User WHERE id='${userId}'` })).toEqual({ columns: ["name", "role"], rows: [[TAG, "admin"]], rowCount: 1 });
    const many = await json("query_database", { sql: "WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i+1 FROM n WHERE i<500) SELECT i FROM n" });
    expect(many.rowCount).toBe(200);
    expect(many.incomplete).toBeTruthy();
  });

  it("explains a wrong column in the database's own words, and refuses a write in words", async () => {
    await expect(runServerTool(UID, "query_database", { sql: "SELECT nope FROM Employee" })).rejects.toThrow(/nope/);
    await expect(runServerTool(UID, "query_database", { sql: "DELETE FROM User" })).rejects.toThrow(/Only reading/);
  });

  it("describes the tables without the secret columns or other people's chats", async () => {
    const all = await json("database_schema", {});
    expect(Object.keys(all.tables).map((t) => t.toLowerCase())).toContain("employee");
    expect(JSON.stringify(all)).not.toMatch(/passwordHash|apiKeyHash|commPassword|AssistantMessage/i);
    expect(JSON.stringify(await json("database_schema", { table: "Leave" }))).toContain("enum(");
  });

  it("makes an Excel file straight from a query, only for the one who asked", async () => {
    const made = await json("make_file", { format: "xlsx", name: "كشف / المستخدمين", sheets: [{ name: "الحسابات", sql: `SELECT name AS \`الاسم\` FROM User WHERE id='${userId}'` }] });
    const id = made.link.split("/").pop();
    const file = await readGeneratedFile(UID, id);
    expect(file?.name).toBe("كشف المستخدمين.xlsx");
    expect(XLSX.utils.sheet_to_json(XLSX.read(file!.bytes).Sheets["الحسابات"])).toEqual([{ الاسم: TAG }]);
    expect(await readGeneratedFile("someone-else", id)).toBeNull();
    expect(await readGeneratedFile(UID, "../../../package")).toBeNull();
  });

  it.each([
    ["pdf", "%PDF", { content: "# تقرير\nسطر" }],
    ["docx", "PK", { content: "# تقرير\nسطر" }],
    ["png", "\x89PNG", { chart: { type: "pie", labels: ["أ", "ب"], series: [{ name: "x", values: [1, 2] }] } }],
    ["html", "<p>", { content: "<p>x</p>" }],
  ])("makes a real %s", async (format, magic, args) => {
    const made = await json("make_file", { format, name: "x", ...args });
    expect((await readGeneratedFile(UID, made.link.split("/").pop()))?.bytes.subarray(0, magic.length).toString("latin1")).toBe(magic);
  });

  it("refuses a program and an empty list", async () => {
    await expect(runServerTool(UID, "make_file", { format: "exe", name: "x", content: "x" })).rejects.toThrow(/formats/);
    await expect(runServerTool(UID, "make_file", { format: "xlsx", name: "x", sheets: [{ name: "a", sql: "SELECT name FROM User WHERE 1=0" }] })).rejects.toThrow(/no rows/);
  });

  it("the bell counts down by one per opened notification, to zero, and the opened ones move below the waiting ones", async () => {
    const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    const item = (k: string, m: number) => ({ id: k, title: k, body: "b", at: at(m), href: "/leaves", actionable: true, tone: "info" as const });
    const live = [item("absence-check-a-2026-12-14", 1), item("absence-check-b-2026-12-14", 2), item("absence-check-c-2026-12-14", 3)];
    const keys = live.map((l) => l.id);
    await rememberFeed(userId, live);
    expect(await unopenedPendingCount(userId, keys)).toBe(3);
    await markActioned(userId, keys[0]);
    // the next read of the bell must not bring it back
    await rememberFeed(userId, live);
    await autoResolveHandled(userId, new Set(keys));
    expect(await unopenedPendingCount(userId, keys)).toBe(2);
    expect((await bellNotifications(userId)).map((n) => [n.id.slice(14, 15), n.actioned])).toEqual([["b", false], ["c", false], ["a", true]]);
    await markActioned(userId, keys[1]);
    await markActioned(userId, keys[2]);
    expect(await unopenedPendingCount(userId, keys)).toBe(0);
  });

  it("a review day settled on its own page leaves the count without being opened", async () => {
    await rememberFeed(userId, [{ id: "punch-review-z-2026-12-14", title: "t", body: "b", at: new Date().toISOString(), href: "/x", actionable: true, tone: "info" }]);
    await autoResolveHandled(userId, new Set());
    expect((await prisma.userNotification.findFirst({ where: { userId, key: "punch-review-z-2026-12-14" } }))?.actionedAt).not.toBeNull();
  });
});
