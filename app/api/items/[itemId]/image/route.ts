import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await context.params;
  try {
    const item = await prisma.item.findUnique({ where: { id: itemId }, select: { publicImageData: true, publicImageMime: true, isPublic: true, reporterId: true } });
    if (!item?.publicImageData || !item.publicImageMime) return new Response("Not found", { status: 404 });
    if (!item.isPublic) {
      const viewer = await getAuthUser();
      if (!viewer || (viewer.role !== "ADMIN" && viewer.id !== item.reporterId)) return new Response("Forbidden", { status: 403 });
    }
    return new Response(item.publicImageData, { headers: { "Content-Type": item.publicImageMime, "Cache-Control": item.isPublic ? "public, max-age=300" : "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Image unavailable", { status: 503 });
  }
}
