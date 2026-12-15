import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

const UpdateSchema = z.object({
  status: z.enum(["READY_FOR_PICKUP", "QUEUED", "DISPATCHED", "PICKED_UP", "IN_TRANSIT", "DELIVERED", "FAILED", "CANCELLED"]).optional(),
  adminNote: z.string().trim().max(1000).nullable().optional(),
  providerAwb: z.string().trim().min(3).max(120).optional(),
  trackingUrl: z.string().trim().url().max(1000).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, context: { params: Promise<{ dispatchId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid dispatch update." }, { status: 400 });
  const { dispatchId } = await context.params;
  try {
    const current = await prisma.deliveryDispatch.findUnique({ where: { id: dispatchId }, select: { id: true, mode: true, status: true, providerAwb: true, claim: { select: { claimantId: true, claimant: { select: { email: true } }, itemId: true, item: { select: { title: true, reporterId: true, reporter: { select: { email: true } } } }, match: { select: { lostItemId: true } } } } } });
    if (!current) return Response.json({ error: "Dispatch record not found." }, { status: 404 });
    if (current.status === "DELIVERED") {
      return Response.json({ error: "This item has been delivered. No further administrator action is allowed." }, { status: 409 });
    }
    const awb = parsed.data.providerAwb || current.providerAwb;
    if (current.mode === "COURIER" && ["DISPATCHED", "PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(parsed.data.status || current.status) && !awb) {
      return Response.json({ error: "Enter the carrier-confirmed AWB before marking a courier shipment dispatched or in transit." }, { status: 400 });
    }
    if (parsed.data.trackingUrl) {
      try {
        if (new URL(parsed.data.trackingUrl).protocol !== "https:") return Response.json({ error: "Courier tracking links must use HTTPS." }, { status: 400 });
      } catch { return Response.json({ error: "Enter a valid HTTPS carrier tracking link." }, { status: 400 }); }
    }
    const now = new Date();
    const dispatch = await prisma.$transaction(async (tx) => {
      const updated = await tx.deliveryDispatch.update({ where: { id: dispatchId }, data: {
        ...parsed.data,
        ...(parsed.data.providerAwb ? { providerAwb: parsed.data.providerAwb } : {}),
        ...(parsed.data.trackingUrl !== undefined ? { trackingUrl: parsed.data.trackingUrl } : {}),
        ...(parsed.data.status === "DISPATCHED" ? { dispatchedAt: now } : {}),
        ...(parsed.data.status === "DELIVERED" ? { deliveredAt: now } : {}),
      } });
      if (parsed.data.status && parsed.data.status !== current.status) await tx.dispatchStatusEvent.create({ data: { dispatchId, status: parsed.data.status, actorId: admin.id, note: parsed.data.adminNote || `Administrator updated status to ${parsed.data.status.replaceAll("_", " ").toLowerCase()}.` } });
      await tx.adminAuditLog.create({ data: { actorId: admin.id, action: "DISPATCH_UPDATED", targetType: "delivery_dispatch", targetId: dispatchId, details: { status: parsed.data.status ?? current.status, providerAwb: parsed.data.providerAwb ?? current.providerAwb, trackingUrlUpdated: parsed.data.trackingUrl !== undefined, adminNoteProvided: Boolean(parsed.data.adminNote) } } });
      return updated;
    });
    if (parsed.data.status === "DELIVERED") {
      await prisma.item.updateMany({ where: { id: { in: [current.claim.itemId, current.claim.match.lostItemId] } }, data: { status: "RETURNED" } });
    }
    if (parsed.data.status && current.claim.claimantId && current.claim.claimant) {
      const recipients = [
        { id: current.claim.claimantId, email: current.claim.claimant.email },
        ...(current.claim.item.reporterId && current.claim.item.reporter?.email ? [{ id: current.claim.item.reporterId, email: current.claim.item.reporter.email }] : []),
      ];
      const label = parsed.data.status.replaceAll("_", " ").toLowerCase();
      await prisma.notification.createMany({ data: recipients.map((recipient) => ({ userId: recipient.id, itemId: current.claim.itemId, matchId: null, channel: "PUSH", status: "SENT", destination: recipient.email, template: "DISPATCH_STATUS_UPDATED", title: "Collection status updated", message: `Collection for “${current.claim.item.title}” is now ${label}.`, href: "/dashboard#my-dispatches", sentAt: new Date() })) });
      await notifyUsers(recipients.map((recipient) => recipient.id), { title: "Collection status updated", message: `Collection for “${current.claim.item.title}” is now ${label}.`, fieldsUpdated: ["Collection status", ...(parsed.data.adminNote ? ["Administrator note"] : [])], href: "/dashboard#my-dispatches", template: "DISPATCH_STATUS_UPDATED", inApp: false }).catch(() => undefined);
    }
    return Response.json({ dispatch });
  } catch {
    return Response.json({ error: "Dispatch could not be updated." }, { status: 503 });
  }
}
