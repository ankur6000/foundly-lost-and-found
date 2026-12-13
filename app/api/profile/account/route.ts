import { z } from "zod";
import { deleteAccountCompletely } from "@/lib/accounts";
import { destroySession, getAuthUser, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendPlatformEmail } from "@/lib/platform-email";

export async function DELETE(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = z.object({ password: z.string().min(1).max(128), confirmation: z.literal(true) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Confirm that you want to permanently delete the account." }, { status: 400 });
  const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!profile?.passwordHash || !(await verifyPassword(parsed.data.password, profile.passwordHash))) return Response.json({ error: "Password is incorrect." }, { status: 401 });
  try {
    const email = await sendPlatformEmail({
      to: user.email,
      recipientName: user.name || "Foundly member",
      subject: "Your Foundly account deletion was requested",
      text: "Your account and its associated Foundly records are being permanently deleted at your request. If you did not make this request, contact the Foundly administrator immediately.",
      fieldsUpdated: ["Account and associated records"],
    }).catch(() => ({ sent: false, configured: true, reason: "Email delivery failed." }));
    await deleteAccountCompletely(user.id);
    await destroySession();
    return Response.json({ ok: true, email: { sent: email.sent ? 1 : 0, failed: email.configured && !email.sent ? 1 : 0, queued: email.configured ? 0 : 1 } });
  } catch { return Response.json({ error: "Account data could not be completely deleted." }, { status: 503 }); }
}
