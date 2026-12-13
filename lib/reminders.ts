import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";

const PRIORITY_AGE_MS = 30 * 86_400_000;

export async function sendUnclaimedItemReminders(options: { force: boolean; itemId?: string; intervalDays?: number; baseUrl?: string }) {
  const cutoff = new Date(Date.now() - PRIORITY_AGE_MS);
  const items = await prisma.item.findMany({
    where: { ...(options.itemId ? { id: options.itemId } : {}), type: "LOST", status: { in: ["SEARCHING", "AI_MATCHED"] }, createdAt: { lte: cutoff }, reporterId: { not: null } },
    select: { id: true, title: true, createdAt: true, publicImageMime: true, reporter: { select: { id: true, name: true, email: true } }, reminderLogs: { where: { status: "SENT" }, orderBy: { sentAt: "desc" }, take: 1, select: { sentAt: true } } },
  });
  const interval = (options.intervalDays ?? 30) * 86_400_000;
  const baseUrl = (options.baseUrl || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    if (!item.reporter) continue;
    const lastSentAt = item.reminderLogs[0]?.sentAt;
    if (!options.force && lastSentAt && Date.now() - lastSentAt.getTime() < interval) continue;
    const days = Math.floor((Date.now() - item.createdAt.getTime()) / 86_400_000);
    const reportUrl = `${baseUrl}/dashboard#my-reports`;
    const photoUrl = item.publicImageMime ? `${baseUrl}/api/items/${item.id}/image` : null;
    const result = await sendPlatformEmail({
      to: item.reporter.email,
      recipientName: item.reporter.name || "Foundly member",
      subject: `Action requested: your lost item report is ${days} days old`,
      text: `Hello ${item.reporter.name || "Foundly member"},\n\nYour report for “${item.title}” is still open and has not been marked returned. Review the details, update the report, or close it if you have found the item.\n\nYour report: ${reportUrl}${photoUrl ? `\nItem photo: ${photoUrl}` : ""}\n\nThis reminder was sent by Foundly.`,
    });
    await prisma.itemReminderLog.create({ data: { itemId: item.id, recipient: item.reporter.email, status: result.sent ? "SENT" : "FAILED" } });
    const reference = result.referenceNumber || createEmailReferenceNumber();
    await prisma.notification.create({ data: {
      userId: item.reporter.id, itemId: item.id, matchId: null, channel: "EMAIL",
      status: result.sent ? "SENT" : result.configured ? "FAILED" : "QUEUED",
      destination: item.reporter.email, template: "UNCLAIMED_ITEM_REMINDER",
      title: `Action requested: your lost item report is ${days} days old | SR ${reference}`,
      message: `A reminder was attempted for “${item.title}”. Service reference: SR ${reference}${result.reason ? `\n\nDelivery detail: ${result.reason}` : ""}`,
      href: "/dashboard#my-reports", sentAt: result.sent ? new Date() : null,
    } }).catch(() => undefined);
    if (result.sent) sent += 1; else failed += 1;
  }
  return { eligible: items.length, sent, failed };
}
