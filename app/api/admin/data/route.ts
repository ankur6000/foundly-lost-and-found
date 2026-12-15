import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const Confirm = z.object({ confirmation: z.literal("DELETE ALL COMMUNITY DATA") });

export async function DELETE(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN" || admin.accountStatus !== "ACTIVE") return Response.json({ error: "Active admin access required." }, { status: 403 });
  const parsed = Confirm.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the exact confirmation phrase to delete community data." }, { status: 400 });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.deliveryDispatch.deleteMany();
      await tx.handoffAgreement.deleteMany();
      await tx.claim.deleteMany();
      await tx.notification.deleteMany();
      await tx.match.deleteMany();
      await tx.itemReminderLog.deleteMany();
      await tx.item.deleteMany();
      await tx.complaint.deleteMany();
      await tx.assistantConversation.deleteMany();
      await tx.supportThread.deleteMany();
      await tx.nameChangeRequest.deleteMany();
      await tx.pendingImageAnalysis.deleteMany();
      await tx.sessionTelemetry.deleteMany();
      await tx.passwordResetToken.deleteMany();
      await tx.riskEvent.deleteMany();
      await tx.courier.deleteMany();
      await tx.systemHeartbeat.deleteMany();
      await tx.systemSetting.deleteMany();
      await tx.adminAuditLog.deleteMany();
      await tx.user.deleteMany({ where: { id: { not: admin.id } } });
      await tx.adminAuditLog.create({ data: { actorId: admin.id, action: "ADMIN_BULK_DATA_DELETION", targetType: "COMMUNITY_DATA", targetId: admin.id, details: { preservedAdministrator: true, confirmation: parsed.data.confirmation } } });
    }, { timeout: 20_000 });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The data removal transaction failed. No completion was recorded; review the database state and try again." }, { status: 503 });
  }
}
