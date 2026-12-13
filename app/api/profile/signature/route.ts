import { getAuthUser } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { extractSignatureInk } from "@/lib/signature-image";

export const runtime = "nodejs";

const MAX_SIGNATURE_BYTES = 1_000_000;
const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in to update your profile signature." }, { status: 401 });
  if (user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "An active member account is required to update a profile signature." }, { status: 403 });

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_SIGNATURE_BYTES + 100_000) return Response.json({ error: "Choose a signature image up to 1 MB." }, { status: 413 });

  try {
    const form = await request.formData();
    const upload = form.get("signature");
    if (!(upload instanceof File)) return Response.json({ error: "Choose a signature image or draw your signature first." }, { status: 400 });
    if (upload.size <= 0 || upload.size > MAX_SIGNATURE_BYTES) return Response.json({ error: "Choose a signature image up to 1 MB." }, { status: 413 });
    if (!ACCEPTED_TYPES.has(upload.type)) return Response.json({ error: "Use a PNG, JPG, or WebP signature image." }, { status: 415 });

    const extracted = await extractSignatureInk(Buffer.from(await upload.arrayBuffer()));
    const encrypted = encryptPrivateText(extracted.toString("base64"));
    const profile = await prisma.user.update({
      where: { id: user.id },
      data: { signatureEncrypted: Uint8Array.from(encrypted), signatureMime: "image/png" },
      select: { id: true, signatureMime: true },
    });
    const email = await notifyUsers([user.id], {
      title: "Your profile signature was updated",
      message: "A new extracted signature image was saved to your Foundly profile. If you did not make this change, contact Foundly support and secure your account.",
      fieldsUpdated: ["Profile signature"],
      href: "/dashboard#my-profile",
      template: "PROFILE_SIGNATURE_UPDATED",
    }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }));

    return Response.json({ profile, email });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Signature could not be processed.";
    if (message === "SIGNATURE_EMPTY") return Response.json({ error: "No signature ink was detected. Choose a darker, clearer image." }, { status: 422 });
    if (message === "SIGNATURE_INVALID") return Response.json({ error: "That image is not valid or is too large to process." }, { status: 422 });
    return Response.json({ error: "Signature could not be saved. Check the server encryption configuration and try again." }, { status: 503 });
  }
}
