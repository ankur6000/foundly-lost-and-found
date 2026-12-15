import { getAuthUser } from "@/lib/auth";
import { decryptPrivateText } from "@/lib/encryption";
import { itemAge } from "@/lib/notifications";
import { evaluateRisk } from "@/lib/risk";
import { prisma } from "@/lib/prisma";
import { closeExpiredSupportThreads } from "@/lib/support-threads";
import { formatISTDate, getISTMonthKey, getISTMonthStart } from "@/lib/time-format";

export async function GET() {
  const authUser = await getAuthUser();
  if (!authUser) return Response.json({ error: "Sign in required." }, { status: 401 });
  await closeExpiredSupportThreads().catch((error) => console.error("Support follow-up automation could not run during member dashboard refresh", error));
  try {
    const [profile, items, matches, notifications, agreements, claims, communityItems, dispatches, approvedClaims] = await Promise.all([
      prisma.user.findUnique({
        where: { id: authUser.id },
        select: {
          id: true, name: true, email: true, phone: true, role: true, accountStatus: true, passwordChangedAt: true, lastLoginAt: true,
          addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true,
          latitude: true, longitude: true, profilePhotoMime: true, signatureMime: true, createdAt: true,
        },
      }),
      prisma.item.findMany({
        where: { reporterId: authUser.id },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, type: true, status: true, title: true, category: true, description: true, modelNumber: true, serialNumberEncrypted: true, privateHintsEncrypted: true, ocrTextEncrypted: true, claimRequirements: true, locationLabel: true, latitude: true, longitude: true, locationSource: true, eventDate: true, createdAt: true, publicImageMime: true },
      }),
      prisma.match.findMany({
        where: { OR: [{ lostItem: { reporterId: authUser.id } }, { foundItem: { reporterId: authUser.id } }] },
        orderBy: { confidence: "desc" },
        take: 20,
        select: {
          id: true, confidence: true, status: true, createdAt: true, locationDistanceM: true,
          lostItem: { select: { id: true, title: true, reporterId: true } },
          foundItem: { select: { id: true, title: true, reporterId: true, publicImageMime: true, locationLabel: true } },
        },
      }),
      prisma.notification.findMany({ where: { userId: authUser.id, channel: "PUSH" }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, channel: true, status: true, template: true, title: true, message: true, href: true, readAt: true, createdAt: true } }),
      prisma.handoffAgreement.findMany({ where: { OR: [{ giverUserId: authUser.id }, { receiverUserId: authUser.id }] }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, createdAt: true, completedAt: true, handoffLocationLabel: true, receiverPhotoMime: true, giverUserId: true, receiverUserId: true, giverNameSnapshot: true, receiverNameSnapshot: true, lostItemTitleSnapshot: true, foundItemTitleSnapshot: true, giverSignedAt: true, receiverSignedAt: true } }),
      prisma.claim.findMany({ where: { OR: [{ claimantId: authUser.id }, { item: { reporterId: authUser.id } }] }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, status: true, createdAt: true, expiresAt: true, claimantId: true, answerEncrypted: true, faceSimilarity: true, faceVerifiedAt: true, item: { select: { id: true, title: true, reporterId: true } }, claimant: { select: { id: true, name: true, email: true } }, match: { select: { lostItem: { select: { id: true, title: true, reporterId: true } } } }, agreement: { select: { id: true } } } }),
      prisma.item.findMany({ where: { isPublic: true, reporterId: { not: authUser.id }, status: { in: ["SEARCHING", "AI_MATCHED", "CLAIM_PENDING"] } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, type: true, status: true, title: true, category: true, description: true, brand: true, color: true, locationLabel: true, publicImageMime: true, createdAt: true, claims: { where: { status: "APPROVED" }, select: { id: true }, take: 1 } } }),
      prisma.deliveryDispatch.findMany({
        where: { OR: [{ claim: { claimantId: authUser.id } }, { claim: { item: { reporterId: authUser.id } } }] },
        orderBy: { createdAt: "desc" }, take: 30,
        select: {
          id: true, mode: true, status: true, distanceM: true, trackingCode: true, providerAwb: true, trackingUrl: true,
          courierNameSnapshot: true, courierCompanySnapshot: true, courierPhoneSnapshot: true, courierEmailSnapshot: true, courierAddressSnapshot: true,
          pickupNameSnapshot: true, pickupAddressSnapshot: true, deliveryNameSnapshot: true, deliveryAddressSnapshot: true, createdAt: true,
          statusEvents: { orderBy: { createdAt: "asc" }, select: { id: true, status: true, note: true, createdAt: true } },
          claim: { select: { item: { select: { title: true } }, match: { select: { lostItem: { select: { title: true } } } } } },
        },
      }),
      prisma.claim.findMany({ where: { status: "APPROVED", OR: [{ claimantId: authUser.id }, { item: { reporterId: authUser.id } }] }, select: { itemId: true, match: { select: { lostItemId: true } } } }),
    ]);
    if (!profile) return Response.json({ error: "Profile not found." }, { status: 404 });
    const complaints = await prisma.complaint.findMany({ where: { userId: authUser.id }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, subject: true, category: true, description: true, status: true, priority: true, adminNote: true, createdAt: true, updatedAt: true, resolvedAt: true } });
    const risk = await evaluateRisk(authUser.id);

    const months = Array.from({ length: 6 }, (_, index) => {
      const date = getISTMonthStart(new Date(), index - 5);
      return { key: getISTMonthKey(date), month: formatISTDate(date, { month: "short" }), reports: 0, returned: 0 };
    });
    for (const item of items) {
      const point = months.find((entry) => entry.key === getISTMonthKey(item.createdAt));
      if (point) {
        point.reports += 1;
        if (item.status === "RETURNED") point.returned += 1;
      }
    }
    const approvedItemIds = new Set(approvedClaims.flatMap((claim) => [claim.itemId, claim.match.lostItemId]));
    const visibleClaims = claims.map((claim) => ({
      id: claim.id, status: claim.status, createdAt: claim.createdAt, expiresAt: claim.expiresAt,
      faceSimilarity: claim.faceSimilarity, faceVerifiedAt: claim.faceVerifiedAt,
      isFinder: claim.item.reporterId === authUser.id,
      foundItem: claim.item,
      claimant: claim.claimant,
      lostItem: claim.match.lostItem,
      agreementId: claim.agreement?.id ?? null,
      ownershipProof: claim.item.reporterId === authUser.id && claim.answerEncrypted ? decryptPrivateText(claim.answerEncrypted) : null,
    }));
    const agedItems = items.map(({ serialNumberEncrypted, privateHintsEncrypted, ocrTextEncrypted, ...item }) => {
      const hasApprovedClaim = approvedItemIds.has(item.id);
      return { ...item, status: hasApprovedClaim && !["RETURNED", "CLOSED"].includes(item.status) ? "CLAIMED" : item.status, serialNumber: serialNumberEncrypted ? decryptPrivateText(serialNumberEncrypted) : null, privateHints: privateHintsEncrypted ? decryptPrivateText(privateHintsEncrypted) : null, extractedOcrText: ocrTextEncrypted ? decryptPrivateText(ocrTextEncrypted) : null, hasApprovedClaim, ...(item.type === "LOST" ? itemAge(item.createdAt, item.status, hasApprovedClaim) : { ageDays: 0, ageBand: "green" as const }) };
    });
    return Response.json({
      profile: { ...profile, accountStatus: risk?.accountStatus ?? profile.accountStatus },
      risk,
      summary: {
        totalReports: items.length,
        lostReports: items.filter((item) => item.type === "LOST").length,
        foundReports: items.filter((item) => item.type === "FOUND").length,
        returned: items.filter((item) => item.status === "RETURNED").length,
        claimedReports: items.filter((item) => approvedItemIds.has(item.id) && !["RETURNED", "CLOSED"].includes(item.status)).length,
        pendingRecovery: items.filter((item) => item.status === "SEARCHING" || item.status === "AI_MATCHED").length,
        possibleMatches: matches.filter((match) => ["SUGGESTED", "NOTIFIED", "CLAIMED"].includes(match.status)).length,
        complaints: complaints.length,
        pendingComplaints: complaints.filter((complaint) => complaint.status !== "RESOLVED").length,
      },
      items: agedItems.slice(0, 30),
      claimableLostItems: agedItems.filter((item) => item.type === "LOST" && !item.hasApprovedClaim && !["CLAIM_PENDING", "RETURNED", "CLOSED"].includes(item.status)).map(({ id, title, status }) => ({ id, title, status })),
      matches,
      notifications,
      agreements,
      claims: visibleClaims,
      communityItems: communityItems.map(({ claims: approvedClaimsForItem, ...item }) => ({ ...item, status: approvedClaimsForItem.length > 0 ? "CLAIMED" : item.status, hasApprovedClaim: approvedClaimsForItem.length > 0, locationLabel: null })),
      dispatches,
      complaints,
      activity: months.map(({ month, reports, returned }) => ({ month, reports, returned })),
    });
  } catch {
    return Response.json({ error: "Dashboard data is unavailable. Check the MongoDB connection." }, { status: 503 });
  }
}
