"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "@/lib/login-limits";
import { isLandingHost } from "@/lib/landing-host";
import { isApplyOnlyHost } from "@/lib/apply-host-gate";
import { canUseAssistant } from "@/lib/permissions";
import { clientIp } from "@/lib/recruitment/rate-limit";
import type { HeadAccessSettings } from "@/lib/types";

export interface LoginState {
  error?: string;
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function loginAction(_prevState: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const invalid = { error: "البريد الإلكتروني أو كلمة المرور غير صحيحة" };
  if (!parsed.success) return invalid;

  const email = parsed.data.email.trim().toLowerCase();
  // on a public hostname only Cloudflare's header counts as the visitor's address (a client can set x-forwarded-for to anything)
  const h = await headers();
  const host = h.get("host");
  const ip = clientIp(h, { trustOnlyCloudflare: isLandingHost(host) || isApplyOnlyHost(host) });
  if (loginBlocked(email, ip)) return { error: "محاولات كتير. جرّب بعد شوية." };

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active) {
    recordLoginFailure(email, ip);
    return invalid;
  }

  const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!ok) {
    recordLoginFailure(email, ip);
    return invalid;
  }
  // the public hostname only ever opens the AI chat, which is for admins: nobody else gets a session from it
  const publicFront = isLandingHost(host);
  if (publicFront && !canUseAssistant({ role: user.role, permissions: [] })) {
    return { error: "الدخول من هنا للمديرين فقط. استخدم عنوان النظام الداخلي." };
  }
  clearLoginFailures(email);

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await setSessionCookie({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    employeeId: user.employeeId ?? undefined,
    departmentId: user.departmentId ?? undefined,
    departmentIds: Array.isArray(user.departmentIds) ? (user.departmentIds as string[]) : [],
    permissions: Array.isArray(user.permissions) ? (user.permissions as string[]) : [],
    headAccess: user.headAccess as HeadAccessSettings | null,
    orgRank: user.orgRank,
  });
  redirect(publicFront ? "/assistant" : "/dashboard");
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/login");
}
