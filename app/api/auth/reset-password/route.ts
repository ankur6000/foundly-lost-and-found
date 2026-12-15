import { createHash } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

const Input = z.object({ token: z.string().min(20).max(200), password: z.string().min(10).max(128).regex(/[A-Za-z]/).regex(/[0-9]/) });

export async function POST(request: Request) {
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a password with at least 10 characters, a letter, and a number." }, { status: 400 });
  const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
  try {
    const token = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true, expiresAt: true, usedAt: true } });
    if (!token || token.usedAt || token.expiresAt <= new Date()) return Response.json({ error: "This password reset link has expired or was already used. Request another one." }, { status: 400 });
    await prisma.$transaction([
      prisma.user.update({ where: { id: token.userId }, data: { passwordHash: await hashPassword(parsed.data.password), passwordChangedAt: new Date(), failedLoginCount: 0 } }),
      prisma.passwordResetToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
      prisma.session.deleteMany({ where: { userId: token.userId } }),
      prisma.passwordResetToken.updateMany({ where: { userId: token.userId, id: { not: token.id }, usedAt: null }, data: { usedAt: new Date() } }),
    ]);
    const delivery = await notifyUsers([token.userId], { title: "Your password was reset", message: "Your Foundly password was reset successfully. If you did not request this change, contact support immediately.", fieldsUpdated: ["Password"], href: "/account", template: "PASSWORD_RESET_COMPLETED" }).catch(() => null);
    return Response.json({ ok: true, emailSent: Boolean(delivery?.sent) });
  } catch {
    return Response.json({ error: "Password could not be updated. Try again later." }, { status: 503 });
  }
}
