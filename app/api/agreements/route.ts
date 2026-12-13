import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  try {
    const agreements = await prisma.handoffAgreement.findMany({
      where: { OR: [{ giverUserId: user.id }, { receiverUserId: user.id }] },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, status: true, createdAt: true, completedAt: true,
        handoffLocationLabel: true, handoffLatitude: true, handoffLongitude: true,
        giverUserId: true, receiverUserId: true, giverNameSnapshot: true, receiverNameSnapshot: true,
        giverSignedAt: true, receiverSignedAt: true,
        lostItemTitleSnapshot: true, foundItemTitleSnapshot: true,
      },
    });
    return Response.json({ agreements });
  } catch {
    return Response.json({ error: "Handoff records are unavailable. Check the MongoDB connection." }, { status: 503 });
  }
}
