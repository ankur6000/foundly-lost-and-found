import { z } from "zod";
import { getAuthUser, hashPassword, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

const PasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(10).max(128).regex(/[A-Za-z]/).regex(/[0-9]/) });

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = PasswordSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Use a new password with at least 10 characters, including a letter and a number." }, { status: 400 });
  const current = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!current?.passwordHash || !(await verifyPassword(parsed.data.currentPassword, current.passwordHash))) return Response.json({ error: "Current password is incorrect." }, { status: 401 });
  try {
    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data.newPassword), passwordChangedAt: now, failedLoginCount: 0 } }),
      prisma.riskEvent.updateMany({ where: { userId: user.id, category: "PASSWORD_AGE", resolvedAt: null }, data: { resolvedAt: now, resolutionNote: "Password changed by member." } }),
    ]);
    const delivery = await notifyUsers([user.id], { title: "Your password was changed", message: "The password for your Foundly account was changed successfully. If you did not make this change, contact support immediately.", fieldsUpdated: ["Password"], href: "/account", template: "PASSWORD_CHANGED" }).catch(() => null);
    return Response.json({ ok: true, passwordChangedAt: now, emailSent: Boolean(delivery?.sent) });
  } catch { return Response.json({ error: "Password could not be updated." }, { status: 503 }); }
}
