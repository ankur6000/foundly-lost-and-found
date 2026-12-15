import { decryptPrivateText } from "@/lib/encryption";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { extractSignatureInk } from "@/lib/signature-image";

export async function GET(_request: Request, context: { params: Promise<{ userId: string; kind: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return new Response("Unauthorized", { status: 401 });
  if (admin.role !== "ADMIN") return new Response("Forbidden", { status: 403 });
  const { userId, kind } = await context.params;
  if (kind !== "avatar" && kind !== "signature") return new Response("Not found", { status: 404 });
  const profile = await prisma.user.findUnique({ where: { id: userId }, select: { profilePhotoEncrypted: true, profilePhotoMime: true, signatureEncrypted: true, signatureMime: true } });
  const encrypted = kind === "avatar" ? profile?.profilePhotoEncrypted : profile?.signatureEncrypted;
  const mime = kind === "avatar" ? profile?.profilePhotoMime : profile?.signatureMime;
  if (!encrypted || !mime) return new Response("Not found", { status: 404 });
  try {
    const raw = Buffer.from(decryptPrivateText(encrypted), "base64");
    const data = kind === "signature" ? await extractSignatureInk(raw) : raw;
    const body = new Uint8Array(new ArrayBuffer(data.byteLength));
    body.set(data);
    return new Response(body, { headers: { "Content-Type": kind === "signature" ? "image/png" : mime, "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Media unavailable", { status: 503 });
  }
}
