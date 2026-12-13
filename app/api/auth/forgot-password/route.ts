import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";

const EmailSchema = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) });

export async function POST(request: Request) {
  const body = EmailSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ message: "If that email has an account, a reset link will be sent." });
  try {
    const user = await prisma.user.findUnique({ where: { email: body.data.email }, select: { id: true, name: true, email: true, passwordHash: true } });
    if (user?.passwordHash) {
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 60 * 60 * 1000) } });
      const base = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
      const resetUrl = `${base.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
      const delivery = await sendPlatformEmail({
        to: user.email,
        recipientName: user.name || "Foundly member",
        subject: "Reset your Foundly password",
        text: `Hello ${user.name || "Foundly member"},\n\nWe received a request to reset your password. This one-time link expires in one hour:\n\n${resetUrl}\n\nIf you did not request it, you can ignore this email; your password will not change.`,
        action: { label: "Reset password", url: resetUrl },
      });
      await prisma.notification.create({ data: {
        userId: user.id, channel: "EMAIL", status: delivery.sent ? "SENT" : "FAILED",
        destination: user.email, template: "PASSWORD_RESET_REQUESTED", title: `Password reset link requested | SR ${delivery.referenceNumber}`,
        message: `A password reset link was requested for this account.\n\nService reference: SR ${delivery.referenceNumber}`, href: "/forgot-password", sentAt: delivery.sent ? new Date() : null,
      } }).catch(() => undefined);
      if (!delivery.sent) await prisma.passwordResetToken.updateMany({ where: { tokenHash, usedAt: null }, data: { usedAt: new Date() } });
    }
    return Response.json({ message: "If that email has an account, a reset link will be sent." });
  } catch {
    return Response.json({ message: "Password recovery could not reach MongoDB. Please try again when the database is available." }, { status: 503 });
  }
}

