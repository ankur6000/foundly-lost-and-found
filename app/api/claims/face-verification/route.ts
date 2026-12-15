import { createHash } from "node:crypto";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { decryptPrivateText } from "@/lib/encryption";
import { serializeFaceInference, verifyFaceChallenge, type FaceChallengeDirection } from "@/lib/face-verification-server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const maxDuration = 45;

const StartInput = z.object({ action: z.literal("start"), consent: z.literal(true), verificationToken: z.string().min(40).max(100) });
const VerifyInput = z.object({
  action: z.literal("verify"),
  verificationToken: z.string().min(40).max(100),
  frames: z.array(z.string().max(650_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/)).length(5),
});

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

function modelOrigin(request: Request) {
  const configured = process.env.FACE_MODEL_BASE_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    const url = new URL(configured);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") throw new Error("FACE_MODEL_BASE_URL must use HTTPS outside local development.");
    return url.origin;
  }
  if (process.env.NODE_ENV === "production") throw new Error("Set FACE_MODEL_BASE_URL to the public HTTPS origin so the server can load face models.");
  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in before starting a face verification." }, { status: 401 });
  if (user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "Server face verification requires an active, database-backed member account." }, { status: 403 });
  if (!sameOrigin(request)) return Response.json({ error: "Face verification requests must come from Foundly." }, { status: 403 });

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (declaredLength > 2_800_000) return Response.json({ error: "The verification capture is too large. Retry the face scan." }, { status: 413 });
  const rawBody = await request.text().catch(() => "");
  if (Buffer.byteLength(rawBody, "utf8") > 2_800_000) return Response.json({ error: "The verification capture is too large. Retry the face scan." }, { status: 413 });
  const body = await Promise.resolve().then(() => JSON.parse(rawBody) as unknown).catch(() => null);
  if (!body || typeof body !== "object" || !("action" in body)) return Response.json({ error: "The face verification request is invalid." }, { status: 400 });

  if ((body as { action?: string }).action === "start") {
    const parsed = StartInput.safeParse(body);
    if (!parsed.success) return Response.json({ error: "Verify your email code before starting the live face check." }, { status: 400 });
    try {
      const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { profilePhotoEncrypted: true, profilePhotoMime: true } });
      if (!profile?.profilePhotoEncrypted || !profile.profilePhotoMime || !["image/jpeg", "image/png", "image/webp"].includes(profile.profilePhotoMime)) {
        return Response.json({ error: "Add a clear JPG, PNG, or WebP face photo to your profile before making a claim." }, { status: 400 });
      }
      const now = new Date();
      const tokenHash = createHash("sha256").update(parsed.data.verificationToken).digest("hex");
      const attempt = await prisma.faceVerificationAttempt.findFirst({
        where: {
          userId: user.id,
          tokenHash,
          emailOtpVerifiedAt: { not: null },
          emailOtpExpiresAt: { gt: now },
          expiresAt: { gt: now },
          AND: [
            { OR: [{ verifiedAt: null }, { verifiedAt: { isSet: false } }] },
            { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] },
          ],
        },
        select: { challengeDirection: true, expiresAt: true },
      });
      if (!attempt) return Response.json({ error: "Email verification is missing or expired. Request and verify a new code." }, { status: 403 });
      return Response.json({ verificationToken: parsed.data.verificationToken, challengeDirection: attempt.challengeDirection, expiresInSeconds: Math.max(0, Math.floor((attempt.expiresAt.getTime() - now.getTime()) / 1000)) }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ error: "The face-check service is not ready. Confirm the MongoDB connection, private media key, and FACE_MODEL_BASE_URL." }, { status: 503 });
    }
  }

  const parsed = VerifyInput.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Capture the five requested camera frames and retry the face check." }, { status: 400 });
  const tokenHash = createHash("sha256").update(parsed.data.verificationToken).digest("hex");
  try {
    const now = new Date();
    const attempt = await prisma.faceVerificationAttempt.findFirst({
      where: { tokenHash, userId: user.id, emailOtpVerifiedAt: { not: null }, emailOtpExpiresAt: { gt: now } },
      select: { id: true, challengeDirection: true, consentAt: true, expiresAt: true, verifiedAt: true, usedAt: true },
    });
    if (!attempt || attempt.expiresAt <= now || attempt.usedAt || attempt.verifiedAt) return Response.json({ error: "This face-check challenge expired or was already used. Verify a new email code." }, { status: 409 });
    const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { profilePhotoEncrypted: true } });
    if (!profile?.profilePhotoEncrypted) return Response.json({ error: "Your profile photo is unavailable. Upload it again and restart the check." }, { status: 400 });
    const profilePhoto = Buffer.from(decryptPrivateText(profile.profilePhotoEncrypted), "base64");
    if (!profilePhoto.length || profilePhoto.length > 5_000_000) return Response.json({ error: "Your saved profile photo is invalid or too large. Upload it again and restart the check." }, { status: 400 });
    const profilePhotoSha256 = createHash("sha256").update(profilePhoto).digest("hex");
    const result = await serializeFaceInference(() => verifyFaceChallenge({
      modelBaseUrl: modelOrigin(request),
      profilePhoto,
      challengeDirection: attempt.challengeDirection as FaceChallengeDirection,
      frames: parsed.data.frames,
    }));
    const completedAt = new Date();
    const updated = await prisma.faceVerificationAttempt.updateMany({
      where: {
        id: attempt.id,
        userId: user.id,
        AND: [
          { OR: [{ verifiedAt: null }, { verifiedAt: { isSet: false } }] },
          { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] },
        ],
        expiresAt: { gt: completedAt },
      },
      data: { verifiedAt: completedAt, similarity: result.similarity, captureSha256: result.captureSha256, profilePhotoSha256 },
    });
    if (updated.count !== 1) return Response.json({ error: "This face-check challenge expired. Start a new check." }, { status: 409 });
    return Response.json({ ok: true, similarity: result.similarity, captureFrameIndex: result.captureFrameIndex }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The server could not complete the face check.";
    const isInfrastructureError = /FACE_MODEL_BASE_URL|models failed to initialize|wasm|fetch failed|ECONN|network|initializ/i.test(message);
    const isVerificationError = !isInfrastructureError && /face|blink|turn|camera|photo|frame|lighting|clear|live|challenge/i.test(message);
    if (isVerificationError) {
      const retryableCapture = /start facing|turn toward|server could not confirm|keep just one clear face|live face did not match|camera frames were not clear|capture was not clear|could not confirm a live face|did not match the saved profile photo|frame.*clear/i.test(message);
      if (!retryableCapture) {
        await prisma.faceVerificationAttempt.updateMany({
          where: {
            tokenHash,
            userId: user.id,
            AND: [
              { OR: [{ verifiedAt: null }, { verifiedAt: { isSet: false } }] },
              { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] },
            ],
          },
          data: { usedAt: new Date() },
        }).catch(() => undefined);
      }
      return Response.json({ error: message, retryable: retryableCapture }, { status: 422 });
    }
    console.error("Server face verification failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: "The server face-check service is unavailable. Check the MongoDB connection, encryption key, and face model configuration." }, { status: 503 });
  }
}

