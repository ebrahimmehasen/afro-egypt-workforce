"use server";

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "@/lib/login-limits";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";

/** bcrypt only reads the first 72 bytes, so a longer password would silently be cut: refuse it instead. */
const MAX_PASSWORD_BYTES = 72;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Any signed-in account (admin included) changes ITS OWN password here, by giving the current one first. It touches
 * only the caller's own row — the id comes from the session, never from the form — and writes an audit row without
 * the password or its hash. Admins resetting somebody else's password still use resetUserPassword on /users.
 */
export async function changeOwnPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const session = await getSession();
  if (!session) return { error: t.validation.invalidData };

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!current) return { error: t.validation.invalidData, fields: ["currentPassword"] };
  if (next.length < MIN_PASSWORD_LENGTH) return { error: t.users.passwordTooShort, fields: ["newPassword"] };
  if (Buffer.byteLength(next, "utf8") > MAX_PASSWORD_BYTES) return { error: t.users.passwordTooLong, fields: ["newPassword"] };
  if (next !== confirm) return { error: t.users.passwordsDontMatch, fields: ["confirmPassword"] };
  if (next === current) return { error: t.users.passwordSameAsCurrent, fields: ["newPassword"] };

  // the same brake as the login page: a stolen open session must not be able to guess the current password
  const email = session.email.trim().toLowerCase();
  if (loginBlocked(email, "unknown")) return { error: t.users.tooManyAttempts };

  const user = await prisma.user.findUnique({ where: { id: session.id } });
  if (!user || !user.active) return { error: t.validation.invalidData };

  if (!(await bcrypt.compare(current, user.passwordHash))) {
    recordLoginFailure(email, "unknown");
    return { error: t.users.wrongCurrentPassword, fields: ["currentPassword"] };
  }
  clearLoginFailures(email);

  const passwordHash = await bcrypt.hash(next, 10);
  await recordChange(
    {
      module: t.nav.users,
      action: t.users.auditChangeOwnPassword,
      newValue: `${user.name} <${user.email}>`,
    },
    (tx) => tx.user.update({ where: { id: user.id }, data: { passwordHash } }),
  );

  return { success: true, message: t.users.passwordChanged };
}
