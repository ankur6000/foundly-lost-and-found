import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";
import { generateNameChangeConfirmationPdf, readEncryptedNameChangePhoto, readEncryptedNameChangeSignature } from "@/lib/name-change-confirmation-pdf";
import { buildNameChangeAcknowledgment } from "@/lib/name-change-acknowledgment";

export async function PATCH(request: Request, context: { params: Promise<{ requestId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = z.object({ decision: z.enum(["APPROVE", "REJECT"]), reviewerNote: z.string().trim().max(500).optional().default("") }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose approve or reject." }, { status: 400 });
  const { requestId } = await context.params;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const row = await tx.nameChangeRequest.findUnique({ where: { id: requestId }, select: { id: true, userId: true, currentName: true, proposedName: true, status: true, createdAt: true } });
      if (!row || row.status !== "PENDING_MANUAL") throw new Error("REQUEST_CLOSED");
      const member = await tx.user.findUnique({ where: { id: row.userId }, select: { signatureEncrypted: true, profilePhotoEncrypted: true } });
      const approved = parsed.data.decision === "APPROVE";
      await tx.nameChangeRequest.update({ where: { id: row.id }, data: { status: approved ? "APPROVED" : "REJECTED", reviewerNote: parsed.data.reviewerNote || null, reviewedAt: new Date() } });
      if (approved) await tx.user.update({ where: { id: row.userId }, data: { name: row.proposedName } });
      await tx.adminAuditLog.create({ data: { actorId: admin.id, action: `NAME_CHANGE_${parsed.data.decision}`, targetType: "NAME_CHANGE", targetId: row.id, details: { proposedName: row.proposedName, reviewerNote: parsed.data.reviewerNote } } });
      return { ...row, signatureEncrypted: member?.signatureEncrypted ?? null, profilePhotoEncrypted: member?.profilePhotoEncrypted ?? null };
    });
    const approved = parsed.data.decision === "APPROVE";
    const memberSignature = readEncryptedNameChangeSignature(result.signatureEncrypted);
    const memberPhoto = readEncryptedNameChangePhoto(result.profilePhotoEncrypted);
    const confirmationPdf = await generateNameChangeConfirmationPdf({
      requestId: result.id,
      previousName: result.currentName,
      requestedName: result.proposedName,
      status: approved ? "Approved - administrator verified" : "Rejected - review complete",
      createdAt: result.createdAt,
      note: approved ? "An administrator reviewed and approved this name change." : parsed.data.reviewerNote || "An administrator reviewed the request and did not approve the change.",
      profileSignature: memberSignature.bytes,
      profileSignatureOnFile: memberSignature.onFile,
      profilePhoto: memberPhoto.bytes,
      profilePhotoOnFile: memberPhoto.onFile,
    });
    const acknowledgment = buildNameChangeAcknowledgment({
      memberName: result.proposedName, previousName: result.currentName, requestedName: result.proposedName,
      status: approved ? "Approved - administrator verified" : "Rejected - review complete",
      note: approved ? "Your requested name was approved and applied to your Foundly profile." : parsed.data.reviewerNote || "Your request was reviewed and the name was not changed.",
    });
    await notifyUsers([result.userId], {
      title: approved ? "Your name was updated" : "Your name change review is complete",
      message: acknowledgment.text,
      emailDetails: acknowledgment.details,
      emailSystemSignoff: acknowledgment.systemSignoff,
      fieldsUpdated: [approved ? "Full name" : "Name change request status"],
      href: "/dashboard#my-profile",
      template: `NAME_CHANGE_${parsed.data.decision}`,
      createdById: admin.id,
      referenceNumber: /^\d{12}$/.test(result.id) ? result.id : undefined,
      attachments: [{ filename: `foundly-name-change-${result.id}.pdf`, content: confirmationPdf, contentType: "application/pdf" }],
      attachmentsRequired: true,
    });
    return Response.json({ ok: true, decision: parsed.data.decision });
  } catch (error) {
    if (error instanceof Error && error.message === "REQUEST_CLOSED") return Response.json({ error: "This request is no longer pending." }, { status: 409 });
    return Response.json({ error: "Name-change review could not be saved." }, { status: 503 });
  }
}
