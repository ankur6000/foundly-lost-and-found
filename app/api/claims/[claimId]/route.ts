import { randomBytes } from "node:crypto";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { emailCourierDispatch } from "@/lib/courier-email";
import { bookCourierShipment } from "@/lib/courier-provider";
import { notifyUsers } from "@/lib/notifications";
import { formatAddress, distanceMeters } from "@/lib/location";
import { checkThunderstormRisk } from "@/lib/weather-risk";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const DecisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]), courierConsent: z.boolean().optional().default(false) });

function dispatchNotification(userId: string, email: string, title: string, message: string, href: string, template: string) {
  return { userId, itemId: null, matchId: null, channel: "PUSH" as const, status: "SENT" as const, destination: email, title, message, href, template, sentAt: new Date() };
}

export async function PATCH(request: Request, context: { params: Promise<{ claimId: string }> }) {
  const actor = await getAuthUser();
  if (!actor) return Response.json({ error: "Sign in to review this claim." }, { status: 401 });
  if (actor.role !== "ADMIN" && actor.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Reply to any administrator message or contact support before reviewing claims." }, { status: 403 });
  const { claimId } = await context.params;
  const parsed = DecisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose approve or reject." }, { status: 400 });

  try {
    const pending = await prisma.claim.findUnique({
      where: { id: claimId },
      select: {
        id: true, status: true, itemId: true, claimantId: true, matchId: true, expiresAt: true, claimantCourierConsentAt: true,
        claimantFaceEncrypted: true, claimantFaceMime: true, faceSimilarity: true, faceVerifiedAt: true, faceLivenessAt: true, claimantFaceConsentAt: true,
        item: { select: { id: true, title: true, type: true, status: true, reporterId: true, publicImageData: true, publicImageMime: true, latitude: true, longitude: true, locationLabel: true, locationSource: true } },
        match: { select: { id: true, lostItem: { select: { id: true, title: true, type: true, reporterId: true, publicImageData: true, publicImageMime: true, latitude: true, longitude: true, locationLabel: true, locationSource: true } } } },
        claimant: { select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true } },
      },
    });
    if (!pending || pending.status !== "PENDING" || !pending.claimantId || !pending.claimant || pending.item.type !== "FOUND" || pending.item.reporterId !== actor.id || pending.match.lostItem.reporterId !== pending.claimantId) {
      return Response.json({ error: "This claim is no longer available for review." }, { status: 404 });
    }
    if (["RETURNED", "CLOSED"].includes(pending.item.status)) {
      return Response.json({ error: "This item has already been delivered. No claim action is allowed." }, { status: 409 });
    }
    if (pending.expiresAt <= new Date()) {
      await prisma.$transaction(async (tx) => {
        await tx.claim.update({ where: { id: pending.id }, data: { status: "EXPIRED", claimantFaceEncrypted: null, claimantFaceMime: null } });
        const remaining = await tx.claim.count({ where: { itemId: pending.itemId, status: "PENDING", expiresAt: { gt: new Date() } } });
        if (!remaining) {
          await tx.item.updateMany({ where: { id: pending.itemId, status: "CLAIM_PENDING" }, data: { status: "SEARCHING" } });
          await tx.match.updateMany({ where: { id: pending.matchId, status: "CLAIMED" }, data: { status: "EXPIRED" } });
        }
      });
      return Response.json({ error: "This claim has expired and can no longer be approved." }, { status: 410 });
    }
    const lost = pending.match.lostItem;
    const found = pending.item;
    const courierDistance = distanceMeters(found, lost);
    // A thunderstorm at either reported location overrides the normal distance
    // rule. The forecast is checked only when the item holder approves, after
    // both parties have already consented to courier address sharing.
    const stormRisk = parsed.data.decision === "APPROVE"
      ? await checkThunderstormRisk([
          { label: "found-item location", latitude: found.latitude, longitude: found.longitude },
          { label: "lost-item location", latitude: lost.latitude, longitude: lost.longitude },
        ])
      : { thunderstormLocations: [], checkedLocations: 0, unavailableLocations: 0 };
    const stormCourierRequired = stormRisk.thunderstormLocations.length > 0;
    const mode = stormCourierRequired || courierDistance === null || courierDistance >= 100 ? "COURIER" : "IN_PERSON";
    if (parsed.data.decision === "APPROVE" && (!pending.claimantFaceEncrypted || pending.claimantFaceMime !== "image/jpeg" || pending.faceSimilarity === null || pending.faceSimilarity < 0.5 || !pending.faceVerifiedAt || !pending.faceLivenessAt || !pending.claimantFaceConsentAt)) {
      return Response.json({ error: "This claim has no completed live face verification. Ask the claimant to submit a new claim after completing the face check." }, { status: 409 });
    }
    if (mode === "COURIER" && !pending.claimantCourierConsentAt) return Response.json({ error: "The claimant must approve courier address sharing before the courier route can be created." }, { status: 400 });

    if (parsed.data.decision === "REJECT") {
      await prisma.$transaction(async (tx) => {
        await tx.claim.update({ where: { id: pending.id }, data: { status: "REJECTED", claimantFaceEncrypted: null, claimantFaceMime: null } });
        const otherPending = await tx.claim.count({ where: { itemId: found.id, status: "PENDING" } });
        if (!otherPending) {
          await tx.match.update({ where: { id: pending.matchId }, data: { status: "REJECTED" } });
          await tx.item.updateMany({ where: { id: found.id, status: "CLAIM_PENDING" }, data: { status: "SEARCHING" } });
        }
        await tx.notification.create({ data: dispatchNotification(pending.claimantId!, pending.claimant!.email, "Claim not approved", `The finder could not confirm your claim for “${found.title}”. You can review your report and submit more identifying details if needed.`, "/dashboard#my-claims", "ITEM_CLAIM_REJECTED") });
      });
      await notifyUsers([pending.claimantId], { title: "Claim not approved", message: `The finder could not confirm your claim for “${found.title}”. You can review your report and submit more identifying details if needed.`, fieldsUpdated: ["Claim status"], href: "/dashboard#my-claims", template: "ITEM_CLAIM_REJECTED", inApp: false }).catch(() => undefined);
      return Response.json({ ok: true, decision: "REJECTED" });
    }

    const finder = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true },
    });
    if (!finder) return Response.json({ error: "Finder profile is unavailable." }, { status: 404 });
    const finderProfileAddress = formatAddress(finder);
    const finderAddress = mode === "COURIER" ? finderProfileAddress : found.locationLabel || finderProfileAddress;
    const claimantAddress = formatAddress(pending.claimant);
    if (mode === "COURIER" && !parsed.data.courierConsent) return Response.json({ error: "Confirm that the saved pickup and delivery addresses can be shared with the courier before approving." }, { status: 400 });
    if (mode === "COURIER" && (!finderProfileAddress || !claimantAddress)) return Response.json({ error: "Courier delivery needs both members to save a complete street address first." }, { status: 400 });

    const result = await prisma.$transaction(async (tx) => {
      const fresh = await tx.claim.findUnique({ where: { id: pending.id }, select: { id: true, status: true, claimantId: true, itemId: true, matchId: true, claimantFaceEncrypted: true, claimantFaceMime: true, faceSimilarity: true, faceVerifiedAt: true, faceLivenessAt: true, claimantFaceConsentAt: true } });
      if (!fresh || fresh.status !== "PENDING") throw new Error("CLAIM_ALREADY_REVIEWED");
      if (!fresh.claimantFaceEncrypted || fresh.claimantFaceMime !== "image/jpeg" || fresh.faceSimilarity === null || fresh.faceSimilarity < 0.5 || !fresh.faceVerifiedAt || !fresh.faceLivenessAt || !fresh.claimantFaceConsentAt) throw new Error("FACE_CHECK_MISSING");
      const alreadyApproved = await tx.claim.findFirst({ where: { itemId: found.id, status: "APPROVED" }, select: { id: true } });
      if (alreadyApproved) throw new Error("ITEM_ALREADY_CLAIMED");

      const courierCandidates = mode === "COURIER" ? await tx.courier.findMany({ where: { isActive: true }, orderBy: [{ routingRank: "asc" }, { rating: "desc" }], take: 5 }) : [];
      let assignedCourier = null as (typeof courierCandidates)[number] | null;
      if (courierCandidates.length) {
        const openLoads = await tx.deliveryDispatch.groupBy({ by: ["courierId"], where: { courierId: { in: courierCandidates.map((courier) => courier.id) }, status: { in: ["QUEUED", "DISPATCHED", "PICKED_UP", "IN_TRANSIT"] } }, _count: { _all: true } });
        const loadById = new Map(openLoads.map((row) => [row.courierId, row._count._all]));
        assignedCourier = [...courierCandidates].sort((a, b) => (loadById.get(a.id) ?? 0) - (loadById.get(b.id) ?? 0) || a.routingRank - b.routingRank || b.rating - a.rating)[0];
      }

      const trackingCode = `FD-${randomBytes(5).toString("hex").toUpperCase()}`;
      const handoffLocation = mode === "IN_PERSON" ? found.locationLabel || lost.locationLabel || "Agreed nearby public meeting place" : `Courier delivery · ${trackingCode}`;
      const agreement = await tx.handoffAgreement.create({
        data: {
          lostItemId: lost.id,
          foundItemId: found.id,
          claimId: pending.id,
          createdByUserId: actor.id,
          giverUserId: actor.id,
          receiverUserId: pending.claimantId!,
          giverNameSnapshot: finder.name || finder.email,
          giverEmailSnapshot: finder.email,
          receiverNameSnapshot: pending.claimant!.name || pending.claimant!.email,
          receiverEmailSnapshot: pending.claimant!.email,
          lostItemTitleSnapshot: lost.title,
          foundItemTitleSnapshot: found.title,
          lostPhotoSnapshot: lost.publicImageData ? Uint8Array.from(lost.publicImageData) : null,
          lostPhotoSnapshotMime: lost.publicImageMime,
          foundPhotoSnapshot: found.publicImageData ? Uint8Array.from(found.publicImageData) : null,
          foundPhotoSnapshotMime: found.publicImageMime,
          receiverPhotoEncrypted: Uint8Array.from(fresh.claimantFaceEncrypted),
          receiverPhotoMime: fresh.claimantFaceMime,
          handoffLocationLabel: handoffLocation,
          handoffLatitude: mode === "IN_PERSON" ? found.latitude : null,
          handoffLongitude: mode === "IN_PERSON" ? found.longitude : null,
          handoffLocationSource: mode === "IN_PERSON" ? found.locationSource : null,
        },
        select: { id: true },
      });
      const dispatch = await tx.deliveryDispatch.create({
        data: {
          claimId: pending.id,
          agreementId: agreement.id,
          courierId: assignedCourier?.id ?? null,
          mode,
          status: mode === "IN_PERSON" ? "READY_FOR_PICKUP" : "QUEUED",
          distanceM: courierDistance,
          trackingCode,
          courierCandidates: courierCandidates.map((courier) => ({ id: courier.id, name: courier.name, company: courier.company, routingRank: courier.routingRank, rating: courier.rating })),
          courierNameSnapshot: assignedCourier?.name ?? null,
          courierCompanySnapshot: assignedCourier?.company ?? null,
          courierEmailSnapshot: assignedCourier?.email ?? null,
          courierPhoneSnapshot: assignedCourier?.phone ?? null,
          courierAddressSnapshot: assignedCourier ? [assignedCourier.addressLine1, assignedCourier.addressLine2, assignedCourier.city, assignedCourier.region, assignedCourier.postalCode, assignedCourier.country].filter(Boolean).join(", ") : null,
          pickupNameSnapshot: finder.name || finder.email,
          pickupPhoneSnapshot: finder.phone,
          pickupAddressSnapshot: mode === "COURIER" ? finderAddress : handoffLocation,
          deliveryNameSnapshot: pending.claimant!.name || pending.claimant!.email,
          deliveryPhoneSnapshot: pending.claimant!.phone,
          deliveryAddressSnapshot: mode === "COURIER" ? claimantAddress : handoffLocation,
          pickupLatitude: found.latitude,
          pickupLongitude: found.longitude,
          deliveryLatitude: mode === "COURIER" ? pending.claimant!.latitude : found.latitude,
          deliveryLongitude: mode === "COURIER" ? pending.claimant!.longitude : found.longitude,
          dispatchedAt: null,
        },
        select: { id: true, mode: true, status: true, trackingCode: true, providerAwb: true, trackingUrl: true, courierId: true },
      });
      await tx.dispatchStatusEvent.create({ data: { dispatchId: dispatch.id, status: dispatch.status, actorId: actor.id, note: mode === "COURIER" ? stormCourierRequired ? `Courier route required because a thunderstorm is active near the ${stormRisk.thunderstormLocations.join(" and ")}; distance rules are overridden.` : courierDistance !== null && courierDistance > 500_000 ? "Route is over 500 km; administrator review is required before carrier booking." : "Courier collection receipt created; awaiting a carrier booking confirmation." : "In-person collection receipt created." } });
      await tx.claim.update({ where: { id: pending.id }, data: { status: "APPROVED", verifiedAt: new Date(), reviewerCourierConsentAt: mode === "COURIER" ? new Date() : null, claimantFaceEncrypted: null, claimantFaceMime: null } });
      await tx.match.update({ where: { id: pending.matchId }, data: { status: "CONFIRMED" } });
      await tx.item.updateMany({ where: { id: { in: [found.id, lost.id] }, status: { in: ["SEARCHING", "AI_MATCHED", "CLAIM_PENDING"] } }, data: { status: "CLAIM_PENDING" } });
      const otherClaims = await tx.claim.findMany({ where: { itemId: found.id, id: { not: pending.id }, status: "PENDING" }, select: { id: true, claimantId: true, claimant: { select: { email: true } } } });
      if (otherClaims.length) {
        await tx.claim.updateMany({ where: { id: { in: otherClaims.map((claim) => claim.id) } }, data: { status: "REJECTED", claimantFaceEncrypted: null, claimantFaceMime: null } });
        for (const other of otherClaims) if (other.claimantId && other.claimant) await tx.notification.create({ data: dispatchNotification(other.claimantId, other.claimant.email, "Another claim was approved", `The finder approved a different ownership claim for “${found.title}”.`, "/dashboard#my-claims", "ITEM_CLAIM_CLOSED") });
      }
      await tx.notification.createMany({ data: [
        dispatchNotification(pending.claimantId!, pending.claimant!.email, "Your claim was approved", `The finder approved your claim for “${found.title}”. The handoff agreement was created; review and sign it from your dashboard. Your collection receipt is ready.`, "/dashboard#my-handoffs", "ITEM_CLAIM_APPROVED"),
        dispatchNotification(actor.id, finder.email, "Claim approved and handoff created", `You approved the ownership claim for “${found.title}”. Both participants can review and sign the handoff agreement from their dashboards.`, "/dashboard#my-handoffs", "ITEM_CLAIM_APPROVED_BY_FINDER"),
      ] });
      return { agreement, dispatch, courier: assignedCourier, pickupAddress: finderAddress, deliveryAddress: claimantAddress, otherClaimantIds: otherClaims.flatMap((claim) => claim.claimantId ? [claim.claimantId] : []) };
    });

    await Promise.allSettled([
      notifyUsers([pending.claimantId], { title: "Your claim was approved", message: `The finder approved your claim for “${found.title}”. The handoff agreement and collection receipt are ready in your dashboard.`, fieldsUpdated: ["Claim status", "Handoff agreement", "Collection receipt"], href: "/dashboard#my-handoffs", template: "ITEM_CLAIM_APPROVED", inApp: false }),
      notifyUsers([actor.id], { title: "Claim approved and handoff created", message: `You approved the ownership claim for “${found.title}”. Both participants can review and sign the handoff agreement from their dashboards.`, fieldsUpdated: ["Claim status", "Handoff agreement"], href: "/dashboard#my-handoffs", template: "ITEM_CLAIM_APPROVED_BY_FINDER", inApp: false }),
      ...result.otherClaimantIds.map((claimantId) => notifyUsers([claimantId], { title: "Another claim was approved", message: `The finder approved a different ownership claim for “${found.title}”.`, fieldsUpdated: ["Claim status"], href: "/dashboard#my-claims", template: "ITEM_CLAIM_CLOSED", inApp: false })),
    ]);
    let dispatch = result.dispatch;
    if (dispatch.mode === "COURIER") {
      const withinAutoRange = stormCourierRequired || (courierDistance !== null && courierDistance >= 100 && courierDistance <= 500000);
      let reason = !stormCourierRequired && courierDistance !== null && courierDistance > 500000
        ? "Route exceeds the 500 km automatic booking range; administrator review is required."
        : !result.courier ? "No active courier partner is available; add a courier in Admin."
        : !withinAutoRange ? "Route distance is unavailable or under 100 m; administrator review is required."
        : "Carrier booking is not configured; the handoff remains queued.";
      const booking = withinAutoRange && result.courier
        ? await bookCourierShipment({
            dispatchId: result.dispatch.id,
            foundlyReference: result.dispatch.trackingCode,
            courierId: result.courier.id,
            courierCompany: result.courier.company,
            serviceEmail: result.courier.email,
            itemTitle: found.title,
            pickup: { name: finder.name || finder.email, phone: finder.phone, address: result.pickupAddress, latitude: found.latitude, longitude: found.longitude },
            delivery: { name: pending.claimant!.name || pending.claimant!.email, phone: pending.claimant!.phone, address: result.deliveryAddress, latitude: pending.claimant!.latitude, longitude: pending.claimant!.longitude },
          })
        : { booked: false as const, reason };
      if (booking.booked) {
        const dispatchedAt = new Date();
        dispatch = await prisma.deliveryDispatch.update({
          where: { id: result.dispatch.id },
          data: { status: "DISPATCHED", providerAwb: booking.awb, trackingUrl: booking.trackingUrl, dispatchedAt, adminNote: null },
          select: { id: true, mode: true, status: true, trackingCode: true, providerAwb: true, trackingUrl: true, courierId: true },
        });
        await prisma.dispatchStatusEvent.create({ data: { dispatchId: dispatch.id, status: "DISPATCHED", note: "Carrier confirmed the shipment booking and returned AWB " + booking.awb + "." } });
        await Promise.allSettled([
          notifyUsers([pending.claimantId], { title: "Courier shipment dispatched", message: "The approved handoff for “" + found.title + "” has been booked with " + result.courier!.company + ". Carrier AWB: " + booking.awb + (booking.trackingUrl ? ". Track the shipment: " + booking.trackingUrl : "") + ".", fieldsUpdated: ["Courier status", "Carrier AWB"], href: "/dashboard#my-dispatches", template: "COURIER_SHIPMENT_DISPATCHED", itemId: found.id }),
          notifyUsers([actor.id], { title: "Courier shipment dispatched", message: "The handoff for “" + found.title + "” has a carrier-confirmed AWB: " + booking.awb + (booking.trackingUrl ? ". Track the shipment: " + booking.trackingUrl : "") + ".", fieldsUpdated: ["Courier status", "Carrier AWB"], href: "/dashboard#my-dispatches", template: "COURIER_SHIPMENT_DISPATCHED", itemId: found.id }),
        ]);
      } else {
        reason = booking.reason;
        await prisma.deliveryDispatch.update({ where: { id: result.dispatch.id }, data: { adminNote: reason } });
        await prisma.dispatchStatusEvent.create({ data: { dispatchId: result.dispatch.id, status: "QUEUED", note: reason } });
        if (withinAutoRange && result.courier) await emailCourierDispatch({ email: result.courier.email, name: result.courier.name, company: result.courier.company, trackingCode: result.dispatch.trackingCode, pickupAddress: result.pickupAddress, deliveryAddress: result.deliveryAddress, itemTitle: found.title });
        const admins = await prisma.user.findMany({ where: { role: "ADMIN", accountStatus: "ACTIVE" }, select: { id: true } });
        if (admins.length) await notifyUsers(admins.map((member) => member.id), { title: "Courier booking needs attention", message: reason + " Foundly reference: " + result.dispatch.trackingCode + ".", fieldsUpdated: ["Courier booking"], href: "/admin#dispatches", template: "COURIER_BOOKING_REVIEW", itemId: found.id });
      }
    }
    return Response.json({ ok: true, decision: "APPROVED", mode: dispatch.mode, agreementId: result.agreement.id, dispatch: { ...dispatch, receiptUrl: "/api/dispatches/" + dispatch.id + "/receipt" } });
  } catch (error) {
    if (error instanceof Error && error.message === "CLAIM_ALREADY_REVIEWED") return Response.json({ error: "This claim has already been reviewed." }, { status: 409 });
    if (error instanceof Error && error.message === "ITEM_ALREADY_CLAIMED") return Response.json({ error: "This found item already has an approved claim." }, { status: 409 });
    if (error instanceof Error && error.message === "FACE_CHECK_MISSING") return Response.json({ error: "This claim has no valid live face verification. Ask the claimant to submit a new claim." }, { status: 409 });
    return Response.json({ error: "The claim decision could not be saved. Check the MongoDB connection and courier setup." }, { status: 503 });
  }
}
