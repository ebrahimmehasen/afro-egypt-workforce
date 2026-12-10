import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { renderToStaticMarkup } from "react-dom/server";
import { COMPANY } from "@/lib/constants";
import { logoOrNull } from "@/lib/brand-logo";
import { CompanyLogo } from "@/components/brand/company-logo";
import { SidebarBrand } from "@/components/layout/app-shell";

const NAME = "أفرو إيجبت للصناعات الهندسية";
const read = (p: string) => readFileSync(p, "utf8");

describe("the company name", () => {
  it("the code default and every hardcoded fallback is the new name", () => {
    expect(COMPANY.name).toBe(NAME);
    expect(read("src/lib/data.ts")).toContain(`companyName: "${NAME}"`);
    expect(read("prisma/seed-prod.ts")).toContain(`companyName: "${NAME}"`);
    expect(read("prisma/seed-sample.ts")).toContain(`companyName: "${NAME}"`);
    expect(read("src/app/layout.tsx")).toContain(`title: "${NAME}"`);
  });

  it("no source file still hardcodes the old English name as the company name", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && !p.includes(`${path.sep}i18n${path.sep}`) && /companyName:\s*"Afro Egypt"|name:\s*"Afro Egypt"|alt="Afro Egypt"/.test(read(p))) hits.push(p);
      }
    };
    walk("src");
    expect(hits).toEqual([]);
  });
});

describe("the header (sidebar brand)", () => {
  const html = renderToStaticMarkup(<SidebarBrand />);
  it("shows the logo and no word beside it", () => {
    expect(html).toContain("afro-egypt-logo");
    expect(html).not.toMatch(/>[^<]*(Factory Workforce|Afro Egypt)[^<]*</);
    expect(html).not.toContain("<span");
  });
});

describe("the logo files", () => {
  for (const file of ["afro-egypt-logo.jpg", "afro-egypt-logo-square.jpg"]) {
    it(`${file} is a real JPEG: signature, end marker and a decodable picture`, async () => {
      const bytes = readFileSync(path.join("public", "brand", file));
      expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
      expect([...bytes.subarray(bytes.length - 2)]).toEqual([0xff, 0xd9]);
      const meta = await sharp(bytes).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.width).toBeGreaterThan(200);
      expect(meta.height).toBeGreaterThan(100);
      await expect(sharp(bytes, { failOn: "warning" }).resize(32).toBuffer()).resolves.toBeInstanceOf(Buffer);
    });
  }

  it("every /brand/ file the code or the default setting points at exists", () => {
    const refs = new Set<string>();
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f)) for (const m of read(p).matchAll(/"(\/brand\/[A-Za-z0-9._-]+)"/g)) refs.add(m[1]);
      }
    };
    walk("src");
    expect(refs.size).toBeGreaterThan(0);
    for (const r of refs) expect(existsSync(path.join("public", r)), r).toBe(true);
    expect(COMPANY.logo).toMatch(/^\/brand\//);
    expect(existsSync(path.join("public", COMPANY.logo))).toBe(true);
  });
});

describe("a missing logo shows the placeholder, not an error", () => {
  it("logoOrNull keeps a real file and drops a missing, empty or escaping path", () => {
    expect(logoOrNull(COMPANY.logo)).toBe(COMPANY.logo);
    expect(logoOrNull("/brand/not-there.jpg")).toBeNull();
    expect(logoOrNull("")).toBeNull();
    expect(logoOrNull(null)).toBeNull();
    expect(logoOrNull("/brand/../package.json")).toBeNull();
  });

  it("with no logo the wordmark (the company name only) renders, and no image is requested", () => {
    const html = renderToStaticMarkup(<CompanyLogo src={logoOrNull("/brand/not-there.jpg")} name={NAME} width={64} height={64} />);
    expect(html).toContain('data-testid="logo-wordmark"');
    expect(html).toContain(NAME);
    expect(html).not.toContain("<img");
  });

  it("with a real logo the image renders", () => {
    const html = renderToStaticMarkup(<CompanyLogo src={COMPANY.logo} name={NAME} width={64} height={64} />);
    expect(html).toContain("<img");
    expect(html).toContain("afro-egypt-logo");
  });
});
