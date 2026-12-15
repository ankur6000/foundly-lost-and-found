import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

export async function PATCH(request: Request, context: { params: Promise<{ userId: string; eventId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = z.object({ resolutionNote: z.string().trim().min(3).max(300) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Add a short resolution note." }, { status: 400 });
  const { userId, eventId } = await context.params;
  try {
    const event = await prisma.riskEvent.updateMany({ where: { id: eventId, userId, resolvedAt: null }, data: { resolvedAt: new Date(), resolutionNote: parsed.data.resolutionNote } });
    if (!event.count) return Response.json({ error: "Open risk event not found." }, { status: 404 });
    await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "RISK_EVENT_RESOLVED", targetType: "USER", targetId: userId, details: { eventId, resolutionNote: parsed.data.resolutionNote } } });
    const email = await notifyUsers([userId], { title: "A profile risk item was resolved", message: `An administrator resolved a risk item on your Foundly profile. Note: ${parsed.data.resolutionNote}`, href: "/dashboard#my-profile", template: "ADMIN_RISK_EVENT_RESOLVED", createdById: admin.id }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }));
    return Response.json({ ok: true, email });
  } catch { return Response.json({ error: "Risk event could not be resolved." }, { status: 503 }); }
}
