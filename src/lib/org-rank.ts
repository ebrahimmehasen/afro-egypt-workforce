import type { OrgRank, Role } from "@/lib/types";

// The company structure (owner, 23 Dec 2026): مالك المصنع ← المدير التنفيذي ← مدير القسم ← مشرف القسم ← موظف.
// A rank sits on the account, beside its role and page grants. Two things follow from it, both enforced on the server:
//   - who may manage whose permissions: only someone of a HIGHER rank, never oneself, a peer or anyone above, and an
//     owner's permissions are fixed; a permission can only be given by someone who holds it, and taking it away also
//     takes it from everyone that person gave it to, and on down;
//   - whose screens show employees' pay: hidden by rank (OrgRankSetting) or per person (User.hidePay, which wins),
//     set by the owner alone and never applying to an owner.

export const ORG_RANKS: readonly OrgRank[] = ["owner", "executive", "department_manager", "department_supervisor", "employee"];

const LEVEL: Record<OrgRank, number> = { owner: 4, executive: 3, department_manager: 2, department_supervisor: 1, employee: 0 };

type Ranked = { role: Role; orgRank?: OrgRank | null };

/** The account's rank: a system admin is always an owner; no rank set reads as an employee. */
export function rankOf(user: Ranked): OrgRank {
  if (user.role === "admin") return "owner";
  return user.orgRank && user.orgRank !== "owner" ? user.orgRank : "employee";
}

export const rankLevel = (user: Ranked) => LEVEL[rankOf(user)];

/**
 * May `actor` change `target`'s permissions? Only an owner, an executive or a department manager, from a higher rank,
 * never on himself, and never on an owner.
 */
export function canManageAccount(actor: Ranked & { id: string }, target: Ranked & { id: string }): boolean {
  if (actor.id === target.id) return false;
  if (rankOf(target) === "owner") return false;
  return managesPermissions(actor) && rankLevel(actor) > rankLevel(target);
}

/** May this account manage other people's permissions at all (an owner, an executive or a department manager)? */
export function managesPermissions(user: Ranked): boolean {
  return rankLevel(user) >= LEVEL.department_manager;
}

/** The ranks `actor` may give to someone: below his own (an owner gives any rank but owner, which comes with the admin role). */
export function assignableRanks(actor: Ranked): OrgRank[] {
  return ORG_RANKS.filter((r) => r !== "owner" && LEVEL[r] < rankLevel(actor));
}

/** The permissions `actor` may give: an owner any, anyone else only what he holds himself. */
export function grantableKeys<K extends string>(actor: Ranked & { permissions?: string[] }, all: readonly K[]): K[] {
  if (rankOf(actor) === "owner") return [...all];
  const mine = new Set(actor.permissions ?? []);
  return all.filter((k) => mine.has(k));
}

export type Grants = Record<string, string>;

export interface GrantHolder {
  id: string;
  name: string;
  permissions: string[];
  grants: Grants;
}

/**
 * Everyone who loses a permission when `fromId` loses `keys`: each account holding one of those keys because `fromId`
 * gave it, then each account that one gave it to, and on down. The account itself is not in the list.
 */
export function cascadeRevoke(holders: GrantHolder[], fromId: string, keys: string[]): { id: string; name: string; keys: string[] }[] {
  const lost = new Map<string, Set<string>>();
  const queue: { id: string; key: string }[] = keys.map((key) => ({ id: fromId, key }));
  while (queue.length) {
    const { id, key } = queue.shift()!;
    for (const h of holders) {
      if (h.id === fromId || h.grants[key] !== id || !h.permissions.includes(key)) continue;
      const set = lost.get(h.id) ?? new Set<string>();
      if (set.has(key)) continue;
      set.add(key);
      lost.set(h.id, set);
      queue.push({ id: h.id, key });
    }
  }
  return holders.filter((h) => lost.has(h.id)).map((h) => ({ id: h.id, name: h.name, keys: [...lost.get(h.id)!] }));
}

/** The grants map with the given keys recorded as given by `byId` (new ones) and removed ones dropped. */
export function nextGrants(before: Grants, oldKeys: string[], newKeys: string[], byId: string): Grants {
  const out: Grants = {};
  for (const k of newKeys) out[k] = oldKeys.includes(k) && before[k] ? before[k] : byId;
  return out;
}

/** Is employees' pay hidden from this account? The person's own setting wins over the rank's; never for an owner. */
export function resolvePayHidden(user: Ranked & { hidePay?: boolean | null }, rankHides: Partial<Record<OrgRank, boolean>>): boolean {
  const rank = rankOf(user);
  if (rank === "owner") return false;
  if (typeof user.hidePay === "boolean") return user.hidePay;
  return Boolean(rankHides[rank]);
}

/** The rank an account starts with for its role, and the one it moves to when its role changes to or from admin. */
export function rankForRole(role: Role, current?: OrgRank | null): OrgRank {
  if (role === "admin") return "owner";
  if (current && current !== "owner") return current;
  return role === "supervisor" ? "department_supervisor" : "employee";
}

export const readGrants = (v: unknown): Grants =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string")) : {};

/** The dictionary key of each rank's name (t.org[...]). */
export const RANK_LABEL_KEY: Record<OrgRank, "rankOwner" | "rankExecutive" | "rankDepartmentManager" | "rankDepartmentSupervisor" | "rankEmployee"> = {
  owner: "rankOwner",
  executive: "rankExecutive",
  department_manager: "rankDepartmentManager",
  department_supervisor: "rankDepartmentSupervisor",
  employee: "rankEmployee",
};
