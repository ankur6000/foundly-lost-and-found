import { getAuthUser } from "@/lib/auth";
import { decryptPrivateText } from "@/lib/encryption";
import { itemAge } from "@/lib/notifications";
import { riskScoreFor } from "@/lib/risk";
import { prisma } from "@/lib/prisma";
import { closeExpiredSupportThreads } from "@/lib/support-threads";
import { formatISTDate, getISTMonthKey, getISTMonthStart } from "@/lib/time-format";

export async function GET() {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  await closeExpiredSupportThreads().catch((error) => console.error("Support follow-up automation could not run during admin dashboard refresh", error));
  try {
    const [userCount, itemCount, matchCount, claimCount, notificationCount, courierCount, dispatchCount, usersRaw, items, matches, claims, notifications, allItems, agreements, couriers, dispatches, approvedClaims, riskGroups, overdueGroups, nameChangeRequests, settings, auditLogs] = await Promise.all([
      prisma.user.count({ where: { role: "USER" } }), prisma.item.count(), prisma.match.count(), prisma.claim.count(), prisma.notification.count(), prisma.courier.count(), prisma.deliveryDispatch.count(),
      prisma.user.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, name: true, email: true, phone: true, role: true, accountStatus: true, passwordChangedAt: true, lastLoginAt: true, failedLoginCount: true, createdAt: true, updatedAt: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true, profilePhotoMime: true, signatureMime: true } }),
      prisma.item.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, type: true, status: true, title: true, category: true, description: true, brand: true, color: true, condition: true, modelNumber: true, serialNumberEncrypted: true, privateHintsEncrypted: true, ocrTextEncrypted: true, visionTags: true, claimRequirements: true, locationLabel: true, latitude: true, longitude: true, locationSource: true, eventDate: true, createdAt: true, isPublic: true, publicImageMime: true, reporter: { select: { id: true, name: true, email: true, phone: true, city: true } } } }),
      prisma.match.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, confidence: true, semanticScore: true, visualScore: true, status: true, locationDistanceM: true, createdAt: true, lostItem: { select: { id: true, title: true } }, foundItem: { select: { id: true, title: true } } } }),
      prisma.claim.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, status: true, attempts: true, expiresAt: true, verifiedAt: true, faceSimilarity: true, faceVerifiedAt: true, createdAt: true, answerEncrypted: true, item: { select: { title: true } }, claimant: { select: { name: true, email: true } } } }),
      prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: { id: true, channel: true, status: true, destination: true, template: true, title: true, message: true, href: true, readAt: true, sentAt: true, createdAt: true, user: { select: { name: true, email: true } } } }),
      prisma.item.findMany({ select: { createdAt: true, status: true } }),
      prisma.handoffAgreement.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, status: true, createdAt: true, completedAt: true, agreementPdfGeneratedAt: true, handoffLocationLabel: true, handoffLatitude: true, handoffLongitude: true, giverNameSnapshot: true, giverEmailSnapshot: true, receiverNameSnapshot: true, receiverEmailSnapshot: true, lostItemTitleSnapshot: true, foundItemTitleSnapshot: true, giverSignedAt: true, receiverSignedAt: true } }),
      prisma.courier.findMany({ orderBy: [{ routingRank: "asc" }, { rating: "desc" }], include: { _count: { select: { dispatches: true } } } }),
      prisma.deliveryDispatch.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: { id: true, mode: true, status: true, distanceM: true, trackingCode: true, providerAwb: true, trackingUrl: true, courierCandidates: true, courierNameSnapshot: true, courierCompanySnapshot: true, courierEmailSnapshot: true, courierPhoneSnapshot: true, courierAddressSnapshot: true, pickupNameSnapshot: true, pickupAddressSnapshot: true, deliveryNameSnapshot: true, deliveryAddressSnapshot: true, createdAt: true, dispatchedAt: true, deliveredAt: true, adminNote: true, statusEvents: { orderBy: { createdAt: "asc" }, select: { id: true, status: true, note: true, createdAt: true } }, claim: { select: { id: true, status: true, item: { select: { title: true } }, match: { select: { lostItem: { select: { title: true } } } }, claimant: { select: { name: true, email: true } } } } } }),
      prisma.claim.findMany({ where: { status: "APPROVED" }, select: { itemId: true, match: { select: { lostItemId: true } } } }),
      prisma.riskEvent.groupBy({ by: ["userId"], where: { resolvedAt: null, category: { not: "ADMIN_REPLY_OVERDUE" } }, _sum: { deduction: true }, _count: { _all: true } }),
      prisma.supportThread.groupBy({ by: ["userId"], where: { requireReply: true, status: "WAITING_USER", replyDueAt: { lt: new Date() } }, _count: { _all: true } }),
      prisma.nameChangeRequest.findMany({ where: { status: "PENDING_MANUAL" }, orderBy: { createdAt: "asc" }, take: 500, select: { id: true, userId: true, currentName: true, proposedName: true, extractedName: true, documentMime: true, status: true, createdAt: true, user: { select: { name: true, email: true } } } }),
      prisma.systemSetting.findUnique({ where: { id: "global" } }),
      prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: { id: true, action: true, targetType: true, targetId: true, details: true, createdAt: true, actor: { select: { name: true, email: true } } } }),
    ]);

    const [complaints, supportStates, overdueAdminReplies, telemetryRaw, adminEmailMessages, heartbeats] = await Promise.all([
      prisma.complaint.findMany({ orderBy: [{ priority: "desc" }, { createdAt: "desc" }], take: 1000, select: { id: true, subject: true, category: true, description: true, status: true, priority: true, adminNote: true, createdAt: true, updatedAt: true, resolvedAt: true, user: { select: { id: true, name: true, email: true } } } }),
      prisma.supportThread.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.supportThread.count({ where: { status: "WAITING_ADMIN", adminReplyOverdueAt: { not: null } } }),
      prisma.sessionTelemetry.findMany({ orderBy: { recordedAt: "desc" }, take: 1000, select: { id: true, sessionId: true, deviceLabel: true, userAgent: true, ipEncrypted: true, latitude: true, longitude: true, recordedAt: true, user: { select: { id: true, name: true, email: true } } } }),
      prisma.supportMessage.findMany({ where: { isAdmin: true, createdAt: { gte: new Date(Date.now() - 180 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 5000, select: { id: true, createdAt: true, thread: { select: { subject: true, user: { select: { name: true, email: true } } } } } }),
      prisma.systemHeartbeat.findMany({ orderBy: { recordedAt: "desc" }, take: 288, select: { id: true, status: true, uptimeSeconds: true, memoryUsedMb: true, downtimeSeconds: true, recordedAt: true } }),
    ]);
    const adminSettings = settings ?? { id: "global", unclaimedReminderEnabled: false, unclaimedReminderDays: 30, lastReminderRunAt: null, lastMaintenanceRunAt: null, newsletterEnabled: false, newsletterInterval: 1, newsletterUnit: "MONTH", newsletterNextRunAt: null, lastNewsletterRunAt: null };

    const approvedItemIds = new Set(approvedClaims.flatMap((claim) => [claim.itemId, claim.match.lostItemId]));
    const agedItems = items.map(({ serialNumberEncrypted, privateHintsEncrypted, ocrTextEncrypted, ...item }) => {
      const hasApprovedClaim = approvedItemIds.has(item.id);
      return { ...item, status: hasApprovedClaim && !["RETURNED", "CLOSED"].includes(item.status) ? "CLAIMED" : item.status, serialNumber: serialNumberEncrypted ? decryptPrivateText(serialNumberEncrypted) : null, privateHints: privateHintsEncrypted ? decryptPrivateText(privateHintsEncrypted) : null, extractedOcrText: ocrTextEncrypted ? decryptPrivateText(ocrTextEncrypted) : null, hasApprovedClaim, ...(item.type === "LOST" ? itemAge(item.createdAt, item.status, hasApprovedClaim) : { ageDays: 0, ageBand: "green" as const }) };
    });
    const itemStatusCounts = new Map<string, number>();
    for (const item of items) {
      const status = item.status === "RETURNED" || item.status === "CLOSED" ? item.status : approvedItemIds.has(item.id) ? "CLAIMED" : item.status === "CLAIM_PENDING" ? "CLAIM PENDING" : item.status;
      itemStatusCounts.set(status, (itemStatusCounts.get(status) ?? 0) + 1);
    }

    const sixMonths = Array.from({ length: 6 }, (_, index) => {
      const date = getISTMonthStart(new Date(), index - 5);
      return { key: getISTMonthKey(date), month: formatISTDate(date, { month: "short" }), reports: 0, returned: 0 };
    });
    for (const item of allItems) {
      const point = sixMonths.find((entry) => entry.key === getISTMonthKey(item.createdAt));
      if (point) { point.reports += 1; if (item.status === "RETURNED") point.returned += 1; }
    }
    const emailResponsesByMonth = sixMonths.map(({ month, key }) => ({ month, count: adminEmailMessages.filter((message) => getISTMonthKey(message.createdAt) === key).length }));
    const riskByUser = new Map(riskGroups.map((row) => [row.userId, row]));
    const overdueByUser = new Map(overdueGroups.map((row) => [row.userId, row._count._all]));
    const users = usersRaw.map((user) => {
      const risk = riskByUser.get(user.id);
      const score = riskScoreFor({ passwordChangedAt: user.passwordChangedAt, failedLoginCount: user.failedLoginCount, riskDeduction: risk?._sum.deduction ?? 0, overdueReplies: overdueByUser.get(user.id) ?? 0 }).score;
      return { ...user, riskScore: score, riskBand: score < 25 ? "red" : score <= 45 ? "yellow" : "green", passwordExpired: Date.now() - user.passwordChangedAt.getTime() >= 90 * 86_400_000, inactivityDays: Math.max(0, Math.floor((Date.now() - user.lastLoginAt.getTime()) / 86_400_000)), overdueReplies: overdueByUser.get(user.id) ?? 0 };
    });
    const unclaimedOver30 = agedItems.filter((item) => item.type === "LOST" && item.ageDays > 30 && !item.hasApprovedClaim && ["SEARCHING", "AI_MATCHED"].includes(item.status)).length;
    const pendingRecovery = allItems.filter((item) => item.status !== "RETURNED" && item.status !== "CLOSED").length;
    const pendingByMonth = sixMonths.map(({ month, key }) => ({ month, count: allItems.filter((item) => item.status !== "RETURNED" && item.status !== "CLOSED" && getISTMonthKey(item.createdAt) === key).length }));
    return Response.json({
      summary: { users: userCount, items: itemCount, matches: matchCount, claims: claimCount, notifications: notificationCount, agreements: agreements.length, couriers: courierCount, dispatches: dispatchCount, unreadNotifications: notifications.filter((notice) => !notice.readAt).length, returned: allItems.filter((item) => item.status === "RETURNED").length, pendingRecovery, unclaimedOver30, complaints: complaints.length, pendingComplaints: complaints.filter((complaint) => complaint.status !== "RESOLVED" && complaint.status !== "REJECTED").length, pendingSupport: supportStates.filter((row) => row.status === "WAITING_ADMIN").reduce((sum, row) => sum + row._count._all, 0), overdueAdminReplies, emailResponses: adminEmailMessages.length },
      itemStatuses: [...itemStatusCounts].map(([status, count]) => ({ status, count })),
      activity: sixMonths.map(({ month, reports, returned }) => ({ month, reports, returned })),
      pendingByMonth,
      emailResponsesByMonth,
      nameChangeRequests,
      settings: adminSettings,
      auditLogs,
      users, items: agedItems, matches, claims: claims.map(({ answerEncrypted, ...claim }) => ({ ...claim, ownershipProof: answerEncrypted ? decryptPrivateText(answerEncrypted) : null })), notifications, agreements, couriers, dispatches,
      complaints,
      telemetry: telemetryRaw.map(({ ipEncrypted, ...entry }) => ({ ...entry, ipAddress: ipEncrypted ? decryptPrivateText(ipEncrypted) : null })),
      emailResponses: adminEmailMessages,
      heartbeats: heartbeats.reverse(),
    });
  } catch {
    return Response.json({ error: "Admin data is unavailable. Check the MongoDB connection." }, { status: 503 });
  }
}
