import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { deviceName, recordSessionTelemetry } from "@/lib/session-metadata";

const COOKIE_NAME = "foundly_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const scrypt = promisify(scryptCallback);

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  role: "USER" | "ADMIN";
  accountStatus: "ACTIVE" | "HOLD" | "FROZEN" | "BLOCKED";
  sessionId: string;
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function derivePassword(password: string, salt: Buffer) {
  return scrypt(password, salt, 64) as Promise<Buffer>;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await derivePassword(password, salt);
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [algorithm, saltEncoded, hashEncoded] = stored.split("$");
  if (algorithm !== "scrypt" || !saltEncoded || !hashEncoded) return false;
  try {
    const expected = Buffer.from(hashEncoded, "base64url");
    const actual = await derivePassword(password, Buffer.from(saltEncoded, "base64url"));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export async function createSession(userId: string, request?: Request) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date(), lastActivityAt: new Date(), failedLoginCount: 0 } });
  const userAgent = request?.headers.get("user-agent")?.slice(0, 600) ?? null;
  const session = await prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt, userAgent, deviceLabel: userAgent ? deviceName(userAgent) : "Unknown device" } });
  if (request) await recordSessionTelemetry({ userId, sessionId: session.id, request }).catch(() => undefined);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const tokenHash = hashToken(token);
  let session;
  try {
    session = await prisma.session.findUnique({
      where: { tokenHash },
      select: {
        expiresAt: true,
        id: true,
        user: { select: { id: true, email: true, name: true, role: true, accountStatus: true } },
      },
    });
  } catch {
    // Atlas/network failures must not become a server-render exception. Keep
    // the cookie so a temporary outage does not sign the member out; return
    // unauthenticated until the database can validate this session again.
    return null;
  }
  if (!session || session.expiresAt <= new Date()) {
    if (session) await prisma.session.delete({ where: { tokenHash } }).catch(() => undefined);
    cookieStore.delete(COOKIE_NAME);
    return null;
  }
  return { ...session.user, sessionId: session.id };
}

export async function destroySession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } }).catch(() => undefined);
  cookieStore.delete(COOKIE_NAME);
}


