import { createHmac, timingSafeEqual } from "node:crypto";

export const GOOGLE_SIGNUP_COOKIE = "foundly_google_signup";
export type GoogleSignupIdentity = { email: string; name: string; expiresAt: number };

export function issueGoogleSignupToken(identity: { email: string; name: string | null }) {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!secret) throw new Error("Google OAuth is not configured.");
  const payload: GoogleSignupIdentity = { email: identity.email.toLowerCase(), name: identity.name?.trim().slice(0, 100) || "", expiresAt: Date.now() + 10 * 60_000 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyGoogleSignupToken(token: string | undefined): GoogleSignupIdentity | null {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!secret || !token) return null;
  const [encoded, suppliedSignature] = token.split(".");
  if (!encoded || !suppliedSignature) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(suppliedSignature, "base64url"); } catch { return null; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const identity = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as GoogleSignupIdentity;
    if (!identity.email || !identity.name || identity.expiresAt <= Date.now()) return null;
    return identity;
  } catch { return null; }
}
