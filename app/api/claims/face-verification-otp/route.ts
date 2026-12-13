import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { createEmailOtp, createProtectedOtpPdf, hashEmailOtp, matchesEmailOtp, newVerificationToken, normalizePhonePassword, otpExpiryFrom, phonePasswordHint } from "@/lib/face-verification-otp";
import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const StartInput = z.object({ action: z.literal("start"), consent: z.literal(true) });
const VerifyInput = z.object({ action: z.literal("verify"), code: z.string().regex(/^\d{6}$/), attemptId: z.string().uuid().optional() });
const OTP_SENDS_PER_CYCLE = 4; // Initial email plus three resends.
const OTP_RESEND_COOLDOWN_MS = 2 * 60 * 1000;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

function alphabeticVerificationReference() {
  return Array.from({ length: 16 }, () => String.fromCharCode(65 + randomInt(0, 26))).join("");
}

function maskEmailAddress(email: string) {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return "your registered address";
  return `${localPart.slice(0, Math.min(2, localPart.length))}${"*".repeat(Math.max(4, localPart.length - 2))}@${domain}`;
}

async function reserveFaceOtpSend(userId: string, now: Date) {
  // Existing MongoDB documents predate these limiter fields. Initialize them
  // lazily. MongoDB distinguishes a missing field from an explicit null, so
  // normalize both fields before using null in an atomic update filter.
  await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [
        { faceClaimOtpSendCount: { isSet: false } },
        { faceClaimOtpSendCount: null },
      ],
    },
    data: { faceClaimOtpSendCount: 0, faceClaimOtpCooldownUntil: null },
  });
  await prisma.user.updateMany({
    where: { id: userId, faceClaimOtpCooldownUntil: { isSet: false } },
    data: { faceClaimOtpCooldownUntil: null },
  });
  let state = await prisma.user.findUnique({
    where: { id: userId },
    select: { faceClaimOtpSendCount: true, faceClaimOtpCooldownUntil: true },
  });
  if (!state) throw new Error("The account could not be loaded.");
  let sendCount = state.faceClaimOtpSendCount ?? 0;

  if (state.faceClaimOtpCooldownUntil && state.faceClaimOtpCooldownUntil > now) {
    const cycleStartedAt = new Date(state.faceClaimOtpCooldownUntil.getTime() - OTP_RESEND_COOLDOWN_MS);
    const [sentInCycle, sendStillInProgress] = await Promise.all([
      prisma.faceVerificationAttempt.findFirst({
        where: { userId, emailOtpSentAt: { gte: cycleStartedAt, lte: now } },
        select: { id: true },
      }),
      prisma.faceVerificationAttempt.findFirst({
        where: { userId, createdAt: { gte: new Date(cycleStartedAt.getTime() - 10_000), lte: now }, emailOtpSentAt: null, expiresAt: { gt: now } },
        select: { id: true },
      }),
    ]);

    // Older builds started the cooldown before trying to send the PDF. If
    // that send failed, no sent attempt exists; clear that orphaned cooldown
    // so the member can request a code immediately.
    if (!sentInCycle && !sendStillInProgress) {
      const cleared = await prisma.user.updateMany({
        where: { id: userId, faceClaimOtpSendCount: { gte: OTP_SENDS_PER_CYCLE }, faceClaimOtpCooldownUntil: state.faceClaimOtpCooldownUntil },
        data: { faceClaimOtpSendCount: 0, faceClaimOtpCooldownUntil: null },
      });
      if (cleared.count === 1) {
        state = { faceClaimOtpSendCount: 0, faceClaimOtpCooldownUntil: null };
        sendCount = 0;
      } else {
        state = await prisma.user.findUnique({
          where: { id: userId },
          select: { faceClaimOtpSendCount: true, faceClaimOtpCooldownUntil: true },
        });
        if (!state) throw new Error("The account could not be loaded.");
        sendCount = state.faceClaimOtpSendCount ?? 0;
        if (state.faceClaimOtpCooldownUntil && state.faceClaimOtpCooldownUntil > now) {
          return { allowed: false as const, retryAfterSeconds: Math.max(1, Math.ceil((state.faceClaimOtpCooldownUntil.getTime() - now.getTime()) / 1000)), sendCount };
        }
      }
    } else {
      return { allowed: false as const, retryAfterSeconds: Math.max(1, Math.ceil((state.faceClaimOtpCooldownUntil.getTime() - now.getTime()) / 1000)), sendCount };
    }
  }

  // Recover limiter state left by older builds: they could exhaust the counter
  // while failing to persist a cooldown on documents where that field was
  // missing. Keep the pause only if a code was actually emailed recently.
  if (!state.faceClaimOtpCooldownUntil && sendCount >= OTP_SENDS_PER_CYCLE) {
    const recentSentAttempt = await prisma.faceVerificationAttempt.findFirst({
      where: { userId, emailOtpSentAt: { gte: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS) } },
      orderBy: { emailOtpSentAt: "desc" },
      select: { emailOtpSentAt: true },
    });
    const sentAt = recentSentAttempt?.emailOtpSentAt;
    const recoveredCooldownUntil = sentAt ? new Date(sentAt.getTime() + OTP_RESEND_COOLDOWN_MS) : null;
    if (recoveredCooldownUntil && recoveredCooldownUntil > now) {
      await prisma.user.updateMany({
        where: { id: userId, faceClaimOtpSendCount: { gte: OTP_SENDS_PER_CYCLE }, faceClaimOtpCooldownUntil: null },
        data: { faceClaimOtpCooldownUntil: recoveredCooldownUntil },
      });
      return { allowed: false as const, retryAfterSeconds: Math.max(1, Math.ceil((recoveredCooldownUntil.getTime() - now.getTime()) / 1000)), sendCount };
    }

    await prisma.user.updateMany({
      where: { id: userId, faceClaimOtpSendCount: { gte: OTP_SENDS_PER_CYCLE }, faceClaimOtpCooldownUntil: null },
      data: { faceClaimOtpSendCount: 0, faceClaimOtpCooldownUntil: null },
    });
    state = await prisma.user.findUnique({
      where: { id: userId },
      select: { faceClaimOtpSendCount: true, faceClaimOtpCooldownUntil: true },
    });
    if (!state) throw new Error("The account could not be loaded.");
    sendCount = state.faceClaimOtpSendCount ?? 0;
    if (state.faceClaimOtpCooldownUntil && state.faceClaimOtpCooldownUntil > now) {
      return { allowed: false as const, retryAfterSeconds: Math.max(1, Math.ceil((state.faceClaimOtpCooldownUntil.getTime() - now.getTime()) / 1000)), sendCount };
    }
  }

  if (state.faceClaimOtpCooldownUntil && state.faceClaimOtpCooldownUntil <= now) {
    await prisma.user.updateMany({
      where: { id: userId, faceClaimOtpCooldownUntil: { lte: now } },
      data: { faceClaimOtpSendCount: 0, faceClaimOtpCooldownUntil: null },
    });
  }

  const reserved = await prisma.user.updateMany({
    where: { id: userId, faceClaimOtpCooldownUntil: null, faceClaimOtpSendCount: { lt: OTP_SENDS_PER_CYCLE } },
    data: { faceClaimOtpSendCount: { increment: 1 } },
  });
  state = await prisma.user.findUnique({
    where: { id: userId },
    select: { faceClaimOtpSendCount: true, faceClaimOtpCooldownUntil: true },
  });
  if (!state) throw new Error("The account could not be loaded.");

  if (reserved.count !== 1) {
    if (!state.faceClaimOtpCooldownUntil && (state.faceClaimOtpSendCount ?? 0) >= OTP_SENDS_PER_CYCLE) {
      const cooldownUntil = new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS);
      await prisma.user.updateMany({
        where: { id: userId, faceClaimOtpCooldownUntil: null, faceClaimOtpSendCount: { gte: OTP_SENDS_PER_CYCLE } },
        data: { faceClaimOtpCooldownUntil: cooldownUntil },
      });
      state = await prisma.user.findUnique({ where: { id: userId }, select: { faceClaimOtpSendCount: true, faceClaimOtpCooldownUntil: true } });
    }
    const retryAfterSeconds = state?.faceClaimOtpCooldownUntil
      ? Math.max(1, Math.ceil((state.faceClaimOtpCooldownUntil.getTime() - now.getTime()) / 1000))
      : Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000);
    return { allowed: false as const, retryAfterSeconds, sendCount: state?.faceClaimOtpSendCount ?? OTP_SENDS_PER_CYCLE };
  }

  if ((state.faceClaimOtpSendCount ?? 0) >= OTP_SENDS_PER_CYCLE) {
    const cooldownUntil = new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS);
    await prisma.user.updateMany({
      where: { id: userId, faceClaimOtpCooldownUntil: null, faceClaimOtpSendCount: { gte: OTP_SENDS_PER_CYCLE } },
      data: { faceClaimOtpCooldownUntil: cooldownUntil },
    });
  }

  return {
    allowed: true as const,
    sendCount: state.faceClaimOtpSendCount ?? 0,
    cooldownSeconds: (state.faceClaimOtpSendCount ?? 0) >= OTP_SENDS_PER_CYCLE ? Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000) : 0,
  };
}

/** Return a reserved send slot if PDF creation or delivery failed. Failed mail
 * attempts must not consume one of the member's three resends or start a
 * cooldown. The count comparison prevents rolling back a newer reservation. */
async function releaseFaceOtpSend(userId: string, reservedCount: number) {
  if (reservedCount < 1) return;
  await prisma.user.updateMany({
    where: { id: userId, faceClaimOtpSendCount: reservedCount },
    data: {
      faceClaimOtpSendCount: { decrement: 1 },
      faceClaimOtpCooldownUntil: null,
    },
  });
}

async function sendOtpVerifiedNotice(email: string, recipientName: string, verifiedAt: Date) {
  const reference = alphabeticVerificationReference();
  const timestamp = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "long", timeZone: "Asia/Kolkata" }).format(verifiedAt);
  const result = await sendPlatformEmail({
    to: email,
    recipientName,
    subject: `Email verification successful | ${reference}`,
    text: ["Your Foundly email verification was successful. You may continue with the live face check for your claim.", `Verification reference: ${reference}`, `Verified at: ${timestamp} (IST)`, "If you did not request this verification, secure your account and contact Foundly support."].join("\n\n"),
  });
  return { sent: result.sent, reference, timestamp };
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user || user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "Sign in with an active member account before verifying a claim." }, { status: 401 });
  if (!sameOrigin(request)) return Response.json({ error: "Verification requests must come from Foundly." }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("action" in body)) return Response.json({ error: "The verification request is invalid." }, { status: 400 });

  if ((body as { action?: string }).action === "start") {
    const parsed = StartInput.safeParse(body);
    if (!parsed.success) return Response.json({ error: "Consent is required before requesting an email code." }, { status: 400 });
    const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, phone: true, name: true, profilePhotoEncrypted: true, profilePhotoMime: true } }).catch(() => null);
    if (!profile) return Response.json({ error: "The account could not be loaded. Check the MongoDB connection and try again." }, { status: 503 });
    const email = profile.email;
    const phone = normalizePhonePassword(profile.phone || "");
    if (!profile.profilePhotoEncrypted || !profile.profilePhotoMime || !["image/jpeg", "image/png", "image/webp"].includes(profile.profilePhotoMime)) return Response.json({ error: "Add a clear JPG, PNG, or WebP face photo to your profile before making a claim." }, { status: 400 });
    if (phone.length !== 10) return Response.json({ error: "Add a valid 10-digit mobile number to your profile before requesting a protected code." }, { status: 400 });

    const now = new Date();
    const otpCode = createEmailOtp();
    const referenceNumber = createEmailReferenceNumber();
    const attemptId = randomUUID();
    const expiresAt = new Date(otpExpiryFrom(now.getTime()));
    const challengeDirection = randomBytes(1)[0] % 2 === 0 ? "left" : "right";
    let reservedSendCount: number | null = null;
    let emailDeliveryAccepted = false;
    try {
      const rate = await reserveFaceOtpSend(user.id, now);
      if (!rate.allowed) return Response.json({
        error: `The OTP resend cooldown is active. No new email was sent. Try again in ${Math.floor(rate.retryAfterSeconds / 60)}:${String(rate.retryAfterSeconds % 60).padStart(2, "0")}.`,
        retryAfterSeconds: rate.retryAfterSeconds,
        resendsRemaining: 0,
        emailSent: false,
      }, { status: 429, headers: { "Cache-Control": "no-store" } });
      reservedSendCount = rate.sendCount;
      const placeholder = randomBytes(32).toString("base64url");
      await prisma.faceVerificationAttempt.create({ data: {
        id: attemptId,
        userId: user.id,
        tokenHash: createHash("sha256").update(placeholder).digest("hex"),
        challengeDirection,
        consentAt: now,
        expiresAt,
        emailOtpHash: hashEmailOtp(user.id, attemptId, otpCode),
        emailOtpExpiresAt: expiresAt,
        emailOtpAttempts: 0,
      } });

      const encryptedPdf = await createProtectedOtpPdf({ code: otpCode, referenceNumber, expiresAt, phonePassword: phone });
      const delivery = await sendPlatformEmail({
        to: email,
        recipientName: profile.name || "Foundly member",
        subject: "Secure claim verification code",
        referenceNumber,
        text: ["We received a request to verify your email before a Foundly claim face check.", `The attached verification letter is encrypted. Open it with your 10-digit registered mobile number (${phonePasswordHint(phone)}), without the country calling code.`, "Enter the six-digit code from the letter in the open Foundly claim window. The code expires in 5 minutes and can be used once.", "If you did not request this verification, do not use the code. You can safely delete this message."].join("\n\n"),
        attachments: [{ filename: `Foundly-face-code-SR-${referenceNumber}.pdf`, content: encryptedPdf, contentType: "application/pdf" }],
      });
      if (!delivery.sent) {
        await prisma.faceVerificationAttempt.deleteMany({ where: { id: attemptId, userId: user.id } });
        await releaseFaceOtpSend(user.id, rate.sendCount);
        reservedSendCount = null;
        return Response.json({ error: `${delivery.reason || "Email delivery is not configured. Set up Gmail or Resend before using email verification."} No resend was used. Recipient: ${maskEmailAddress(email)}.`, maskedEmail: maskEmailAddress(email) }, { status: 503 });
      }
      emailDeliveryAccepted = true;
      const deliveredAt = new Date();
      const deliveredExpiresAt = new Date(otpExpiryFrom(deliveredAt.getTime()));
      await prisma.faceVerificationAttempt.update({ where: { id: attemptId }, data: { emailOtpSentAt: deliveredAt, emailOtpExpiresAt: deliveredExpiresAt, expiresAt: deliveredExpiresAt } });
      return Response.json({
        ok: true,
        attemptId,
        expiresInSeconds: 5 * 60,
        maskedEmail: maskEmailAddress(email),
        resendsRemaining: Math.max(0, OTP_SENDS_PER_CYCLE - rate.sendCount),
        cooldownSeconds: rate.cooldownSeconds,
        message: "The email provider accepted the protected verification PDF for your registered address. Check Spam or Promotions if it is not in your Inbox.",
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (!emailDeliveryAccepted) {
        await prisma.faceVerificationAttempt.deleteMany({ where: { id: attemptId, userId: user.id } }).catch(() => undefined);
        if (reservedSendCount !== null) await releaseFaceOtpSend(user.id, reservedSendCount).catch(() => undefined);
      }
      const message = error instanceof Error ? error.message : "The email verification code could not be created.";
      const safeMessage = /OTP_PEPPER|AI_ENCRYPTION_KEY/.test(message) ? message : /emailOtp|P2022/i.test(message) ? "Update the MongoDB database schema with `npx prisma db push` before using face verification." : "The protected verification PDF could not be prepared. Check MongoDB and email settings, then try again.";
      return Response.json({ error: safeMessage }, { status: 503 });
    }
  }

  const parsed = VerifyInput.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Enter the six-digit code from the protected PDF." }, { status: 400 });
  const now = new Date();
  try {
    const pending = await prisma.faceVerificationAttempt.findFirst({
      where: {
        userId: user.id,
        emailOtpHash: { not: null },
        ...(parsed.data.attemptId ? { id: parsed.data.attemptId } : { emailOtpSentAt: { not: null } }),
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        emailOtpHash: true,
        emailOtpAttempts: true,
        emailOtpExpiresAt: true,
        emailOtpVerifiedAt: true,
        challengeDirection: true,
        expiresAt: true,
        verifiedAt: true,
        usedAt: true,
      },
    });
    if (!pending?.emailOtpHash) return Response.json({ error: "This code has expired. Request a new verification PDF." }, { status: 410 });
    if (pending.emailOtpVerifiedAt || pending.verifiedAt || pending.usedAt) return Response.json({ error: "This code has already been used. Request a new verification PDF if you still need to verify." }, { status: 409 });
    if (!pending.emailOtpExpiresAt || pending.emailOtpExpiresAt <= now || pending.expiresAt <= now) return Response.json({ error: "This code has expired. Request a new verification PDF." }, { status: 410 });
    if (pending.emailOtpAttempts >= 5) return Response.json({ error: "Too many incorrect codes. Request a new verification PDF." }, { status: 429 });
    const counted = await prisma.faceVerificationAttempt.updateMany({
      where: {
        id: pending.id,
        userId: user.id,
        AND: [
          { OR: [{ emailOtpVerifiedAt: null }, { emailOtpVerifiedAt: { isSet: false } }] },
          { OR: [{ verifiedAt: null }, { verifiedAt: { isSet: false } }] },
          { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] },
        ],
        emailOtpAttempts: { lt: 5 },
        emailOtpExpiresAt: { gt: now },
        expiresAt: { gt: now },
      },
      data: { emailOtpAttempts: { increment: 1 } },
    });
    if (counted.count !== 1) return Response.json({ error: "This code has expired or reached its attempt limit. Request a new verification PDF." }, { status: 429 });
    if (!matchesEmailOtp(user.id, pending.id, parsed.data.code, pending.emailOtpHash)) return Response.json({ error: "That code is not valid. Check the PDF and try again." }, { status: 400 });

    const verificationToken = newVerificationToken();
    const verifiedAt = new Date();
    const updated = await prisma.faceVerificationAttempt.updateMany({
      where: {
        id: pending.id,
        userId: user.id,
        AND: [
          { OR: [{ emailOtpVerifiedAt: null }, { emailOtpVerifiedAt: { isSet: false } }] },
          { OR: [{ verifiedAt: null }, { verifiedAt: { isSet: false } }] },
          { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] },
        ],
        emailOtpExpiresAt: { gt: verifiedAt },
        expiresAt: { gt: verifiedAt },
      },
      data: { tokenHash: createHash("sha256").update(verificationToken).digest("hex"), emailOtpVerifiedAt: verifiedAt, expiresAt: new Date(verifiedAt.getTime() + 5 * 60 * 1000) },
    });
    if (updated.count !== 1) return Response.json({ error: "This code has expired or was already used. Request a new verification PDF." }, { status: 409 });
    const confirmation = await sendOtpVerifiedNotice(user.email, user.name || "Foundly member", verifiedAt).catch(() => null);
    return Response.json({ ok: true, verificationToken, challengeDirection: pending.challengeDirection, verificationExpiresInSeconds: 5 * 60, confirmationEmailSent: confirmation?.sent ?? false, confirmationReference: confirmation?.reference ?? null, authenticatedAt: confirmation?.timestamp ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Email verification is unavailable. Check MongoDB connectivity and confirm the schema is current with `npx prisma db push`." }, { status: 503 });
  }
}
