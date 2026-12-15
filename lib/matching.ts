import { ItemType } from "@prisma/client";
import { distanceMeters } from "@/lib/location";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

const AUTO_MATCH_THRESHOLD = 0.6;
const CANDIDATE_THRESHOLD = 0.3;

type MatchableItem = {
  id: string;
  type: ItemType;
  reporterId: string | null;
  title: string;
  description: string;
  category: string;
  brand: string | null;
  color: string | null;
  distinguishingMarks: unknown;
  visionTags: unknown;
  latitude: number | null;
  longitude: number | null;
  publicImageData?: Uint8Array | null;
  publicImageMime?: string | null;
};

function terms(value: string) {
  return new Set(value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((word) => word.length > 2));
}

function overlap(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const word of a) if (b.has(word)) common += 1;
  return common / (a.size + b.size - common);
}

function listText(value: unknown) {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string").join(" ") : "";
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function scorePair(current: MatchableItem, candidate: MatchableItem) {
  const semanticScore = overlap(
    terms(current.title + " " + current.description + " " + current.category + " " + (current.brand ?? "") + " " + (current.color ?? "")),
    terms(candidate.title + " " + candidate.description + " " + candidate.category + " " + (candidate.brand ?? "") + " " + (candidate.color ?? "")),
  );
  const leftVision = record(current.visionTags);
  const rightVision = record(candidate.visionTags);
  const leftMarks = terms(listText(current.distinguishingMarks) + " " + listText(leftVision.distinguishingMarks));
  const rightMarks = terms(listText(candidate.distinguishingMarks) + " " + listText(rightVision.distinguishingMarks));
  const markScore = overlap(leftMarks, rightMarks);
  const categoryScore = current.category.trim().toLowerCase() === candidate.category.trim().toLowerCase() ? 1 : 0;
  const brandScore = current.brand && candidate.brand && current.brand.trim().toLowerCase() === candidate.brand.trim().toLowerCase() ? 1 : 0;
  const colorScore = current.color && candidate.color && current.color.trim().toLowerCase() === candidate.color.trim().toLowerCase() ? 1 : 0;
  const visualScore = Math.min(1, 0.34 * categoryScore + 0.24 * brandScore + 0.18 * colorScore + 0.24 * markScore);
  const distanceM = distanceMeters(current, candidate);
  const radiusKm = Number(process.env.MATCH_RADIUS_KM || 50);
  const radiusM = Number.isFinite(radiusKm) ? Math.min(500_000, Math.max(1_000, radiusKm * 1_000)) : 50_000;
  const locationScore = distanceM === null ? 0 : Math.max(0, 1 - distanceM / radiusM);
  return { confidence: Math.min(0.99, 0.67 * visualScore + 0.28 * semanticScore + 0.05 * locationScore), semanticScore, visualScore, distanceM, radiusM };
}

function photoAttachment(item: MatchableItem) {
  if (!item.publicImageData || !item.publicImageMime || !["image/jpeg", "image/png", "image/webp"].includes(item.publicImageMime)) return [];
  const extension = item.publicImageMime === "image/png" ? "png" : item.publicImageMime === "image/webp" ? "webp" : "jpg";
  return [{ filename: "foundly-found-item-" + item.id.slice(-8) + "." + extension, content: Buffer.from(item.publicImageData), contentType: item.publicImageMime }];
}

export async function matchOppositeReports(current: MatchableItem) {
  const oppositeType = current.type === ItemType.LOST ? ItemType.FOUND : ItemType.LOST;
  const candidates = await prisma.item.findMany({
    where: { type: oppositeType, isPublic: true, status: { in: ["SEARCHING", "AI_MATCHED"] }, ...(current.reporterId ? { reporterId: { not: current.reporterId } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 160,
    select: { id: true, type: true, reporterId: true, title: true, description: true, category: true, brand: true, color: true, distinguishingMarks: true, visionTags: true, latitude: true, longitude: true, publicImageData: true, publicImageMime: true },
  });
  const pairs = candidates.map((candidate) => ({ candidate, ...scorePair(current, candidate) }))
    .filter((pair) => (pair.distanceM === null || pair.distanceM <= pair.radiusM) && pair.confidence >= CANDIDATE_THRESHOLD)
    .sort((a, b) => b.confidence - a.confidence).slice(0, 12);

  const foundIds = [...new Set(pairs.map((pair) => current.type === ItemType.FOUND ? current.id : pair.candidate.id))];
  if (current.type === ItemType.FOUND) foundIds.push(current.id);
  const openClaims = foundIds.length ? await prisma.claim.findMany({
    where: { itemId: { in: [...new Set(foundIds)] }, status: { in: ["PENDING", "APPROVED"] }, claimantId: { not: null } },
    select: { itemId: true, claimantId: true },
  }) : [];
  const claimantsByFoundId = new Map<string, Set<string>>();
  for (const claim of openClaims) {
    if (!claim.claimantId) continue;
    const claimants = claimantsByFoundId.get(claim.itemId) ?? new Set<string>();
    claimants.add(claim.claimantId);
    claimantsByFoundId.set(claim.itemId, claimants);
  }
  const highScoreByLostReporter = new Map<string, { confidence: number; lost: MatchableItem; found: MatchableItem }>();
  const newlyNotifiedLostReporters = new Set<string>();

  for (const pair of pairs) {
    const lost = current.type === ItemType.LOST ? current : pair.candidate;
    const found = current.type === ItemType.FOUND ? current : pair.candidate;
    const existing = await prisma.match.findUnique({
      where: { lostItemId_foundItemId: { lostItemId: lost.id, foundItemId: found.id } },
      select: { id: true, status: true, notifiedAt: true },
    });
    if (["REJECTED", "CONFIRMED", "EXPIRED", "CLAIMED"].includes(existing?.status ?? "")) continue;
    const isAutoMatch = pair.confidence >= AUTO_MATCH_THRESHOLD;
    const shouldNotify = isAutoMatch && !existing?.notifiedAt;
    const match = await prisma.match.upsert({
      where: { lostItemId_foundItemId: { lostItemId: lost.id, foundItemId: found.id } },
      update: { confidence: pair.confidence, semanticScore: pair.semanticScore, visualScore: pair.visualScore, locationDistanceM: pair.distanceM, ...(shouldNotify ? { status: "NOTIFIED", notifiedAt: new Date() } : {}) },
      create: { lostItemId: lost.id, foundItemId: found.id, confidence: pair.confidence, semanticScore: pair.semanticScore, visualScore: pair.visualScore, locationDistanceM: pair.distanceM, status: isAutoMatch ? "NOTIFIED" : "SUGGESTED", notifiedAt: shouldNotify ? new Date() : null },
      select: { id: true },
    });

    if (isAutoMatch) {
      await prisma.item.updateMany({ where: { id: { in: [lost.id, found.id] }, status: "SEARCHING" }, data: { status: "AI_MATCHED" } });
      if (lost.reporterId && !claimantsByFoundId.get(found.id)?.has(lost.reporterId)) {
        const prior = highScoreByLostReporter.get(lost.reporterId);
        if (!prior || pair.confidence > prior.confidence) highScoreByLostReporter.set(lost.reporterId, { confidence: pair.confidence, lost, found });
        if (shouldNotify) newlyNotifiedLostReporters.add(lost.reporterId);
      }
    }

    if (shouldNotify && found.reporterId) {
      await notifyUsers([found.reporterId], {
        title: "A strong match was found for your report",
        message: "Foundly found a " + Math.round(pair.confidence * 100) + "% likely match between “" + lost.title + "” and “" + found.title + "”. The other member has been notified. Any ownership claim still requires verification and the item holder’s approval.",
        href: "/dashboard#my-matches",
        template: "POTENTIAL_ITEM_MATCH",
        itemId: found.id,
        matchId: match.id,
      });
    }
    if (!isAutoMatch && !existing) {
      const admins = await prisma.user.findMany({ where: { role: "ADMIN", accountStatus: "ACTIVE" }, select: { id: true } });
      if (admins.length) await notifyUsers(admins.map((admin) => admin.id), {
        title: "Possible item match needs review",
        message: "A " + Math.round(pair.confidence * 100) + "% candidate connects “" + lost.title + "” with “" + found.title + "”. Review it in Admin → Matches.",
        href: "/admin#matches",
        template: "MATCH_REVIEW_REQUIRED",
        itemId: found.id,
        matchId: match.id,
      });
    }
  }

  // A newly found item is sent to members who currently have an open lost report.
  // The derivative image is already privacy-masked before it reaches this pipeline.
  if (current.type === ItemType.FOUND) {
    const lostReports = await prisma.item.findMany({
      where: { type: ItemType.LOST, isPublic: true, status: { in: ["SEARCHING", "AI_MATCHED"] }, ...(current.reporterId ? { reporterId: { not: current.reporterId } } : {}) },
      select: { reporterId: true },
    });
    const excludedClaimants = claimantsByFoundId.get(current.id) ?? new Set<string>();
    const allLostReporters = [...new Set(lostReports.flatMap((item) => item.reporterId ? [item.reporterId] : []))].filter((id) => !excludedClaimants.has(id));
    const alreadyEmailed = allLostReporters.length ? await prisma.notification.findMany({
      where: { itemId: current.id, channel: "EMAIL", template: "FOUND_ITEM_PHOTO_ALERT", status: { in: ["SENT", "QUEUED"] }, userId: { in: allLostReporters } },
      select: { userId: true },
    }) : [];
    const emailed = new Set(alreadyEmailed.map((notice) => notice.userId));
    const pendingLostReporters = allLostReporters.filter((id) => !emailed.has(id));
    const matchedReporters = [...highScoreByLostReporter.keys()].filter((id) => pendingLostReporters.includes(id));
    const otherReporters = pendingLostReporters.filter((id) => !highScoreByLostReporter.has(id));
    const attachment = photoAttachment(current);
    if (attachment.length && matchedReporters.length) await notifyUsers(matchedReporters, {
      title: "AI found a likely match for your lost item",
      message: "A new found-item report for “" + current.title + "” matched one of your active lost reports above the 60% threshold. The privacy-masked photo is attached. Review the match and submit an ownership claim; the item holder must still approve it.",
      href: "/dashboard#my-matches",
      template: "FOUND_ITEM_PHOTO_ALERT",
      attachments: attachment,
      attachmentsRequired: true,
      itemId: current.id,
    });
    if (attachment.length && otherReporters.length) await notifyUsers(otherReporters, {
      title: "A new found item was reported",
      message: "A Foundly member reported “" + current.title + "”. Its privacy-masked photo is attached. Check your reports and matches to see whether it may belong to you.",
      href: "/dashboard#my-matches",
      template: "FOUND_ITEM_PHOTO_ALERT",
      attachments: attachment,
      attachmentsRequired: true,
      itemId: current.id,
    });
  }

  // When a lost report arrives after the found report, send its best matched found
  // photo directly to the owner without exposing it to unrelated members.
  if (current.type === ItemType.LOST && current.reporterId && newlyNotifiedLostReporters.has(current.reporterId)) {
    const best = [...highScoreByLostReporter.values()].sort((a, b) => b.confidence - a.confidence)[0];
    const attachment = best ? photoAttachment(best.found) : [];
    if (best && attachment.length) await notifyUsers([current.reporterId], {
      title: "AI found a likely match for your lost item",
      message: "Foundly found a " + Math.round(best.confidence * 100) + "% likely match: “" + best.lost.title + "” and “" + best.found.title + "”. The privacy-masked found-item photo is attached. You can submit an ownership claim; the item holder must still approve it.",
      href: "/dashboard#my-matches",
      template: "FOUND_ITEM_PHOTO_ALERT",
      attachments: attachment,
      attachmentsRequired: true,
      itemId: best.found.id,
    });
  }
  return pairs.length;
}
