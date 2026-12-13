import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { formatISTDate, getISTMonthKey, getISTMonthStart } from "@/lib/time-format";

export type NewsletterAudience = "ALL" | "USERS" | "ADMINS" | "INDIVIDUAL";

/** Build the personalized 24-page community report and email it to the selected registered accounts. */
export async function sendCommunityNewsletter(options: { audience?: NewsletterAudience; userId?: string; createdById?: string | null; now?: Date } = {}) {
  const audience = options.audience ?? "USERS";
  const now = options.now ?? new Date();
  const where = audience === "INDIVIDUAL"
    ? { id: options.userId ?? "", role: "USER" as const }
    : audience === "USERS" ? { role: "USER" as const }
      : audience === "ADMINS" ? { role: "ADMIN" as const } : {};
  const users = await prisma.user.findMany({ where, select: { id: true } });
  if (audience === "INDIVIDUAL" && !users.length) throw new Error("That registered member could not be found.");

  const trendStart = getISTMonthStart(now, -5);
  const [members, reports, returned, resolvedComplaints, openComplaints, highPriorityComplaints, matches, newMemberRows] = await Promise.all([
    prisma.user.count({ where: { role: "USER" } }),
    prisma.item.count(),
    prisma.item.count({ where: { status: "RETURNED" } }),
    prisma.complaint.count({ where: { status: "RESOLVED" } }),
    prisma.complaint.count({ where: { status: { notIn: ["RESOLVED", "REJECTED"] } } }),
    prisma.complaint.count({ where: { status: { notIn: ["RESOLVED", "REJECTED"] }, priority: { not: "NORMAL" } } }),
    prisma.match.count({ where: { status: { in: ["NOTIFIED", "CLAIMED", "CONFIRMED"] } } }),
    prisma.user.findMany({ where: { role: "USER", createdAt: { gte: trendStart } }, select: { createdAt: true } }),
  ]);
  const registrationTrend = Array.from({ length: 6 }, (_, index) => {
    const month = getISTMonthStart(now, index - 5);
    return {
      label: formatISTDate(month, { month: "short", year: "numeric" }),
      value: newMemberRows.filter((user) => getISTMonthKey(user.createdAt) === getISTMonthKey(month)).length,
    };
  });
  const newsletter = {
    generatedAt: now.toISOString(),
    intro: "Here is the latest progress from the Foundly community. Thank you for helping reunite people with the belongings they value.",
    stats: [
      { label: "Registered members", value: members },
      { label: "Lost and found reports", value: reports },
      { label: "Items returned", value: returned },
      { label: "Complaints resolved", value: resolvedComplaints },
      { label: "Open complaints", value: openComplaints },
      { label: "High priority complaints", value: highPriorityComplaints },
      { label: "Active item matches", value: matches },
    ],
    registrationTrend,
  };
  const delivery = await notifyUsers(users.map((user) => user.id), {
    title: "Foundly Community Newsletter",
    message: "This official Foundly newsletter shares current community milestones, member growth, successful returns, and service progress.",
    href: "/dashboard",
    template: "ADMIN_NEWSLETTER",
    createdById: options.createdById ?? null,
    newsletter,
    attachmentsRequired: true,
  });
  return { ...delivery, audience, registrationTrend };
}
