// The public landing page: a short page at the root of a configured hostname (default afroegypt.404legend.space) that links
// to the apps under it. On any other host "/" still goes to the dashboard exactly as before. Pure and host-driven, like the
// apply-only gate: the Host header alone decides, exact match only.

export const DEFAULT_LANDING_HOSTS = ["afroegypt.404legend.space"];

function landingHosts(): string[] {
  const raw = process.env.LANDING_HOSTS?.trim();
  if (!raw) return DEFAULT_LANDING_HOSTS;
  const hosts = raw.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return hosts.length > 0 ? hosts : DEFAULT_LANDING_HOSTS;
}

export function isLandingHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return landingHosts().includes(host);
}

/** The public job-application address to link from the landing page, only when it is configured (an http(s) URL). */
export function jobsPublicUrl(): string | null {
  const raw = process.env.JOBS_PUBLIC_URL?.trim();
  return raw && /^https?:\/\/[^\s]+$/i.test(raw) ? raw : null;
}
