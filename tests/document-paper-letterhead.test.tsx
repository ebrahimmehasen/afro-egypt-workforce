import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { COMPANY } from "@/lib/constants";

/**
 * The printed smart-document paper: logo at the far left and twice the old size (128px, was 64px), the Arabic company name
 * centred, and no English "Afro Egypt" from the settings row beside the logo. No database: session, scope and the two rows
 * the page reads are stood in for; the page's own markup is what is rendered.
 */

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("notFound"); },
  redirect: () => { throw new Error("redirect"); },
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ id: "u", name: "A", email: "a@x.test", role: "admin", permissions: [] }) }));
vi.mock("@/components/payroll/print-button", () => ({ PrintButton: () => null }));
vi.mock("@/lib/scope", () => ({ canViewEmployee: async () => true }));

let settings: { companyName: string; logoUrl: string } | null = { companyName: "Afro Egypt", logoUrl: "/brand/afro-egypt-logo.jpg" };
vi.mock("@/lib/prisma", () => ({
  prisma: {
    generatedDocument: { findUnique: async () => ({ id: "d1", employeeId: "e1", title: "عقد", body: "نص العقد", employee: { employeeNumber: "E-1" } }) },
    companySettings: { findUnique: async () => settings },
  },
}));

const { default: DocumentPaperPage } = await import("@/app/document-paper/[id]/page");
const render = async () => renderToStaticMarkup(await DocumentPaperPage({ params: Promise.resolve({ id: "d1" }) }));

describe("document paper letterhead", () => {
  it("puts the logo first at the far left, doubled, with the Arabic company name centred", async () => {
    const html = await render();
    const head = html.slice(html.indexOf('data-testid="paper-letterhead"'), html.indexOf("<h1"));
    expect(head).toContain('dir="ltr"'); // laid out left-to-right whatever the page language
    expect(head).toContain('width="128"');
    expect(head).toContain("h-32 w-32"); // was h-16 w-16
    expect(head).toContain("text-center");
    expect(head).toContain(COMPANY.name);
    expect(head.indexOf("<img")).toBeGreaterThan(-1);
    expect(head.indexOf("<img")).toBeLessThan(head.indexOf(COMPANY.name)); // the logo column comes before the name column
  });

  it("never prints the English name stored in the settings row", async () => {
    expect(await render()).not.toContain("Afro Egypt");
  });

  it("still shows the centred name when there is no logo file or no settings row", async () => {
    settings = { companyName: "Afro Egypt", logoUrl: "" };
    let html = await render();
    expect(html).toContain(COMPANY.name);
    expect(html).not.toContain("<img");
    settings = null;
    html = await render();
    expect(html).toContain(COMPANY.name);
    expect(html).toContain("نص العقد");
  });
});
