import { getAuthUser } from "@/lib/auth";
import { generateRegistrationConfirmationPdf } from "@/lib/registration-confirmation-pdf";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET() {
  const authUser = await getAuthUser();
  if (!authUser) return Response.json({ error: "Sign in to download your registration confirmation." }, { status: 401 });
  try {
    const profile = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true, profilePhotoEncrypted: true, profilePhotoMime: true, signatureEncrypted: true, signatureMime: true, emailVerifiedAt: true, createdAt: true },
    });
    if (!profile) return Response.json({ error: "Profile not found." }, { status: 404 });
    const bytes = await generateRegistrationConfirmationPdf(profile);
    const body = new Uint8Array(bytes.byteLength); body.set(bytes);
    return new Response(body.buffer, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="foundly-registration-${profile.id}.pdf"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return Response.json({ error: "Your PDF could not be prepared. Check that the private-media encryption key is configured." }, { status: 503 });
  }
}
