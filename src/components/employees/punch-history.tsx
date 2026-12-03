"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { DayPayRow } from "@/lib/day-pay-view";
import type { Dictionary } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locale";
import { Button } from "@/components/ui/button";
import { DayPayCard } from "@/components/employees/day-pay-card";
import { loadPunchChunk } from "@/lib/actions/punch-history";

type CardProps = { payTypeName: string; times: { start: string; end: string; overtime: string } };

/**
 * The newest days arrive with the page. Older days load in chunks when asked: each chunk is fetched once and
 * kept (going back never refetches it), and a loading line shows while the next one comes.
 */
export function PunchHistory({
  employeeNumber,
  initialRows,
  hasMore: initialHasMore,
  t,
  locale,
  ...card
}: { employeeNumber: string; initialRows: DayPayRow[]; hasMore: boolean; t: Dictionary; locale: Locale } & CardProps) {
  const [rows, setRows] = useState(initialRows);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const chunks = useRef(new Map<number, { rows: DayPayRow[]; hasMore: boolean }>());
  const offset = useRef(initialRows.length);

  function more() {
    const at = offset.current;
    setFailed(false);
    const cached = chunks.current.get(at);
    const apply = (c: { rows: DayPayRow[]; hasMore: boolean }) => {
      offset.current = at + c.rows.length;
      setRows((r) => [...r, ...c.rows]);
      setHasMore(c.hasMore);
    };
    if (cached) return apply(cached);
    start(async () => {
      try {
        const c = await loadPunchChunk(employeeNumber, at);
        chunks.current.set(at, c);
        apply(c);
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <>
      <DayPayCard rows={rows} t={t} locale={locale} {...card} />
      {pending && (
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {locale === "ar" ? "جاري تحميل الأيام…" : "Loading days…"}
        </p>
      )}
      {failed && <p className="text-center text-sm text-destructive">{locale === "ar" ? "تعذّر تحميل الأيام. حاول مرة تانية." : "Could not load the days. Try again."}</p>}
      {hasMore && !pending && (
        <Button type="button" variant="outline" className="self-center" onClick={more}>
          {locale === "ar" ? "عرض أيام أقدم" : "Show older days"}
        </Button>
      )}
    </>
  );
}
