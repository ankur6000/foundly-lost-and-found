import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createProtectedOtpPdf, createEmailOtp, hashEmailOtp, normalizePhonePassword, otpExpiryFrom, phonePasswordHint } from "@/lib/face-verification-otp";
import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";
import { classifyDatabaseIssue, databaseIssueMessage } from "@/lib/database-status";
import { pruneExpiredSignupEmailVerifications, readSignupEmailVerification, writeSignupEmailVerification } from "@/lib/signup-email-verification";

export const runtime = "nodejs";

const Input = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(7).max(24),
  resend: z.boolean().optional().default(false),
});

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "your email address";
  return `${local.slice(0, Math.min(2, local.length))}${"•".repeat(Math.max(3, local.length - 2))}@${domain}`;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Verification requests must come from Foundly." }, { status: 403 });
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter your name, email address, and mobile number to verify your account." }, { status: 400 });

  const { email, name, phone, resend } = parsed.data;
  const phoneDigits = normalizePhonePassword(phone);
  if (phoneDigits.length !== 10) return Response.json({ error: "Enter a mobile number with at least 10 digits. The PDF will use its last 10 digits as the password." }, { status: 400 });

  let operationStage: "database" | "email" | "database-write" = "database";
  try {
    const account = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (account) return Response.json({ error: "An account with this email already exists. Sign in or use password recovery." }, { status: 409 });

    const now = Date.now();
    await pruneExpiredSignupEmailVerifications(now);
    const existing = await readSignupEmailVerification(email);
    if (existing?.phoneDigits === phoneDigits && existing.verifiedAtMs && existing.expiresAtMs > now) {
      return Response.json({ ok: true, alreadyVerified: true, attemptId: existing.attemptId, referenceNumber: existing.referenceNumber, maskedEmail: maskEmail(email), message: "This email has already been verified. Finish creating your account." }, { headers: { "Cache-Control": "no-store" } });
    }
    if (existing?.phoneDigits === phoneDigits && existing.expiresAtMs > now && !resend) {
      return Response.json({ ok: true, alreadySent: true, attemptId: existing.attemptId, referenceNumber: existing.referenceNumber, expiresInSeconds: Math.max(1, Math.ceil((existing.expiresAtMs - now) / 1000)), resendAfterSeconds: Math.max(0, Math.ceil((30_000 - (now - existing.sentAtMs)) / 1000)), maskedEmail: maskEmail(email), message: "A protected verification PDF is already active for this address." }, { headers: { "Cache-Control": "no-store" } });
    }
    if (resend && existing?.sentAtMs && now - existing.sentAtMs < 30_000) {
      return Response.json({ error: "Please wait before requesting another verification PDF.", retryAfterSeconds: Math.ceil((30_000 - (now - existing.sentAtMs)) / 1000) }, { status: 429 });
    }

    const attemptId = randomUUID();
    const code = createEmailOtp();
    const referenceNumber = createEmailReferenceNumber();
    const expiresAt = otpExpiryFrom(now);
    const pdf = await createProtectedOtpPdf({ code, referenceNumber, expiresAt: new Date(expiresAt), phonePassword: phoneDigits, purpose: "signup" });
    operationStage = "email";
    const delivery = await sendPlatformEmail({
      to: email,
      recipientName: name,
      subject: "Verify your email to finish joining Foundly",
      referenceNumber,
      text: [
        "A Foundly account registration was started using this email address.",
        `Your six-digit verification code is inside the attached password-protected PDF. Open it with the last 10 digits of the mobile number entered during registration (${phonePasswordHint(phone)}). Do not include a country code, spaces, or symbols.`,
        "Enter the code on the open registration page within five minutes. The code can be used once.",
        "If you did not start this registration, ignore this email. No account will be created until the code is verified.",
      ].join("\n\n"),
      attachments: [{ filename: `Foundly-email-verification-SR-${referenceNumber}.pdf`, content: pdf, contentType: "application/pdf" }],
    });
    if (!delivery.sent) return Response.json({ error: delivery.reason || "The verification email could not be sent. Check Gmail or Resend configuration and try again." }, { status: 503 });

    // The five-minute validity begins when the email service accepts delivery.
    const sentAtMs = Date.now();
    const expiresAtMs = otpExpiryFrom(sentAtMs);
    operationStage = "database-write";
    await writeSignupEmailVerification({
      _id: email,
      email,
      name,
      phoneDigits,
      attemptId,
      codeHash: hashEmailOtp(email, attemptId, code),
      attempts: 0,
      expiresAtMs,
      sentAtMs,
      verifiedAtMs: null,
      referenceNumber,
    });
    return Response.json({
      ok: true,
      attemptId,
      referenceNumber,
      expiresInSeconds: 5 * 60,
      resendAfterSeconds: 30,
      maskedEmail: maskEmail(email),
      message: `A password-protected verification PDF was sent to ${maskEmail(email)}. Open it using the last 10 digits of the mobile number you entered.`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Verification is unavailable.";
    const safeMessage = /OTP_PEPPER|AI_ENCRYPTION_KEY/.test(message)
      ? message
      : operationStage === "database"
        ? `${databaseIssueMessage(classifyDatabaseIssue(error))} Email verification was not sent.`
        : operationStage === "database-write"
          ? `${databaseIssueMessage(classifyDatabaseIssue(error))} The email service already accepted the verification PDF, but Foundly could not save its code. Do not use that code; restore database access and request a new PDF.`
          : "Foundly could not complete email delivery. Check the Gmail or Resend connection, then try again.";
    return Response.json({ error: safeMessage }, { status: 503 });
  }
}
