import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

export async function GET(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const { userId } = await context.params;
  const events = await prisma.riskEvent.findMany({ where: { userId }, orderBy: [{ resolvedAt: "asc" }, { createdAt: "desc" }], take: 100, select: { id: true, title: true, details: true, category: true, deduction: true, createdAt: true, resolvedAt: true, resolutionNote: true } });
  return Response.json({ events });
}

export async function POST(request: Request, context: { params: Promise<{ userId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = z.object({ title: z.string().trim().min(3).max(120), details: z.string().trim().min(5).max(500), deduction: z.number().int().min(1).max(60) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Add a clear reason and a risk deduction from 1 to 60." }, { status: 400 });
  const { userId } = await context.params;
  try {
    const event = await prisma.riskEvent.create({ data: { userId, category: "ADMIN_REVIEW", title: parsed.data.title, details: parsed.data.details, deduction: parsed.data.deduction } });
    await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "RISK_EVENT_ADDED", targetType: "USER", targetId: userId, details: { eventId: event.id, deduction: event.deduction, title: event.title } } });
    const email = await notifyUsers([userId], { title: "A profile risk item was added", message: `${event.title}: ${event.details} Account health changed by ${event.deduction} points. Review your security panel and contact an administrator if you need help.`, href: "/dashboard#my-profile", template: "ADMIN_RISK_EVENT_ADDED", createdById: admin.id }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }));
    return Response.json({ event, email }, { status: 201 });
  } catch { return Response.json({ error: "Risk event could not be saved." }, { status: 503 }); }
}
