"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SmsLogRow, SmsRecipientState } from "@/lib/sms/log";

const STATE: Record<SmsRecipientState, { ar: string; en: string; variant: "success" | "warning" | "destructive" | "outline" }> = {
  sent: { ar: "اتبعتت", en: "Sent", variant: "success" },
  queued: { ar: "في الطابور", en: "Queued", variant: "warning" },
  failed: { ar: "فشلت", en: "Failed", variant: "destructive" },
  not_sent: { ar: "مش اتبعتت", en: "Not sent", variant: "outline" },
};

/** Every message in the SMS log as a table. A row opens to show exactly who it was for, each number, whether it was
 *  delivered, and any error the provider returned — readable with no provider connected at all. */
export function SmsLogTable({ rows, ar }: { rows: SmsLogRow[]; ar: boolean }) {
  const tr = (a: string, e: string) => (ar ? a : e);
  const [openId, setOpenId] = useState<string | null>(null);

  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{tr("مفيش رسائل لسه.", "No messages yet.")}</p>;

  return (
    <Table data-testid="sms-log">
      <TableHeader>
        <TableRow>
          <TableHead>{tr("الوقت", "Time")}</TableHead>
          <TableHead>{tr("الرسالة", "Message")}</TableHead>
          <TableHead>{tr("المستلمون", "Recipients")}</TableHead>
          <TableHead>{tr("الحالة", "State")}</TableHead>
          <TableHead>{tr("خطأ من المزود", "Provider error")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => {
          const open = openId === r.id;
          const total = r.recipients.length || r.counts.sent + r.counts.queued + r.counts.failed + r.counts.notSent;
          return [
            <TableRow
              key={r.id}
              className="cursor-pointer align-top"
              aria-expanded={open}
              onClick={() => setOpenId(open ? null : r.id)}
            >
              <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{r.at}</TableCell>
              <TableCell className="max-w-[22rem]">
                <p className="line-clamp-2 whitespace-pre-line">{r.body}</p>
                <p className="text-xs text-muted-foreground">{r.createdBy}</p>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {tr(`${total} مستلم`, `${total} recipients`)}
                {r.withoutPhoneCount > 0 && (
                  <span className="block text-xs text-muted-foreground">{tr(`${r.withoutPhoneCount} بدون رقم`, `${r.withoutPhoneCount} without a number`)}</span>
                )}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {(["sent", "queued", "failed", "not_sent"] as const).map((s) =>
                    r.counts[s === "not_sent" ? "notSent" : s] > 0 ? (
                      <Badge key={s} variant={STATE[s].variant}>
                        {tr(STATE[s].ar, STATE[s].en)} {r.counts[s === "not_sent" ? "notSent" : s]}
                      </Badge>
                    ) : null,
                  )}
                </div>
              </TableCell>
              <TableCell className="max-w-[16rem] text-xs text-destructive">{r.error ?? "—"}</TableCell>
            </TableRow>,
            open ? (
              <TableRow key={`${r.id}-detail`} className="bg-muted/40">
                <TableCell colSpan={5} className="p-0">
                  <div className="p-3">
                    <p className="mb-2 text-xs font-semibold">{tr("المستلمون بالتفصيل", "Recipients in detail")}</p>
                    {r.recipients.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{tr("تفاصيل المستلمين مش متسجلة للرسالة دي.", "No recipient detail was recorded for this message.")}</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{tr("الاسم", "Name")}</TableHead>
                            <TableHead>{tr("الرقم", "Number")}</TableHead>
                            <TableHead>{tr("وصلت؟", "Delivered?")}</TableHead>
                            <TableHead>{tr("الخطأ", "Error")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {r.recipients.map((p) => (
                            <TableRow key={p.id}>
                              <TableCell>{p.name}</TableCell>
                              <TableCell dir="ltr" className="text-xs">{p.phone || "—"}</TableCell>
                              <TableCell><Badge variant={STATE[p.state].variant}>{tr(STATE[p.state].ar, STATE[p.state].en)}</Badge></TableCell>
                              <TableCell className="text-xs text-destructive">{p.error ?? "—"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : null,
          ];
        })}
      </TableBody>
    </Table>
  );
}
