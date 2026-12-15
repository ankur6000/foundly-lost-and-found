import { createHash, createHmac } from "node:crypto";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { distanceMeters } from "@/lib/location";
import { decryptPrivateText, encryptPrivateText } from "@/lib/encryption";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import sharp from "sharp";

export const runtime = "nodejs";

const ClaimSchema = z.object({
  lostItemId: z.string().min(1),
  ownershipProof: z.string().trim().min(20).max(1200),
  courierConsent: z.literal(true),
  verificationToken: z.string().min(40).max(100),
  captureImageDataUrl: z.string().max(650_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
});

export async function POST(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in to claim a found item." }, { status: 401 });
  if (user.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Reply to any administrator message or contact support before making claims." }, { status: 403 });
  const { itemId } = await context.params;
  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (declaredLength > 800_000) return Response.json({ error: "The verified claim photo is too large. Retry the face scan." }, { status: 413 });
  const rawBody = await request.text().catch(() => "");
  if (Buffer.byteLength(rawBody, "utf8") > 800_000) return Response.json({ error: "The verified claim photo is too large. Retry the face scan." }, { status: 413 });
  const body = await Promise.resolve().then(() => JSON.parse(rawBody) as unknown).catch(() => null);
  const parsed = ClaimSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Complete the server verified live face check, choose one of your lost reports, add private ownership details, and accept both consent notices." }, { status: 400 });

  try {
    const faceBase64 = parsed.data.captureImageDataUrl.slice("data:image/jpeg;base64,".length);
    const faceBytes = Buffer.from(faceBase64, "base64");
    if (faceBytes.length > 1_000_000 || faceBytes.toString("base64") !== faceBase64) return Response.json({ error: "The verified face photo must be a valid JPEG under 1 MB." }, { status: 413 });
    const faceMetadata = await sharp(faceBytes).metadata();
    if (faceMetadata.format !== "jpeg" || !faceMetadata.width || !faceMetadata.height || faceMetadata.width * faceMetadata.height > 4_000_000) return Response.json({ error: "The verified face photo could not be validated." }, { status: 415 });

    const [foundItem, lostItem] = await Promise.all([
      prisma.item.findUnique({ where: { id: itemId }, select: { id: true, type: true, status: true, title: true, reporterId: true, isPublic: true } }),
      prisma.item.findUnique({ where: { id: parsed.data.lostItemId }, select: { id: true, type: true, status: true, title: true, reporterId: true } }),
    ]);
    if (!foundItem || foundItem.type !== "FOUND" || !foundItem.isPublic || !foundItem.reporterId || foundItem.reporterId === user.id || ["CLAIM_PENDING", "RETURNED", "CLOSED"].includes(foundItem.status)) return Response.json({ error: "This found item is already claimed or is no longer available for claims." }, { status: 404 });
    if (!lostItem || lostItem.type !== "LOST" || lostItem.reporterId !== user.id || ["CLAIM_PENDING", "RETURNED", "CLOSED"].includes(lostItem.status)) return Response.json({ error: "Choose an open lost report that has not already been claimed." }, { status: 400 });
    await prisma.claim.updateMany({ where: { itemId: foundItem.id, claimantId: user.id, status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED", claimantFaceEncrypted: null, claimantFaceMime: null } });
    const existing = await prisma.claim.findFirst({ where: { itemId: foundItem.id, claimantId: user.id, status: "PENDING", expiresAt: { gt: new Date() } }, select: { id: true } });
    if (existing) return Response.json({ error: "You already have a pending claim for this found item." }, { status: 409 });

    const secret = Buffer.from(process.env.AI_ENCRYPTION_KEY ?? "", "base64");
    if (secret.byteLength !== 32) return Response.json({ error: "Private claim storage is not configured." }, { status: 503 });
    const verificationTokenHash = createHash("sha256").update(parsed.data.verificationToken).digest("hex");
    const captureSha256 = createHash("sha256").update(faceBytes).digest("hex");
    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const [currentFound, currentLost, unavailableClaim] = await Promise.all([
        tx.item.findUnique({ where: { id: foundItem.id }, select: { id: true, status: true, reporterId: true, isPublic: true } }),
        tx.item.findUnique({ where: { id: lostItem.id }, select: { id: true, status: true, reporterId: true } }),
        tx.claim.findFirst({ where: { itemId: foundItem.id, status: { in: ["PENDING", "APPROVED"] } }, select: { id: true } }),
      ]);
      if (!currentFound || currentFound.reporterId !== foundItem.reporterId || !currentFound.isPublic || ["CLAIM_PENDING", "RETURNED", "CLOSED"].includes(currentFound.status) || unavailableClaim) {
        throw new Error("ITEM_ALREADY_CLAIMED");
      }
      if (!currentLost || currentLost.reporterId !== user.id || ["CLAIM_PENDING", "RETURNED", "CLOSED"].includes(currentLost.status)) {
        throw new Error("LOST_ITEM_ALREADY_CLAIMED");
      }
      const verification = await tx.faceVerificationAttempt.findFirst({
        where: { tokenHash: verificationTokenHash, userId: user.id },
        select: { id: true, consentAt: true, verifiedAt: true, expiresAt: true, usedAt: true, similarity: true, captureSha256: true, profilePhotoSha256: true },
      });
      if (!verification || !verification.verifiedAt || verification.expiresAt <= now || verification.usedAt ||
        verification.similarity === null || verification.similarity < 0.5 || !verification.profilePhotoSha256 || verification.captureSha256 !== captureSha256) {
        throw new Error("The server verified face capture is missing, expired, or does not match this claim. Complete a new face check.");
      }
      const currentUser = await tx.user.findUnique({ where: { id: user.id }, select: { profilePhotoEncrypted: true } });
      if (!currentUser?.profilePhotoEncrypted) throw new Error("Your saved profile photo is no longer available. Complete a new face check.");
      const currentProfilePhoto = Buffer.from(decryptPrivateText(currentUser.profilePhotoEncrypted), "base64");
      const currentProfilePhotoSha256 = createHash("sha256").update(currentProfilePhoto).digest("hex");
      if (currentProfilePhotoSha256 !== verification.profilePhotoSha256) throw new Error("Your profile photo changed after the face check. Complete a new face check.");
      const consumed = await tx.faceVerificationAttempt.updateMany({
        where: { id: verification.id, userId: user.id, verifiedAt: { not: null }, usedAt: null, expiresAt: { gt: now }, captureSha256 },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) throw new Error("This face check has already been attached to another claim. Complete a new face check.");

      const distance = await tx.item.findUnique({ where: { id: foundItem.id }, select: { latitude: true, longitude: true } });
      const lostLocation = await tx.item.findUnique({ where: { id: lostItem.id }, select: { latitude: true, longitude: true } });
      const matchDistance = distance && lostLocation ? distanceMeters(distance, lostLocation) : null;
      const match = await tx.match.upsert({
        where: { lostItemId_foundItemId: { lostItemId: lostItem.id, foundItemId: foundItem.id } },
        update: { status: "CLAIMED", locationDistanceM: matchDistance },
        create: { lostItemId: lostItem.id, foundItemId: foundItem.id, status: "CLAIMED", confidence: 0.5, semanticScore: null, locationDistanceM: matchDistance },
        select: { id: true },
      });
      const proof = parsed.data.ownershipProof.trim();
      const claim = await tx.claim.create({
        data: {
          matchId: match.id,
          itemId: foundItem.id,
          claimantId: user.id,
          challengeEncrypted: Uint8Array.from(encryptPrivateText("Finder review: compare the private ownership details with the found item.")),
          expectedAnswerHmac: createHmac("sha256", secret).update(proof).digest("hex"),
          answerEncrypted: Uint8Array.from(encryptPrivateText(proof)),
          claimantFaceEncrypted: Uint8Array.from(encryptPrivateText(faceBytes.toString("base64"))),
          claimantFaceMime: "image/jpeg",
          faceSimilarity: verification.similarity,
          faceVerifiedAt: verification.verifiedAt,
          faceLivenessAt: verification.verifiedAt,
          claimantFaceConsentAt: verification.consentAt,
          claimantCourierConsentAt: now,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
        select: { id: true, createdAt: true, status: true },
      });
      await tx.item.update({ where: { id: foundItem.id }, data: { status: "CLAIM_PENDING" } });
      return claim;
    });
    await Promise.allSettled([
      notifyUsers([foundItem.reporterId], { title: 'A member claims your found item', message: `A member has claimed “${foundItem.title}”. Review their private ownership details and approve or reject the claim.`, href: '/dashboard#my-claims', template: 'ITEM_CLAIM_REVIEW_REQUIRED' }),
      notifyUsers([user.id], { title: 'Claim sent to the finder', message: `Your claim for “${foundItem.title}” is waiting for the finder to review it.`, href: '/dashboard#my-claims', template: 'ITEM_CLAIM_SENT' }),
    ]);
    return Response.json({ claim: result }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ITEM_ALREADY_CLAIMED") return Response.json({ error: "This found item is already claimed or approved. It can no longer accept claims." }, { status: 409 });
    if (message === "LOST_ITEM_ALREADY_CLAIMED") return Response.json({ error: "This lost report is already linked to an approved or pending claim." }, { status: 409 });
    if (/verified face capture|face check has already|profile photo/i.test(message)) return Response.json({ error: message }, { status: 409 });
    return Response.json({ error: "The claim could not be saved. Check the MongoDB connection and encryption key." }, { status: 503 });
  }
}
