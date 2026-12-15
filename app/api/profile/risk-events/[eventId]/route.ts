import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = z.object({ resolutionNote: z.string().trim().min(3).max(300) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Explain briefly how you addressed this item." }, { status: 400 });
  const { eventId } = await context.params;
  const result = await prisma.riskEvent.updateMany({ where: { id: eventId, userId: user.id, resolvedAt: null }, data: { resolvedAt: new Date(), resolutionNote: parsed.data.resolutionNote } });
  if (!result.count) return Response.json({ error: "Risk item was already resolved or could not be found." }, { status: 404 });
  return Response.json({ ok: true });
}
