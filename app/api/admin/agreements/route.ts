import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

const CreateSchema = z.object({
  lostItemId: z.string().min(1),
  foundItemId: z.string().min(1),
  handoffLocationLabel: z.string().trim().max(200).optional().default(""),
  handoffLatitude: z.number().min(-90).max(90).nullable(),
  handoffLongitude: z.number().min(-180).max(180).nullable(),
  handoffLocationSource: z.enum(["DEVICE", "MANUAL"]).nullable(),
});

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose one lost report and one found report." }, { status: 400 });
  if (parsed.data.lostItemId === parsed.data.foundItemId) return Response.json({ error: "The lost and found reports must be different." }, { status: 400 });
  if ((parsed.data.handoffLatitude === null) !== (parsed.data.handoffLongitude === null)) return Response.json({ error: "Handoff location needs both coordinates." }, { status: 400 });
  try {
    const [lost, found] = await Promise.all([
      prisma.item.findUnique({ where: { id: parsed.data.lostItemId } }),
      prisma.item.findUnique({ where: { id: parsed.data.foundItemId } }),
    ]);
    if (!lost || !found || lost.type !== "LOST" || found.type !== "FOUND") return Response.json({ error: "Select a valid lost report and a valid found report." }, { status: 400 });
    if (!lost.reporterId || !found.reporterId || lost.reporterId === found.reporterId) return Response.json({ error: "Both reports must belong to different signed-in members." }, { status: 400 });
    const [giver, receiver] = await Promise.all([
      prisma.user.findUnique({ where: { id: found.reporterId }, select: { name: true, email: true } }),
      prisma.user.findUnique({ where: { id: lost.reporterId }, select: { name: true, email: true } }),
    ]);
    if (!giver || !receiver) return Response.json({ error: "The report owners could not be found." }, { status: 400 });
    const agreement = await prisma.handoffAgreement.create({
      data: {
        lostItemId: lost.id, foundItemId: found.id, createdByUserId: admin.id,
        giverUserId: found.reporterId, receiverUserId: lost.reporterId,
        giverNameSnapshot: giver.name || giver.email, giverEmailSnapshot: giver.email,
        receiverNameSnapshot: receiver.name || receiver.email,
        receiverEmailSnapshot: receiver.email,
        lostItemTitleSnapshot: lost.title, foundItemTitleSnapshot: found.title,
        lostPhotoSnapshot: lost.publicImageData ? Uint8Array.from(lost.publicImageData) : null,
        lostPhotoSnapshotMime: lost.publicImageMime,
        foundPhotoSnapshot: found.publicImageData ? Uint8Array.from(found.publicImageData) : null,
        foundPhotoSnapshotMime: found.publicImageMime,
        handoffLocationLabel: parsed.data.handoffLocationLabel || null,
        handoffLatitude: parsed.data.handoffLatitude, handoffLongitude: parsed.data.handoffLongitude,
        handoffLocationSource: parsed.data.handoffLocationSource,
      },
      select: { id: true, status: true },
    });
    await Promise.allSettled([notifyUsers([found.reporterId, lost.reporterId], { title: "A handoff agreement is ready", message: `An administrator connected “${lost.title}” and “${found.title}”. Review the details and sign from your dashboard.`, href: "/dashboard#my-handoffs", template: "HANDOFF_READY_FOR_SIGNATURE", createdById: admin.id })]);
    return Response.json({ agreement }, { status: 201 });
  } catch {
    return Response.json({ error: "Agreement could not be created. Check the MongoDB connection." }, { status: 503 });
  }
}
