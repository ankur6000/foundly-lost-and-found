import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export async function PATCH(request: Request, context: { params: Promise<{ complaintId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = z.object({ status: z.enum(["OPEN", "IN_REVIEW", "RESOLVED", "REJECTED"]), priority: z.enum(["NORMAL", "HIGH", "URGENT"]), adminNote: z.string().trim().max(2000).nullable().optional() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the complaint status, priority, and note." }, { status: 400 });
  const { complaintId } = await context.params;
  try {
    const rejected = parsed.data.status === "REJECTED";
    const resolved = parsed.data.status === "RESOLVED";
    const isClosed = rejected || resolved;
    const complaint = await prisma.complaint.update({ where: { id: complaintId }, data: { ...parsed.data, resolvedAt: isClosed ? new Date() : null } });
    await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "COMPLAINT_UPDATED", targetType: "COMPLAINT", targetId: complaint.id, details: parsed.data } });
    const title = rejected ? "Your complaint was rejected" : resolved ? "Your complaint was resolved" : "Your complaint was updated";
    const outcome = rejected ? "was rejected and closed" : resolved ? "was resolved and closed" : `is now ${complaint.status.toLowerCase().replaceAll("_", " ")}`;
    await notifyUsers([complaint.userId], {
      title,
      message: `Your complaint “${complaint.subject}” ${outcome}.${parsed.data.adminNote ? ` Administrator update: ${parsed.data.adminNote}` : ""}`,
      fieldsUpdated: ["Complaint status", ...(parsed.data.adminNote ? ["Administrator note"] : [])],
      href: "/dashboard#my-complaints",
      template: rejected ? "COMPLAINT_REJECTED" : resolved ? "COMPLAINT_RESOLVED" : "COMPLAINT_UPDATED",
      createdById: admin.id,
    }).catch(() => undefined);
    return Response.json({ complaint });
  } catch {
    return Response.json({ error: "Complaint could not be updated." }, { status: 503 });
  }
}
