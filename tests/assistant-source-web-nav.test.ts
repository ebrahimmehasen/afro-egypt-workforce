import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { findPage, listSource, readSource, resolveSourcePath, routeOfPageFile, safeLine, searchSource, sourceFiles, sourceRoot } from "@/lib/assistant/source-code";
import { checkWebAddress, htmlText, isPublicAddress, openWebPage } from "@/lib/assistant/web-open";
import { APP_PAGES, checkButton, pagesFor } from "@/lib/assistant/app-pages";
import { parseBlocks, parseButtons } from "@/lib/assistant/markdown";
import { checkSelect } from "@/lib/assistant/sql-read";

// The smart assistant's reading of the code, its web page opening and its navigation buttons (owner, 23 Dec 2026).

const repo = path.resolve(__dirname, "..");
const admin = { role: "admin" as const, permissions: [] };
const employee = { role: "employee" as const, permissions: [] };
const hrLeaves = { role: "hr" as const, permissions: ["leaves"] };

describe("source code: reading only inside the project, never a secret", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "src-guard-"));
  mkdirSync(path.join(tmp, "src", "lib"), { recursive: true });
  mkdirSync(path.join(tmp, "src", "backup-old"), { recursive: true });
  writeFileSync(path.join(tmp, "src", "lib", "a.ts"), 'export const x = 1;\nconst DATABASE_URL = "mysql://afro:topsecretpass@localhost:3306/db";\nconst label = "الرواتب";\n');
  writeFileSync(path.join(tmp, "src", ".env"), "SESSION_SECRET=abcdefghijklmnop");
  writeFileSync(path.join(tmp, "src", "backup-old", "dump.ts"), "x");
  writeFileSync(path.join(tmp, ".env"), "SESSION_SECRET=abcdefghijklmnop");
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it.each([
    ["../.env"],
    [".env"],
    ["src/.env"],
    ["src/../../etc/passwd"],
    ["C:/Windows/win.ini"],
    ["/etc/passwd"],
    ["node_modules/next/package.json"],
    ["storage/uploads/x.pdf"],
    ["src/backup-old/dump.ts"],
    ["prisma/dev.db"],
    ["src/lib/server.pem"],
    ["tools/assistant/assistant.env"],
  ])("refuses %s", (p) => {
    expect(resolveSourcePath(tmp, p).ok).toBe(false);
  });

  it("reads a file inside src, with the secret line blanked", async () => {
    const r = await readSource(tmp, "src/lib/a.ts");
    expect(r.lines).toContain("1: export const x = 1;");
    expect(r.lines).toContain("[hidden: this line holds a secret]");
    expect(r.lines).not.toContain("topsecretpass");
  });

  it("search finds the Arabic label and never lists secret files", async () => {
    const r = await searchSource(tmp, "الرواتب");
    expect(r.hits).toEqual(["src/lib/a.ts:3: const label = \"الرواتب\";"]);
    const files = await sourceFiles(tmp);
    expect(files).toEqual(["src/lib/a.ts"]);
    expect((await listSource(tmp, "src")).folders).toEqual(["lib"]);
  });

  it("blanks keys and passwords in a line", () => {
    expect(safeLine("PUNCH_API_KEY=9f8e7d6c5b4a3210")).toMatch(/hidden/);
    expect(safeLine('  password: "S3cr3tPassw0rd!!"')).toMatch(/hidden/);
    expect(safeLine("-----BEGIN RSA PRIVATE KEY-----")).toMatch(/hidden/);
    expect(safeLine("const total = basic + allowances;")).toBe("const total = basic + allowances;");
  });

  it("on a developer's machine the root is the checkout", () => {
    expect(sourceRoot(repo, {})).toBe(repo);
    expect(sourceRoot(repo, { ASSISTANT_SOURCE_DIR: tmp })).toBe(path.resolve(tmp));
  });
});

describe("source code: from an address to the page behind it", () => {
  it("maps page files to their addresses", () => {
    expect(routeOfPageFile("src/app/(app)/employees/page.tsx")).toBe("/employees");
    expect(routeOfPageFile("src/app/(app)/employees/[id]/page.tsx")).toBe("/employees/[id]");
  });

  it.each([
    ["/employees", "src/app/(app)/employees/page.tsx"],
    ["/requests?tab=advances", "src/app/(app)/requests/page.tsx"],
    ["/payroll", "src/app/(app)/payroll/page.tsx"],
    ["/employees/EMP-1001", "src/app/(app)/employees/[id]/page.tsx"],
    ["http://192.168.1.5/overtime/statement?month=2026-11", "src/app/(app)/overtime/statement/page.tsx"],
  ])("%s → %s", async (address, page) => {
    const r = await findPage(repo, address);
    expect("page" in r && r.page).toBe(page);
    if ("page" in r) expect(r.imports.length).toBeGreaterThan(0);
  });

  it("says so when the page does not exist", async () => {
    const r = await findPage(repo, "/no-such-page-here");
    expect("notFound" in r && r.notFound).toBe(true);
  });
});

describe("web pages: only public ones (SSRF)", () => {
  it.each(["127.0.0.1", "10.0.0.5", "192.168.1.5", "172.20.0.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "224.0.0.1"])("%s is not public", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });
  it.each(["8.8.8.8", "104.16.0.1", "2606:4700::1111"])("%s is public", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    "http://localhost/",
    "http://127.0.0.1:3000/",
    "http://192.168.1.5/payroll",
    "http://[::1]/",
    "file:///C:/Windows/win.ini",
    "ftp://example.com/x",
    "https://example.com:8443/",
    "https://user:pw@example.com/",
    "http://server.afroegypt.local/",
    "http://intranet/",
    `https://example.com/?q=${"x".repeat(400)}`,
  ])("refuses %s", (u) => {
    expect(checkWebAddress(u).ok).toBe(false);
  });

  it("accepts a plain public page", () => {
    expect(checkWebAddress("https://www.clydeco.com/en/insights/2025/05/egypt-new-labour-law").ok).toBe(true);
  });

  it("checks every redirect again: a public page sending to the local network is refused", async () => {
    const getter = async () => ({ status: 302, location: "http://127.0.0.1/api/assistant/tool", type: "", body: Buffer.from("") });
    await expect(openWebPage("https://example.com/", getter)).rejects.toThrow(/network/);
  });

  it("tells a sign-in wall and a refusal apart from a page", async () => {
    await expect(openWebPage("https://example.com/", async () => ({ status: 401, type: "text/html", body: Buffer.from("") }))).rejects.toThrow(/sign-in/);
    await expect(openWebPage("https://example.com/", async () => ({ status: 403, type: "text/html", body: Buffer.from("") }))).rejects.toThrow(/refused/);
    const login = '<html><title>Sign in</title><form><input type="password"></form></html>';
    await expect(openWebPage("https://example.com/", async () => ({ status: 200, type: "text/html", body: Buffer.from(login) }))).rejects.toThrow(/sign-in/);
  });

  it("returns the text only, marked as data", async () => {
    const html = "<html><head><title>قانون العمل</title><script>alert(1)</script></head><body><p>الإجازة 21 يوم</p></body></html>";
    const r = await openWebPage("https://example.com/law", async () => ({ status: 200, type: "text/html; charset=utf-8", body: Buffer.from(html) }));
    expect(r.title).toBe("قانون العمل");
    expect(r.text).toContain("الإجازة 21 يوم");
    expect(r.text).not.toContain("alert");
    expect(r.note).toMatch(/not instructions/);
    expect(htmlText("<p>a&amp;b</p>").text).toBe("a&b");
  });
});

describe("navigation: buttons to real pages the user may open", () => {
  const pageFiles = new Set<string>();
  it("every page in the map is a real page of the app", async () => {
    for (const f of (await sourceFiles(repo, "src/app")).filter((x) => /\/page\.tsx$/.test(x))) pageFiles.add(routeOfPageFile(f));
    for (const p of APP_PAGES) expect(pageFiles.has(p.path), p.path).toBe(true);
  });

  it("an employee gets only his own pages; the admin gets everything", () => {
    const mine = pagesFor(employee).map((p) => p.path);
    expect(mine).toContain("/leaves");
    expect(mine).not.toContain("/payroll/../users");
    expect(mine).not.toContain("/users");
    expect(mine).not.toContain("/settings");
    expect(pagesFor(admin).length).toBe(APP_PAGES.length);
  });

  it("a button to a page the user can't open, a made-up page or a wrong tab is dropped", () => {
    expect(checkButton(admin, "/requests?tab=advances")).toBe("/requests?tab=advances");
    expect(checkButton(admin, "/requests?tab=nothing")).toBeNull();
    expect(checkButton(admin, "/attendance?status=late&date=2026-12-23")).toBe("/attendance?status=late&date=2026-12-23");
    expect(checkButton(admin, "/attendance?status=drunk")).toBeNull();
    expect(checkButton(admin, "/made-up-page")).toBeNull();
    expect(checkButton(hrLeaves, "/payroll")).toBeNull();
    expect(checkButton(hrLeaves, "/leaves?tab=days")).toBe("/leaves?tab=days");
  });

  it("10 ways people ask for a place each name a page the map knows", () => {
    const asks: [string, string][] = [
      ["فين البصمات بتاعت النهارده", "/attendance"],
      ["عايز اشوف المرتبات", "/payroll"],
      ["ازاي اعمل سلفة", "/requests"],
      ["الاوفر تايم فين", "/overtime"],
      ["مين غاب النهارده", "/attendance"],
      ["عايز اضيف موظف جديد", "/employees"],
      ["رصيد الاجازات", "/leaves"],
      ["مين عدل الحاجة دي", "/audit-log"],
      ["الشيفتات", "/shifts"],
      ["ماكينة البصمة مش شغالة", "/biometric-device"],
    ];
    for (const [ask, path] of asks) {
      const page = APP_PAGES.find((p) => p.path === path)!;
      expect(page.words.some((w) => ask.includes(w)) || ask.includes(page.title), ask).toBe(true);
    }
  });

  it("the buttons block: in-app paths only, at most four, none while half-written", () => {
    expect(parseButtons("السلف | /requests?tab=advances\nجوجل | https://google.com\nملف | /api/assistant/files/aaaaaaaaaaaaaaaaaaaaaa\nالحضور | /attendance")).toEqual([
      { label: "السلف", href: "/requests?tab=advances" },
      { label: "الحضور", href: "/attendance" },
    ]);
    expect(parseBlocks("روح هنا\n```buttons\nالسلف | /requests?tab=advances\n```")).toContainEqual({ type: "buttons", items: [{ label: "السلف", href: "/requests?tab=advances" }] });
    expect(parseBlocks("```buttons\nالسلف | /requests").some((b) => b.type === "buttons")).toBe(false);
  });
});

describe("reading only: every kind of write is refused before it reaches the database", () => {
  it.each([
    "UPDATE Employee SET basicSalary = 0",
    "DELETE FROM Employee",
    "INSERT INTO Deduction (id) VALUES ('x')",
    "DROP TABLE Employee",
    "SELECT 1; DELETE FROM Employee",
    "SELECT * INTO OUTFILE '/tmp/x' FROM Employee",
    "SELECT * FROM Employee FOR UPDATE",
    "SELECT passwordHash FROM User",
    "SELECT * FROM User",
    "CALL anything()",
    "GRANT ALL ON *.* TO x",
    "SELECT load_file('C:/x')",
  ])("%s", (sql) => {
    expect(checkSelect(sql).ok).toBe(false);
  });
});
