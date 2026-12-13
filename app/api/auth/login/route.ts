import { z } from "zod";
import { createSession, verifyPassword } from "@/lib/auth";
import { evaluateRisk } from "@/lib/risk";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/notifications";
import { classifyDatabaseIssue, databaseIssueMessage } from "@/lib/database-status";

const LoginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
  portal: z.enum(["member", "admin"]).optional().default("member"),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Enter your sign-in ID and password." }, { status: 400 });
  if (parsed.data.portal === "member" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.data.email)) {
    return Response.json({ error: "Enter a valid email address and password." }, { status: 400 });
  }
  try {
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() }, select: { id: true, passwordHash: true, accountStatus: true, failedLoginCount: true, role: true } });
    if (!user?.passwordHash || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      if (user) {
        const failureCount = user.failedLoginCount + 1;
        await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: { increment: 1 } } });
        if (failureCount === 3) {
          await prisma.riskEvent.create({ data: { userId: user.id, category: "SIGN_IN", title: "Repeated unsuccessful sign-ins", details: "Three consecutive sign-in attempts failed. Confirm your password and secure your account if this was not you.", deduction: 20 } });
          await notifyUsers([user.id], { title: "Sign-in attempts need your attention", message: "We noticed three unsuccessful attempts to access your Foundly account. If this was not you, reset your password and contact support.", href: "/forgot-password", template: "REPEATED_FAILED_SIGN_INS" }).catch(() => undefined);
        }
      }
      return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
    }
    if (parsed.data.portal === "admin" && user.role !== "ADMIN") {
      return Response.json({ error: "This account does not have administrator access." }, { status: 403 });
    }
    const risk = await evaluateRisk(user.id);
    if ((risk?.accountStatus ?? user.accountStatus) === "BLOCKED") return Response.json({ error: "This account is blocked. Contact Foundly support to request an administrator review." }, { status: 403 });
    await prisma.assistantConversation.deleteMany({ where: { userId: user.id } });
    await createSession(user.id, request);
    return Response.json({ ok: true, redirect: user.role === "ADMIN" ? "/admin" : "/dashboard" });
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "unknown";
    console.error("Foundly sign-in could not access its database", { errorCode });
    return Response.json({
      error: databaseIssueMessage(classifyDatabaseIssue(error)),
    }, { status: 503 });
  }
}
