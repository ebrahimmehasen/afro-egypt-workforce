import { describe, expect, it } from "vitest";
import {
  countRecipients,
  formatLogTime,
  messageError,
  parseRecipients,
  storedRecipient,
  toLogRow,
  toLogRows,
  type SmsLogMessage,
} from "@/lib/sms/log";

const msg = (over: Partial<SmsLogMessage> = {}): SmsLogMessage => ({
  id: "m1",
  createdAt: new Date("2026-12-03T07:15:00Z"),
  createdBy: "الأدمن",
  audience: "all",
  recipientCount: 2,
  withoutPhoneCount: 1,
  status: "not_sent",
  body: "تنويه من الإدارة",
  recipientsJson: JSON.stringify([
    { id: "e1", name: "أحمد", phone: "01000000001", state: "not_sent", error: null },
    { id: "e2", name: "منى", phone: "01000000002", state: "not_sent", error: null },
  ]),
  ...over,
});

describe("reading the SMS log back", () => {
  it("reads a message with its recipients, counts and time", () => {
    const row = toLogRow(msg());
    expect(row.recipients).toHaveLength(2);
    expect(row.recipients[0]).toMatchObject({ id: "e1", name: "أحمد", phone: "01000000001", state: "not_sent" });
    expect(row.counts).toEqual({ sent: 0, failed: 0, queued: 0, notSent: 2 });
    expect(row.withoutPhoneCount).toBe(1);
    expect(row.at).toBe("2026-12-03 07:15");
    expect(row.error).toBeNull();
  });

  it("still reads rows written before per-recipient state existed (only id and name)", () => {
    const row = toLogRow(msg({ status: "queued", recipientsJson: JSON.stringify([{ id: "e1", name: "أحمد" }]) }));
    expect(row.recipients).toEqual([{ id: "e1", name: "أحمد", phone: "", state: "queued", error: null }]);
    expect(row.counts.queued).toBe(1);
  });

  it("falls back to not sent when neither the recipient nor the message says", () => {
    expect(parseRecipients(JSON.stringify([{ id: "e1" }]), "")).toEqual([{ id: "e1", name: "e1", phone: "", state: "not_sent", error: null }]);
  });

  it("never crashes on a broken or unexpected recipients column", () => {
    expect(parseRecipients("not json", "not_sent")).toEqual([]);
    expect(parseRecipients("null", "not_sent")).toEqual([]);
    expect(parseRecipients(JSON.stringify({ a: 1 }), "not_sent")).toEqual([]);
    expect(parseRecipients(JSON.stringify([null, 5, "x", { name: "no id" }]), "not_sent")).toEqual([]);
    expect(parseRecipients(JSON.stringify([{ id: "e1", state: "weird", phone: 5, error: 7 }]), "sent")).toEqual([
      { id: "e1", name: "e1", phone: "", state: "sent", error: null },
    ]);
  });

  it("counts a duplicate recipient once", () => {
    expect(parseRecipients(JSON.stringify([{ id: "e1" }, { id: "e1" }]), "sent")).toHaveLength(1);
  });

  it("shows one API error for the message: the first failure's text", () => {
    const rows = parseRecipients(
      JSON.stringify([
        { id: "e1", state: "sent" },
        { id: "e2", state: "failed", error: "Invalid number" },
        { id: "e3", state: "failed", error: "Provider timeout" },
      ]),
      "queued",
    );
    expect(countRecipients(rows)).toEqual({ sent: 1, failed: 2, queued: 0, notSent: 0 });
    expect(messageError(rows)).toBe("Invalid number");
    expect(messageError(parseRecipients(JSON.stringify([{ id: "e1", state: "sent" }]), "sent"))).toBeNull();
  });

  it("keeps the newest first as it was given, and formats each time", () => {
    const rows = toLogRows([msg({ id: "a" }), msg({ id: "b", createdAt: "2026-12-02T21:05:00Z" })]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
    expect(rows[1].at).toBe("2026-12-02 21:05");
    expect(formatLogTime("not a date")).toBe("");
  });

  it("writes a recipient with its number and state, trimming the number and the error", () => {
    expect(storedRecipient({ id: "e1", name: "أحمد", phone: " 01000000001 " }, "queued")).toEqual({
      id: "e1",
      name: "أحمد",
      phone: "01000000001",
      state: "queued",
      error: null,
    });
    expect(storedRecipient({ id: "e1", name: "أحمد", phone: null }, "not_sent")).toMatchObject({ phone: "", state: "not_sent" });
    expect(storedRecipient({ id: "e1", name: "أحمد", phone: "0100" }, "failed", "x".repeat(400)).error).toHaveLength(300);
  });

  it("round-trips what the writers store back into the log", () => {
    const written = JSON.stringify([
      storedRecipient({ id: "e1", name: "أحمد", phone: "01000000001" }, "not_sent"),
      storedRecipient({ id: "e2", name: "منى", phone: "01000000002" }, "failed", "Invalid number"),
    ]);
    const row = toLogRow(msg({ recipientsJson: written }));
    expect(row.counts).toEqual({ sent: 0, failed: 1, queued: 0, notSent: 1 });
    expect(row.error).toBe("Invalid number");
    expect(row.recipients.map((r) => r.phone)).toEqual(["01000000001", "01000000002"]);
  });
});
