import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { isAllowedOnPublicFront } from "@/lib/public-front-gate";

const HOST = "afroegypt.404legend.space";
const h = (extra: Record<string, string> = {}) => ({ get: (k: string) => extra[k.toLowerCase()] ?? null });
const call = (method: string, path: string, headers: Record<string, string> = {}) =>
  middleware(new NextRequest(`http://x${path}`, { method, headers: { host: HOST, ...headers } }));

describe("public front gate: allow-list", () => {
  it("allows the landing, apply, login, chat page and static files", () => {
    for (const p of ["/", "/apply", "/apply/", "/login", "/assistant", "/favicon.ico", "/_next/image", "/_next/static/chunks/a.js", "/brand/logo.png"]) {
      expect(isAllowedOnPublicFront("GET", p, h()), p).toBe(true);
    }
  });
  it("allows only the apply form, the chat stream and the page server actions as POST", () => {
    expect(isAllowedOnPublicFront("POST", "/api/apply", h())).toBe(true);
    expect(isAllowedOnPublicFront("POST", "/api/assistant/stream", h())).toBe(true);
    expect(isAllowedOnPublicFront("POST", "/login", h({ "next-action": "abc" }))).toBe(true);
    expect(isAllowedOnPublicFront("POST", "/assistant", h({ "next-action": "abc" }))).toBe(true);
  });
  it("blocks every HR page and API route", () => {
    for (const p of ["/dashboard", "/employees", "/employees/12", "/payroll", "/settings", "/users", "/permissions", "/audit-log", "/payslip/1", "/api/employees/1/documents", "/api/assistant/tool", "/api/assistant/draft", "/api/case-proof", "/_next/data/x.json", "/assistant/x", "/login/x", "//dashboard"]) {
      expect(isAllowedOnPublicFront("GET", p, h()), p).toBe(false);
    }
    expect(isAllowedOnPublicFront("POST", "/api/employees", h())).toBe(false);
    expect(isAllowedOnPublicFront("POST", "/api/assistant/tool", h())).toBe(false);
  });
  it("blocks server actions anywhere except the login and chat pages, and odd methods", () => {
    expect(isAllowedOnPublicFront("POST", "/employees", h({ "next-action": "abc" }))).toBe(false);
    expect(isAllowedOnPublicFront("POST", "/", h({ "next-action": "abc" }))).toBe(false);
    expect(isAllowedOnPublicFront("GET", "/login", h({ "next-action": "abc" }))).toBe(false);
    for (const m of ["PUT", "PATCH", "DELETE", "TRACE"]) expect(isAllowedOnPublicFront(m, "/apply", h()), m).toBe(false);
  });
});

describe("public front gate: middleware on the landing host", () => {
  afterEach(() => {
    delete process.env.LANDING_HOSTS;
  });
  it("serves the landing, apply and login without a session, with security headers", () => {
    for (const p of ["/", "/apply", "/login"]) {
      const res = call("GET", p);
      expect(res.status, p).toBe(200);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    }
  });
  it("sends /assistant without a session to /login, and never bounces /login back (a stale cookie would loop)", () => {
    expect(call("GET", "/assistant").headers.get("location")).toContain("/login");
    const withCookie = call("GET", "/login", { cookie: "afro_egypt_session=x.y" });
    expect(withCookie.status).toBe(200);
    expect(withCookie.headers.get("location")).toBeNull();
  });
  it("lets /assistant through with a session cookie (the page verifies the admin role itself)", () => {
    expect(call("GET", "/assistant", { cookie: "afro_egypt_session=x.y" }).status).toBe(200);
  });
  it("answers 404 for HR pages and API routes, with or without a session", () => {
    for (const p of ["/dashboard", "/employees", "/api/employees/1/documents", "/api/assistant/tool", "/payroll"]) {
      expect(call("GET", p).status, p).toBe(404);
      expect(call("GET", p, { cookie: "afro_egypt_session=x.y" }).status, p).toBe(404);
    }
  });
  it("a spoofed x-forwarded-host does not turn another host into the front door, nor the front door into the HR host", () => {
    expect(call("GET", "/employees", { "x-forwarded-host": "localhost" }).status).toBe(404);
    const internal = middleware(new NextRequest("http://x/employees", { headers: { host: "localhost:3000", "x-forwarded-host": HOST } }));
    expect(internal.status).toBe(307);
  });
  it("the internal address behaves as before (login redirect, dashboard after login)", () => {
    const r = middleware(new NextRequest("http://x/login", { headers: { host: "localhost:3000", cookie: "afro_egypt_session=x.y" } }));
    expect(r.headers.get("location")).toContain("/dashboard");
  });
  it("the jobs host alias stays apply-only", () => {
    expect(middleware(new NextRequest("http://x/login", { headers: { host: "jobs-afroegypt.404legend.space" } })).status).toBe(404);
    expect(middleware(new NextRequest("http://x/apply", { headers: { host: "jobs-afroegypt.404legend.space" } })).status).toBe(200);
  });
});
