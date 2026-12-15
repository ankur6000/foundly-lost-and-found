import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { sendUnclaimedItemReminders } from "@/lib/reminders";
import { prisma } from "@/lib/prisma";
import { NEWSLETTER_INTERVAL_UNITS, nextNewsletterRun } from "@/lib/newsletter-schedule";

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const settings = await prisma.systemSetting.findUnique({ where: { id: "global" } });
  return Response.json({ settings: settings ?? { id: "global", unclaimedReminderEnabled: false, unclaimedReminderDays: 30, supportReplyDeadlineDays: 7, supportReminderCount: 2, newsletterEnabled: false, newsletterInterval: 1, newsletterUnit: "MONTH", newsletterNextRunAt: null, lastNewsletterRunAt: null } });
}

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = z.discriminatedUnion("action", [
    z.object({ action: z.literal("settings"), enabled: z.boolean(), intervalDays: z.union([z.literal(7), z.literal(30)]) }),
    z.object({ action: z.literal("support-settings"), replyDeadlineDays: z.number().int().min(1).max(30), reminderCount: z.union([z.literal(1), z.literal(2)]) }),
    z.object({ action: z.literal("newsletter-settings"), enabled: z.boolean(), interval: z.number().int().min(1).max(999), unit: z.enum(NEWSLETTER_INTERVAL_UNITS) }),
    z.object({ action: z.literal("send"), itemId: z.string().optional() }),
  ]).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid reminder action." }, { status: 400 });
  try {
    if (parsed.data.action === "settings") {
      const settings = await prisma.systemSetting.upsert({ where: { id: "global" }, create: { id: "global", unclaimedReminderEnabled: parsed.data.enabled, unclaimedReminderDays: parsed.data.intervalDays, updatedAt: new Date() }, update: { unclaimedReminderEnabled: parsed.data.enabled, unclaimedReminderDays: parsed.data.intervalDays } });
      await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "REMINDER_SETTINGS_UPDATED", targetType: "SYSTEM_SETTING", targetId: "global", details: { enabled: settings.unclaimedReminderEnabled, intervalDays: settings.unclaimedReminderDays } } });
      return Response.json({ settings });
    }
    if (parsed.data.action === "support-settings") {
      const settings = await prisma.systemSetting.upsert({
        where: { id: "global" },
        create: { id: "global", supportReplyDeadlineDays: parsed.data.replyDeadlineDays, supportReminderCount: parsed.data.reminderCount, updatedAt: new Date() },
        update: { supportReplyDeadlineDays: parsed.data.replyDeadlineDays, supportReminderCount: parsed.data.reminderCount },
      });
      await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "SUPPORT_REPLY_AUTOMATION_UPDATED", targetType: "SYSTEM_SETTING", targetId: "global", details: { replyDeadlineDays: settings.supportReplyDeadlineDays, reminderCount: settings.supportReminderCount } } });
      return Response.json({ settings: { supportReplyDeadlineDays: settings.supportReplyDeadlineDays, supportReminderCount: settings.supportReminderCount } });
    }
    if (parsed.data.action === "newsletter-settings") {
      const now = new Date();
      const nextRunAt = parsed.data.enabled ? nextNewsletterRun(now, parsed.data.interval, parsed.data.unit) : null;
      const saved = await prisma.systemSetting.upsert({
        where: { id: "global" },
        create: { id: "global", newsletterEnabled: parsed.data.enabled, newsletterInterval: parsed.data.interval, newsletterUnit: parsed.data.unit, newsletterNextRunAt: nextRunAt, updatedAt: now },
        update: { newsletterEnabled: parsed.data.enabled, newsletterInterval: parsed.data.interval, newsletterUnit: parsed.data.unit, newsletterNextRunAt: nextRunAt },
      });
      await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "NEWSLETTER_SCHEDULE_UPDATED", targetType: "SYSTEM_SETTING", targetId: "global", details: { enabled: saved.newsletterEnabled, interval: saved.newsletterInterval, unit: saved.newsletterUnit, nextRunAt: saved.newsletterNextRunAt?.toISOString() ?? null } } });
      return Response.json({ settings: saved });
    }
    const settings = await prisma.systemSetting.findUnique({ where: { id: "global" } });
    const result = await sendUnclaimedItemReminders({ force: true, itemId: parsed.data.itemId, intervalDays: settings?.unclaimedReminderDays ?? 30 });
    await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "UNCLAIMED_ITEM_EMAILS_SENT", targetType: "ITEM_REMINDERS", targetId: parsed.data.itemId ?? null, details: result } });
    return Response.json({ result });
  } catch { return Response.json({ error: "Reminder action could not be completed." }, { status: 503 }); }
}
