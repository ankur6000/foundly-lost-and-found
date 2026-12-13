import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatISTDateTime } from "@/lib/time-format";
import { auditPdfResponse, compileLatexAuditPdf, type AuditLedger, type AuditMetric, type AuditInsightPage } from "@/lib/audit-latex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const tones: Record<string, AuditLedger["tone"]> = {
  ACTIVE: "green", RETURNED: "green", RESOLVED: "green", SENT: "green", DELIVERED: "green",
  HIGH: "red", URGENT: "red", FAILED: "red", BLOCKED: "red", FROZEN: "red",
  PENDING: "amber", REVIEW: "amber", OPEN: "amber", HOLD: "amber",
  CLOSED: "gray", EXPIRED: "gray",
};

function tally<T extends string>(values: T[]) {
  const counts = new Map<T, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  return [...counts].map(([label, value]) => ({ label: label.replaceAll("_", " "), value, tone: tones[label] ?? "purple" as const }));
}
function dateCell(value: Date | null | undefined) {
  return value ? `${formatISTDateTime(value, { dateStyle: "medium", timeStyle: "short" })} IST` : "—";
}

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return new Response("Sign in required.", { status: 401 });
  if (admin.role !== "ADMIN") return new Response("Administrator access required.", { status: 403 });

  try {
    const [
      users, items, matches, claims, complaints, threads, notifications, dispatches, risks, telemetry, heartbeats, auditLogs,
      userCount, itemCount, matchCount, claimCount, complaintCount, threadCount, notificationCount, dispatchCount, riskCount,
      telemetryCount, heartbeatCount, auditCount, itemStatusGroups, complaintStatusGroups, complaintPriorityGroups,
      notificationStatusGroups, settings,
    ] = await Promise.all([
      prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 3000, select: { id: true, name: true, email: true, role: true, accountStatus: true, createdAt: true, lastLoginAt: true } }),
      prisma.item.findMany({ orderBy: { createdAt: "desc" }, take: 3000, select: { id: true, type: true, status: true, title: true, category: true, createdAt: true, reporter: { select: { name: true, email: true } } } }),
      prisma.match.findMany({ orderBy: { createdAt: "desc" }, take: 2000, select: { id: true, status: true, confidence: true, createdAt: true, lostItem: { select: { title: true } }, foundItem: { select: { title: true } } } }),
      prisma.claim.findMany({ orderBy: { createdAt: "desc" }, take: 2000, select: { id: true, status: true, attempts: true, createdAt: true, verifiedAt: true, item: { select: { title: true } }, claimant: { select: { name: true, email: true } } } }),
      prisma.complaint.findMany({ orderBy: { createdAt: "desc" }, take: 2000, select: { id: true, subject: true, category: true, status: true, priority: true, createdAt: true, resolvedAt: true, user: { select: { name: true, email: true } } } }),
      prisma.supportThread.findMany({ orderBy: { createdAt: "desc" }, take: 2000, select: { id: true, subject: true, status: true, requireReply: true, replyDueAt: true, adminReplyOverdueAt: true, createdAt: true, user: { select: { name: true, email: true } } } }),
      prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 2000, select: { id: true, channel: true, status: true, template: true, title: true, createdAt: true, sentAt: true, user: { select: { name: true, email: true } } } }),
      prisma.deliveryDispatch.findMany({ orderBy: { createdAt: "desc" }, take: 1000, select: { id: true, trackingCode: true, mode: true, status: true, courierCompanySnapshot: true, createdAt: true, dispatchedAt: true, deliveredAt: true, claim: { select: { item: { select: { title: true } } } } } }),
      prisma.riskEvent.findMany({ orderBy: { createdAt: "desc" }, take: 1000, select: { id: true, title: true, category: true, deduction: true, resolvedAt: true, createdAt: true, user: { select: { name: true, email: true, accountStatus: true } } } }),
      prisma.sessionTelemetry.findMany({ orderBy: { recordedAt: "desc" }, take: 1000, select: { id: true, deviceLabel: true, recordedAt: true, user: { select: { name: true, email: true } } } }),
      prisma.systemHeartbeat.findMany({ orderBy: { recordedAt: "desc" }, take: 1000, select: { id: true, status: true, uptimeSeconds: true, downtimeSeconds: true, recordedAt: true } }),
      prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 3000, select: { id: true, action: true, targetType: true, targetId: true, createdAt: true, actor: { select: { name: true, email: true } } } }),
      prisma.user.count(), prisma.item.count(), prisma.match.count(), prisma.claim.count(), prisma.complaint.count(), prisma.supportThread.count(),
      prisma.notification.count(), prisma.deliveryDispatch.count(), prisma.riskEvent.count(), prisma.sessionTelemetry.count(),
      prisma.systemHeartbeat.count(), prisma.adminAuditLog.count(),
      prisma.item.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.complaint.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.complaint.groupBy({ by: ["priority"], _count: { _all: true } }),
      prisma.notification.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.systemSetting.findUnique({ where: { id: "global" }, select: { unclaimedReminderEnabled: true, unclaimedReminderDays: true, newsletterEnabled: true, newsletterInterval: true, newsletterUnit: true, newsletterNextRunAt: true, lastMaintenanceRunAt: true } }),
    ]);

    const generatedAt = new Date();
    const activeUsers = users.filter((user) => user.accountStatus === "ACTIVE").length;
    const pendingItems = items.filter((item) => !["RETURNED", "CLOSED"].includes(item.status)).length;
    const resolvedComplaints = complaints.filter((complaint) => complaint.status === "RESOLVED").length;
    const sentNotifications = notifications.filter((notice) => notice.status === "SENT").length;
    const overdueThreads = threads.filter((thread) => Boolean(thread.adminReplyOverdueAt)).length;
    const pendingClaims = claims.filter((claim) => !["APPROVED", "REJECTED", "EXPIRED"].includes(claim.status)).length;
    const restrictedAccounts = users.filter((user) => ["HOLD", "FROZEN", "BLOCKED"].includes(user.accountStatus)).length;

    const metrics: AuditMetric[] = [
      { label: "Members", value: userCount, note: activeUsers + " active in loaded records" },
      { label: "Item reports", value: itemCount, note: pendingItems + " pending in loaded records" },
      { label: "Matches", value: matchCount, note: "Candidate links" },
      { label: "Claims", value: claimCount, note: pendingClaims + " open in loaded records" },
      { label: "Complaints", value: complaintCount, note: resolvedComplaints + " resolved in loaded records" },
      { label: "Email events", value: notificationCount, note: sentNotifications + " marked sent" },
    ];
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(generatedAt); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - (5 - index));
      return { key: date.getUTCFullYear() + "-" + date.getUTCMonth(), label: date.toLocaleString("en", { month: "short", year: "2-digit", timeZone: "UTC" }) };
    });
    const countMonthly = (rows: Array<{ createdAt: Date }>) => months.map((month) => ({
      label: month.label,
      value: rows.filter((row) => {
        const date = new Date(row.createdAt);
        return date.getUTCFullYear() + "-" + date.getUTCMonth() === month.key;
      }).length,
      tone: "purple" as const,
    }));

    const overview: AuditInsightPage[] = [
      {
        title: "Scope and data coverage", subtitle: "All-time counts with newest rows loaded for the detailed ledgers.",
        paragraphs: ["The totals below come from database counts. Each ledger includes the newest returned rows, subject to the printed page capacity."],
        table: { columns: ["DATASET", "TOTAL RECORDS", "ROWS LOADED"], rows: [
          ["Members", userCount, users.length], ["Item reports", itemCount, items.length], ["Matches", matchCount, matches.length],
          ["Claims", claimCount, claims.length], ["Complaints", complaintCount, complaints.length], ["Support threads", threadCount, threads.length],
          ["Notifications", notificationCount, notifications.length], ["Dispatches", dispatchCount, dispatches.length],
          ["Risk events", riskCount, risks.length], ["Sessions", telemetryCount, telemetry.length],
          ["Availability samples", heartbeatCount, heartbeats.length], ["Admin actions", auditCount, auditLogs.length],
        ] },
      },
      {
        title: "Item recovery distribution", subtitle: "Lost and found workflow statuses at the time this report was generated.",
        paragraphs: ["Open recovery reports are records not marked RETURNED or CLOSED. This is a point-in-time status summary."],
        charts: [{ title: "Reports by status", kind: "bar", rows: itemStatusGroups.map((row) => ({ label: row.status.replaceAll("_", " "), value: row._count._all, tone: tones[row.status] ?? "purple" })) }],
      },
      {
        title: "Complaint service levels", subtitle: "Complaint state and priority distribution.",
        charts: [
          { title: "Complaints by status", kind: "pie", rows: complaintStatusGroups.map((row) => ({ label: row.status.replaceAll("_", " "), value: row._count._all, tone: tones[row.status] ?? "purple" })) },
          { title: "Open complaint priorities", kind: "bar", rows: complaintPriorityGroups.map((row) => ({ label: row.priority, value: row._count._all, tone: tones[row.priority] ?? "amber" })) },
        ],
      },
      {
        title: "Notification delivery health", subtitle: "Recorded email and in-app event results and automation settings.",
        charts: [{ title: "Events by delivery status", kind: "pie", rows: notificationStatusGroups.map((row) => ({ label: row.status.replaceAll("_", " "), value: row._count._all, tone: tones[row.status] ?? "purple" })) }],
        paragraphs: [
          "Newsletter schedule: " + (settings?.newsletterEnabled ? "ON / every " + settings.newsletterInterval + " " + settings.newsletterUnit.toLowerCase() : "OFF"),
          "Unclaimed reminder automation: " + (settings?.unclaimedReminderEnabled ? "ON / every " + settings.unclaimedReminderDays + " days" : "OFF"),
          "Next newsletter run: " + (settings?.newsletterNextRunAt ? dateCell(settings.newsletterNextRunAt) : "not scheduled"),
        ],
      },
      {
        title: "Recent member and report activity", subtitle: "Monthly registrations and new item reports across the latest six calendar months.",
        charts: [
          { title: "New member registrations", kind: "bar", rows: countMonthly(users) },
          { title: "New item reports", kind: "bar", rows: countMonthly(items) },
        ],
      },
      {
        title: "Claims and candidate matches", subtitle: "Recent loaded workflow statuses for candidate matches and ownership claims.",
        charts: [
          { title: "Candidate matches by status", kind: "pie", rows: tally(matches.map((row) => row.status)) },
          { title: "Ownership claims by status", kind: "bar", rows: tally(claims.map((row) => row.status)) },
        ],
      },
      {
        title: "Account and support controls", subtitle: "Administrative account controls, overdue responses, and service records.",
        metrics: [
          { label: "Restricted accounts", value: restrictedAccounts, note: "Hold, frozen, or blocked" },
          { label: "Open claims", value: pendingClaims, note: "Loaded claim records" },
          { label: "Overdue replies", value: overdueThreads, note: "Recorded overdue threads" },
          { label: "Session records", value: telemetryCount, note: "Database total" },
          { label: "Health samples", value: heartbeatCount, note: "Database total" },
          { label: "Dispatches", value: dispatchCount, note: "Courier workflow" },
        ],
        charts: [{ title: "Member account states", kind: "bar", rows: tally(users.map((row) => row.accountStatus)) }],
      },
      {
        title: "Data handling and report boundaries", subtitle: "How to interpret this confidential administrative export.",
        paragraphs: [
          "The PDF is compiled on demand from a live database snapshot using a database-backed administrator session.",
          "Summary totals use full database counts. Detail ledgers are bounded and the pages state how many rows were loaded.",
          "Passwords, private OCR, claim answers, exact private addresses, signatures, and raw IP addresses are intentionally omitted.",
          "Session and service availability sections are operational samples, not a guarantee of uninterrupted service.",
          "Changes made after the snapshot require a new export. Keep this report in authorized administration channels.",
          "Newsletter schedule: " + (settings?.newsletterNextRunAt ? "next run " + dateCell(settings.newsletterNextRunAt) : "not scheduled"),
          "Last maintenance recorded: " + (settings?.lastMaintenanceRunAt ? dateCell(settings.lastMaintenanceRunAt) : "not recorded"),
        ],
      },
    ];

    const ledgers: AuditLedger[] = [
      { title: "Item report ledger", subtitle: "Lost and found reports / " + itemCount.toLocaleString() + " total records", columns: ["Reported", "Type", "Item", "Category", "Status", "Reported by"], rows: items.map((row) => [dateCell(row.createdAt), row.type, row.title, row.category, row.status, row.reporter?.name || row.reporter?.email || "Unknown"]), pages: 16, tone: "purple" },
      { title: "Member account ledger", subtitle: "Member and administrator accounts / " + userCount.toLocaleString() + " total records", columns: ["Joined", "Name", "Email", "Role", "Account", "Last login"], rows: users.map((row) => [dateCell(row.createdAt), row.name || "Name not supplied", row.email, row.role, row.accountStatus, dateCell(row.lastLoginAt)]), pages: 10, tone: "green" },
      { title: "Candidate match ledger", subtitle: "Lost-to-found candidate links / " + matchCount.toLocaleString() + " total records", columns: ["Created", "Lost item", "Found item", "Score", "Status"], rows: matches.map((row) => [dateCell(row.createdAt), row.lostItem.title, row.foundItem.title, Math.round(row.confidence * 100) + "%", row.status]), pages: 6, tone: "purple" },
      { title: "Ownership claim ledger", subtitle: "Claim review workflow / " + claimCount.toLocaleString() + " total records", columns: ["Created", "Item", "Claimant", "Status", "Tries", "Verified"], rows: claims.map((row) => [dateCell(row.createdAt), row.item.title, row.claimant?.name || row.claimant?.email || "Unknown", row.status, row.attempts, dateCell(row.verifiedAt)]), pages: 6, tone: "amber" },
      { title: "Complaint review ledger", subtitle: "Community complaints / " + complaintCount.toLocaleString() + " total records", columns: ["Opened", "Subject", "Category", "Priority", "Status", "Member"], rows: complaints.map((row) => [dateCell(row.createdAt), row.subject, row.category, row.priority, row.status, row.user.name || row.user.email]), pages: 8, tone: "red" },
      { title: "Support and deadline ledger", subtitle: "Member support threads / " + threadCount.toLocaleString() + " total records", columns: ["Opened", "Subject", "Member", "Status", "Reply due", "Overdue"], rows: threads.map((row) => [dateCell(row.createdAt), row.subject, row.user.name || row.user.email, row.status, row.requireReply ? dateCell(row.replyDueAt) : "No reply deadline", row.adminReplyOverdueAt ? "OVERDUE" : "—"]), pages: 6, tone: "amber" },
      { title: "Notification delivery ledger", subtitle: "Email and in-app events / " + notificationCount.toLocaleString() + " total records", columns: ["Created", "Recipient", "Channel", "Template", "Status", "Sent at"], rows: notifications.map((row) => [dateCell(row.createdAt), row.user.name || row.user.email, row.channel, row.template, row.status, dateCell(row.sentAt)]), pages: 8, tone: "green" },
      { title: "Courier dispatch ledger", subtitle: "Pickup and delivery workflow / " + dispatchCount.toLocaleString() + " total records", columns: ["Created", "Tracking", "Item", "Mode", "Status", "Partner"], rows: dispatches.map((row) => [dateCell(row.createdAt), row.trackingCode, row.claim.item.title, row.mode, row.status, row.courierCompanySnapshot || "Unassigned"]), pages: 5, tone: "purple" },
      { title: "Account risk event ledger", subtitle: "Risk signals and resolution states / " + riskCount.toLocaleString() + " total records", columns: ["Recorded", "Member", "Signal", "Category", "Points", "State"], rows: risks.map((row) => [dateCell(row.createdAt), row.user.name || row.user.email, row.title, row.category, "-" + row.deduction, row.resolvedAt ? "Resolved" : row.user.accountStatus]), pages: 4, tone: "red" },
      { title: "Session telemetry ledger", subtitle: "Recorded device and session activity / " + telemetryCount.toLocaleString() + " records", columns: ["Recorded", "Member", "Device", "Record ID"], rows: telemetry.map((row) => [dateCell(row.recordedAt), row.user.name || row.user.email, row.deviceLabel, row.id.slice(-12)]), pages: 2, tone: "blue" },
      { title: "Availability sample ledger", subtitle: "System health samples / " + heartbeatCount.toLocaleString() + " records", columns: ["Recorded", "Status", "Uptime", "Downtime", "Record ID"], rows: heartbeats.map((row) => [dateCell(row.recordedAt), row.status, row.uptimeSeconds + "s", row.downtimeSeconds + "s", row.id.slice(-12)]), pages: 2, tone: "green" },
      { title: "Administrator audit trail", subtitle: "Recorded administrator actions / " + auditCount.toLocaleString() + " total records", columns: ["Recorded", "Admin", "Action", "Target type", "Target ID"], rows: auditLogs.map((row) => [dateCell(row.createdAt), row.actor?.name || row.actor?.email || "System", row.action, row.targetType, row.targetId || "—"]), pages: 16, tone: "purple" },
    ];
    const report = { mode: "LIVE DATABASE" as const, generatedAt: generatedAt.toISOString(), preparedFor: admin.name || admin.email, metrics, overview, ledgers };
    const bytes = await compileLatexAuditPdf(report);
    return auditPdfResponse(bytes, report.mode, report.generatedAt);
  } catch (error) {
    console.error("Live LaTeX audit report generation failed:", error);
    const detail = error instanceof Error ? error.message : "Tectonic could not compile the report.";
    return new Response("The live audit PDF could not be compiled from LaTeX. " + detail, { status: 503 });
  }
}


