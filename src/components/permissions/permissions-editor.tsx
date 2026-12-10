"use client";

import { useFormStatus } from "react-dom";
import { useActionState, useState } from "react";
import { updateUserPermissions } from "@/lib/actions/permissions";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { roleLabel } from "@/lib/i18n/labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { PermissionKey } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { HEAD_BASIC_FIELD_KEYS, type HeadBasicFieldKey } from "@/lib/department-head/config";
import type { HeadAccess } from "@/lib/department-head/access";

interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  directEdit: boolean;
  permissions: string[];
  departmentIds: string[];
  headAccess: HeadAccess;
  caseProofGrant: boolean;
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? t.common.saving : label}</Button>;
}

export function PermissionsEditor({
  user,
  keys,
  departments,
  hrViewCaseProofs,
}: {
  user: StaffUser;
  keys: PermissionKey[];
  departments: { id: string; name: string }[];
  /** Only meaningful for an hr account — the "view raised case-proofs" switch. */
  hrViewCaseProofs: boolean;
}) {
  const t = useT();
  const [state, formAction] = useActionState(updateUserPermissions, {});
  useActionFeedback(state);
  const [granted, setGranted] = useState<Set<string>>(new Set(user.permissions));
  const [scopedDepts, setScopedDepts] = useState<Set<string>>(new Set(user.departmentIds));
  const [active, setActive] = useState(user.active);
  const [directEdit, setDirectEdit] = useState(user.directEdit);
  const [raiseCaseProof, setRaiseCaseProof] = useState(user.headAccess.canRaiseCaseProof);
  const [viewEmployees, setViewEmployees] = useState(user.headAccess.canViewEmployees);
  const [viewPay, setViewPay] = useState(user.headAccess.canViewPay);
  const [viewAttendance, setViewAttendance] = useState(user.headAccess.canViewAttendance);
  const [dataLevel, setDataLevel] = useState<"full" | "basic">(user.headAccess.employeeDataLevel);
  const [basicFields, setBasicFields] = useState<Set<string>>(new Set(user.headAccess.basicFields));
  const [hrViewCases, setHrViewCases] = useState(hrViewCaseProofs);
  const [caseProof, setCaseProof] = useState(user.caseProofGrant);

  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>) => (key: string) =>
    set((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const togglePerm = toggle(setGranted);
  const toggleBasicField = toggle(setBasicFields);
  const allPages = granted.size === keys.length;
  const allDepts = departments.length > 0 && scopedDepts.size === departments.length;
  const toggleDept = toggle(setScopedDepts);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <p className="font-semibold text-foreground">{user.name}</p>
          <p dir="ltr" className="text-xs text-muted-foreground">{user.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{roleLabel(user.role, t)}</Badge>
          {granted.size === 0 && <Badge variant="warning">{t.permissions.pendingBadge}</Badge>}
        </div>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={user.id} />

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">{t.permissions.pagesLabel}</Label>
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => setGranted(allPages ? new Set() : new Set(keys))}
              >
                {allPages ? t.common.clearAll : t.common.selectAll}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {keys.map((key) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    name={`perm_${key}`}
                    checked={granted.has(key)}
                    onCheckedChange={() => togglePerm(key)}
                  />
                  <span>{t.permissions.keys[key]}</span>
                </label>
              ))}
              {/* a department head has this switch in his own section below */}
              {user.role !== "supervisor" && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox name="caseProofGrant" checked={caseProof} onCheckedChange={(v) => setCaseProof(v === true)} />
                  <span>{t.permissions.caseProofLabel}</span>
                </label>
              )}
            </div>
            {user.role !== "supervisor" && <p className="text-xs text-muted-foreground">{t.permissions.caseProofHint}</p>}
            {keys.includes("biometric_device") && (
              <p className="text-xs text-muted-foreground">{t.permissions.biometricDeviceHint}</p>
            )}
          </div>

          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">{t.permissions.departmentsLabel}</Label>
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => setScopedDepts(allDepts ? new Set() : new Set(departments.map((d) => d.id)))}
              >
                {allDepts ? t.common.clearAll : t.common.selectAll}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {departments.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    name={`dept_${d.id}`}
                    checked={scopedDepts.has(d.id)}
                    onCheckedChange={() => toggleDept(d.id)}
                  />
                  <span>{d.name}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {scopedDepts.size === 0 ? t.permissions.allDepartmentsHint : null}
            </p>
          </div>

          {user.role === "supervisor" && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-sm font-semibold text-foreground">{t.permissions.departmentHead.sectionTitle}</p>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox name="headCanRaiseCaseProof" checked={raiseCaseProof} onCheckedChange={(v) => setRaiseCaseProof(v === true)} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t.permissions.departmentHead.raiseCaseProofLabel}</span>
                  <span className="text-xs text-muted-foreground">{t.permissions.departmentHead.raiseCaseProofHint}</span>
                </span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="headCanViewEmployees" checked={viewEmployees} onCheckedChange={(v) => setViewEmployees(v === true)} />
                <span className="font-medium">{t.permissions.departmentHead.viewEmployeesLabel}</span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox name="headCanViewPay" checked={viewPay} onCheckedChange={(v) => setViewPay(v === true)} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t.permissions.departmentHead.viewPayLabel}</span>
                  <span className="text-xs text-muted-foreground">{t.permissions.departmentHead.viewPayHint}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox name="headCanViewAttendance" checked={viewAttendance} onCheckedChange={(v) => setViewAttendance(v === true)} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t.permissions.departmentHead.viewAttendanceLabel}</span>
                  <span className="text-xs text-muted-foreground">{t.permissions.departmentHead.viewAttendanceHint}</span>
                </span>
              </label>

              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <Label className="text-xs text-muted-foreground">{t.permissions.departmentHead.dataLevelLabel}</Label>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="headEmployeeDataLevel" value="full" checked={dataLevel === "full"} onChange={() => setDataLevel("full")} />
                    {t.permissions.departmentHead.dataLevelFull}
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="headEmployeeDataLevel" value="basic" checked={dataLevel === "basic"} onChange={() => setDataLevel("basic")} />
                    {t.permissions.departmentHead.dataLevelBasic}
                  </label>
                </div>
                {dataLevel === "basic" && (
                  <div className="flex flex-col gap-2 ps-1">
                    <span className="text-xs text-muted-foreground">{t.permissions.departmentHead.basicFieldsLabel}</span>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                      {HEAD_BASIC_FIELD_KEYS.map((key: HeadBasicFieldKey) => (
                        <label key={key} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            name={`headBasicField_${key}`}
                            checked={basicFields.has(key)}
                            onCheckedChange={() => toggleBasicField(key)}
                          />
                          <span>{t.permissions.departmentHead.basicFieldKeys[key]}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">{t.permissions.departmentHead.basicFieldsHint}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {user.role === "hr" && (
            <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <Checkbox name="hrCanViewCaseProofs" checked={hrViewCases} onCheckedChange={(v) => setHrViewCases(v === true)} className="mt-0.5" />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{t.permissions.hrCaseProofLabel}</span>
                <span className="text-xs text-muted-foreground">{t.permissions.hrCaseProofHint}</span>
              </span>
            </label>
          )}

          <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <Checkbox
              name="directEdit"
              checked={directEdit}
              onCheckedChange={(v) => setDirectEdit(v === true)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{t.permissions.directEditLabel}</span>
              <span className="text-xs text-muted-foreground">{t.permissions.directEditHint}</span>
            </span>
          </label>

          <div className="flex items-center justify-between border-t border-border pt-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`active-${user.id}`}
                name="active"
                checked={active}
                onCheckedChange={(v) => setActive(v === true)}
              />
              <Label htmlFor={`active-${user.id}`} className="text-sm">{t.permissions.activeToggle}</Label>
            </div>
            <SubmitButton label={t.permissions.save} />
          </div>
          <p className="text-xs text-muted-foreground">{t.permissions.grantHint}</p>
        </form>
      </CardContent>
    </Card>
  );
}
