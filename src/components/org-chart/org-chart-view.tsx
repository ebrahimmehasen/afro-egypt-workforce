"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Maximize2, Minus, Plus, Search, UserRound } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { matchesSearch, type OrgChart, type OrgDepartment, type OrgPerson } from "@/lib/org-chart";

// The structure as a tree that can be moved (drag), zoomed (buttons, ctrl+wheel, pinch) and searched. Departments fold
// and unfold; a search opens the departments that hold a match and dims the rest. Works right-to-left and on a phone.

const MIN = 0.4;
const MAX = 1.6;

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
}

function PersonCard({ p, role, tone = "default", dim, hit }: { p: OrgPerson | null; role: string; tone?: "owner" | "lead" | "default"; dim?: boolean; hit?: boolean }) {
  const t = useT();
  if (!p) {
    return (
      <div className="flex w-52 items-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/30 p-2.5 text-start">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <UserRound className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted-foreground">{t.org.vacant}</p>
          <p className="truncate text-xs text-muted-foreground">{role}</p>
        </div>
      </div>
    );
  }
  const body = (
    <div
      className={cn(
        "flex w-52 items-center gap-2 rounded-xl border bg-background p-2.5 text-start shadow-sm transition",
        tone === "owner" && "border-primary/50 bg-primary/5",
        tone === "lead" && "border-primary/30",
        hit && "ring-2 ring-primary",
        dim && "opacity-35",
        p.employeeNumber && "hover:border-primary",
      )}
      data-testid="org-card"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: p.avatarColor ?? "#64748b" }}>
        {initials(p.name)}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold" title={p.name}>{p.name}</p>
        <p className="truncate text-xs text-muted-foreground" title={p.jobTitle ?? role}>{p.jobTitle ?? role}</p>
        {p.jobTitle && <p className="truncate text-[11px] text-primary">{role}</p>}
      </div>
    </div>
  );
  return p.employeeNumber ? (
    <Link href={`/employees/${p.employeeNumber}`} onPointerDown={(e) => e.stopPropagation()}>
      {body}
    </Link>
  ) : (
    body
  );
}

/** A level of the tree: its cards side by side, joined to the level above by a short line. */
function Level({ children, line = true }: { children: React.ReactNode; line?: boolean }) {
  return (
    <div className="flex flex-col items-center">
      {line && <div className="h-5 w-px bg-border" />}
      <div className="flex max-w-[31rem] flex-wrap justify-center gap-3 sm:max-w-[47rem] lg:max-w-[78rem]">{children}</div>
    </div>
  );
}

function DepartmentBranch({ d, open, onToggle, query }: { d: OrgDepartment; open: boolean; onToggle: () => void; query: string }) {
  const t = useT();
  const people = [d.manager, ...d.supervisors, ...d.employees].filter((p): p is OrgPerson => Boolean(p));
  const searching = query.trim().length > 0;
  const hit = (p: OrgPerson | null) => Boolean(p && searching && matchesSearch(p, query));
  const anyHit = people.some(hit) || (searching && matchesSearch({ id: d.id, name: d.name }, query));
  return (
    <div className={cn("flex flex-col items-center", searching && !anyHit && "opacity-35")}>
      <div className="h-5 w-px bg-border" />
      <button
        type="button"
        onClick={onToggle}
        onPointerDown={(e) => e.stopPropagation()}
        className="flex w-56 items-center justify-between gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-sm"
        aria-expanded={open}
      >
        <span className="truncate">{d.name}</span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-normal opacity-90">
          {t.org.peopleCount.replace("{n}", String(people.length))}
          <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <>
          <Level>
            <PersonCard p={d.manager} role={t.org.rankDepartmentManager} tone="lead" hit={hit(d.manager)} dim={searching && !hit(d.manager)} />
          </Level>
          <Level>
            {d.supervisors.length ? (
              d.supervisors.map((s) => <PersonCard key={s.id} p={s} role={t.org.rankDepartmentSupervisor} tone="lead" hit={hit(s)} dim={searching && !hit(s)} />)
            ) : (
              <PersonCard p={null} role={t.org.rankDepartmentSupervisor} />
            )}
          </Level>
          {d.employees.length > 0 && (
            <Level>
              <div className="flex max-w-[30rem] flex-wrap justify-center gap-2">
                {d.employees.map((e) => (
                  <PersonCard key={e.id} p={e} role={t.org.rankEmployee} hit={hit(e)} dim={searching && !hit(e)} />
                ))}
              </div>
            </Level>
          )}
        </>
      )}
    </div>
  );
}

export function OrgChartView({ chart }: { chart: OrgChart }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [zoom, setZoom] = useState(0.9);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // the whole tree in view: as wide as the box allows, never bigger than life, never below the smallest zoom
  const fit = useCallback(() => {
    const w = box.current?.clientWidth ?? 0;
    const c = content.current?.scrollWidth ?? 0;
    setZoom(w && c ? Math.min(1, Math.max(MIN, Math.floor(((w - 32) / c) * 100) / 100)) : 0.9);
    setPan({ x: 0, y: 0 });
  }, []);
  useEffect(() => fit(), [fit]);

  const clamp = (z: number) => Math.min(MAX, Math.max(MIN, Math.round(z * 100) / 100));
  const searching = query.trim().length > 0;
  // while searching, the departments holding a match open on their own
  const matched = useMemo(() => {
    if (!searching) return new Set<string>();
    return new Set(chart.departments.filter((d) => [d.manager, ...d.supervisors, ...d.employees].some((p) => p && matchesSearch(p, query))).map((d) => d.id));
  }, [chart.departments, query, searching]);
  const hits = matched.size + chart.owners.concat(chart.executives, chart.unassigned).filter((p) => matchesSearch(p, query)).length;
  const isOpen = (id: string) => openIds.has(id) || matched.has(id);
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      drag.current = null;
    } else drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setZoom(clamp((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist));
    } else if (drag.current) {
      setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y });
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  };
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => clamp(z - e.deltaY * 0.002));
  };

  const top = (p: OrgPerson | null, role: string, key: string) => (
    <PersonCard key={key} p={p} role={role} tone="owner" hit={Boolean(p && matchesSearch(p, query))} dim={searching && !(p && matchesSearch(p, query))} />
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.org.search} className="ps-8" aria-label={t.org.search} />
        </div>
        {searching && hits === 0 && <Badge variant="secondary">{t.org.noMatch}</Badge>}
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" onClick={() => setZoom((z) => clamp(z - 0.1))} aria-label={t.org.zoomOut} title={t.org.zoomOut}>
            <Minus className="h-4 w-4" />
          </Button>
          <span className="w-12 text-center text-xs tabular-nums text-muted-foreground" dir="ltr">{Math.round(zoom * 100)}%</span>
          <Button type="button" variant="outline" size="icon" onClick={() => setZoom((z) => clamp(z + 0.1))} aria-label={t.org.zoomIn} title={t.org.zoomIn}>
            <Plus className="h-4 w-4" />
          </Button>
          <Button type="button" variant="outline" size="icon" onClick={fit} aria-label={t.org.resetView} title={t.org.resetView}>
            <Maximize2 className="h-4 w-4" />
          </Button>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpenIds(new Set(chart.departments.map((d) => d.id)))}>
          {t.org.expandAll}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpenIds(new Set())}>
          {t.org.collapseAll}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t.org.dragHint}</p>

      <div
        ref={box}
        className="relative h-[70vh] cursor-grab touch-none overflow-hidden rounded-xl border border-border bg-muted/20 active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        data-testid="org-chart"
      >
        <div className="absolute left-1/2 top-4 origin-top" style={{ transform: `translate(calc(-50% + ${pan.x}px), ${pan.y}px) scale(${zoom})` }}>
          <div ref={content} className="flex w-max flex-col items-center pb-10">
            <Level line={false}>{chart.owners.length ? chart.owners.map((o) => top(o, t.org.rankOwner, o.id)) : top(null, t.org.rankOwner, "owner")}</Level>
            <Level>{chart.executives.length ? chart.executives.map((x) => top(x, t.org.rankExecutive, x.id)) : top(null, t.org.rankExecutive, "exec")}</Level>
            <div className="h-5 w-px bg-border" />
            {/* the departments in rows (sixteen side by side would be too wide to read), under one line from the top */}
            <div className="flex max-w-[31rem] flex-wrap items-start justify-center gap-x-4 gap-y-6 rounded-2xl border-t-2 border-border px-4 pb-4 sm:max-w-[47rem] lg:max-w-[78rem]">
              {chart.departments.map((d) => (
                <DepartmentBranch key={d.id} d={d} open={isOpen(d.id)} onToggle={() => toggle(d.id)} query={query} />
              ))}
              {chart.unassigned.length > 0 && (
                <div className="flex flex-col items-center">
                  <div className="h-5 w-px bg-border" />
                  <div className="flex w-56 flex-col items-center rounded-xl border-2 border-dashed border-amber-400 px-3 py-2 text-sm font-semibold" title={t.org.unassignedHint}>
                    {t.org.unassigned}
                    <span className="text-xs font-normal text-muted-foreground">{t.org.peopleCount.replace("{n}", String(chart.unassigned.length))}</span>
                  </div>
                  <Level>
                    {chart.unassigned.map((p) => (
                      <PersonCard key={p.id} p={p} role={t.org.unassigned} hit={matchesSearch(p, query)} dim={searching && !matchesSearch(p, query)} />
                    ))}
                  </Level>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
