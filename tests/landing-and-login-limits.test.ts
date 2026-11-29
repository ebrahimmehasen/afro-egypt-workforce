import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isLandingHost, jobsPublicUrl, DEFAULT_LANDING_HOSTS } from "@/lib/landing-host";
import { LOGIN_LIMITS, clearLoginFailures, loginBlocked, recordLoginFailure, resetLoginLimits } from "@/lib/login-limits";
import { middleware } from "@/middleware";

describe("landing host", () => {
  afterEach(() => {
    delete process.env.LANDING_HOSTS;
    delete process.env.JOBS_PUBLIC_URL;
  });
  it("matches the exact configured host only, ignoring case, port and a trailing dot", () => {
    expect(DEFAULT_LANDING_HOSTS).toEqual(["afroegypt.404legend.space"]);
    expect(isLandingHost("afroegypt.404legend.space")).toBe(true);
    expect(isLandingHost("AfroEgypt.404legend.space:443")).toBe(true);
    expect(isLandingHost("afroegypt.404legend.space.evil.com")).toBe(false);
    expect(isLandingHost("evil-afroegypt.404legend.space")).toBe(false);
    expect(isLandingHost("jobs-afroegypt.404legend.space")).toBe(false);
    expect(isLandingHost("localhost:3000")).toBe(false);
    expect(isLandingHost(null)).toBe(false);
  });
  it("LANDING_HOSTS replaces the default", () => {
    process.env.LANDING_HOSTS = "home.example.com, other.example.com";
    expect(isLandingHost("other.example.com")).toBe(true);
    expect(isLandingHost("afroegypt.404legend.space")).toBe(false);
  });
  it("the jobs link is only an http(s) URL from the configuration", () => {
    expect(jobsPublicUrl()).toBeNull();
    process.env.JOBS_PUBLIC_URL = "javascript:alert(1)";
    expect(jobsPublicUrl()).toBeNull();
    process.env.JOBS_PUBLIC_URL = "https://jobs-afroegypt.404legend.space/apply";
    expect(jobsPublicUrl()).toBe("https://jobs-afroegypt.404legend.space/apply");
  });
});

describe("the landing root in the middleware", () => {
  const req = (host: string, cookie?: string) => new NextRequest("http://x/", { headers: { host, ...(cookie ? { cookie } : {}) } });
  it("on the landing host, / is public: no redirect to login", () => {
    const res = middleware(req("afroegypt.404legend.space"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
  it("on any other host, / still needs a login", () => {
    const res = middleware(req("localhost:3000"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });
  it("on the landing host, HR pages are a 404 even with a session cookie", () => {
    for (const path of ["/employees", "/dashboard", "/payroll", "/settings"]) {
      const r = new NextRequest(`http://x${path}`, { headers: { host: "afroegypt.404legend.space", cookie: "afro_egypt_session=x.y" } });
      expect(middleware(r).status, path).toBe(404);
    }
  });
  it("on the jobs host, / is a 404 (only the apply page is there)", () => {
    expect(middleware(req("jobs-afroegypt.404legend.space")).status).toBe(404);
  });
});

describe("login brake", () => {
  beforeEach(() => resetLoginLimits());
  it("blocks an email after its failures, whatever the address, and a good login clears it", () => {
    for (let i = 0; i < LOGIN_LIMITS.perEmail - 1; i++) recordLoginFailure("A@x.com", `1.1.1.${i}`);
    expect(loginBlocked("a@x.com", "9.9.9.9")).toBe(false);
    recordLoginFailure("a@x.com", "1.1.1.99");
    expect(loginBlocked("a@x.com", "9.9.9.9")).toBe(true);
    expect(loginBlocked("someone-else@x.com", "9.9.9.9")).toBe(false);
    clearLoginFailures("A@x.com");
    expect(loginBlocked("a@x.com", "9.9.9.9")).toBe(false);
  });
  it("blocks an address that tries many different accounts", () => {
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) recordLoginFailure(`user${i}@x.com`, "5.5.5.5");
    expect(loginBlocked("fresh@x.com", "5.5.5.5")).toBe(true);
    expect(loginBlocked("fresh@x.com", "6.6.6.6")).toBe(false);
  });
  it("an unknown address never becomes a shared bucket that locks everyone out", () => {
    for (let i = 0; i < LOGIN_LIMITS.perIp * 2; i++) recordLoginFailure(`u${i}@x.com`, "unknown");
    expect(loginBlocked("fresh@x.com", "unknown")).toBe(false);
  });
  it("failures expire with the window", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) recordLoginFailure("w@x.com", "2.2.2.2", t0);
    expect(loginBlocked("w@x.com", "2.2.2.2", t0 + 1000)).toBe(true);
    expect(loginBlocked("w@x.com", "2.2.2.2", t0 + LOGIN_LIMITS.windowMs + 1)).toBe(false);
  });
});
