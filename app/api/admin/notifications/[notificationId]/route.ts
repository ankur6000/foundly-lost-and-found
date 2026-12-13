import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const UpdateSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  message: z.string().trim().min(4).max(1000).optional(),
  href: z.string().trim().max(300).nullable().optional(),
  status: z.enum(["QUEUED", "SENT", "FAILED"]).optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid notification update." }, { status: 400 });
  const { notificationId } = await context.params;
  try {
    const existing = await prisma.notification.findUnique({ where: { id: notificationId }, select: { channel: true } });
    if (!existing) return Response.json({ error: "Notification could not be found." }, { status: 404 });
    if (existing.channel === "EMAIL") return Response.json({ error: "Email delivery history is read-only." }, { status: 409 });
    const data = { ...parsed.data };
    if (data.href && (!data.href.startsWith("/") || data.href.startsWith("//") || data.href.includes("\\"))) data.href = "/dashboard";
    const notification = await prisma.notification.update({ where: { id: notificationId }, data });
    return Response.json({ notification });
  } catch { return Response.json({ error: "Notification could not be updated." }, { status: 404 }); }
}

export async function DELETE(_request: Request, context: { params: Promise<{ notificationId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const { notificationId } = await context.params;
  try { await prisma.notification.delete({ where: { id: notificationId } }); return Response.json({ ok: true }); }
  catch { return Response.json({ error: "Notification could not be deleted." }, { status: 404 }); }
}
