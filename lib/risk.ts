import { prisma } from "@/lib/prisma";

const DAY = 86_400_000;

export function riskScoreFor(input: { passwordChangedAt: Date; failedLoginCount: number; riskDeduction: number; overdueReplies: number }) {
  const passwordAgeDays = Math.max(0, Math.floor((Date.now() - input.passwordChangedAt.getTime()) / DAY));
  const passwordExpired = passwordAgeDays >= 90;
  const passwordPenalty = passwordExpired ? Math.min(35, 15 + Math.floor((passwordAgeDays - 90) / 7)) : 0;
  // Failed sign-ins create a durable risk event, so don't deduct the same signal twice.
  // Reply deadlines are scored from their thread count until the maintenance job records the event.
  const riskScore = Math.max(0, 100 - input.riskDeduction - input.overdueReplies * 25 - passwordPenalty);
  return { score: riskScore, passwordAgeDays, passwordExpired };
}

export async function evaluateRisk(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, accountStatus: true, passwordChangedAt: true, failedLoginCount: true },
  });
  if (!user) return null;

  const [openRisk, overdueReplies] = await Promise.all([
    prisma.riskEvent.aggregate({ where: { userId, resolvedAt: null, category: { not: "ADMIN_REPLY_OVERDUE" } }, _sum: { deduction: true }, _count: { _all: true } }),
    prisma.supportThread.count({ where: { userId, requireReply: true, status: "WAITING_USER", replyDueAt: { lt: new Date() } } }),
  ]);
  const { score: riskScore, passwordAgeDays, passwordExpired } = riskScoreFor({ passwordChangedAt: user.passwordChangedAt, failedLoginCount: user.failedLoginCount, riskDeduction: openRisk._sum.deduction ?? 0, overdueReplies });

  let accountStatus = user.accountStatus;
  if (user.role !== "ADMIN") {
    if (riskScore < 5 && accountStatus !== "BLOCKED") accountStatus = "BLOCKED";
    else if (overdueReplies > 0 && accountStatus === "ACTIVE") accountStatus = "FROZEN";
    if (accountStatus !== user.accountStatus) await prisma.user.update({ where: { id: userId }, data: { accountStatus } });
  }

  const events = await prisma.riskEvent.findMany({ where: { userId, resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, category: true, title: true, details: true, deduction: true, createdAt: true } });
  return {
    score: riskScore,
    band: riskScore < 25 ? "red" as const : riskScore <= 45 ? "yellow" as const : "green" as const,
    passwordAgeDays,
    passwordExpired,
    overdueReplies,
    accountStatus,
    activeEventCount: openRisk._count._all,
    events,
  };
}
