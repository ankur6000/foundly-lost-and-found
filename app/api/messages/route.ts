import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { closeExpiredSupportThreads } from "@/lib/support-threads";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  await closeExpiredSupportThreads().catch(() => undefined);
  const threads = await prisma.supportThread.findMany({ where: { userId: user.id }, orderBy: { lastMessageAt: "desc" }, take: 50, include: { messages: { orderBy: { createdAt: "asc" }, select: { id: true, isAdmin: true, body: true, createdAt: true } } } });
  return Response.json({ threads });
}

const ThreadCloseSchema = z.object({ threadId: z.string().min(1), action: z.literal("CLOSE"), note: z.string().trim().max(1000).optional().default("") });

export async function PATCH(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = ThreadCloseSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a conversation to close." }, { status: 400 });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const thread = await tx.supportThread.findFirst({ where: { id: parsed.data.threadId, userId: user.id }, select: { id: true, subject: true, status: true, replyDueAt: true, adminReplyDueAt: true } });
      if (!thread) return { missing: true as const };
      if (thread.status === "CLOSED") return { missing: false as const, alreadyClosed: true as const, subject: thread.subject };
      await tx.supportThread.update({ where: { id: thread.id }, data: { status: "CLOSED", requireReply: false } });
      await tx.adminAuditLog.create({ data: {
        actorId: user.id, action: "SUPPORT_THREAD_MANUALLY_CLOSED_BY_MEMBER", targetType: "SUPPORT_THREAD", targetId: thread.id,
        details: { subject: thread.subject, userId: user.id, note: parsed.data.note || null, closedAt: new Date().toISOString(), closedByRole: user.role, previousStatus: thread.status, replyDueAt: thread.replyDueAt?.toISOString() ?? null, adminReplyDueAt: thread.adminReplyDueAt?.toISOString() ?? null },
      } });
      return { missing: false as const, alreadyClosed: false as const, subject: thread.subject };
    });
    if (result.missing) return Response.json({ error: "Conversation not found." }, { status: 404 });
    if (!result.alreadyClosed) {
      await notifyUsers([user.id], {
        title: "Support conversation closure recorded",
        message: `Your conversation “${result.subject}” was closed at your request. The closure was recorded in Foundly. You can open a new conversation if you need more help.`,
        href: "/dashboard#my-messages",
        template: "SUPPORT_THREAD_MANUALLY_CLOSED_BY_MEMBER",
        createdById: user.id,
      }).catch((error) => console.error("Could not email member about their support-thread closure", error));
    }
    return Response.json({ closed: true, alreadyClosed: result.alreadyClosed });
  } catch {
    return Response.json({ error: "Conversation could not be closed and recorded." }, { status: 503 });
  }
}

const MessageSchema = z.object({ threadId: z.string().optional(), subject: z.string().trim().min(3).max(120).optional(), body: z.string().trim().min(3).max(5000) });

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = MessageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Add a subject and message, or reply to an existing conversation." }, { status: 400 });
  try {
    const result = await prisma.$transaction(async (tx) => {
      let thread;
      if (parsed.data.threadId) {
        thread = await tx.supportThread.findFirst({ where: { id: parsed.data.threadId, userId: user.id } });
        if (!thread) throw new Error("THREAD_NOT_FOUND");
        if (thread.status === "CLOSED") throw new Error("THREAD_CLOSED");
        const updated = await tx.supportThread.updateMany({ where: { id: thread.id, userId: user.id, status: { not: "CLOSED" } }, data: { status: "WAITING_ADMIN", requireReply: false, replyDueAt: null, replyRemindersSent: 0, highPriority: false, adminReplyDueAt: new Date(Date.now() + 7 * 86_400_000), adminReplyOverdueAt: null, lastMessageAt: new Date() } });
        if (!updated.count) throw new Error("THREAD_CLOSED");
        thread = await tx.supportThread.findUniqueOrThrow({ where: { id: thread.id } });
        await tx.riskEvent.updateMany({ where: { userId: user.id, category: "ADMIN_REPLY_OVERDUE", resolvedAt: null }, data: { resolvedAt: new Date(), resolutionNote: "Member replied to the administrator." } });
      } else {
        if (!parsed.data.subject) throw new Error("SUBJECT_REQUIRED");
        thread = await tx.supportThread.create({ data: { userId: user.id, subject: parsed.data.subject, status: "WAITING_ADMIN", adminReplyDueAt: new Date(Date.now() + 7 * 86_400_000), lastMessageAt: new Date() } });
      }
      const message = await tx.supportMessage.create({ data: { threadId: thread.id, senderId: user.id, isAdmin: false, body: parsed.data.body } });
      return { thread, message };
    });

    const admins = await prisma.user.findMany({ where: { role: "ADMIN", accountStatus: { not: "BLOCKED" } }, select: { id: true, name: true, email: true } });
    const adminEmail = process.env.ADMIN_EMAIL;
    const adminNames = new Map(admins.map((admin) => [admin.email.toLowerCase(), admin.name || "Foundly administrator"]));
    const recipients = [...new Set([...admins.map((admin) => admin.email.toLowerCase()), ...(adminEmail ? [adminEmail.toLowerCase()] : [])])];
    const delivery = await Promise.all(recipients.map((to) => sendPlatformEmail({ to, recipientName: adminNames.get(to) || "Foundly administrator", subject: `Foundly member message: ${result.thread.subject}`, text: `Member ${user.name || user.email} replied in Foundly.\n\n${parsed.data.body}\n\nOpen the Admin console to reply.` })));
    const emailNotifications = admins.flatMap((admin) => {
      const index = recipients.indexOf(admin.email.toLowerCase());
      const mail = delivery[index];
      if (!mail) return [];
      const reference = mail.referenceNumber || createEmailReferenceNumber();
      return [{
        userId: admin.id, channel: "EMAIL" as const,
        status: mail.sent ? "SENT" as const : !mail.configured || mail.retryable ? "QUEUED" as const : "FAILED" as const,
        destination: admin.email, template: "MEMBER_SUPPORT_MESSAGE",
        title: `Member support message received | SR ${reference}`,
        message: `Member ${user.name || user.email} replied to “${result.thread.subject}”.\n\n${parsed.data.body}\n\nService reference: SR ${reference}`,
        href: "/admin#messages", createdById: user.id, sentAt: mail.sent ? new Date() : null,
      }];
    });
    if (emailNotifications.length) await prisma.notification.createMany({ data: emailNotifications }).catch(() => undefined);
    return Response.json({ threadId: result.thread.id, emailSent: delivery.some((item) => item.sent), emailConfigured: delivery.length > 0, emailTracking: delivery.map((item, index) => ({ recipient: recipients[index], status: item.sent ? "SENT" : !item.configured || item.retryable ? "QUEUED" : "FAILED", referenceNumber: item.referenceNumber ?? null, reason: item.reason })) }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "THREAD_NOT_FOUND") return Response.json({ error: "Conversation not found." }, { status: 404 });
    if (error instanceof Error && error.message === "THREAD_CLOSED") return Response.json({ error: "This conversation is closed and read-only. Start a new conversation to contact support." }, { status: 409 });
    if (error instanceof Error && error.message === "SUBJECT_REQUIRED") return Response.json({ error: "Add a subject for the new message." }, { status: 400 });
    return Response.json({ error: "Message could not be saved." }, { status: 503 });
  }
}
