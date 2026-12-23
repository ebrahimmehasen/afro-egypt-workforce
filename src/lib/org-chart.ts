import type { Department, Employee, OrgRank, Role } from "@/lib/types";
import type { Scope } from "@/lib/scope";
import { rankOf } from "@/lib/org-rank";

// the browser imports this file too (the search), so it must not pull in the server's scope module
const inScope = (scope: Scope, id: string) => scope.all || scope.ids.has(id);

// The company structure as a tree (owner, 23 Dec 2026): مالك المصنع ← المدير التنفيذي ← مديرو الأقسام ← مشرفو
// الأقسام ← موظفو كل قسم. Built on the server from what the viewer may see: the departments' people are cut to his
// scope, and nothing about pay is ever in it (a card has a name, a job and a number, no salary).

export interface OrgPerson {
  id: string;
  name: string;
  jobTitle?: string;
  /** The employee's number, for the link to his file; absent for an account with no employee file (an owner). */
  employeeNumber?: string;
  avatarColor?: string;
  onLeave?: boolean;
}

export interface OrgDepartment {
  id: string;
  name: string;
  /** null: the manager's seat is vacant (شاغر). */
  manager: OrgPerson | null;
  supervisors: OrgPerson[];
  employees: OrgPerson[];
}

export interface OrgChart {
  owners: OrgPerson[];
  executives: OrgPerson[];
  departments: OrgDepartment[];
  /** People whose department is gone or missing (غير محدد). */
  unassigned: OrgPerson[];
}

export interface OrgAccount {
  id: string;
  name: string;
  role: Role;
  orgRank: OrgRank | null;
  active: boolean;
  employeeId: string | null;
}

const current = (e: Employee) => e.status !== "terminated";

function person(e: Employee): OrgPerson {
  return { id: e.id, name: e.name.trim(), jobTitle: e.jobTitle?.trim() || undefined, employeeNumber: e.employeeNumber, avatarColor: e.avatarColor, onLeave: e.status === "on_leave" };
}

const byName = (a: OrgPerson, b: OrgPerson) => a.name.localeCompare(b.name, "ar");

export function buildOrgChart({ accounts, employees, departments, supervisors, scope }: {
  accounts: OrgAccount[];
  employees: Employee[];
  departments: Department[];
  /** departmentId → the employee ids of its supervisors */
  supervisors: Map<string, string[]>;
  scope: Scope;
}): OrgChart {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const visible = (e: Employee | undefined): e is Employee => Boolean(e && current(e) && inScope(scope, e.id));
  const fromAccount = (a: OrgAccount): OrgPerson => {
    const e = a.employeeId ? byId.get(a.employeeId) : undefined;
    return e && current(e) ? person(e) : { id: a.id, name: a.name.trim() };
  };

  const live = accounts.filter((a) => a.active);
  const owners = live.filter((a) => rankOf(a) === "owner").map(fromAccount).sort(byName);
  const executives = live.filter((a) => rankOf(a) === "executive").map(fromAccount).sort(byName);

  const placed = new Set<string>();
  const out: OrgDepartment[] = [];
  for (const d of departments) {
    const m = d.managerId ? byId.get(d.managerId) : undefined;
    const manager = m && current(m) ? m : undefined;
    const sups = (supervisors.get(d.id) ?? []).map((id) => byId.get(id)).filter((e): e is Employee => Boolean(e && current(e)));
    const members = employees.filter((e) => e.departmentId === d.id && current(e));
    const seen = (e: Employee) => inScope(scope, e.id);
    // a department the viewer reaches nobody in is left out (company-wide eyes see every one, empty or not)
    if (!scope.all && ![manager, ...sups, ...members].some((e) => e && seen(e))) continue;
    if (manager) placed.add(manager.id);
    for (const s of sups) placed.add(s.id);
    const lead = new Set([manager?.id, ...sups.map((s) => s.id)]);
    out.push({
      id: d.id,
      name: d.name.trim(),
      manager: manager && seen(manager) ? person(manager) : manager ? { id: manager.id, name: manager.name.trim(), jobTitle: manager.jobTitle } : null,
      supervisors: sups.map((s) => (seen(s) ? person(s) : { id: s.id, name: s.name.trim(), jobTitle: s.jobTitle })).sort(byName),
      employees: members.filter((e) => !lead.has(e.id) && seen(e)).map(person).sort(byName),
    });
    for (const e of members) placed.add(e.id);
  }

  const known = new Set(departments.map((d) => d.id));
  const unassigned = employees.filter((e) => visible(e) && !known.has(e.departmentId) && !placed.has(e.id)).map(person).sort(byName);
  return { owners, executives, departments: out, unassigned };
}

/** Does this card match the search (name, job or number; Arabic letters folded so ا/أ/إ and ه/ة and ى/ي match)? */
export function matchesSearch(p: OrgPerson, query: string): boolean {
  const fold = (s: string) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
  const q = fold(query);
  if (!q) return false;
  return [p.name, p.jobTitle ?? "", p.employeeNumber ?? ""].some((v) => fold(v).includes(q));
}
