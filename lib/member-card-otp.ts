import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

const LIFETIME_MS = 5 * 60 * 1000;
export const MEMBER_CARD_OTP_COOKIE = "foundly_member_card_otp";

type MemberCardChallenge = {
  userId: string;
  codeHash: string;
  issuedAt: number;
  expiresAt: number;
  attempts: number;
};

function secret() {
  const configured = process.env.OTP_PEPPER || process.env.AI_ENCRYPTION_KEY || process.env.LOCAL_DEMO_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "foundly-local-member-card-otp-secret";
  throw new Error("Configure OTP_PEPPER or AI_ENCRYPTION_KEY before sending verification codes.");
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function hashCode(userId: string, issuedAt: number, code: string) {
  return createHmac("sha256", secret()).update(`${userId}:${issuedAt}:${code}`).digest("hex");
}

export function createMemberCardOtpCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function createMemberCardOtp(userId: string, code: string, now = Date.now()) {
  const payload: MemberCardChallenge = {
    userId,
    codeHash: hashCode(userId, now, code),
    issuedAt: now,
    expiresAt: now + LIFETIME_MS,
    attempts: 0,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { code, expiresAt: payload.expiresAt, token: `${encoded}.${sign(encoded)}` };
}

export function readMemberCardOtp(token: string | null | undefined): MemberCardChallenge | null {
  if (!token) return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  const actual = Buffer.from(signature, "base64url");
  const expected = Buffer.from(sign(encoded), "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<MemberCardChallenge>;
    if (typeof parsed.userId !== "string" || typeof parsed.codeHash !== "string" || !Number.isFinite(parsed.issuedAt) || !Number.isFinite(parsed.expiresAt) || !Number.isInteger(parsed.attempts)) return null;
    return parsed as MemberCardChallenge;
  } catch { return null; }
}

export function checkMemberCardOtp(challenge: MemberCardChallenge, code: string) {
  const actual = Buffer.from(hashCode(challenge.userId, challenge.issuedAt, code), "hex");
  const expected = Buffer.from(challenge.codeHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function updateMemberCardOtpAttempts(challenge: MemberCardChallenge) {
  const encoded = Buffer.from(JSON.stringify({ ...challenge, attempts: challenge.attempts + 1 })).toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

export function memberCardOtpCookie(token: string, secure: boolean) {
  return `${MEMBER_CARD_OTP_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/api/profile/member-card; Max-Age=300${secure ? "; Secure" : ""}`;
}

export function clearMemberCardOtpCookie(secure: boolean) {
  return `${MEMBER_CARD_OTP_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/profile/member-card; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function readMemberCardOtpCookie(request: Request) {
  const encoded = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${MEMBER_CARD_OTP_COOKIE}=`))?.slice(MEMBER_CARD_OTP_COOKIE.length + 1);
  if (!encoded) return null;
  try { return decodeURIComponent(encoded); } catch { return null; }
}

export const MEMBER_CARD_OTP_LIFETIME_SECONDS = LIFETIME_MS / 1000;
