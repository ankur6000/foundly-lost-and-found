import { timingSafeEqual } from "node:crypto";
import { deleteAccountCompletely } from "@/lib/accounts";
import { evaluateRisk } from "@/lib/risk";
import { sendUnclaimedItemReminders } from "@/lib/reminders";
import { retryQueuedNotificationEmails } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { closeExpiredSupportThreads } from "@/lib/support-threads";
import { runDueCommunityNewsletter } from "@/lib/newsletter-scheduler";

export const runtime = "nodejs";
export const maxDuration = 60;

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !provided) return false;
  const expectedBytes = Buffer.from(secret);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return Response.json({ error: "Unauthorized maintenance request." }, { status: 401 });
  const now = new Date();
  const emailQueue = await retryQueuedNotificationEmails();
  const supportClosures = await closeExpiredSupportThreads(now);

  const users = await prisma.user.findMany({ where: { role: "USER", accountStatus: { not: "BLOCKED" } }, select: { id: true } });
  for (const user of users) await evaluateRisk(user.id);

  const inactiveBefore = new Date(now.getTime() - 90 * 86_400_000);
  const inactive = await prisma.user.findMany({ where: { lastLoginAt: { lt: inactiveBefore } }, select: { id: true, role: true } });
  let remainingAdminCount = await prisma.user.count({ where: { role: "ADMIN" } });
  let deletedAccounts = 0;
  for (const user of inactive) {
    if (user.role === "ADMIN" && remainingAdminCount <= 1) continue;
    try {
      await prisma.adminAuditLog.create({ data: { action: "INACTIVE_ACCOUNT_AUTO_DELETED", targetType: "USER", targetId: user.id, details: { inactiveDays: 90 } } });
      await deleteAccountCompletely(user.id);
      deletedAccounts += 1;
      if (user.role === "ADMIN") remainingAdminCount -= 1;
    } catch { /* A failed purge stays eligible for the next maintenance run. */ }
  }

  const settings = await prisma.systemSetting.findUnique({ where: { id: "global" } });
  await Promise.allSettled([
    prisma.pendingImageAnalysis.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.passwordResetToken.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] } }),
  ]);
  let reminders = { eligible: 0, sent: 0, failed: 0 };
  if (settings?.unclaimedReminderEnabled) {
    reminders = await sendUnclaimedItemReminders({ force: false, intervalDays: settings.unclaimedReminderDays });
  }
  let newsletter: Awaited<ReturnType<typeof runDueCommunityNewsletter>> | { ok: false; error: string };
  try {
    newsletter = await runDueCommunityNewsletter(now);
  } catch {
    newsletter = { ok: false, error: "Newsletter scheduler could not complete this maintenance run." };
  }
  await prisma.systemSetting.upsert({ where: { id: "global" }, create: { id: "global", lastMaintenanceRunAt: now }, update: { lastMaintenanceRunAt: now } });
  return Response.json({ ok: true, emailQueue, autoClosedForUnansweredUser: supportClosures.closedWaitingUser, autoClosedForAdminReplySla: supportClosures.closedWaitingAdmin, evaluatedRiskAccounts: users.length, deletedInactiveAccounts: deletedAccounts, reminders, newsletter });
}
