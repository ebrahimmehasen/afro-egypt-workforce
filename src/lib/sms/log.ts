// The SMS log, read back: every message the system recorded, who it was for, and how far each one got. Pure — the page,
// the writers and the tests all use these shapes. It works with no provider wired: the message is recorded as
// "not_sent", the log says so plainly, and nothing leaves the system. Rows written before per-recipient state existed
// (only id and name) still read correctly: they take the message's own state.

export type SmsRecipientState = "not_sent" | "queued" | "sent" | "failed";

export const SMS_RECIPIENT_STATES: readonly SmsRecipientState[] = ["not_sent", "queued", "sent", "failed"];

const isState = (v: unknown): v is SmsRecipientState => typeof v === "string" && (SMS_RECIPIENT_STATES as readonly string[]).includes(v);

/** One recipient as stored in SmsMessage.recipientsJson. Old rows carry only id and name. */
export interface SmsRecipientRow {
  id: string;
  name: string;
  phone: string;
  state: SmsRecipientState;
  /** what the provider said for this recipient, when it failed */
  error: string | null;
}

/** The columns of SmsMessage this log needs (a Prisma row fits as it is). */
export interface SmsLogMessage {
  id: string;
  createdAt: Date | string;
  createdBy: string;
  audience: string;
  recipientCount: number;
  withoutPhoneCount: number;
  status: string;
  body: string;
  recipientsJson: string;
}

export interface SmsRecipientCounts {
  sent: number;
  failed: number;
  queued: number;
  notSent: number;
}

export interface SmsLogRow {
  id: string;
  /** ISO text, ready to show (yyyy-mm-dd hh:mm) */
  at: string;
  createdBy: string;
  audience: string;
  body: string;
  recipients: SmsRecipientRow[];
  withoutPhoneCount: number;
  counts: SmsRecipientCounts;
  /** the one API error to show for the whole message (the first failure), if any */
  error: string | null;
}

/** A recipient row that does not say its own state takes the message's (how rows were written before this file). */
export function fallbackRecipientState(messageStatus: string): SmsRecipientState {
  return isState(messageStatus) ? messageStatus : "not_sent";
}

/** Reads recipientsJson back. Anything unreadable becomes an empty list, never a crash. */
export function parseRecipients(json: string, messageStatus: string): SmsRecipientRow[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const fallback = fallbackRecipientState(messageStatus);
  const rows: SmsRecipientRow[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    rows.push({
      id,
      name: typeof r.name === "string" && r.name ? r.name : id,
      phone: typeof r.phone === "string" ? r.phone : "",
      state: isState(r.state) ? r.state : fallback,
      error: typeof r.error === "string" && r.error ? r.error : null,
    });
  }
  return rows;
}

export function countRecipients(rows: SmsRecipientRow[]): SmsRecipientCounts {
  const counts: SmsRecipientCounts = { sent: 0, failed: 0, queued: 0, notSent: 0 };
  for (const r of rows) {
    if (r.state === "sent") counts.sent++;
    else if (r.state === "failed") counts.failed++;
    else if (r.state === "queued") counts.queued++;
    else counts.notSent++;
  }
  return counts;
}

/** The API error for the whole message: the first failed recipient's text, else none. */
export function messageError(rows: SmsRecipientRow[]): string | null {
  for (const r of rows) if (r.state === "failed" && r.error) return r.error;
  return null;
}

const two = (n: number) => String(n).padStart(2, "0");

/** The stored time as yyyy-mm-dd hh:mm (UTC, like the rest of the SMS page), or "" when it cannot be read. */
export function formatLogTime(at: Date | string): string {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export function toLogRow(m: SmsLogMessage): SmsLogRow {
  const recipients = parseRecipients(m.recipientsJson, m.status);
  return {
    id: m.id,
    at: formatLogTime(m.createdAt),
    createdBy: m.createdBy,
    audience: m.audience,
    body: m.body,
    recipients,
    withoutPhoneCount: m.withoutPhoneCount,
    counts: countRecipients(recipients),
    error: messageError(recipients),
  };
}

export const toLogRows = (list: SmsLogMessage[]): SmsLogRow[] => list.map(toLogRow);

/** What a writer stores for one recipient: who, which number, how far it got, and any error for that recipient. */
export function storedRecipient(
  employee: { id: string; name: string; phone: string | null },
  state: SmsRecipientState,
  error: string | null = null,
): SmsRecipientRow {
  return { id: employee.id, name: employee.name, phone: (employee.phone ?? "").trim(), state, error: error ? error.slice(0, 300) : null };
}
