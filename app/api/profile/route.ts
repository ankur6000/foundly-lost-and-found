import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";

const ProfileSchema = z.object({
  phone: z.string().trim().max(30).nullable().optional(),
  addressLine1: z.string().trim().max(160).nullable().optional(),
  addressLine2: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  region: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(24).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

export async function PATCH(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = ProfileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the profile details and try again." }, { status: 400 });
  const body = parsed.data;
  if ((body.latitude === null) !== (body.longitude === null)) return Response.json({ error: "Location must include both coordinates." }, { status: 400 });
  try {
    const previous = await prisma.user.findUnique({ where: { id: user.id }, select: { phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true } });
    if (!previous) return Response.json({ error: "Profile not found." }, { status: 404 });
    const changedFields = Object.entries(body).filter(([key, value]) => {
      const nextValue = value === "" ? null : value;
      return !Object.is(previous[key as keyof typeof previous], nextValue);
    }).map(([key]) => key);
    const profile = await prisma.user.update({ where: { id: user.id }, data: Object.fromEntries(Object.entries(body).map(([key, value]) => [key, value === "" ? null : value])), select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true } });
    const email = changedFields.length
      ? await notifyUsers([user.id], { title: "Profile details updated", message: "Your profile has been updated. Review the fields listed in the service details below. If you did not make this change, secure your account and contact Foundly support.", fieldsUpdated: changedFields, href: "/dashboard#my-profile", template: "PROFILE_DETAILS_UPDATED" }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }))
      : { eligible: 0, sent: 0, queued: 0, failed: 0 };
    return Response.json({ profile, email });
  } catch { return Response.json({ error: "Profile changes could not be saved." }, { status: 503 }); }
}
