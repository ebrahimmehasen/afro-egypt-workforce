// Brake on guessing passwords, for a login page that is reachable from the internet. In memory (resets on restart), no
// paid service. Failures are counted per account email and per address; once either reaches its limit inside the window the
// login answers "try later" without even checking the password. A good login clears that email's count.

export const LOGIN_LIMITS = {
  perEmail: 6,
  perIp: 20,
  windowMs: 15 * 60_000,
} as const;

const byEmail = new Map<string, number[]>();
const byIp = new Map<string, number[]>();

const recent = (m: Map<string, number[]>, key: string, now: number) => {
  const list = (m.get(key) ?? []).filter((t) => now - t < LOGIN_LIMITS.windowMs);
  m.set(key, list);
  return list;
};

/** True when this email or address has used up its failures for the window. */
export function loginBlocked(email: string, ip: string, now: number = Date.now()): boolean {
  // an address we could not establish ("unknown") is not a bucket: it would lock out everyone behind it, so only the email counts then
  const ipBlocked = ip !== "unknown" && recent(byIp, ip, now).length >= LOGIN_LIMITS.perIp;
  return recent(byEmail, email.trim().toLowerCase(), now).length >= LOGIN_LIMITS.perEmail || ipBlocked;
}

export function recordLoginFailure(email: string, ip: string, now: number = Date.now()) {
  recent(byEmail, email.trim().toLowerCase(), now).push(now);
  if (ip !== "unknown") recent(byIp, ip, now).push(now);
  if (byEmail.size > 5000) byEmail.clear();
  if (byIp.size > 5000) byIp.clear();
}

export function clearLoginFailures(email: string) {
  byEmail.delete(email.trim().toLowerCase());
}

/** Tests only. */
export function resetLoginLimits() {
  byEmail.clear();
  byIp.clear();
}
