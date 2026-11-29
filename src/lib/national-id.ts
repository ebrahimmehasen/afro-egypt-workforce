// Egyptian national ID: 14 digits. Digit 1 = century (2 = 1900s, 3 = 2000s), digits 2-7 = YYMMDD birth date,
// digit 13 (second to last): odd = male, even = female. Pure: the form (live fill) and the server (re-check) use this.

export interface NationalIdInfo {
  birthDate: string; // YYYY-MM-DD
  gender: "male" | "female";
}

export type NationalIdResult = { ok: true; info: NationalIdInfo } | { ok: false; reason: "length" | "century" | "date" | "future" };

export const NATIONAL_ID_LENGTH = 14;

export function parseNationalId(raw: string, today: Date = new Date()): NationalIdResult {
  const id = raw.trim();
  if (!/^\d{14}$/.test(id)) return { ok: false, reason: "length" };
  const century = id[0] === "2" ? 1900 : id[0] === "3" ? 2000 : 0;
  if (!century) return { ok: false, reason: "century" };
  const y = century + Number(id.slice(1, 3));
  const m = Number(id.slice(3, 5));
  const d = Number(id.slice(5, 7));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return { ok: false, reason: "date" };
  if (dt.getTime() > today.getTime()) return { ok: false, reason: "future" };
  const pad = (n: number) => String(n).padStart(2, "0");
  return { ok: true, info: { birthDate: `${y}-${pad(m)}-${pad(d)}`, gender: Number(id[12]) % 2 === 1 ? "male" : "female" } };
}
