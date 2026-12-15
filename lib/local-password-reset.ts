import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const LOCAL_RESET_TTL_MS = 60 * 60 * 1000;
const consumedNonces = new Set<string>();

function secret() {
  if (process.env.LOCAL_DEMO_SECRET) return process.env.LOCAL_DEMO_SECRET;
  if (process.env.NODE_ENV === "production") throw new Error("Local password reset is disabled in production.");
  return "foundly-local-demo-cookie-secret";
}

export function createLocalPasswordResetToken(identity: { email: string; name: string }) {
  const payload = Buffer.from(JSON.stringify({
    email: identity.email.trim().toLowerCase(),
    name: identity.name.trim().slice(0, 100),
    expiresAt: Date.now() + LOCAL_RESET_TTL_MS,
    nonce: randomUUID(),
  })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function consumeLocalPasswordResetToken(token: string) {
  const [payload, encodedSignature, ...extra] = token.split(".");
  if (!payload || !encodedSignature || extra.length) return null;
  const actual = Buffer.from(encodedSignature, "base64url");
  const expected = createHmac("sha256", secret()).update(payload).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown; name?: unknown; expiresAt?: unknown; nonce?: unknown };
    if (typeof value.email !== "string" || typeof value.name !== "string" || typeof value.expiresAt !== "number" || typeof value.nonce !== "string") return null;
    if (value.expiresAt <= Date.now() || consumedNonces.has(value.nonce)) return null;
    consumedNonces.add(value.nonce);
    if (consumedNonces.size > 5000) consumedNonces.clear();
    return { email: value.email, name: value.name };
  } catch { return null; }
}
