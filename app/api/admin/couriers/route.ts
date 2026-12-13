import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { emailCourierDispatch } from "@/lib/courier-email";
import { prisma } from "@/lib/prisma";

const CourierSchema = z.object({
  name: z.string().trim().min(2).max(100),
  company: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(6).max(30),
  addressLine1: z.string().trim().min(3).max(160),
  addressLine2: z.string().trim().max(160).optional().default(""),
  city: z.string().trim().min(2).max(100),
  region: z.string().trim().max(100).optional().default(""),
  postalCode: z.string().trim().max(24).optional().default(""),
  country: z.string().trim().min(2).max(100),
  routingRank: z.number().int().min(1).max(999).default(100),
  rating: z.number().min(1).max(5).default(5),
});

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const couriers = await prisma.courier.findMany({ orderBy: [{ routingRank: "asc" }, { rating: "desc" }], include: { _count: { select: { dispatches: true } } } });
  return Response.json({ couriers });
}

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = CourierSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check the courier details." }, { status: 400 });
  try {
    const courier = await prisma.courier.create({ data: {
      ...parsed.data,
      addressLine2: parsed.data.addressLine2 || null,
      region: parsed.data.region || null,
      postalCode: parsed.data.postalCode || null,
      isActive: true,
    } });
    const unassigned = await prisma.deliveryDispatch.findMany({ where: { mode: "COURIER", status: "QUEUED", courierId: null }, orderBy: { createdAt: "asc" }, take: 10, select: { id: true, trackingCode: true, courierCandidates: true, pickupAddressSnapshot: true, deliveryAddressSnapshot: true, claim: { select: { item: { select: { title: true } } } } } });
    for (const dispatch of unassigned) {
      const candidates = Array.isArray(dispatch.courierCandidates) ? dispatch.courierCandidates : [];
      const assigned = await prisma.deliveryDispatch.update({ where: { id: dispatch.id }, data: {
        courierId: courier.id,
        courierNameSnapshot: courier.name,
        courierCompanySnapshot: courier.company,
        courierEmailSnapshot: courier.email,
        courierPhoneSnapshot: courier.phone,
        courierAddressSnapshot: [courier.addressLine1, courier.addressLine2, courier.city, courier.region, courier.postalCode, courier.country].filter(Boolean).join(", "),
        courierCandidates: [...candidates, { id: courier.id, name: courier.name, company: courier.company, routingRank: courier.routingRank, rating: courier.rating }],
      } });
      const sent = await emailCourierDispatch({ email: courier.email, name: courier.name, company: courier.company, trackingCode: dispatch.trackingCode, pickupAddress: dispatch.pickupAddressSnapshot, deliveryAddress: dispatch.deliveryAddressSnapshot, itemTitle: dispatch.claim.item.title });
      await prisma.dispatchStatusEvent.create({ data: { dispatchId: assigned.id, status: "QUEUED", note: sent ? `Courier partner ${courier.company} was emailed. Awaiting carrier-confirmed AWB.` : "Courier partner email failed. Dispatch remains queued." } });
    }
    return Response.json({ courier }, { status: 201 });
  } catch {
    return Response.json({ error: "Courier could not be saved." }, { status: 503 });
  }
}
