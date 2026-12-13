import sharp from "sharp";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

export const runtime = "nodejs";

const ItemUpdateSchema = z.object({
  type: z.enum(["LOST", "FOUND"]).optional(), status: z.enum(["SEARCHING", "AI_MATCHED", "CLAIM_PENDING", "RETURNED", "CLOSED"]).optional(),
  title: z.string().trim().min(2).max(120).optional(), description: z.string().trim().min(8).max(1200).optional(), category: z.string().trim().min(2).max(80).optional(),
  brand: z.string().trim().max(80).nullable().optional(), color: z.string().trim().max(80).nullable().optional(), condition: z.string().trim().max(120).nullable().optional(),
  locationLabel: z.string().trim().max(200).nullable().optional(), latitude: z.number().min(-90).max(90).nullable().optional(), longitude: z.number().min(-180).max(180).nullable().optional(),
  locationSource: z.enum(["DEVICE", "MANUAL"]).nullable().optional(), isPublic: z.boolean().optional(), eventDate: z.string().datetime().nullable().optional(),
  publicImageDataUrl: z.string().max(8_000_000).nullable().optional(),
});

async function getAdmin() {
  const admin = await getAuthUser();
  if (!admin) return { error: Response.json({ error: "Sign in required." }, { status: 401 }) };
  if (admin.role !== "ADMIN") return { error: Response.json({ error: "Admin access required." }, { status: 403 }) };
  return { admin };
}

export async function PATCH(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const access = await getAdmin();
  if (access.error) return access.error;
  const { itemId } = await context.params;
  const parsed = ItemUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the item fields and try again." }, { status: 400 });
  const { publicImageDataUrl, eventDate, ...fields } = parsed.data;
  if ((fields.latitude === null) !== (fields.longitude === null)) return Response.json({ error: "Coordinates must be submitted as a pair." }, { status: 400 });
  try {
    const previous = await prisma.item.findUnique({ where: { id: itemId }, select: { id: true, reporterId: true, type: true, status: true, title: true, description: true, category: true, brand: true, color: true, condition: true, locationLabel: true, latitude: true, longitude: true, locationSource: true, isPublic: true, eventDate: true, publicImageData: true } });
    if (!previous) return Response.json({ error: "Item report not found." }, { status: 404 });
    if (previous.status === "RETURNED") return Response.json({ error: "This item has been delivered and returned to its owner. No further administrator action is allowed." }, { status: 409 });
    const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Record<string, unknown>;
    if (eventDate !== undefined) data.eventDate = eventDate ? new Date(eventDate) : null;
    if (publicImageDataUrl !== undefined) {
      if (publicImageDataUrl === null) { data.publicImageData = null; data.publicImageMime = null; }
      else {
        const match = publicImageDataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) return Response.json({ error: "Use a valid JPG, PNG, or WebP image." }, { status: 415 });
        const input = Buffer.from(match[2], "base64");
        const meta = await sharp(input).metadata();
        if (!meta.width || !meta.height || meta.width * meta.height > 30_000_000) return Response.json({ error: "Image dimensions are too large." }, { status: 413 });
        data.publicImageData = await sharp(input).rotate().resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
        data.publicImageMime = "image/jpeg";
      }
    }
    const changedKeys = Object.keys(parsed.data).filter((key) => {
      if (key === "publicImageDataUrl") return publicImageDataUrl === null ? Boolean(previous.publicImageData) : publicImageDataUrl !== undefined;
      if (key === "eventDate") return (eventDate ? new Date(eventDate).getTime() : null) !== (previous.eventDate?.getTime() ?? null);
      return !Object.is(previous[key as keyof typeof previous], fields[key as keyof typeof fields]);
    });
    const fieldLabels: Record<string, string> = { publicImageDataUrl: "Item photo", locationLabel: "Reported location" };
    const changedFields = changedKeys.map((key) => fieldLabels[key] || key);
    const item = await prisma.item.update({ where: { id: itemId }, data });
    await prisma.adminAuditLog.create({ data: { actorId: access.admin.id, action: "ITEM_RECORD_UPDATED", targetType: "ITEM", targetId: itemId, details: { fields: changedFields } } });
    if (item.reporterId && changedFields.length) await notifyUsers([item.reporterId], { title: "Your item report was updated", message: `An administrator updated the report “${item.title}”. Review the fields listed in the service details below.`, fieldsUpdated: changedFields, href: "/dashboard#my-reports", template: "ADMIN_UPDATED_ITEM_REPORT" }).catch(() => undefined);
    return Response.json({ item: { id: item.id, title: item.title, status: item.status } });
  } catch { return Response.json({ error: "Item record could not be updated." }, { status: 503 }); }
}

export async function DELETE(_request: Request, context: { params: Promise<{ itemId: string }> }) {
  const access = await getAdmin();
  if (access.error) return access.error;
  const { itemId } = await context.params;
  try {
    const target = await prisma.item.findUnique({ where: { id: itemId }, select: { reporterId: true, title: true, status: true } });
    if (!target) return Response.json({ error: "Item report not found." }, { status: 404 });
    if (target.status === "RETURNED") return Response.json({ error: "This item has been delivered and cannot be deleted or changed by an administrator." }, { status: 409 });
    await prisma.$transaction(async (tx) => {
      await tx.handoffAgreement.deleteMany({ where: { OR: [{ lostItemId: itemId }, { foundItemId: itemId }] } });
      await tx.item.delete({ where: { id: itemId } });
      await tx.adminAuditLog.create({ data: { actorId: access.admin.id, action: "ITEM_RECORD_DELETED", targetType: "ITEM", targetId: itemId, details: {} } });
    });
    if (target.reporterId) await notifyUsers([target.reporterId], { title: "Your item report was deleted", message: `An administrator removed your report “${target.title}”. If you believe this was an error, contact Foundly support.`, fieldsUpdated: ["Item report"], href: "/dashboard#my-reports", template: "ADMIN_DELETED_ITEM_REPORT" }).catch(() => undefined);
    return Response.json({ ok: true });
  } catch { return Response.json({ error: "Item could not be deleted. Review linked claims and agreements first." }, { status: 409 }); }
}
