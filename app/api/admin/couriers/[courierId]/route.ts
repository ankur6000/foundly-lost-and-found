import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const UpdateSchema = z.object({ isActive: z.boolean().optional(), routingRank: z.number().int().min(1).max(999).optional(), rating: z.number().min(1).max(5).optional() }).refine((value) => Object.keys(value).length > 0);

async function requireAdmin() {
  const user = await getAuthUser();
  return user?.role === "ADMIN" ? user : null;
}

export async function PATCH(request: Request, context: { params: Promise<{ courierId: string }> }) {
  if (!await requireAdmin()) return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid courier update." }, { status: 400 });
  const { courierId } = await context.params;
  try {
    const courier = await prisma.courier.update({ where: { id: courierId }, data: parsed.data });
    return Response.json({ courier });
  } catch { return Response.json({ error: "Courier could not be updated." }, { status: 404 }); }
}

export async function DELETE(_request: Request, context: { params: Promise<{ courierId: string }> }) {
  if (!await requireAdmin()) return Response.json({ error: "Admin access required." }, { status: 403 });
  const { courierId } = await context.params;
  try {
    const count = await prisma.deliveryDispatch.count({ where: { courierId } });
    if (count) await prisma.courier.update({ where: { id: courierId }, data: { isActive: false } });
    else await prisma.courier.delete({ where: { id: courierId } });
    return Response.json({ ok: true, deactivated: count > 0 });
  } catch { return Response.json({ error: "Courier could not be removed." }, { status: 404 }); }
}
