// Charts in the assistant's answers. The model writes a small JSON description; this file checks it and works out every
// shape itself, so nothing the model writes is ever drawn as markup. The same drawing is used everywhere: as elements in the
// chat (with a tooltip per mark) and as an SVG picture inside Word, PDF and PNG files.

export const CHART_TYPES = ["bar", "hbar", "stacked", "line", "area", "pie", "donut", "stats", "progress", "heatmap", "funnel", "radar"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartSpec {
  type: ChartType;
  title: string;
  labels: string[];
  series: { name: string; values: number[] }[];
  unit: string;
}

const MAX = { labels: 60, series: 8, text: 80, slices: 7, tiles: 8, funnel: 8, radar: 12, heatRows: 31, heatCols: 24 };

/** Fixed order, never cycled (a palette checked for colour-blind separation). */
export const CHART_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;
const INK = "#191919";
const INK_SOFT = "#666666";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";
const SURFACE = "#ffffff";
/** One hue, light to dark, for magnitude (the heatmap). */
const SEQUENTIAL = ["#eaf3fc", "#c6ddf7", "#97c1ef", "#62a1e6", "#257de0", "#1c62b3", "#134784"] as const;
const UP = "#008a17";

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX.text) : "");

/** A chart the model described, checked; null when it cannot be drawn honestly (a missing number, mismatched lengths). */
export function readChart(value: unknown): ChartSpec | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const type = CHART_TYPES.find((t) => t === v.type);
  if (!type || !Array.isArray(v.labels) || !Array.isArray(v.series)) return null;
  const labels = v.labels.map(text);
  const maxSeries = type === "heatmap" ? MAX.heatCols : MAX.series;
  if (labels.length === 0 || labels.length > MAX.labels || v.series.length === 0 || v.series.length > maxSeries) return null;
  const series: ChartSpec["series"] = [];
  for (const s of v.series as Record<string, unknown>[]) {
    if (!s || !Array.isArray(s.values) || s.values.length !== labels.length) return null;
    if (!s.values.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    series.push({ name: text(s.name), values: s.values as number[] });
  }
  const all = series.flatMap((s) => s.values);
  // parts of a whole: one series of amounts that can be added up; a stack cannot hold a negative part either
  if ((type === "pie" || type === "donut" || type === "funnel") && (series.length !== 1 || all.some((n) => n < 0) || all.every((n) => n === 0))) return null;
  if ((type === "stacked" || type === "progress" || type === "radar") && all.some((n) => n < 0)) return null;
  // tiles: one series of figures, an optional second of the figures they are compared with (last month…)
  if (type === "stats" && (series.length > 2 || labels.length > MAX.tiles)) return null;
  // progress: done, and an optional second series of targets (without it the values are percentages)
  if (type === "progress" && (series.length > 2 || (series.length === 2 && series[1].values.some((n) => n <= 0)))) return null;
  if (type === "funnel" && labels.length > MAX.funnel) return null;
  if (type === "radar" && (labels.length < 3 || labels.length > MAX.radar || series.length > 4)) return null;
  if (type === "heatmap" && (labels.length > MAX.heatRows || series.length > MAX.heatCols)) return null;
  return { type, title: text(v.title), labels, series, unit: text(v.unit).slice(0, 16) };
}

export function parseChart(json: string): ChartSpec | null {
  try {
    return readChart(JSON.parse(json));
  } catch {
    return null;
  }
}

/** The numbers behind a chart, as a table (the Excel file, and the table view in the chat). */
export function chartTable(c: ChartSpec): { header: string[]; rows: string[][] } {
  const named = (s: { name: string }, i: number) => s.name || (c.series.length === 1 ? c.title || c.unit || "#" : `#${i + 1}`);
  return { header: ["", ...c.series.map(named)], rows: c.labels.map((l, i) => [l, ...c.series.map((s) => String(s.values[i]))]) };
}

export interface ChartElement {
  tag: "rect" | "line" | "path" | "circle" | "text";
  attrs: Record<string, string | number>;
  text?: string;
  /** What the pointer shows over this mark. */
  tip?: string;
}
export interface ChartDrawing {
  width: number;
  height: number;
  elements: ChartElement[];
}

const isArabic = (s: string) => /[֐-ࣿיִ-ﻼ]/.test(s);
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const widthOf = (s: string, size = 12) => s.length * size * 0.56;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Round steps covering the data, always including zero. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let k = Math.floor(lo / step); k <= Math.ceil(hi / step); k++) ticks.push(Number((k * step).toPrecision(12)));
  return ticks;
}

/** A bar whose far end is rounded and whose foot is square on the baseline. */
function bar(x: number, y: number, w: number, h: number, end: "top" | "bottom" | "right" | "left", r = 4): string {
  const q = Math.min(r, w / 2, h / 2);
  const [x2, y2] = [x + w, y + h];
  const c = { tl: 0, tr: 0, br: 0, bl: 0 };
  if (end === "top") c.tl = c.tr = q;
  if (end === "bottom") c.bl = c.br = q;
  if (end === "right") c.tr = c.br = q;
  if (end === "left") c.tl = c.bl = q;
  return `M${r1(x + c.tl)},${r1(y)}H${r1(x2 - c.tr)}Q${r1(x2)},${r1(y)} ${r1(x2)},${r1(y + c.tr)}V${r1(y2 - c.br)}Q${r1(x2)},${r1(y2)} ${r1(x2 - c.br)},${r1(y2)}H${r1(x + c.bl)}Q${r1(x)},${r1(y2)} ${r1(x)},${r1(y2 - c.bl)}V${r1(y + c.tl)}Q${r1(x)},${r1(y)} ${r1(x + c.tl)},${r1(y)}Z`;
}

export function drawChart(spec: ChartSpec): ChartDrawing {
  const W = 640;
  const PAD = 16;
  const out: ChartElement[] = [];
  const rtl = isArabic(spec.title + spec.labels.join("") + spec.series.map((s) => s.name).join(""));
  const put = (tag: ChartElement["tag"], attrs: ChartElement["attrs"], more: { text?: string; tip?: string } = {}) => out.push({ tag, attrs, ...more });
  const label = (s: string, x: number, y: number, o: { size?: number; fill?: string; anchor?: "start" | "middle" | "end"; bold?: boolean } = {}) =>
    put("text", { x: r1(x), y: r1(y), "font-size": o.size ?? 12, fill: o.fill ?? INK_SOFT, "text-anchor": o.anchor ?? "middle", ...(o.bold ? { "font-weight": 700 } : {}) }, { text: s });
  const value = (n: number) => (spec.unit ? `${fmt(n)} ${spec.unit}` : fmt(n));

  let top = PAD;
  if (spec.title) {
    label(short(spec.title, 70), rtl ? W - PAD : PAD, top + 14, { size: 15, fill: INK, bold: true, anchor: rtl ? "end" : "start" });
    top += 30;
  }

  const pct = (n: number) => `${fmt(Math.round(n * 1000) / 10)}%`;

  // KPI tiles: the headline figures themselves, each in its own card, with the change from the figure compared with
  if (spec.type === "stats") {
    const cur = spec.series[0].values;
    const prev = spec.series[1]?.values;
    const cols = Math.min(4, spec.labels.length);
    const gap = 12;
    const w = (W - PAD * 2 - gap * (cols - 1)) / cols;
    const h = prev ? 96 : 80;
    spec.labels.forEach((l, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = rtl ? W - PAD - (c + 1) * w - c * gap : PAD + c * (w + gap);
      const y = top + r * (h + gap);
      const tip = `${l}: ${value(cur[i])}${prev ? ` (${spec.series[1].name || "—"}: ${value(prev[i])})` : ""}`;
      put("rect", { x: r1(x), y: r1(y), width: r1(w), height: h, rx: 10, fill: "#f7f8fa", stroke: GRID, "stroke-width": 1 }, { tip });
      put("rect", { x: r1(rtl ? x + w - 4 : x), y: r1(y + 14), width: 4, height: 24, rx: 2, fill: CHART_COLORS[i % CHART_COLORS.length] });
      const tx = rtl ? x + w - 14 : x + 14;
      const anchor = rtl ? "end" : "start";
      label(short(l, Math.floor(w / 7)), tx, y + 24, { size: 12, anchor });
      const big = fmt(cur[i]);
      label(big, tx, y + 54, { size: widthOf(big, 24) > w - 60 ? 18 : 24, fill: INK, bold: true, anchor });
      if (spec.unit) label(spec.unit, rtl ? tx - widthOf(big, 24) - 6 : tx + widthOf(big, 24) + 6, y + 54, { size: 12, anchor });
      if (prev) {
        const d = prev[i] === 0 ? null : (cur[i] - prev[i]) / Math.abs(prev[i]);
        // up or down is not good or bad by itself (fewer absences is good news), so the change is told in words and arrows, not colour
        const vs = spec.series[1].name ? (rtl ? ` عن ${spec.series[1].name}` : ` vs ${spec.series[1].name}`) : "";
        const txt = d === null ? `${spec.series[1].name}: ${fmt(prev[i])}` : d === 0 ? `= ${pct(0)}${vs}` : `${d > 0 ? "▲" : "▼"} ${pct(Math.abs(d))}${vs}`;
        label(short(txt, Math.floor(w / 6)), tx, y + 80, { size: 11, anchor });
      }
    });
    const rows = Math.ceil(spec.labels.length / cols);
    return { width: W, height: r1(top + rows * (h + gap) - gap + PAD), elements: out };
  }

  // progress: each item's meter toward its target (or toward 100%)
  if (spec.type === "progress") {
    const done = spec.series[0].values;
    const target = spec.series[1]?.values;
    const step = 46;
    spec.labels.forEach((l, i) => {
      const share = target ? done[i] / target[i] : done[i] / 100;
      const y = top + i * step;
      const x0 = PAD;
      const x1 = W - PAD;
      const tip = target ? `${l}: ${value(done[i])} / ${value(target[i])} (${pct(share)})` : `${l}: ${pct(share)}`;
      label(short(l, 50), rtl ? x1 : x0, y + 14, { fill: INK, anchor: rtl ? "end" : "start" });
      label(target ? `${pct(share)} · ${fmt(done[i])} / ${fmt(target[i])}` : pct(share), rtl ? x0 : x1, y + 14, { size: 11, anchor: rtl ? "start" : "end" });
      put("rect", { x: x0, y: y + 22, width: x1 - x0, height: 10, rx: 5, fill: GRID }, { tip });
      const fw = Math.max(0, Math.min(1, share)) * (x1 - x0);
      if (fw > 0) put("rect", { x: r1(rtl ? x1 - fw : x0), y: y + 22, width: r1(fw), height: 10, rx: 5, fill: share >= 1 ? UP : CHART_COLORS[0] }, { tip });
    });
    return { width: W, height: r1(top + spec.labels.length * step + PAD - 6), elements: out };
  }

  // heatmap: rows are the labels, columns the series; the darker the cell, the larger the number
  if (spec.type === "heatmap") {
    const cols = spec.series.length;
    const rows = spec.labels.length;
    const longest = Math.max(...spec.labels.map((l) => l.length));
    const nameW = Math.min(150, widthOf("x".repeat(Math.min(longest, 22)), 11) + 12);
    const gx = rtl ? PAD : PAD + nameW;
    const gw = W - PAD * 2 - nameW;
    const cw = gw / cols;
    const ch = Math.max(16, Math.min(30, 360 / rows));
    const vals = spec.series.flatMap((s) => s.values);
    const [mn, mx] = [Math.min(...vals), Math.max(...vals)];
    const level = (v: number) => (mx === mn ? 3 : Math.min(SEQUENTIAL.length - 1, Math.floor(((v - mn) / (mx - mn)) * SEQUENTIAL.length)));
    const head = top + 14;
    const every = Math.max(1, Math.ceil((widthOf("x".repeat(Math.min(8, Math.max(...spec.series.map((s) => s.name.length)))), 10) + 4) / cw));
    spec.series.forEach((s, j) => {
      const cx = rtl ? gx + gw - (j + 0.5) * cw : gx + (j + 0.5) * cw;
      if (j % every === 0) label(short(s.name || `#${j + 1}`, 10), cx, head, { size: 10 });
    });
    spec.labels.forEach((l, i) => {
      const y = head + 8 + i * ch;
      label(short(l, 22), rtl ? W - PAD : PAD + nameW - 8, y + ch / 2 + 4, { size: 11, fill: INK, anchor: "end" });
      spec.series.forEach((s, j) => {
        const v = s.values[i];
        const x = rtl ? gx + gw - (j + 1) * cw : gx + j * cw;
        const lv = level(v);
        put("rect", { x: r1(x + 1), y: r1(y + 1), width: r1(cw - 2), height: r1(ch - 2), rx: 3, fill: SEQUENTIAL[lv] }, { tip: `${l} — ${s.name}: ${value(v)}` });
        if (cw >= 30 && ch >= 18) label(fmt(v), x + cw / 2, y + ch / 2 + 4, { size: 10, fill: lv >= 4 ? SURFACE : INK });
      });
    });
    const by = head + 8 + rows * ch + 12;
    // the scale, light to dark
    const lx = rtl ? PAD + 40 : W - PAD - 40 - SEQUENTIAL.length * 18;
    SEQUENTIAL.forEach((c, k) => put("rect", { x: r1(lx + k * 18), y: by, width: 16, height: 8, rx: 2, fill: c }));
    label(fmt(mn), lx - 4, by + 8, { size: 10, anchor: "end" });
    label(fmt(mx) + (spec.unit ? ` ${spec.unit}` : ""), lx + SEQUENTIAL.length * 18 + 2, by + 8, { size: 10, anchor: "start" });
    return { width: W, height: r1(by + 8 + PAD), elements: out };
  }

  // funnel: each stage as a centred bar, with its share of the first stage
  if (spec.type === "funnel") {
    const v = spec.series[0].values;
    const first = v[0] || Math.max(...v);
    const max = Math.max(...v);
    const step = 44;
    const cx = W / 2;
    const maxW = W - PAD * 2 - 40;
    spec.labels.forEach((l, i) => {
      const w = Math.max(24, (v[i] / max) * maxW);
      const y = top + i * step;
      const tip = `${l}: ${value(v[i])} (${pct(v[i] / first)})`;
      put("rect", { x: r1(cx - w / 2), y, width: r1(w), height: step - 8, rx: 6, fill: CHART_COLORS[0], "fill-opacity": r1(1 - i * (0.55 / Math.max(1, spec.labels.length - 1))) }, { tip });
      const txt = short(`${l} · ${fmt(v[i])}${i ? ` (${pct(v[i] / first)})` : ""}`, 60);
      // a label that does not fit inside its bar sits beside it
      const inside = widthOf(txt, 12) < w - 16;
      label(txt, inside ? cx : rtl ? cx - w / 2 - 8 : cx + w / 2 + 8, y + (step - 8) / 2 + 5, { fill: inside ? SURFACE : INK, bold: inside, anchor: inside ? "middle" : rtl ? "end" : "start" });
    });
    return { width: W, height: r1(top + spec.labels.length * step + PAD - 8), elements: out };
  }

  // radar: a profile over a few measures on one scale (an evaluation's criteria…)
  if (spec.type === "radar") {
    const n = spec.labels.length;
    const R = 120;
    let legendH = 0;
    if (spec.series.length > 1) {
      spec.series.forEach((s, j) => {
        const x = rtl ? W - PAD - j * 150 : PAD + j * 150;
        put("rect", { x: rtl ? x - 10 : x, y: top, width: 10, height: 10, rx: 2, fill: CHART_COLORS[j] });
        label(short(s.name, 18), rtl ? x - 16 : x + 16, top + 9, { anchor: rtl ? "end" : "start" });
      });
      legendH = 26;
    }
    const cx = W / 2;
    const cy = top + legendH + R + 24;
    const ticks = niceTicks(0, Math.max(...spec.series.flatMap((s) => s.values)), 4);
    const hi = ticks[ticks.length - 1];
    const pt = (i: number, r: number) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
    for (const t of ticks.slice(1)) {
      put("path", { d: spec.labels.map((_, i) => `${i ? "L" : "M"}${pt(i, (t / hi) * R).map(r1).join(",")}`).join("") + "Z", fill: "none", stroke: GRID, "stroke-width": 1 });
      label(fmt(t), cx + 4, cy - (t / hi) * R + 4, { size: 10, anchor: "start" });
    }
    spec.labels.forEach((l, i) => {
      const [x, y] = pt(i, R);
      put("line", { x1: cx, y1: cy, x2: r1(x), y2: r1(y), stroke: GRID, "stroke-width": 1 });
      const [lx, ly] = pt(i, R + 18);
      label(short(l, 18), lx, ly + 4, { fill: INK, anchor: Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end" });
    });
    spec.series.forEach((s, j) => {
      const d = s.values.map((v, i) => `${i ? "L" : "M"}${pt(i, (v / hi) * R).map(r1).join(",")}`).join("") + "Z";
      put("path", { d, fill: CHART_COLORS[j], "fill-opacity": 0.15, stroke: CHART_COLORS[j], "stroke-width": 2, "stroke-linejoin": "round" });
      s.values.forEach((v, i) => {
        const [x, y] = pt(i, (v / hi) * R);
        put("circle", { cx: r1(x), cy: r1(y), r: 4, fill: CHART_COLORS[j], stroke: SURFACE, "stroke-width": 2 }, { tip: `${spec.labels[i]}${spec.series.length > 1 ? ` — ${s.name}` : ""}: ${value(v)}` });
      });
    });
    return { width: W, height: r1(cy + R + 30), elements: out };
  }

  if (spec.type === "pie" || spec.type === "donut") {
    const hole = spec.type === "donut" ? 58 : 0;
    // at most MAX.slices parts: the smallest ones fold into "other" instead of getting a colour nobody can tell apart
    let parts = spec.labels.map((l, i) => ({ label: l, n: spec.series[0].values[i] })).filter((p) => p.n > 0).sort((a, b) => b.n - a.n);
    if (parts.length > MAX.slices) {
      const rest = parts.slice(MAX.slices - 1);
      parts = [...parts.slice(0, MAX.slices - 1), { label: rtl ? "أخرى" : "Other", n: rest.reduce((s, p) => s + p.n, 0) }];
    }
    const total = parts.reduce((s, p) => s + p.n, 0);
    const R = 100;
    const cx = rtl ? W - PAD - R - 20 : PAD + R + 20;
    const cy = top + R + 8;
    let a = -Math.PI / 2;
    parts.forEach((p, i) => {
      const share = p.n / total;
      // a full circle has no start and end point to draw an arc between
      const b = a + Math.min(share, 0.9999) * 2 * Math.PI;
      const at = (angle: number, r: number) => `${r1(cx + r * Math.cos(angle))},${r1(cy + r * Math.sin(angle))}`;
      const big = b - a > Math.PI ? 1 : 0;
      const tip = `${p.label}: ${value(p.n)} (${fmt(Math.round(share * 1000) / 10)}%)`;
      const inner = hole ? `L${at(b, hole)}A${hole},${hole} 0 ${big} 0 ${at(a, hole)}Z` : `L${r1(cx)},${r1(cy)}Z`;
      put("path", { d: `M${at(a, R)}A${R},${R} 0 ${big} 1 ${at(b, R)}${inner}`, fill: CHART_COLORS[i], stroke: SURFACE, "stroke-width": 2 }, { tip });
      a += share * 2 * Math.PI;
      const y = cy - (parts.length * 24) / 2 + i * 24 + 16;
      const x = rtl ? cx - R - 40 : cx + R + 40;
      put("rect", { x: rtl ? x - 10 : x, y: y - 10, width: 10, height: 10, rx: 2, fill: CHART_COLORS[i] });
      label(short(tip, 44), rtl ? x - 18 : x + 18, y, { fill: INK, anchor: rtl ? "end" : "start" });
    });
    if (hole) label(fmt(total), cx, cy + 6, { size: 18, fill: INK, bold: true });
    return { width: W, height: r1(cy + R + PAD), elements: out };
  }

  if (spec.series.length > 1) {
    // one legend row (or more), each name beside its colour
    let x = rtl ? W - PAD : PAD;
    for (const [i, s] of spec.series.entries()) {
      const name = short(s.name || `#${i + 1}`, 28);
      const w = 16 + widthOf(name) + 16;
      if (rtl ? x - w < PAD : x + w > W - PAD) {
        x = rtl ? W - PAD : PAD;
        top += 20;
      }
      put("rect", { x: r1(rtl ? x - 10 : x), y: top, width: 10, height: 10, rx: 2, fill: CHART_COLORS[i] });
      label(name, rtl ? x - 16 : x + 16, top + 9, { anchor: rtl ? "end" : "start" });
      x += rtl ? -w : w;
    }
    top += 24;
  }

  const n = spec.labels.length;
  const stackTotals = spec.labels.map((_, i) => spec.series.reduce((s, x) => s + x.values[i], 0));
  const all = spec.type === "stacked" ? stackTotals : spec.series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  const longest = Math.max(...spec.labels.map((l) => l.length));
  const tipOf = (i: number, s: number) => `${spec.labels[i]}${spec.series.length > 1 ? ` — ${spec.series[s].name}` : ""}: ${value(spec.series[s].values[i])}`;

  // names that would not fit under columns read better beside horizontal bars
  if (spec.type === "hbar" || (spec.type === "bar" && (n > 10 || widthOf("x".repeat(longest), 11) > (W - 90) / n))) {
    const k = spec.series.length;
    const thick = k === 1 ? 18 : Math.max(8, 16 - k);
    const group = k * thick + (k - 1) * 2;
    const step = group + (k === 1 ? 10 : 14);
    const nameW = Math.min(190, widthOf("x".repeat(Math.min(longest, 28))) + 10);
    const x0 = PAD + nameW;
    const x1 = W - PAD - 56;
    const X = (v: number) => x0 + ((v - lo) / (hi - lo)) * (x1 - x0);
    const bottom = top + n * step;
    for (const t of ticks) {
      put("line", { x1: r1(X(t)), x2: r1(X(t)), y1: top, y2: r1(bottom), stroke: t === 0 ? AXIS : GRID, "stroke-width": 1 });
      label(fmt(t), X(t), bottom + 16, { size: 11 });
    }
    spec.labels.forEach((l, i) => {
      const y = top + i * step + (step - group) / 2;
      label(short(l, 28), x0 - 8, y + group / 2 + 4, { anchor: "end", fill: INK });
      spec.series.forEach((s, j) => {
        const v = s.values[i];
        const yy = y + j * (thick + 2);
        const [a, b] = [X(Math.min(0, v)), X(Math.max(0, v))];
        if (b - a > 0) put("path", { d: bar(a, yy, b - a, thick, v >= 0 ? "right" : "left"), fill: CHART_COLORS[j] }, { tip: tipOf(i, j) });
        if (k <= 2) label(fmt(v), b + 5, yy + thick / 2 + 4, { size: 11, anchor: "start" });
      });
    });
    if (spec.unit) label(spec.unit, x1 + 50, bottom + 16, { size: 11, anchor: "end" });
    return { width: W, height: r1(bottom + 28), elements: out };
  }

  const H = 250;
  const x0 = PAD + Math.max(...ticks.map((t) => widthOf(fmt(t), 11))) + 8;
  const x1 = W - PAD;
  const y0 = top + 14;
  const y1 = y0 + H;
  const Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  if (spec.unit) label(spec.unit, PAD, top + 2, { size: 11, anchor: "start" });
  for (const t of ticks) {
    put("line", { x1: r1(x0), x2: x1, y1: r1(Y(t)), y2: r1(Y(t)), stroke: t === 0 ? AXIS : GRID, "stroke-width": 1 });
    label(fmt(t), x0 - 6, Y(t) + 4, { size: 11, anchor: "end" });
  }
  const slot = (x1 - x0) / n;
  const mid = (i: number) => x0 + slot * (i + 0.5);
  // as many names under the axis as fit without touching
  const every = Math.max(1, Math.ceil((widthOf("x".repeat(Math.min(longest, 16)), 11) + 8) / slot));
  spec.labels.forEach((l, i) => {
    if (i % every === 0) label(short(l, 16), mid(i), y1 + 18, { size: 11 });
  });

  if (spec.type === "line" || spec.type === "area") {
    // area: the same lines, each with a light fill down to zero (one or two series read best)
    if (spec.type === "area")
      spec.series.forEach((s, j) => {
        const base = r1(Y(Math.max(lo, Math.min(0, hi))));
        const d = s.values.map((v, i) => `${i ? "L" : "M"}${r1(mid(i))},${r1(Y(v))}`).join("") + `L${r1(mid(n - 1))},${base}L${r1(mid(0))},${base}Z`;
        put("path", { d, fill: CHART_COLORS[j], "fill-opacity": spec.series.length > 1 ? 0.12 : 0.18, stroke: "none" });
      });
    spec.series.forEach((s, j) => {
      put("path", { d: s.values.map((v, i) => `${i ? "L" : "M"}${r1(mid(i))},${r1(Y(v))}`).join(""), fill: "none", stroke: CHART_COLORS[j], "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
      s.values.forEach((v, i) => {
        if (n <= 31) put("circle", { cx: r1(mid(i)), cy: r1(Y(v)), r: 4, fill: CHART_COLORS[j], stroke: SURFACE, "stroke-width": 2 });
      });
    });
    // larger invisible targets, on top of every line
    spec.series.forEach((s, j) => s.values.forEach((v, i) => put("circle", { cx: r1(mid(i)), cy: r1(Y(v)), r: 10, fill: "#000000", "fill-opacity": 0 }, { tip: tipOf(i, j) })));
  } else if (spec.type === "stacked") {
    const w = Math.min(48, slot * 0.62);
    spec.labels.forEach((_, i) => {
      let base = 0;
      const last = spec.series.reduce((m, s, j) => (s.values[i] > 0 ? j : m), -1);
      spec.series.forEach((s, j) => {
        const v = s.values[i];
        if (v <= 0) return;
        const [yTop, yBottom] = [Y(base + v), Y(base)];
        // a hairline of surface between two parts
        const h = Math.max(1, yBottom - yTop - (base > 0 ? 2 : 0));
        put("path", { d: bar(mid(i) - w / 2, yTop, w, h, "top", j === last ? 4 : 0), fill: CHART_COLORS[j] }, { tip: tipOf(i, j) });
        base += v;
      });
      if (n <= 14) label(fmt(stackTotals[i]), mid(i), Y(stackTotals[i]) - 6, { size: 11 });
    });
  } else {
    const k = spec.series.length;
    const w = Math.min(44, (slot * 0.72 - (k - 1) * 2) / k);
    const group = k * w + (k - 1) * 2;
    spec.labels.forEach((_, i) =>
      spec.series.forEach((s, j) => {
        const v = s.values[i];
        const x = mid(i) - group / 2 + j * (w + 2);
        const [a, b] = [Y(Math.max(0, v)), Y(Math.min(0, v))];
        if (b - a > 0) put("path", { d: bar(x, a, w, b - a, v >= 0 ? "top" : "bottom"), fill: CHART_COLORS[j] }, { tip: tipOf(i, j) });
        // a number on every bar only while the bars are wide enough to carry it
        if (widthOf(fmt(v), 11) <= w + 10) label(fmt(v), x + w / 2, v >= 0 ? a - 5 : b + 13, { size: 11 });
      }),
    );
  }
  return { width: W, height: r1(y1 + 30), elements: out };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const CHART_FONT = "Cairo, Tahoma, Arial, sans-serif";

/** The same drawing as a stand-alone picture. */
export function chartSvg(spec: ChartSpec): string {
  const d = drawChart(spec);
  const body = d.elements
    .map((e) => {
      const attrs = Object.entries(e.attrs).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join("");
      return e.text === undefined ? `<${e.tag}${attrs}/>` : `<${e.tag}${attrs}>${esc(e.text)}</${e.tag}>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d.width}" height="${d.height}" viewBox="0 0 ${d.width} ${d.height}" font-family="${CHART_FONT}" direction="ltr"><rect width="${d.width}" height="${d.height}" fill="${SURFACE}"/>${body}</svg>`;
}
