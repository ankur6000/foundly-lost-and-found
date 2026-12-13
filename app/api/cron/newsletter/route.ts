import { timingSafeEqual } from "node:crypto";
import { runDueCommunityNewsletter } from "@/lib/newsletter-scheduler";

export const runtime = "nodejs";
export const maxDuration = 60;

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !provided) return false;
  const expectedBytes = Buffer.from(secret);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return Response.json({ error: "Unauthorized newsletter scheduler request." }, { status: 401 });
  try {
    return Response.json(await runDueCommunityNewsletter(new Date()));
  } catch {
    return Response.json({ error: "Newsletter scheduler could not read or update its schedule." }, { status: 503 });
  }
}
