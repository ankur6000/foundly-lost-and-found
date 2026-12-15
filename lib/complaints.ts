import { z } from "zod";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const ComplaintInput = z.object({
  subject: z.string().trim().min(4).max(120),
  category: z.enum(["ITEM", "ACCOUNT", "SAFETY", "DELIVERY", "OTHER"]),
  description: z.string().trim().min(20).max(4000),
});

export type ComplaintInputData = z.infer<typeof ComplaintInput>;

export async function fileComplaint(user: { id: string; name: string | null; email: string }, input: ComplaintInputData) {
  const complaint = await prisma.complaint.create({
    data: { userId: user.id, ...input, priority: input.category === "SAFETY" ? "HIGH" : "NORMAL" },
  });
  await prisma.adminAuditLog.create({
    data: {
      action: "COMPLAINT_FILED",
      targetType: "COMPLAINT",
      targetId: complaint.id,
      details: { category: complaint.category, priority: complaint.priority },
    },
  });
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  const [adminEmail, memberEmail] = await Promise.allSettled([
    notifyUsers(admins.map((admin) => admin.id), {
      title: complaint.priority === "HIGH" ? "High-priority safety complaint" : "New complaint filed",
      message: `${user.name || user.email} filed: ${complaint.subject}`,
      href: "/admin",
      template: "COMPLAINT_FILED",
    }),
    notifyUsers([user.id], {
      title: "Your complaint was received",
      message: `Foundly received your complaint “${complaint.subject}”. It is in the review queue, and we’ll email you when its status changes.`,
      fieldsUpdated: ["Complaint subject", "Complaint category", "Complaint details"],
      href: "/dashboard#my-complaints",
      template: "COMPLAINT_RECEIVED",
    }),
  ]);
  const email = memberEmail.status === "fulfilled"
    ? memberEmail.value
    : { eligible: 1, sent: 0, queued: 0, failed: 1 };
  return { complaint, email, adminNotificationRecorded: adminEmail.status === "fulfilled" };
}
