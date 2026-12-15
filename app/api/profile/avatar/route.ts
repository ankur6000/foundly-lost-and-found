import sharp from "sharp";
import { getAuthUser } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in to update your profile photo." }, { status: 401 });
  if (user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "An active member account is required to update a profile photo." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > MAX_AVATAR_BYTES + 100_000) return Response.json({ error: "Choose a profile photo up to 4 MB." }, { status: 413 });

  try {
    const form = await request.formData();
    const upload = form.get("avatar");
    if (!(upload instanceof File) || upload.size <= 0) return Response.json({ error: "Choose a profile photo first." }, { status: 400 });
    if (upload.size > MAX_AVATAR_BYTES) return Response.json({ error: "Choose a profile photo up to 4 MB." }, { status: 413 });
    if (!ACCEPTED_TYPES.has(upload.type)) return Response.json({ error: "Use a JPG, PNG, or WebP profile photo." }, { status: 415 });

    const input = Buffer.from(await upload.arrayBuffer());
    const metadata = await sharp(input, { limitInputPixels: 20_000_000 }).metadata();
    if (!metadata.width || !metadata.height || !["jpeg", "png", "webp"].includes(metadata.format || "")) {
      return Response.json({ error: "That photo could not be read. Choose a valid JPG, PNG, or WebP image." }, { status: 422 });
    }
    const optimized = await sharp(input, { limitInputPixels: 20_000_000 })
      .rotate()
      .resize(512, 512, { fit: "cover", position: "attention", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    const encrypted = encryptPrivateText(optimized.toString("base64"));
    const profile = await prisma.user.update({
      where: { id: user.id },
      data: { profilePhotoEncrypted: Uint8Array.from(encrypted), profilePhotoMime: "image/webp" },
      select: { id: true, profilePhotoMime: true, updatedAt: true },
    });
    const email = await notifyUsers([user.id], {
      title: "Your profile photo was updated",
      message: "A new profile photo was saved to your Foundly account. If you did not make this change, secure your account and contact support.",
      fieldsUpdated: ["Profile photo"],
      href: "/dashboard#my-profile",
      template: "PROFILE_PHOTO_UPDATED",
    }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }));

    return Response.json({ profile, email });
  } catch {
    return Response.json({ error: "Profile photo could not be saved. Check the server image and encryption configuration." }, { status: 503 });
  }
}
