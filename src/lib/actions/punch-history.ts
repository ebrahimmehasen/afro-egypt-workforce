"use server";

import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { inScope, viewerScope } from "@/lib/scope";
import { employeeAttendance, leaveContext, punchRows } from "@/lib/employee-punch-rows";
import { punchChunk } from "@/lib/punch-chunks";
import type { DayPayRow } from "@/lib/day-pay-view";

/**
 * One older chunk of an employee's punch history, for the "show older days" button. Same access rule as the
 * profile page (the viewer must be allowed to see this employee); only the requested slice is calculated.
 */
export async function loadPunchChunk(employeeNumber: string, offset: number): Promise<{ rows: DayPayRow[]; hasMore: boolean }> {
  const user = await requireAccess("/employees");
  const db = await getDb();
  const employee = db.employees.find((e) => e.employeeNumber === employeeNumber);
  if (!employee || !inScope(viewerScope(user, db.employees), employee.id)) return { rows: [], hasMore: false };
  const { slice, hasMore } = punchChunk(employeeAttendance(db, employee), offset);
  const { chargeFor, rule } = await leaveContext(db, employee);
  return { rows: await punchRows(employee, slice, chargeFor, rule.restDays), hasMore };
}
