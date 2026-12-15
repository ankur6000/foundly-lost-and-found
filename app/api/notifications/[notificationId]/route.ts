import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PATCH(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const body = z.object({ read: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid notification update." }, { status: 400 });
  const { notificationId } = await context.params;
  const result = await prisma.notification.updateMany({ where: { id: notificationId, userId: user.id }, data: { readAt: body.data.read ? new Date() : null } });
  return result.count ? Response.json({ ok: true }) : Response.json({ error: "Notification not found." }, { status: 404 });
}
