import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const now = new Date();
  const uptimeSeconds = Math.floor(process.uptime());
  const memoryUsedMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
  let lastRecordedDowntimeSeconds = 0;
  try {
    const latest = await prisma.systemHeartbeat.findFirst({ orderBy: { recordedAt: "desc" }, select: { recordedAt: true } });
    const gapSeconds = latest ? Math.floor((now.getTime() - latest.recordedAt.getTime()) / 1000) : 0;
    if (!latest || gapSeconds >= 60) {
      lastRecordedDowntimeSeconds = gapSeconds > 90 ? Math.max(0, gapSeconds - 60) : 0;
      await prisma.systemHeartbeat.create({ data: { status: "UP", uptimeSeconds, memoryUsedMb, downtimeSeconds: lastRecordedDowntimeSeconds, recordedAt: now } });
      if (lastRecordedDowntimeSeconds) await prisma.adminAuditLog.create({ data: { action: "SERVER_DOWNTIME_RECORDED", targetType: "SYSTEM", targetId: null, details: { downtimeSeconds: lastRecordedDowntimeSeconds, previousHeartbeatAt: latest?.recordedAt.toISOString() ?? null } } });
      await prisma.systemHeartbeat.deleteMany({ where: { recordedAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } } });
    }
  } catch {
    // A health snapshot still helps when the telemetry table has not migrated yet.
  }
  return Response.json({ status: "UP", uptimeSeconds, memoryUsedMb, lastRecordedDowntimeSeconds, recordedAt: now });
}
