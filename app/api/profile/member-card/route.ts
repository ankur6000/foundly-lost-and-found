import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { createEmailReferenceNumber, sendPlatformEmail } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";
import { checkMemberCardOtp, clearMemberCardOtpCookie, memberCardOtpCookie, readMemberCardOtp, readMemberCardOtpCookie, updateMemberCardOtpAttempts } from "@/lib/member-card-otp";

export const runtime = "nodejs";

const Input = z.object({ pdfBase64: z.string().min(1).max(10_800_000), memberId: z.string().trim().min(8).max(48), otp: z.string().regex(/^\d{6}$/) });
const recentEmails = new Map<string, number>();

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user || user.role !== "USER" || user.accountStatus !== "ACTIVE") return Response.json({ error: "Sign in with an active member account to email your ID card." }, { status: 401 });
  if (!sameOrigin(request)) return Response.json({ error: "Member card requests must come from Foundly." }, { status: 403 });

  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "The member card could not be prepared. Download it again and retry." }, { status: 400 });
  const expectedMemberId = `FDY-${user.id.replace(/[^a-z0-9]/gi, "").toUpperCase()}`;
  if (parsed.data.memberId !== expectedMemberId) return Response.json({ error: "This member card does not belong to the signed-in account. Refresh your dashboard and try again." }, { status: 403 });

  const secureCookie = new URL(request.url).protocol === "https:";
  const challenge = readMemberCardOtp(readMemberCardOtpCookie(request));
  if (!challenge || challenge.userId !== user.id || challenge.expiresAt <= Date.now()) {
    return Response.json({ error: "Your confirmation code has expired. Request a new code and try again." }, { status: 410 });
  }
  if (challenge.attempts >= 5) {
    return Response.json({ error: "Too many incorrect codes. Request a new confirmation code." }, { status: 429, headers: { "Set-Cookie": clearMemberCardOtpCookie(secureCookie) } });
  }
  if (!checkMemberCardOtp(challenge, parsed.data.otp)) {
    return Response.json({ error: "That six-digit code is not correct. Check the email and try again." }, {
      status: 400,
      headers: { "Set-Cookie": memberCardOtpCookie(updateMemberCardOtpAttempts(challenge), secureCookie), "Cache-Control": "no-store" },
    });
  }

  const lastSentAt = recentEmails.get(user.id) ?? 0;
  if (Date.now() - lastSentAt < 60_000) return Response.json({ error: "Please wait one minute before sending another copy." }, { status: 429 });
  const bytes = Buffer.from(parsed.data.pdfBase64, "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024 || bytes.toString("ascii", 0, 5) !== "%PDF-") return Response.json({ error: "The member card PDF is invalid or exceeds 8 MB." }, { status: 413 });

  const referenceNumber = createEmailReferenceNumber();
  const delivery = await sendPlatformEmail({
    to: user.email,
    recipientName: user.name || "Foundly member",
    subject: "Your Foundly member ID card",
    referenceNumber,
    text: `Your Foundly member ID card is attached as a print-ready PDF. The QR code on the card contains your unique member ID only. Keep the card secure because it includes your registered contact details.`,
    attachments: [{ filename: `foundly-member-card-${expectedMemberId}.pdf`, content: bytes, contentType: "application/pdf" }],
  });
  // A failed SMTP attempt should not lock the member out of retrying the same
  // still-valid code. Start the resend window only after the provider accepts.
  if (delivery.sent) recentEmails.set(user.id, Date.now());

  await prisma.notification.create({
      data: {
        userId: user.id,
        channel: "EMAIL",
        status: delivery.sent ? "SENT" : delivery.configured ? "FAILED" : "QUEUED",
        destination: user.email,
        template: "MEMBER_ID_CARD",
        title: `Member ID card ${delivery.sent ? "emailed" : "email requested"} | SR ${delivery.referenceNumber || referenceNumber}`,
        message: `A member ID card email was ${delivery.sent ? "sent" : "requested"}. Service reference: SR ${delivery.referenceNumber || referenceNumber}${delivery.reason ? `\n\nDelivery detail: ${delivery.reason}` : ""}`,
        href: "/dashboard",
        sentAt: delivery.sent ? new Date() : null,
      },
    }).catch(() => undefined);

  return Response.json({ sent: delivery.sent, reason: delivery.reason, referenceNumber: delivery.referenceNumber || referenceNumber }, {
    status: delivery.sent ? 200 : 503,
    headers: {
      "Cache-Control": "no-store",
      ...(delivery.sent ? { "Set-Cookie": clearMemberCardOtpCookie(secureCookie) } : {}),
    },
  });
}


