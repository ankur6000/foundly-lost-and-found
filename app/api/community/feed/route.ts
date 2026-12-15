import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const items = await prisma.item.findMany({
      where: { isPublic: true, status: { in: ["SEARCHING", "AI_MATCHED", "CLAIM_PENDING"] } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, type: true, status: true, title: true, category: true, locationLabel: true, createdAt: true, publicImageMime: true, claims: { where: { status: "APPROVED" }, select: { id: true }, take: 1 } },
    });
    return Response.json({ items: items.map(({ claims, ...item }) => ({ ...item, status: claims.length > 0 ? "CLAIMED" : item.status, hasApprovedClaim: claims.length > 0 })) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Community reports are unavailable. Check MongoDB connectivity." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
