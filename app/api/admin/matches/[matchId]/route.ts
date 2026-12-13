import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const ReviewSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT", "REQUEST_DOCUMENTS"]),
  documents: z.array(z.enum(["purchase_proof", "serial_number", "private_description", "original_packaging", "photo_proof"])).max(5).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ matchId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const { matchId } = await context.params;
  const parsed = ReviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose an allowed match review action." }, { status: 400 });

  try {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: {
        id: true, confidence: true, status: true,
        lostItem: { select: { id: true, title: true, reporterId: true, claimRequirements: true } },
        foundItem: { select: { id: true, title: true, reporterId: true, publicImageData: true, publicImageMime: true } },
      },
    });
    if (!match) return Response.json({ error: "Match record not found." }, { status: 404 });
    if (match.lostItem && match.foundItem) {
      const lockedItems = await prisma.item.findMany({
        where: { id: { in: [match.lostItem.id, match.foundItem.id] }, status: "RETURNED" },
        select: { id: true },
      });
      if (lockedItems.length) return Response.json({ error: "This item has been delivered to its owner. No further match action is allowed." }, { status: 409 });
    }
    if (["CLAIMED", "CONFIRMED", "EXPIRED"].includes(match.status)) return Response.json({ error: "This match already has a claim or completed handoff." }, { status: 409 });

    if (parsed.data.decision === "REJECT") {
      await prisma.$transaction([
        prisma.match.update({ where: { id: match.id }, data: { status: "REJECTED" } }),
        prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "MATCH_REJECTED", targetType: "match", targetId: match.id, details: { confidence: match.confidence } } }),
      ]);
      return Response.json({ ok: true, status: "REJECTED" });
    }

    if (parsed.data.decision === "REQUEST_DOCUMENTS") {
      const documents = parsed.data.documents?.length ? parsed.data.documents : match.lostItem.claimRequirements.length ? match.lostItem.claimRequirements : ["photo_proof", "purchase_proof"];
      const labels: Record<string, string> = { purchase_proof: "purchase proof or receipt", serial_number: "serial number", private_description: "a private identifying description", original_packaging: "original packaging", photo_proof: "a photo showing ownership" };
      const recipientIds = match.lostItem.reporterId ? [match.lostItem.reporterId] : [];
      if (recipientIds.length) await notifyUsers(recipientIds, {
        title: "Additional ownership evidence requested",
        message: "An administrator reviewed the possible match for “" + match.lostItem.title + "” and requests: " + documents.map((document) => labels[document] || document).join(", ") + ". Please add the evidence to your claim or contact support. This request does not reveal private item details.",
        href: "/dashboard#my-claims",
        template: "MATCH_DOCUMENTS_REQUESTED",
        fieldsUpdated: ["Claim evidence required"],
        itemId: match.foundItem.id,
        matchId: match.id,
      });
      await prisma.adminAuditLog.create({ data: { actorId: admin.id, action: "MATCH_DOCUMENTS_REQUESTED", targetType: "match", targetId: match.id, details: { documents } } });
      return Response.json({ ok: true, status: match.status, documents });
    }

    await prisma.$transaction(async (tx) => {
      await tx.match.update({ where: { id: match.id }, data: { status: "NOTIFIED", notifiedAt: new Date() } });
      await tx.item.updateMany({ where: { id: { in: [match.lostItem.id, match.foundItem.id] }, status: "SEARCHING" }, data: { status: "AI_MATCHED" } });
      await tx.adminAuditLog.create({ data: { actorId: admin.id, action: "MATCH_APPROVED_FOR_CLAIM_REVIEW", targetType: "match", targetId: match.id, details: { confidence: match.confidence } } });
    });

    const claim = await prisma.claim.findFirst({ where: { itemId: match.foundItem.id, status: { in: ["PENDING", "APPROVED"] }, claimantId: { not: null } }, select: { claimantId: true } });
    const attachments = match.foundItem.publicImageData && match.foundItem.publicImageMime
      ? [{ filename: "foundly-found-item-" + match.foundItem.id.slice(-8) + (match.foundItem.publicImageMime === "image/png" ? ".png" : ".jpg"), content: Buffer.from(match.foundItem.publicImageData), contentType: match.foundItem.publicImageMime }]
      : [];
    const tasks: Promise<unknown>[] = [];
    if (match.lostItem.reporterId && match.lostItem.reporterId !== claim?.claimantId) tasks.push(notifyUsers([match.lostItem.reporterId], {
      title: "Administrator approved a possible match",
      message: "An administrator approved a " + Math.round(match.confidence * 100) + "% candidate between “" + match.lostItem.title + "” and “" + match.foundItem.title + "”. " + (attachments.length ? "The privacy-masked found-item photo is attached. " : "") + "You may submit an ownership claim; the item holder must still review it and complete the required verification.",
      href: "/dashboard#my-matches",
      template: "MATCH_ADMIN_APPROVED",
      ...(attachments.length ? { attachments, attachmentsRequired: true } : {}),
      itemId: match.foundItem.id,
      matchId: match.id,
    }));
    if (match.foundItem.reporterId) tasks.push(notifyUsers([match.foundItem.reporterId], {
      title: "Administrator approved a possible item match",
      message: "An administrator reviewed the candidate connecting “" + match.foundItem.title + "” with “" + match.lostItem.title + "”. Any claim still requires your approval, the claimant’s ownership evidence, and the required verification.",
      href: "/dashboard#my-matches",
      template: "MATCH_ADMIN_APPROVED",
      itemId: match.foundItem.id,
      matchId: match.id,
    }));
    await Promise.allSettled(tasks);
    return Response.json({ ok: true, status: "NOTIFIED" });
  } catch {
    return Response.json({ error: "The match review could not be saved." }, { status: 503 });
  }
}
