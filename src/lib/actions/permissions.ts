"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { isStaffRole, PERMISSION_KEYS } from "@/lib/permissions";
import { ORG_RANKS, RANK_LABEL_KEY, canManageAccount, cascadeRevoke, grantableKeys, managesPermissions, nextGrants, rankOf, readGrants } from "@/lib/org-rank";
import type { OrgRank } from "@/lib/types";
import { HEAD_BASIC_FIELD_KEYS } from "@/lib/department-head/config";
import type { HeadAccessSettings } from "@/lib/types";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";

/** Someone who may manage other people's permissions: an owner, an executive or a department manager (by rank). */
async function guard() {
  const user = await getSession();
  if (!user || !managesPermissions(user)) return null;
  return user;
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Every account holding permissions, with who gave each, for working out what a revoke takes with it. */
async function grantHolders() {
  const all = await prisma.user.findMany({ select: { id: true, name: true, permissions: true, permissionGrants: true } });
  return all.map((u) => ({ id: u.id, name: u.name, permissions: strings(u.permissions), grants: readGrants(u.permissionGrants) }));
}

/**
 * Who else loses a permission if `targetId` loses `keys`: those he gave it to, and on down. The editor asks for this
 * before saving, to name them in its confirmation. Only for someone allowed to edit that account.
 */
export async function previewPermissionCascade(targetId: string, keys: string[]): Promise<{ name: string; keys: string[] }[]> {
  const actor = await guard();
  if (!actor) return [];
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, orgRank: true } });
  if (!target || !canManageAccount(actor, target)) return [];
  return cascadeRevoke(await grantHolders(), targetId, keys.filter((k) => (PERMISSION_KEYS as string[]).includes(k))).map(({ name, keys: lost }) => ({ name, keys: lost }));
}

const schema = z.object({
  id: z.string().min(1),
  active: z.coerce.boolean(),
  directEdit: z.boolean().default(false),
  permissions: z.array(z.enum(PERMISSION_KEYS as [string, ...string[]])).default([]),
  departmentIds: z.array(z.string()).default([]),
  headCanRaiseCaseProof: z.boolean().default(true),
  headCanViewEmployees: z.boolean().default(true),
  headCanViewPay: z.boolean().default(false),
  headCanViewAttendance: z.boolean().default(true),
  headEmployeeDataLevel: z.enum(["full", "basic"]).default("full"),
  headBasicFields: z.array(z.enum(HEAD_BASIC_FIELD_KEYS as unknown as [string, ...string[]])).default([]),
  hrCanViewCaseProofs: z.boolean().default(true),
  caseProofGrant: z.boolean().default(false),
});

/**
 * formData carries one checkbox per PERMISSION_KEYS entry (perm_<key>) and one
 * per department (dept_<id>) + active + id. An empty departmentIds selection
 * means company-wide scope (matches the old hr default).
 */
export async function updateUserPermissions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await guard();
  if (!actor) return { error: t.validation.invalidData };

  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "on" || formData.get("active") === "true";
  const directEdit = formData.get("directEdit") != null;
  const permissions = PERMISSION_KEYS.filter((k) => formData.get(`perm_${k}`) != null);
  const allDepartments = await prisma.department.findMany({ where: { deletedAt: null }, select: { id: true } });
  const departmentIds = allDepartments.map((d) => d.id).filter((depId) => formData.get(`dept_${depId}`) != null);
  const headCanRaiseCaseProof = formData.get("headCanRaiseCaseProof") != null;
  const headCanViewEmployees = formData.get("headCanViewEmployees") != null;
  const headCanViewPay = formData.get("headCanViewPay") != null;
  const headCanViewAttendance = formData.get("headCanViewAttendance") != null;
  const headEmployeeDataLevel = formData.get("headEmployeeDataLevel") === "basic" ? "basic" : "full";
  const headBasicFields = HEAD_BASIC_FIELD_KEYS.filter((k) => formData.get(`headBasicField_${k}`) != null);
  const hrCanViewCaseProofs = formData.get("hrCanViewCaseProofs") != null;
  const caseProofGrant = formData.get("caseProofGrant") != null;

  const parsed = schema.safeParse({
    id, active, directEdit, permissions, departmentIds,
    headCanRaiseCaseProof, headCanViewEmployees, headCanViewPay, headCanViewAttendance, headEmployeeDataLevel, headBasicFields, hrCanViewCaseProofs, caseProofGrant,
  });
  if (!parsed.success) return { error: t.validation.invalidData };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.id } });
  if (!target || !isStaffRole(target.role)) {
    return { error: t.validation.notFound };
  }
  // the structure decides who edits whom: only from a higher rank, never oneself or a peer, never an owner
  if (!canManageAccount(actor, target)) return { error: t.permissions.notYourRank };

  // a permission is given only by someone who holds it: what he doesn't hold stays exactly as it was on the account
  const oldKeys = strings(target.permissions);
  const mine = grantableKeys(actor, PERMISSION_KEYS);
  parsed.data.permissions = PERMISSION_KEYS.filter((k) => (mine.includes(k) ? parsed.data.permissions.includes(k) : oldKeys.includes(k)));
  // below the owner, only the page permissions change: scope, switches and status stay the owner's to set
  if (rankOf(actor) !== "owner") {
    const head = (target.headAccess as HeadAccessSettings | null) ?? {};
    Object.assign(parsed.data, {
      active: target.active,
      directEdit: target.directEdit,
      departmentIds: strings(target.departmentIds),
      headCanRaiseCaseProof: head.canRaiseCaseProof ?? true,
      headCanViewEmployees: head.canViewEmployees ?? true,
      headCanViewPay: head.canViewPay ?? false,
      headCanViewAttendance: head.canViewAttendance ?? true,
      headEmployeeDataLevel: head.employeeDataLevel ?? "full",
      headBasicFields: head.basicFields ?? [],
      hrCanViewCaseProofs: head.hrViewCaseProofs ?? true,
      caseProofGrant: Boolean(head.caseProofGrant),
    });
  }
  const removed = oldKeys.filter((k) => !parsed.data.permissions.includes(k));
  const cascade = removed.length ? cascadeRevoke(await grantHolders(), target.id, removed) : [];
  const grants = nextGrants(readGrants(target.permissionGrants), oldKeys, parsed.data.permissions, actor.id);

  const scopeLabel = (ids: string[]) => (ids.length === 0 ? t.common.allDepartments : ids.join(", "));
  const oldHeadAccess = (target.headAccess as HeadAccessSettings | null) ?? {};
  const headAccess: HeadAccessSettings = {
    canRaiseCaseProof: parsed.data.headCanRaiseCaseProof,
    canViewEmployees: parsed.data.headCanViewEmployees,
    canViewPay: parsed.data.headCanViewPay,
    canViewAttendance: parsed.data.headCanViewAttendance,
    employeeDataLevel: parsed.data.headEmployeeDataLevel,
    basicFields: parsed.data.headBasicFields,
    hrViewCaseProofs: parsed.data.hrCanViewCaseProofs,
    // a department head has his own switch (canRaiseCaseProof); the grant is for everyone else
    caseProofGrant: target.role !== "supervisor" && parsed.data.caseProofGrant,
  };
  const headAccessSummary = (h: HeadAccessSettings) =>
    target.role === "supervisor"
      ? `${h.canRaiseCaseProof ?? true ? "+" : "-"}case-proof ${h.canViewEmployees ?? true ? "+" : "-"}employees ${h.canViewPay ?? false ? "+" : "-"}pay ${h.canViewAttendance ?? true ? "+" : "-"}attendance ${h.employeeDataLevel ?? "full"}(${(h.basicFields ?? []).join(",")})`
      : target.role === "hr"
        ? `${h.hrViewCaseProofs ?? true ? "+" : "-"}case-proof-view ${h.caseProofGrant ? "+" : "-"}case-proof`
        : `${h.caseProofGrant ? "+" : "-"}case-proof`;

  await recordChange(
    {
      module: t.nav.permissions,
      action: t.users.auditUpdate,
      oldValue: `${target.name} — ${(target.permissions as string[] | null)?.join(", ") || "-"} — ${scopeLabel((target.departmentIds as string[] | null) ?? [])} — ${target.active ? t.users.active : t.users.inactive}${target.directEdit ? ` — ${t.permissions.directEditShort}` : ""} — ${headAccessSummary(oldHeadAccess)}`,
      newValue: `${target.name} — ${parsed.data.permissions.join(", ") || "-"} — ${scopeLabel(parsed.data.departmentIds)} — ${parsed.data.active ? t.users.active : t.users.inactive}${parsed.data.directEdit ? ` — ${t.permissions.directEditShort}` : ""} — ${headAccessSummary(headAccess)}`,
      reason: cascade.length ? `${t.permissions.cascadeAudit}: ${cascade.map((c) => `${c.name} (${c.keys.join(", ")})`).join(" · ")}` : undefined,
    },
    async (tx) => {
      const saved = await tx.user.update({
        where: { id: parsed.data.id },
        data: { permissions: parsed.data.permissions, permissionGrants: grants, departmentIds: parsed.data.departmentIds, directEdit: parsed.data.directEdit, active: parsed.data.active, headAccess },
      });
      // the same taking-away, on down the line of whoever was given it through this account, each in the log
      for (const c of cascade) {
        const u = await tx.user.findUnique({ where: { id: c.id }, select: { permissions: true, permissionGrants: true } });
        if (!u) continue;
        const left = strings(u.permissions).filter((k) => !c.keys.includes(k));
        const g = readGrants(u.permissionGrants);
        for (const k of c.keys) delete g[k];
        await tx.user.update({ where: { id: c.id }, data: { permissions: left, permissionGrants: g } });
        await tx.auditLogEntry.create({
          data: { userName: actor.name, module: t.nav.permissions, action: t.permissions.cascadeAction, oldValue: `${c.name} — ${strings(u.permissions).join(", ") || "-"}`, newValue: `${c.name} — ${left.join(", ") || "-"}`, reason: `${t.permissions.cascadeReason} ${target.name}` },
        });
      }
      return saved;
    },
  );

  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}

/**
 * An employee account has no page permissions to edit; the one thing the admin can grant it is «إثبات الحالة», for the
 * departments picked here. Nothing else on the account changes.
 */
export async function updateCaseProofGrant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await guard();
  // the owner's switch alone (the departments it covers are his to choose)
  if (!actor || rankOf(actor) !== "owner") return { error: t.validation.invalidData };

  const target = await prisma.user.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!target || target.role !== "employee") return { error: t.validation.notFound };

  const granted = formData.get("caseProofGrant") != null;
  const allDepartments = await prisma.department.findMany({ where: { deletedAt: null }, select: { id: true } });
  const departmentIds = allDepartments.map((d) => d.id).filter((id) => formData.get(`dept_${id}`) != null);

  const old = (target.headAccess as HeadAccessSettings | null) ?? {};
  await recordChange(
    {
      module: t.nav.permissions,
      action: t.users.auditUpdate,
      oldValue: `${target.name} — ${old.caseProofGrant ? "+" : "-"}case-proof — ${((target.departmentIds as string[] | null) ?? []).join(", ") || "-"}`,
      newValue: `${target.name} — ${granted ? "+" : "-"}case-proof — ${departmentIds.join(", ") || "-"}`,
    },
    (tx) => tx.user.update({ where: { id: target.id }, data: { departmentIds, headAccess: { ...old, caseProofGrant: granted } } }),
  );

  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}

/**
 * The owner sets someone's rank in the structure and whether that person sees employees' pay ("rank" follows the
 * rank's setting). Never an owner's own account or another owner's: the owner rank comes with the system-admin role.
 */
export async function updateOrgPlacement(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await getSession();
  if (!actor || rankOf(actor) !== "owner") return { error: t.permissions.notYourRank };
  const target = await prisma.user.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!target) return { error: t.validation.notFound };
  if (!canManageAccount(actor, target)) return { error: t.permissions.notYourRank };

  const rank = String(formData.get("orgRank") ?? "");
  if (!(ORG_RANKS as readonly string[]).includes(rank) || rank === "owner") return { error: t.validation.invalidData };
  const pay = String(formData.get("hidePay") ?? "rank");
  const hidePay = pay === "hide" ? true : pay === "show" ? false : null;

  const label = (r: OrgRank, h: boolean | null) => `${t.org[RANK_LABEL_KEY[r]]} — ${h === null ? t.org.payFollowsRank : h ? t.org.payHidden : t.org.payShown}`;
  await recordChange(
    {
      module: t.nav.permissions,
      action: t.org.auditPlacement,
      oldValue: `${target.name} — ${label(rankOf(target), target.hidePay)}`,
      newValue: `${target.name} — ${label(rank as OrgRank, hidePay)}`,
    },
    (tx) => tx.user.update({ where: { id: target.id }, data: { orgRank: rank as OrgRank, hidePay } }),
  );
  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}

/** The owner hides (or shows) employees' pay for a whole rank. The owner rank itself is never hidden. */
export async function updateRankPay(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await getSession();
  if (!actor || rankOf(actor) !== "owner") return { error: t.permissions.notYourRank };
  const before = new Map((await prisma.orgRankSetting.findMany()).map((s) => [s.rank, s.hidePay]));
  const ranks = ORG_RANKS.filter((r) => r !== "owner");
  const next = ranks.map((r) => ({ rank: r, hidePay: formData.get(`hide_${r}`) != null }));
  const changed = next.filter((n) => (before.get(n.rank) ?? false) !== n.hidePay);
  if (changed.length === 0) return { success: true, message: t.permissions.saved };
  const show = (r: OrgRank, h: boolean) => `${t.org[RANK_LABEL_KEY[r]]}: ${h ? t.org.payHidden : t.org.payShown}`;
  await recordChange(
    {
      module: t.nav.permissions,
      action: t.org.auditRankPay,
      oldValue: changed.map((c) => show(c.rank, before.get(c.rank) ?? false)).join(" · "),
      newValue: changed.map((c) => show(c.rank, c.hidePay)).join(" · "),
    },
    async (tx) => {
      for (const c of changed) await tx.orgRankSetting.upsert({ where: { rank: c.rank }, create: c, update: { hidePay: c.hidePay } });
    },
  );
  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}
