import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";
import { closeExpiredSupportThreads } from "@/lib/support-threads";
import { formatISTDateTime } from "@/lib/time-format";

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  await closeExpiredSupportThreads().catch(() => undefined);
  const threads = await prisma.supportThread.findMany({ orderBy: [{ highPriority: "desc" }, { lastMessageAt: "desc" }], take: 300, include: { user: { select: { id: true, name: true, email: true, accountStatus: true } }, messages: { orderBy: { createdAt: "asc" }, select: { id: true, isAdmin: true, body: true, createdAt: true, sender: { select: { name: true, email: true } } } } } });
  return Response.json({ threads });
}

const ThreadCloseSchema = z.object({ threadId: z.string().min(1), action: z.literal("CLOSE"), note: z.string().trim().max(1000).optional().default("") });

export async function PATCH(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = ThreadCloseSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a conversation to close." }, { status: 400 });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const thread = await tx.supportThread.findUnique({ where: { id: parsed.data.threadId }, select: { id: true, userId: true, subject: true, status: true, replyDueAt: true, adminReplyDueAt: true } });
      if (!thread) return { missing: true as const };
      if (thread.status === "CLOSED") return { missing: false as const, alreadyClosed: true as const, userId: thread.userId, subject: thread.subject };
      await tx.supportThread.update({ where: { id: thread.id }, data: { status: "CLOSED", requireReply: false } });
      await tx.adminAuditLog.create({ data: {
        actorId: admin.id, action: "SUPPORT_THREAD_MANUALLY_CLOSED", targetType: "SUPPORT_THREAD", targetId: thread.id,
        details: { subject: thread.subject, userId: thread.userId, note: parsed.data.note || null, closedAt: new Date().toISOString(), closedByRole: "ADMIN", previousStatus: thread.status, replyDueAt: thread.replyDueAt?.toISOString() ?? null, adminReplyDueAt: thread.adminReplyDueAt?.toISOString() ?? null },
      } });
      return { missing: false as const, alreadyClosed: false as const, userId: thread.userId, subject: thread.subject };
    });
    if (result.missing) return Response.json({ error: "Conversation not found." }, { status: 404 });
    if (!result.alreadyClosed) {
      await notifyUsers([result.userId], {
        title: "Support conversation closed",
        message: `An administrator closed your conversation “${result.subject}”.${parsed.data.note ? ` Closure note: ${parsed.data.note}` : ""} The closure was recorded in Foundly. You can start a new message if you need more help.`,
        href: "/dashboard#my-messages",
        template: "SUPPORT_THREAD_MANUALLY_CLOSED_BY_ADMIN",
        createdById: admin.id,
      }).catch((error) => console.error("Could not notify member about manually closed support thread", error));
    }
    return Response.json({ closed: true, alreadyClosed: result.alreadyClosed });
  } catch {
    return Response.json({ error: "Conversation could not be closed and recorded." }, { status: 503 });
  }
}

const AdminMessageSchema = z.object({ threadId: z.string().optional(), userId: z.string().optional(), subject: z.string().trim().min(3).max(120).optional(), body: z.string().trim().min(3).max(5000), replyDeadlineHours: z.union([z.literal(0), z.literal(24), z.literal(48), z.literal(72), z.literal(168)]).optional() });

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = AdminMessageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.threadId && !parsed.data.userId)) return Response.json({ error: "Choose a member and enter a message." }, { status: 400 });
  try {
    const settings = await prisma.systemSetting.findUnique({ where: { id: "global" }, select: { supportReplyDeadlineDays: true } });
    const replyDeadlineHours = parsed.data.replyDeadlineHours ?? Math.max(1, Math.min(30, settings?.supportReplyDeadlineDays ?? 7)) * 24;
    const result = await prisma.$transaction(async (tx) => {
      let thread;
      if (parsed.data.threadId) {
        thread = await tx.supportThread.findUnique({ where: { id: parsed.data.threadId } });
        if (!thread) throw new Error("THREAD_NOT_FOUND");
        if (thread.status === "CLOSED") throw new Error("THREAD_CLOSED");
        const now = new Date();
        const dueAt = replyDeadlineHours ? new Date(now.getTime() + replyDeadlineHours * 3_600_000) : null;
        const updated = await tx.supportThread.updateMany({ where: { id: thread.id, status: { not: "CLOSED" } }, data: { status: "WAITING_USER", requireReply: Boolean(dueAt), replyDueAt: dueAt, replyRemindersSent: 0, highPriority: false, adminReplyDueAt: null, adminReplyOverdueAt: null, lastMessageAt: now } });
        if (!updated.count) throw new Error("THREAD_CLOSED");
        thread = await tx.supportThread.findUniqueOrThrow({ where: { id: thread.id } });
      } else {
        if (!parsed.data.subject) throw new Error("SUBJECT_REQUIRED");
        const now = new Date();
        const dueAt = replyDeadlineHours ? new Date(now.getTime() + replyDeadlineHours * 3_600_000) : null;
        thread = await tx.supportThread.create({ data: { userId: parsed.data.userId!, subject: parsed.data.subject, status: "WAITING_USER", requireReply: Boolean(dueAt), replyDueAt: dueAt, lastMessageAt: now } });
      }
      const message = await tx.supportMessage.create({ data: { threadId: thread.id, senderId: admin.id, isAdmin: true, body: parsed.data.body } });
      return { thread, message };
    });
    const member = await prisma.user.findUnique({ where: { id: result.thread.userId }, select: { id: true, email: true, name: true } });
    if (!member) return Response.json({ error: "Member account was not found." }, { status: 404 });
    try {
      const delivery = await notifyUsers([member.id], { title: result.thread.subject, message: `${parsed.data.body}${result.thread.replyDueAt ? `\n\nPlease reply by ${formatISTDateTime(result.thread.replyDueAt)} IST.` : ""}`, href: "/dashboard#my-messages", template: "ADMIN_EMAIL_MESSAGE", createdById: admin.id });
      return Response.json({ threadId: result.thread.id, emailSent: delivery.sent > 0, emailConfigured: delivery.queued < delivery.eligible }, { status: 201 });
    } catch (error) {
      console.error("Admin reply was saved, but its email alert could not be recorded", error);
      return Response.json({ threadId: result.thread.id, emailSent: false, emailConfigured: false, emailError: "Reply saved in the member inbox; email delivery could not be confirmed." }, { status: 201 });
    }
  } catch (error) {
    if (error instanceof Error && error.message === "THREAD_NOT_FOUND") return Response.json({ error: "Conversation not found." }, { status: 404 });
    if (error instanceof Error && error.message === "THREAD_CLOSED") return Response.json({ error: "This conversation is closed and read-only. Start a new conversation to contact this member." }, { status: 409 });
    if (error instanceof Error && error.message === "SUBJECT_REQUIRED") return Response.json({ error: "Add a subject for the new conversation." }, { status: 400 });
    return Response.json({ error: "Message could not be saved." }, { status: 503 });
  }
}
