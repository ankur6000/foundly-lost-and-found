import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { recordSessionTelemetry } from "@/lib/session-metadata";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const [session, recent] = await Promise.all([
    prisma.session.findUnique({ where: { id: user.sessionId }, select: { locationTrackingConsentAt: true, deviceLabel: true, createdAt: true } }),
    prisma.sessionTelemetry.findMany({ where: { userId: user.id, sessionId: user.sessionId }, orderBy: { recordedAt: "desc" }, take: 5, select: { latitude: true, longitude: true, recordedAt: true } }),
  ]);
  return Response.json({ enabled: Boolean(session?.locationTrackingConsentAt), deviceLabel: session?.deviceLabel ?? "Unknown device", sessionStartedAt: session?.createdAt, recent });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = z.object({ enabled: z.boolean(), latitude: z.number().min(-90).max(90).nullable().optional(), longitude: z.number().min(-180).max(180).nullable().optional() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Location consent or coordinates are invalid." }, { status: 400 });
  if (parsed.data.enabled && (parsed.data.latitude === undefined || parsed.data.latitude === null || parsed.data.longitude === undefined || parsed.data.longitude === null)) return Response.json({ error: "Share a current map location before enabling one-minute location history." }, { status: 400 });
  try {
    await prisma.session.update({ where: { id: user.sessionId }, data: { locationTrackingConsentAt: parsed.data.enabled ? new Date() : null } });
    if (parsed.data.enabled) {
      const latest = await prisma.sessionTelemetry.findFirst({ where: { sessionId: user.sessionId }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true } });
      if (latest && Date.now() - latest.recordedAt.getTime() < 55_000) return Response.json({ error: "Location is already recorded for this minute. Try again shortly." }, { status: 429 });
      await recordSessionTelemetry({ userId: user.id, sessionId: user.sessionId, request, latitude: parsed.data.latitude, longitude: parsed.data.longitude });
    }
    return Response.json({ ok: true, enabled: parsed.data.enabled });
  } catch { return Response.json({ error: "Session privacy setting could not be saved." }, { status: 503 }); }
}
