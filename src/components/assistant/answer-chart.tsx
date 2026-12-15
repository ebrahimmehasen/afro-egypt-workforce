"use client";

import { createElement, useRef, useState } from "react";
import { Download, Table2 } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { CHART_FONT, chartSvg, chartTable, drawChart, type ChartSpec } from "@/lib/assistant/chart";

/** SVG attribute names as React spells them. */
const reactName = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** A chart of an answer: every shape is worked out by drawChart, with a tooltip per mark, its numbers as a table, and a PNG. */
export function AnswerChart({ spec }: { spec: ChartSpec }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [numbers, setNumbers] = useState(false);
  const d = drawChart(spec);
  const table = chartTable(spec);

  function savePng() {
    const img = new window.Image();
    const url = URL.createObjectURL(new Blob([chartSvg(spec)], { type: "image/svg+xml" }));
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = d.width * 2;
      canvas.height = d.height * 2;
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${(spec.title || "chart").replace(/[<>:"/\\|?*]+/g, " ").slice(0, 60)}.png`;
      a.click();
    };
    img.src = url;
  }

  const action = "inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium transition-colors hover:bg-muted";
  return (
    <div className="flex flex-col gap-1.5" data-testid="answer-chart">
      <div ref={box} className="relative overflow-hidden rounded-lg border border-border bg-white" onMouseLeave={() => setTip(null)}>
        <svg viewBox={`0 0 ${d.width} ${d.height}`} role="img" aria-label={spec.title || spec.type} direction="ltr" style={{ direction: "ltr" }} fontFamily={CHART_FONT} className="block h-auto w-full">
          {d.elements.map((e, i) =>
            createElement(
              e.tag,
              {
                key: i,
                ...Object.fromEntries(Object.entries(e.attrs).map(([k, v]) => [reactName(k), v])),
                ...(e.tip
                  ? {
                      onMouseMove: (ev: React.MouseEvent) => {
                        const r = box.current?.getBoundingClientRect();
                        if (r) setTip({ text: e.tip as string, x: ev.clientX - r.left, y: ev.clientY - r.top });
                      },
                      onMouseLeave: () => setTip(null),
                    }
                  : {}),
              },
              e.text,
            ),
          )}
        </svg>
        {tip && (
          <span
            dir="auto"
            className="pointer-events-none absolute z-10 max-w-[14rem] -translate-x-1/2 -translate-y-full rounded-md bg-ink-950 px-2 py-1 text-xs text-white shadow"
            style={{ left: Math.min(Math.max(tip.x, 70), (box.current?.clientWidth ?? 140) - 70), top: Math.max(tip.y - 8, 28) }}
          >
            {tip.text}
          </span>
        )}
      </div>
      <div className="flex gap-1.5">
        <button type="button" className={action} aria-expanded={numbers} onClick={() => setNumbers((n) => !n)}>
          <Table2 className="h-3 w-3" />
          {t.assistant.chartNumbers}
        </button>
        <button type="button" className={action} onClick={savePng}>
          <Download className="h-3 w-3" />
          {t.assistant.chartSave}
        </button>
      </div>
      {numbers && (
        <div className="max-h-60 overflow-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-background/60">
              <tr>{table.header.map((h, i) => <th key={i} className="border-b border-border px-2 py-1.5 text-start font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-b border-border/60 last:border-0">{r.map((c, j) => <td key={j} className="px-2 py-1.5">{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
