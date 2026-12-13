import { getAuthUser } from "@/lib/auth";
import { ComplaintInput, fileComplaint } from "@/lib/complaints";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const complaints = await prisma.complaint.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, subject: true, category: true, description: true, status: true, priority: true, adminNote: true, createdAt: true, updatedAt: true, resolvedAt: true } });
  return Response.json({ complaints });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const parsed = ComplaintInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a subject and at least 20 characters describing the complaint." }, { status: 400 });
  try {
    const result = await fileComplaint(user, parsed.data);
    return Response.json(result, { status: 201 });
  } catch { return Response.json({ error: "Complaint could not be saved. Check the MongoDB connection." }, { status: 503 }); }
}
