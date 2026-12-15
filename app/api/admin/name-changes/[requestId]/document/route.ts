import { decryptPrivateText } from "@/lib/encryption";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: { params: Promise<{ requestId: string }> }) {
  const admin = await getAuthUser();
  if (!admin) return new Response("Unauthorized", { status: 401 });
  if (admin.role !== "ADMIN") return new Response("Forbidden", { status: 403 });
  const { requestId } = await context.params;
  const row = await prisma.nameChangeRequest.findUnique({ where: { id: requestId }, select: { documentEncrypted: true, documentMime: true } });
  if (!row) return new Response("Not found", { status: 404 });
  try {
    const file = Buffer.from(decryptPrivateText(row.documentEncrypted), "base64");
    return new Response(file, { headers: { "Content-Type": row.documentMime, "Cache-Control": "private, no-store", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response("Private document unavailable", { status: 503 }); }
}
