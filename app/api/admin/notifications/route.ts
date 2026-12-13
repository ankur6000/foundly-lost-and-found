import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { sendCommunityNewsletter } from "@/lib/community-newsletter";
import { prisma } from "@/lib/prisma";

const CreateSchema = z.object({
  audience: z.enum(["ALL", "USERS", "ADMINS", "INDIVIDUAL"]).default("USERS"),
  userId: z.string().trim().min(1).max(120).optional(),
}).superRefine((value, context) => {
  if (value.audience === "INDIVIDUAL" && !value.userId) context.addIssue({ code: "custom", path: ["userId"], message: "Choose the member who should receive this message." });
});

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a valid newsletter audience and member." }, { status: 400 });
  try {
    const now = new Date();
    const result = await sendCommunityNewsletter({ ...parsed.data, createdById: admin.id, now });
    await prisma.systemSetting.upsert({
      where: { id: "global" },
      create: { id: "global", lastNewsletterRunAt: now, updatedAt: now },
      update: { lastNewsletterRunAt: now },
    });
    return Response.json({ created: result.eligible, sent: result.sent, queued: result.queued, failed: result.failed }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error && error.message.includes("registered member") ? error.message : "Notification could not be sent.";
    return Response.json({ error: message }, { status: message === "Notification could not be sent." ? 503 : 404 });
  }
}
