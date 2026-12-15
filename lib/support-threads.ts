import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";
import { formatISTDateTime } from "@/lib/time-format";

const DAY_MS = 86_400_000;

/**
 * Send configured reminders for member replies, then close expired threads.
 * This is called by the protected maintenance job and inbox reads so work is
 * processed even while an admin is reviewing conversations.
 */
export async function closeExpiredSupportThreads(now = new Date()) {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "global" }, select: { supportReplyDeadlineDays: true, supportReminderCount: true } });
  const reminderLimit = Math.max(1, Math.min(2, settings?.supportReminderCount ?? 2));
  const userReplyDue = await prisma.supportThread.findMany({
    where: { status: "WAITING_USER", requireReply: true, replyDueAt: { gt: now } },
    select: { id: true, userId: true, subject: true, replyDueAt: true, lastMessageAt: true, replyRemindersSent: true },
    take: 500,
  });
  let remindersSent = 0;

  for (const thread of userReplyDue) {
    if (!thread.replyDueAt || thread.replyRemindersSent >= reminderLimit) continue;
    const duration = Math.max(0, thread.replyDueAt.getTime() - thread.lastMessageAt.getTime());
    const fraction = reminderLimit === 1 ? 0.8 : thread.replyRemindersSent === 0 ? 0.6 : 0.85;
    if (now.getTime() < thread.lastMessageAt.getTime() + duration * fraction) continue;

    const reserved = await prisma.supportThread.updateMany({
      where: { id: thread.id, status: "WAITING_USER", requireReply: true, replyDueAt: thread.replyDueAt, replyRemindersSent: thread.replyRemindersSent },
      data: { replyRemindersSent: { increment: 1 } },
    });
    if (!reserved.count) continue;
    remindersSent += 1;
    await notifyUsers([thread.userId], {
      title: `Reply reminder: ${thread.subject}`,
      message: `A reply is still needed for “${thread.subject}”. Please respond by ${formatISTDateTime(thread.replyDueAt) + " IST"}. If no response is received by then, this conversation will close automatically and be marked high priority for administrator review.`,
      href: "/dashboard#my-messages",
      template: `SUPPORT_MEMBER_REPLY_REMINDER_${thread.replyRemindersSent + 1}`,
    }).catch((error) => console.error("Could not send support reply reminder", error));
  }

  const expiredUserReplies = await prisma.supportThread.findMany({
    where: { status: "WAITING_USER", requireReply: true, replyDueAt: { lt: now } },
    select: { id: true, userId: true, subject: true, replyDueAt: true },
    take: 500,
  });
  let closedWaitingUser = 0;

  for (const thread of expiredUserReplies) {
    const closed = await prisma.$transaction(async (tx) => {
      const result = await tx.supportThread.updateMany({
        where: { id: thread.id, status: "WAITING_USER", requireReply: true, replyDueAt: { lt: now } },
        data: { status: "CLOSED", requireReply: false, highPriority: true },
      });
      if (!result.count) return false;

      await tx.user.updateMany({ where: { id: thread.userId, accountStatus: "ACTIVE" }, data: { accountStatus: "FROZEN" } });
      const existingRisk = await tx.riskEvent.findFirst({ where: { userId: thread.userId, category: "ADMIN_REPLY_OVERDUE", resolvedAt: null }, select: { id: true } });
      if (!existingRisk) {
        await tx.riskEvent.create({ data: { userId: thread.userId, category: "ADMIN_REPLY_OVERDUE", title: "Reply deadline passed", details: "A response requested by an administrator was not received by the deadline. The conversation was automatically closed and marked high priority for administrator review.", deduction: 25 } });
      }
      await tx.adminAuditLog.create({ data: {
        action: "SUPPORT_THREAD_AUTO_CLOSED_USER_DEADLINE", targetType: "SUPPORT_THREAD", targetId: thread.id,
        details: { subject: thread.subject, userId: thread.userId, replyDueAt: thread.replyDueAt?.toISOString() ?? null, closedAt: now.toISOString(), closedBy: "SYSTEM", highPriority: true, remindersConfigured: reminderLimit },
      } });
      return true;
    });
    if (!closed) continue;
    closedWaitingUser += 1;
    await notifyUsers([thread.userId], {
      title: "Support conversation closed — priority review",
      message: `Your conversation “${thread.subject}” was closed automatically because the requested reply deadline passed. It has been marked high priority for administrator review. The closure was recorded in Foundly. Start a new conversation if you need more help.`,
      href: "/dashboard#my-messages",
      template: "SUPPORT_THREAD_AUTO_CLOSED_USER_DEADLINE",
    }).catch((error) => console.error("Could not notify member about auto-closed support thread", error));
  }

  const adminReplyCutoff = new Date(now.getTime() - 2 * DAY_MS);
  const adminReplyDue = await prisma.supportThread.findMany({
    where: { status: "WAITING_ADMIN", adminReplyDueAt: { lt: adminReplyCutoff }, adminReplyOverdueAt: null },
    select: { id: true, userId: true, subject: true, adminReplyDueAt: true },
    take: 500,
  });
  let closedWaitingAdmin = 0;

  for (const thread of adminReplyDue) {
    const closed = await prisma.$transaction(async (tx) => {
      const result = await tx.supportThread.updateMany({
        where: { id: thread.id, status: "WAITING_ADMIN", adminReplyDueAt: { lt: adminReplyCutoff }, adminReplyOverdueAt: null },
        data: { status: "CLOSED", adminReplyOverdueAt: now },
      });
      if (!result.count) return false;
      await tx.adminAuditLog.create({ data: {
        action: "SUPPORT_THREAD_AUTO_CLOSED_ADMIN_DEADLINE", targetType: "SUPPORT_THREAD", targetId: thread.id,
        details: { subject: thread.subject, userId: thread.userId, adminReplyDueAt: thread.adminReplyDueAt?.toISOString() ?? null, graceDays: 2, closedAt: now.toISOString(), closedBy: "SYSTEM" },
      } });
      return true;
    });
    if (closed) {
      closedWaitingAdmin += 1;
      await notifyUsers([thread.userId], {
        title: "Support conversation closed",
        message: `Your conversation “${thread.subject}” was closed automatically after its response deadline and grace period. Start a new conversation if you need more help.`,
        href: "/dashboard#my-messages",
        template: "SUPPORT_THREAD_AUTO_CLOSED_ADMIN_DEADLINE",
      }).catch((error) => console.error("Could not notify member about auto-closed support thread", error));
    }
  }

  return { remindersSent, closedWaitingUser, closedWaitingAdmin, replyDeadlineDays: settings?.supportReplyDeadlineDays ?? 7 };
}
