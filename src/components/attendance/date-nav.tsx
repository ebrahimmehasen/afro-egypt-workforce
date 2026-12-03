"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { addDays, validDay } from "@/lib/today";

/** How long a typed date must stay unchanged before the page moves to it. */
export const DATE_NAV_DEBOUNCE_MS = 450;

export function DateNav({ date }: { date: string }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [draft, setDraft] = useState(date);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // the page moved (arrows, link, back button): show its date
  useEffect(() => setDraft(date), [date]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function go(newDate: string) {
    startTransition(() => {
      router.push(`/attendance?date=${newDate}`);
    });
  }

  // typing a year passes through 0002, 0020, 0202 ... : only a complete, supported date moves the page, and only
  // once the box has been still for a moment. The box is never locked while the page loads.
  function onType(value: string) {
    setDraft(value);
    if (timer.current) clearTimeout(timer.current);
    const ok = validDay(value);
    if (!ok || ok === date) return;
    timer.current = setTimeout(() => go(ok), DATE_NAV_DEBOUNCE_MS);
  }

  const Prev = locale === "ar" ? ChevronRight : ChevronLeft;
  const Next = locale === "ar" ? ChevronLeft : ChevronRight;

  return (
    <div className="flex items-center gap-1" aria-busy={isPending}>
      <Button variant="outline" size="icon" onClick={() => go(addDays(date, -1))} aria-label={t.attendance.prevDay}>
        <Prev className="h-4 w-4" />
      </Button>
      <Input type="date" value={draft} min="2000-01-01" max="2100-12-31" onChange={(e) => onType(e.target.value)} className="w-40" />
      <Button variant="outline" size="icon" onClick={() => go(addDays(date, 1))} aria-label={t.attendance.nextDay}>
        <Next className="h-4 w-4" />
      </Button>
    </div>
  );
}
