import { z } from "zod";
import { deleteAccountCompletely } from "@/lib/accounts";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";
import { sendPlatformEmail } from "@/lib/platform-email";
import { generateNameChangeConfirmationPdf, readEncryptedNameChangePhoto, readEncryptedNameChangeSignature } from "@/lib/name-change-confirmation-pdf";
import { buildNameChangeAcknowledgment } from "@/lib/name-change-acknowledgment";
import { randomUUID } from "node:crypto";

const UserUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  addressLine1: z.string().trim().max(160).nullable().optional(), addressLine2: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(), region: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(24).nullable().optional(), country: z.string().trim().max(100).nullable().optional(),
  accountStatus: z.enum(["ACTIVE", "HOLD", "FROZEN", "BLOCKED"]).optional(), role: z.enum(["USER", "ADMIN"]).optional(),
  requirePasswordChange: z.boolean().optional(),
});

async function requireAdmin() {
  const admin = await getAuthUser();
  if (!admin) return { error: Response.json({ error: "Sign in required." }, { status: 401 }) };
  if (admin.role !== "ADMIN") return { error: Response.json({ error: "Admin access required." }, { status: 403 }) };
  return { admin };
}

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  const access = await requireAdmin();
  if (access.error) return access.error;
  const { userId } = await context.params;
  const parsed = UserUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the member profile fields." }, { status: 400 });
  try {
    const previous = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, role: true, accountStatus: true, signatureEncrypted: true, profilePhotoEncrypted: true } });
    if (!previous) return Response.json({ error: "Member not found." }, { status: 404 });
    if (parsed.data.role === "USER") {
      if (previous.role === "ADMIN" && await prisma.user.count({ where: { role: "ADMIN" } }) <= 1) return Response.json({ error: "The last administrator cannot be demoted." }, { status: 409 });
    }
    const { requirePasswordChange, ...fields } = parsed.data;
    const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Record<string, unknown>;
    if (requirePasswordChange) data.passwordChangedAt = new Date(Date.now() - 91 * 86_400_000);
    const changedFields = Object.entries(fields).filter(([key, value]) => !Object.is(previous[key as keyof typeof previous], value)).map(([key]) => key);
    if (requirePasswordChange) changedFields.push("requirePasswordChange");
    if (fields.accountStatus === "BLOCKED") await prisma.session.deleteMany({ where: { userId } });
    const updated = await prisma.user.update({ where: { id: userId }, data, select: { id: true, name: true, email: true, phone: true, role: true, accountStatus: true, createdAt: true } });
    await prisma.adminAuditLog.create({ data: { actorId: access.admin.id, action: "MEMBER_PROFILE_UPDATED", targetType: "USER", targetId: userId, details: parsed.data } });
    const nameChanged = changedFields.includes("name");
    const memberSignature = nameChanged ? readEncryptedNameChangeSignature(previous.signatureEncrypted) : null;
    const memberPhoto = nameChanged ? readEncryptedNameChangePhoto(previous.profilePhotoEncrypted) : null;
    const nameChangePdf = nameChanged ? await generateNameChangeConfirmationPdf({
      requestId: randomUUID(), previousName: previous.name || "Not provided", requestedName: updated.name || "Not provided",
      status: "Approved - administrator profile update", createdAt: new Date(), note: "An administrator updated the name on your Foundly profile.",
      profileSignature: memberSignature?.bytes,
      profileSignatureOnFile: memberSignature?.onFile,
      profilePhoto: memberPhoto?.bytes,
      profilePhotoOnFile: memberPhoto?.onFile,
    }) : null;
    const nameChangeAcknowledgment = nameChanged ? buildNameChangeAcknowledgment({
      memberName: updated.name || "Foundly member", previousName: previous.name || "Not provided", requestedName: updated.name || "Not provided",
      status: "Approved - administrator profile update", note: "An administrator updated your Foundly profile name.",
    }) : null;
    const currentEmailDelivery = changedFields.length ? await notifyUsers([updated.id], {
      title: nameChanged ? "Your name was updated by an administrator" : "Your Foundly account was updated",
      message: nameChangeAcknowledgment?.text ?? `An administrator updated your account settings. Review the fields listed in the service details below. Current account status: ${updated.accountStatus}. Sign in to review your profile and any requested actions.`,
      emailDetails: nameChangeAcknowledgment?.details,
      emailSystemSignoff: nameChangeAcknowledgment?.systemSignoff,
      fieldsUpdated: [...new Set(changedFields)],
      href: "/account",
      template: "ADMIN_UPDATED_ACCOUNT",
      ...(nameChangePdf ? { attachments: [{ filename: `foundly-name-change-${updated.id}.pdf`, content: nameChangePdf, contentType: "application/pdf" }], attachmentsRequired: true } : {}),
    }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 })) : { eligible: 0, sent: 0, queued: 0, failed: 0 };
    let formerEmailDelivery = { sent: 0, failed: 0, queued: 0 };
    if (previous.email.toLowerCase() !== updated.email.toLowerCase()) {
      const delivery = await sendPlatformEmail({
        to: previous.email,
        recipientName: previous.name || updated.name || "Foundly member",
        subject: "Your Foundly account email was changed",
        text: "An administrator changed the email address on your Foundly account. If you did not expect this change, contact Foundly support. Sign in with your updated account details after reviewing the change.",
        fieldsUpdated: ["email"],
        action: { label: "Open Foundly", url: "/login" },
      });
      await prisma.notification.create({ data: {
        userId: updated.id, channel: "EMAIL", status: delivery.sent ? "SENT" : !delivery.configured || delivery.retryable ? "QUEUED" : "FAILED",
        destination: previous.email, template: "ADMIN_ACCOUNT_EMAIL_CHANGED",
        title: `Your Foundly account email was changed | SR ${delivery.referenceNumber}`,
        message: `An administrator changed your account email address. Service reference: SR ${delivery.referenceNumber}\n\nFields updated: Email address`,
        href: "/login", sentAt: delivery.sent ? new Date() : null,
      } }).catch(() => undefined);
      formerEmailDelivery = { sent: delivery.sent ? 1 : 0, failed: delivery.configured && !delivery.sent && !delivery.retryable ? 1 : 0, queued: !delivery.configured || Boolean(delivery.retryable) ? 1 : 0 };
    }
    return Response.json({ user: updated, email: { sent: currentEmailDelivery.sent + formerEmailDelivery.sent, failed: currentEmailDelivery.failed + formerEmailDelivery.failed, queued: currentEmailDelivery.queued + formerEmailDelivery.queued } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002") return Response.json({ error: "That email is already in use." }, { status: 409 });
    return Response.json({ error: "Member profile could not be updated." }, { status: 503 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const access = await requireAdmin();
  if (access.error) return access.error;
  const { userId } = await context.params;
  try {
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true } });
    if (!target) return Response.json({ error: "Member not found." }, { status: 404 });
    if (target.role === "ADMIN" && await prisma.user.count({ where: { role: "ADMIN" } }) <= 1) return Response.json({ error: "The last administrator account cannot be deleted." }, { status: 409 });
    const emailDelivery = await sendPlatformEmail({
      to: target.email,
      recipientName: target.name || "Foundly member",
      subject: "Your Foundly account was deleted",
      text: "An administrator deleted your Foundly account and associated records. If you did not expect this action, contact the Foundly administrator.",
      fieldsUpdated: ["Account and associated records"],
    });
    await prisma.notification.create({ data: {
      userId: access.admin.id, channel: "EMAIL", status: emailDelivery.sent ? "SENT" : !emailDelivery.configured || emailDelivery.retryable ? "QUEUED" : "FAILED",
      destination: target.email, template: "ADMIN_ACCOUNT_DELETED",
      title: `Account deletion email sent | SR ${emailDelivery.referenceNumber}`,
      message: `Account deletion notice recipient: ${target.email}\n\nService reference: SR ${emailDelivery.referenceNumber}`,
      sentAt: emailDelivery.sent ? new Date() : null,
    } }).catch(() => undefined);
    await prisma.adminAuditLog.create({ data: { actorId: access.admin.id, action: "MEMBER_ACCOUNT_DELETED", targetType: "USER", targetId: userId, details: { source: "admin-panel", emailServiceReference: emailDelivery.referenceNumber } } });
    await deleteAccountCompletely(userId);
    return Response.json({ ok: true, email: { sent: emailDelivery.sent ? 1 : 0, failed: emailDelivery.configured && !emailDelivery.sent && !emailDelivery.retryable ? 1 : 0, queued: !emailDelivery.configured || Boolean(emailDelivery.retryable) ? 1 : 0 } });
  } catch { return Response.json({ error: "The member and associated records could not be deleted." }, { status: 503 }); }
}
