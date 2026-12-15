import { getAuthUser } from "@/lib/auth";
import { getHandoffAgreementArchive, getHandoffAgreementPhotoRevision } from "@/lib/handoff-agreement-archive";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ agreementId: string }> }) {
  const authUser = await getAuthUser();
  if (!authUser) return new Response("Unauthorized", { status: 401 });
  const { agreementId } = await context.params;
  try {
    const agreement = await prisma.handoffAgreement.findUnique({ where: { id: agreementId } });
    if (!agreement) return new Response("Not found", { status: 404 });
    const isParty = agreement.giverUserId === authUser.id || agreement.receiverUserId === authUser.id;
    if (authUser.role !== "ADMIN" && !isParty) return new Response("Forbidden", { status: 403 });
    if (agreement.status !== "COMPLETED" || !agreement.giverSignedAt || !agreement.receiverSignedAt) return new Response("Both parties must sign before the PDF is available.", { status: 409 });
    const revision = new URL(request.url).searchParams.get("revision");
    const revised = revision === "claimant-photo" || revision === "participant-photos";
    const { bytes, sha256 } = revised
      ? await getHandoffAgreementPhotoRevision(agreement.id)
      : await getHandoffAgreementArchive(agreement.id);
    const body = new Uint8Array(bytes.byteLength); body.set(bytes);
    return new Response(body.buffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="foundly-handoff-${agreement.id}${revised ? "-revised-photo-copy" : ""}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Foundly-PDF-SHA256": sha256 || "",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "HANDOFF_CLAIMANT_PHOTO_NOT_FOUND") {
      return new Response("No saved Party B photo is available. Ask the claimant to add a profile photo before creating a revised copy.", { status: 409 });
    }
    if (error instanceof Error && error.message === "HANDOFF_GIVER_PHOTO_NOT_FOUND") {
      return new Response("No saved Party A photo is available. Ask the finder/custodian to add a profile photo before creating a revised copy.", { status: 409 });
    }
    return new Response("PDF generation failed. Confirm the encryption key and stored handoff media.", { status: 503 });
  }
}
