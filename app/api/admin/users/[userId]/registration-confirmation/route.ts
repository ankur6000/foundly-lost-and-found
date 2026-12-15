import { getAuthUser } from "@/lib/auth";
import { generateRegistrationConfirmationPdf } from "@/lib/registration-confirmation-pdf";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return new Response("Unauthorized", { status: 401 });
  if (admin.role !== "ADMIN") return new Response("Forbidden", { status: 403 });
  const { userId } = await context.params;
  try {
    const profile = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true, profilePhotoEncrypted: true, profilePhotoMime: true, signatureEncrypted: true, signatureMime: true, emailVerifiedAt: true, createdAt: true },
    });
    if (!profile) return new Response("Member not found", { status: 404 });
    const bytes = await generateRegistrationConfirmationPdf(profile);
    const body = new Uint8Array(bytes.byteLength); body.set(bytes);
    return new Response(body.buffer, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="foundly-registration-${profile.id}.pdf"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Registration PDF generation failed. Confirm the media encryption key and stored signature are available.", { status: 503 });
  }
}
