import { encryptPrivateText } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";

function requestIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const raw = forwarded || request.headers.get("x-real-ip") || request.headers.get("cf-connecting-ip") || "";
  return raw.length <= 64 ? raw : raw.slice(0, 64);
}

export function deviceName(userAgent: string) {
  const os = /Android/i.test(userAgent) ? "Android" : /iPhone|iPad|iPod/i.test(userAgent) ? "iOS" : /Windows/i.test(userAgent) ? "Windows" : /Mac OS|Macintosh/i.test(userAgent) ? "macOS" : /Linux/i.test(userAgent) ? "Linux" : "Unknown device";
  const browser = /Edg\//i.test(userAgent) ? "Edge" : /Firefox\//i.test(userAgent) ? "Firefox" : /Chrome\//i.test(userAgent) ? "Chrome" : /Safari\//i.test(userAgent) ? "Safari" : "Browser";
  return `${os} · ${browser}`;
}

export async function recordSessionTelemetry(input: { userId: string; sessionId: string; request: Request; latitude?: number | null; longitude?: number | null }) {
  const userAgent = (input.request.headers.get("user-agent") || "Unknown browser").slice(0, 600);
  const ip = requestIp(input.request);
  let ipEncrypted: Uint8Array | null = null;
  if (ip) { try { ipEncrypted = Uint8Array.from(encryptPrivateText(ip)); } catch { /* Login still works; IP capture awaits key configuration. */ } }
  return prisma.sessionTelemetry.create({ data: { userId: input.userId, sessionId: input.sessionId, deviceLabel: deviceName(userAgent), userAgent, ipEncrypted: ipEncrypted ? Uint8Array.from(ipEncrypted) : null, latitude: input.latitude ?? null, longitude: input.longitude ?? null } });
}
