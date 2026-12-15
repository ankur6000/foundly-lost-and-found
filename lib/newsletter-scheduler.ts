import { sendCommunityNewsletter } from "@/lib/community-newsletter";
import { NEWSLETTER_INTERVAL_UNITS, nextNewsletterRun, type NewsletterIntervalUnit } from "@/lib/newsletter-schedule";
import { prisma } from "@/lib/prisma";

/** Claim and deliver a due issue once; concurrent maintenance/cron calls are safe. */
export async function runDueCommunityNewsletter(now = new Date()) {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "global" } });
  if (!settings?.newsletterEnabled || !settings.newsletterNextRunAt || settings.newsletterNextRunAt > now) {
    return { ok: true, due: false, enabled: Boolean(settings?.newsletterEnabled), nextRunAt: settings?.newsletterNextRunAt ?? null };
  }

  const interval = Math.max(1, Math.min(999, settings.newsletterInterval));
  const unit = NEWSLETTER_INTERVAL_UNITS.includes(settings.newsletterUnit as NewsletterIntervalUnit) ? settings.newsletterUnit as NewsletterIntervalUnit : "MONTH";
  const nextRunAt = nextNewsletterRun(now, interval, unit);
  const claim = await prisma.systemSetting.updateMany({
    where: { id: "global", newsletterEnabled: true, newsletterNextRunAt: { lte: now } },
    data: { newsletterNextRunAt: nextRunAt, lastNewsletterRunAt: now },
  });
  if (claim.count !== 1) return { ok: true, due: false, claimed: false };

  let result: Awaited<ReturnType<typeof sendCommunityNewsletter>> | null = null;
  let error: string | null = null;
  try { result = await sendCommunityNewsletter({ audience: "USERS", now }); }
  catch (caught) { error = caught instanceof Error ? caught.message : "Newsletter delivery failed."; }
  await prisma.adminAuditLog.create({
    data: {
      actorId: null,
      action: result ? "SCHEDULED_NEWSLETTER_SENT" : "SCHEDULED_NEWSLETTER_FAILED",
      targetType: "NEWSLETTER",
      targetId: null,
      details: result ? { eligible: result.eligible, sent: result.sent, failed: result.failed, queued: result.queued, cadence: `${interval} ${unit}`, nextRunAt: nextRunAt.toISOString() } : { error, cadence: `${interval} ${unit}`, nextRunAt: nextRunAt.toISOString() },
    },
  });
  return { ok: Boolean(result), due: true, result: result ? { eligible: result.eligible, sent: result.sent, failed: result.failed, queued: result.queued } : null, error, nextRunAt };
}
