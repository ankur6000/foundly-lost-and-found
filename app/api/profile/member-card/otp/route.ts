import { getAuthUser } from "@/lib/auth";
import { createMemberCardOtp, createMemberCardOtpCode, memberCardOtpCookie, MEMBER_CARD_OTP_LIFETIME_SECONDS } from "@/lib/member-card-otp";
import { createProtectedOtpPdf, normalizePhonePassword, phonePasswordHint } from "@/lib/face-verification-otp";
import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export const runtime = "nodejs";
const lastOtpSentAt = new Map<string, number>();
const Input = z.object({ phone: z.string().max(40).optional() });

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "your registered address";
  return `${local.slice(0, Math.min(2, local.length))}${"•".repeat(Math.max(3, local.length - 2))}@${domain}`;
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user || user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "Sign in with an active member account to email your ID card." }, { status: 401 });
  if (!sameOrigin(request)) return Response.json({ error: "Verification requests must come from Foundly." }, { status: 403 });
  const input = Input.safeParse(await request.json().catch(() => ({})));
  if (!input.success) return Response.json({ error: "The registered mobile number is invalid." }, { status: 400 });

  const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { phone: true } }).catch(() => null);
  if (!profile) return Response.json({ error: "The member profile could not be loaded from MongoDB." }, { status: 503 });
  const phone = normalizePhonePassword(profile.phone || "");
  const submittedPhone = normalizePhonePassword(input.data.phone || "");
  if (submittedPhone && submittedPhone !== phone) return Response.json({ error: "Use the mobile number currently saved on your Foundly profile." }, { status: 400 });
  if (phone.length !== 10) return Response.json({ error: "Add a valid 10-digit registered mobile number before requesting the protected OTP PDF." }, { status: 400 });
  const lastSentAt = lastOtpSentAt.get(user.id) ?? 0;
  if (Date.now() - lastSentAt < 60_000) return Response.json({ error: "Please wait one minute before requesting another confirmation code." }, { status: 429 });

  const referenceNumber = createEmailReferenceNumber();
  try {
    const code = createMemberCardOtpCode();
    const protectedPdf = await createProtectedOtpPdf({ code, referenceNumber, expiresAt: new Date(Date.now() + MEMBER_CARD_OTP_LIFETIME_SECONDS * 1000), phonePassword: phone, purpose: "member-card" });
    const delivery = await sendPlatformEmail({
      to: user.email,
      recipientName: user.name || "Foundly member",
      subject: "Your password-protected member card confirmation PDF",
      referenceNumber,
      text: [
        "A request was made to email your Foundly member ID card.",
        `The one-time confirmation code is in the attached password-protected PDF. Open it using your registered 10-digit mobile number (${phonePasswordHint(phone)}). Do not include the country calling code, spaces, or symbols.`,
        "Enter the code in the open Foundly dashboard within five minutes. The code can be used once.",
        "If you did not request this email, ignore it and do not share the attachment or its code.",
      ].join("\n\n"),
      attachments: [{ filename: `Foundly-member-card-code-SR-${referenceNumber}.pdf`, content: protectedPdf, contentType: "application/pdf" }],
    });
    if (!delivery.sent) return Response.json({ error: delivery.reason || "The confirmation email could not be sent. Check your email delivery settings and try again." }, { status: 503 });

    // Start the five-minute code lifetime only after the mail provider accepts it.
    const challenge = createMemberCardOtp(user.id, code);
    lastOtpSentAt.set(user.id, Date.now());
    const secure = new URL(request.url).protocol === "https:";
    return Response.json({
      ok: true,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: MEMBER_CARD_OTP_LIFETIME_SECONDS,
      message: `A password-protected confirmation PDF was sent to your registered address. Open it with your 10-digit mobile number (${phonePasswordHint(phone)}). Check Spam or Promotions if you do not see it in your Inbox.`,
    }, {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": memberCardOtpCookie(challenge.token, secure),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The confirmation code could not be created.";
    return Response.json({ error: /OTP_PEPPER|AI_ENCRYPTION_KEY/.test(message) ? message : "The confirmation code could not be created. Try again." }, { status: 503 });
  }
}


