import { z } from "zod";
import { matchesEmailOtp, normalizePhonePassword } from "@/lib/face-verification-otp";
import { prisma } from "@/lib/prisma";
import { incrementSignupEmailVerificationAttempts, markSignupEmailVerificationComplete, readSignupEmailVerification } from "@/lib/signup-email-verification";

export const runtime = "nodejs";

const Input = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(24),
  attemptId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/),
});

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Verification requests must come from Foundly." }, { status: 403 });
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the six-digit code from the protected PDF." }, { status: 400 });

  const { email, phone, attemptId, code } = parsed.data;
  const phoneDigits = normalizePhonePassword(phone);
  const now = Date.now();
  try {
    const challenge = await readSignupEmailVerification(email);
    if (!challenge || challenge.attemptId !== attemptId || challenge.phoneDigits !== phoneDigits) {
      return Response.json({ error: "This verification request is no longer active. Request a new PDF." }, { status: 410 });
    }
    if (challenge.verifiedAtMs && challenge.expiresAtMs > now) {
      return Response.json({ ok: true, alreadyVerified: true, referenceNumber: challenge.referenceNumber }, { headers: { "Cache-Control": "no-store" } });
    }
    if (challenge.expiresAtMs <= now) return Response.json({ error: "The code expired. Request a new verification PDF." }, { status: 410 });
    if (challenge.attempts >= 5) return Response.json({ error: "Too many incorrect attempts. Request a new verification PDF." }, { status: 429 });

    const counted = await incrementSignupEmailVerificationAttempts(email, attemptId, now);
    if (!counted) return Response.json({ error: "This code expired or reached its attempt limit. Request a new verification PDF." }, { status: 429 });
    if (!matchesEmailOtp(email, attemptId, code, challenge.codeHash)) {
      return Response.json({ error: "That code does not match. Check the protected PDF and try again." }, { status: 400 });
    }
    const verifiedAtMs = Date.now();
    const marked = await markSignupEmailVerificationComplete(email, attemptId, verifiedAtMs);
    if (!marked) return Response.json({ error: "This code expired or was already used. Request a new verification PDF." }, { status: 409 });
    return Response.json({ ok: true, referenceNumber: challenge.referenceNumber }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Email verification is unavailable. Confirm the MongoDB connection and try again." }, { status: 503 });
  }
}
