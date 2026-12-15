import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

export const runtime = "nodejs";

function cell(value: unknown) {
  let text = String(value ?? "").replaceAll("\r", " ").replaceAll("\n", " ");
  if (/^[=+\-@\t]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return new Response("Sign in required.", { status: 401 });
  if (admin.role !== "ADMIN") return new Response("Admin access required.", { status: 403 });
  try {
    const [audit, risks, overdue, items] = await Promise.all([
      prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 5000, include: { actor: { select: { name: true, email: true } } } }),
      prisma.riskEvent.findMany({ orderBy: { createdAt: "desc" }, take: 5000, include: { user: { select: { name: true, email: true, accountStatus: true } } } }),
      prisma.supportThread.findMany({ where: { requireReply: true, status: "WAITING_USER" }, orderBy: { replyDueAt: "asc" }, take: 5000, include: { user: { select: { name: true, email: true, accountStatus: true } } } }),
      prisma.item.findMany({ where: { type: "LOST", status: { in: ["SEARCHING", "AI_MATCHED", "CLAIM_PENDING"] } }, orderBy: { createdAt: "asc" }, take: 5000, include: { reporter: { select: { name: true, email: true } } } }),
    ]);
    const rows: unknown[][] = [["record_type", "timestamp", "action_or_title", "target_type", "target_id", "member_name", "member_email", "account_status", "details"]];
    for (const entry of audit) rows.push(["ADMIN_AUDIT", `${formatISTDateTime(entry.createdAt)} IST`, entry.action, entry.targetType, entry.targetId, entry.actor?.name, entry.actor?.email, "", JSON.stringify(entry.details)]);
    for (const entry of risks) rows.push(["RISK_EVENT", `${formatISTDateTime(entry.createdAt)} IST`, `${entry.title} (-${entry.deduction})`, "USER", entry.userId, entry.user.name, entry.user.email, entry.user.accountStatus, `${entry.category}: ${entry.details}${entry.resolutionNote ? `; resolution: ${entry.resolutionNote}` : ""}`]);
    for (const entry of overdue) rows.push(["REPLY_DEADLINE", entry.replyDueAt ? `${formatISTDateTime(entry.replyDueAt)} IST` : "", entry.subject, "USER", entry.userId, entry.user.name, entry.user.email, entry.user.accountStatus, `status=${entry.status}; replied=${entry.requireReply}`]);
    for (const entry of items) {
      const ageDays = Math.max(0, Math.floor((Date.now() - entry.createdAt.getTime()) / 86_400_000));
      rows.push(["OPEN_LOST_ITEM", `${formatISTDateTime(entry.createdAt)} IST`, entry.title, "ITEM", entry.id, entry.reporter?.name, entry.reporter?.email, entry.status, `age_days=${ageDays}; category=${entry.category}; location=${entry.locationLabel ?? ""}`]);
    }
    const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="foundly-audit-${formatISTDate(new Date(), { year: "numeric", month: "2-digit", day: "2-digit" }).replaceAll("/", "-")}.csv"`, "Cache-Control": "private, no-store" } });
  } catch {
    return new Response("Audit export is unavailable. Check the MongoDB connection.", { status: 503 });
  }
}
