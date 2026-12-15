import { isIP } from "node:net";
import sharp from "sharp";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { extractSignatureInk } from "@/lib/signature-image";
import { notifyUsers } from "@/lib/notifications";
import { getHandoffAgreementArchive } from "@/lib/handoff-agreement-archive";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function numberField(form: FormData, field: string) {
  const value = String(form.get(field) ?? "").trim();
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function signingIp(request: Request) {
  const candidate = request.headers.get("x-real-ip")
    ?? request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",").at(0)?.trim();
  if (candidate && isIP(candidate.trim())) return candidate.trim();
  return process.env.NODE_ENV === "production" ? "Unavailable" : "127.0.0.1";
}

async function normalizeSignature(dataUrl: string) {
  const match = dataUrl.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error("SIGNATURE_INVALID");
  const input = Buffer.from(match[2], "base64");
  if (input.length > 1024 * 1024) throw new Error("SIGNATURE_TOO_LARGE");
  const normalized = await extractSignatureInk(input);
  return encryptPrivateText(normalized.toString("base64"));
}

async function normalizeReceiverPhoto(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > 4 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("PARTICIPANT_PHOTO_INVALID");
  const input = Buffer.from(await file.arrayBuffer());
  const metadata = await sharp(input).metadata();
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > 20_000_000) throw new Error("PARTICIPANT_PHOTO_INVALID");
  const normalized = await sharp(input).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  return { data: encryptPrivateText(normalized.toString("base64")), mime: "image/webp" };
}

export async function POST(request: Request, context: { params: Promise<{ agreementId: string }> }) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (user.role !== "ADMIN" && user.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Contact support before signing an agreement." }, { status: 403 });
  const { agreementId } = await context.params;
  let form: FormData;
  try { form = await request.formData(); } catch { return Response.json({ error: "Invalid signing form." }, { status: 400 }); }
  if (form.get("consent") !== "on") return Response.json({ error: "Review and accept the handoff record, IP capture, and optional location capture before signing." }, { status: 400 });
  const signatureDataUrl = String(form.get("signatureDataUrl") ?? "");
  const useSavedSignature = form.get("useSavedSignature") === "on";
  if (!signatureDataUrl && !useSavedSignature) return Response.json({ error: "Draw your signature or choose your saved profile signature." }, { status: 400 });

  const latitude = numberField(form, "latitude");
  const longitude = numberField(form, "longitude");
  const coordinateResult = z.object({ latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable() }).safeParse({ latitude, longitude });
  if (!coordinateResult.success || ((latitude === null) !== (longitude === null))) return Response.json({ error: "Location must include a valid latitude and longitude pair." }, { status: 400 });

  try {
    const current = await prisma.handoffAgreement.findUnique({ where: { id: agreementId } });
    if (!current || (current.giverUserId !== user.id && current.receiverUserId !== user.id)) return Response.json({ error: "Handoff record not found." }, { status: 404 });
    if (current.status !== "PENDING") return Response.json({ error: "This handoff record is no longer open for signatures." }, { status: 409 });
    const isGiver = current.giverUserId === user.id;
    if ((isGiver && current.giverSignedAt) || (!isGiver && current.receiverSignedAt)) return Response.json({ error: "Your signature is already recorded." }, { status: 409 });

    const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { profilePhotoEncrypted: true, profilePhotoMime: true, signatureEncrypted: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true } });
    if (!profile) return Response.json({ error: "Profile not found." }, { status: 404 });
    let signature: Buffer;
    if (signatureDataUrl) signature = await normalizeSignature(signatureDataUrl);
    else if (profile.signatureEncrypted) signature = Buffer.from(profile.signatureEncrypted);
    else return Response.json({ error: "No saved signature is available. Draw one on this page." }, { status: 400 });

    const participantPhoto = await normalizeReceiverPhoto(form.get("participantPhoto") ?? form.get("receiverPhoto"));
    if (isGiver && !current.giverPhotoEncrypted && !profile.profilePhotoEncrypted && !participantPhoto) return Response.json({ error: "Add a profile photo or upload a photo before signing so both parties appear in the agreement." }, { status: 400 });
    if (!isGiver && !current.receiverPhotoEncrypted && !profile.profilePhotoEncrypted && !participantPhoto) return Response.json({ error: "Add a receiver photo for the handoff PDF, or upload one here." }, { status: 400 });

    const profileAddress = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter((part) => typeof part === "string" && part.trim()).join(", ") || null;

    const signedAt = new Date();
    const ipEncrypted = encryptPrivateText(signingIp(request));
    const lat = coordinateResult.data.latitude;
    const lon = coordinateResult.data.longitude;
    const updateData = isGiver ? {
      giverSignatureEncrypted: Uint8Array.from(signature),
      giverPhotoEncrypted: Uint8Array.from(participantPhoto?.data ?? profile.profilePhotoEncrypted ?? current.giverPhotoEncrypted ?? new Uint8Array()),
      giverPhotoMime: participantPhoto?.mime ?? profile.profilePhotoMime ?? current.giverPhotoMime,
      giverPhoneSnapshot: profile.phone,
      giverAddressSnapshot: profileAddress,
      giverIpEncrypted: Uint8Array.from(ipEncrypted),
      giverLatitude: lat,
      giverLongitude: lon,
      giverSignedAt: signedAt,
      giverConsentAt: signedAt,
    } : {
      receiverSignatureEncrypted: Uint8Array.from(signature),
      receiverPhotoEncrypted: current.receiverPhotoEncrypted ?? (participantPhoto?.data ? Uint8Array.from(participantPhoto.data) : profile.profilePhotoEncrypted),
      receiverPhotoMime: current.receiverPhotoMime ?? participantPhoto?.mime ?? profile.profilePhotoMime,
      receiverPhoneSnapshot: profile.phone,
      receiverAddressSnapshot: profileAddress,
      receiverIpEncrypted: Uint8Array.from(ipEncrypted),
      receiverLatitude: lat,
      receiverLongitude: lon,
      receiverSignedAt: signedAt,
      receiverConsentAt: signedAt,
    };

    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.handoffAgreement.findUnique({ where: { id: agreementId } });
      if (!fresh || fresh.status !== "PENDING") throw new Error("AGREEMENT_CLOSED");
      if ((isGiver && fresh.giverSignedAt) || (!isGiver && fresh.receiverSignedAt)) throw new Error("ALREADY_SIGNED");
      const otherHasSigned = isGiver ? Boolean(fresh.receiverSignedAt) : Boolean(fresh.giverSignedAt);
      const agreement = await tx.handoffAgreement.update({
        where: { id: agreementId },
        data: { ...updateData, status: otherHasSigned ? "COMPLETED" : "PENDING", completedAt: otherHasSigned ? signedAt : null },
        select: { id: true, status: true, completedAt: true },
      });
      if (otherHasSigned) {
        const dispatch = await tx.deliveryDispatch.findUnique({ where: { agreementId }, select: { id: true, mode: true } });
        if (dispatch?.mode === "IN_PERSON") {
          await tx.deliveryDispatch.update({ where: { id: dispatch.id }, data: { status: "DELIVERED", deliveredAt: signedAt } });
          await tx.item.updateMany({ where: { id: { in: [fresh.lostItemId, fresh.foundItemId] } }, data: { status: "RETURNED" } });
          await tx.match.updateMany({ where: { lostItemId: fresh.lostItemId, foundItemId: fresh.foundItemId }, data: { status: "CONFIRMED" } });
        }
      }
      return agreement;
    });
    const notifiedUsers = updated.status === "COMPLETED" ? [current.giverUserId, current.receiverUserId] : [isGiver ? current.receiverUserId : current.giverUserId];
    const notificationMessage = updated.status === "COMPLETED" ? "Both participants signed the handoff record. The private agreement PDF is ready." : "The other participant signed the handoff record. Please review and sign from your dashboard.";
    const attachments: { filename: string; content: Uint8Array; contentType: string }[] = [];
    if (updated.status === "COMPLETED") {
      try {
        const archived = await getHandoffAgreementArchive(agreementId);
        attachments.push({ filename: `foundly-handoff-${agreementId}.pdf`, content: archived.bytes, contentType: "application/pdf" });
      } catch (error) {
        console.error("Handoff PDF email attachment could not be prepared", { errorName: error instanceof Error ? error.name : "UnknownError" });
      }
    }
    await Promise.allSettled([notifyUsers(notifiedUsers, { title: updated.status === "COMPLETED" ? "Handoff agreement complete" : "A participant signed the handoff", message: notificationMessage, href: "/dashboard#my-handoffs", template: updated.status === "COMPLETED" ? "HANDOFF_COMPLETED" : "HANDOFF_PARTICIPANT_SIGNED", attachments, attachmentsRequired: updated.status === "COMPLETED" })]);
    return Response.json({ agreement: updated });
  } catch (error) {
    if (error instanceof Error && ["SIGNATURE_INVALID", "SIGNATURE_EMPTY"].includes(error.message)) return Response.json({ error: "That signature image must contain visible ink." }, { status: 415 });
    if (error instanceof Error && error.message === "SIGNATURE_TOO_LARGE") return Response.json({ error: "Signature image must be 1 MB or smaller." }, { status: 413 });
    if (error instanceof Error && error.message === "PARTICIPANT_PHOTO_INVALID") return Response.json({ error: "Participant photo must be a valid JPG, PNG, or WebP under 4 MB." }, { status: 415 });
    if (error instanceof Error && ["AGREEMENT_CLOSED", "ALREADY_SIGNED"].includes(error.message)) return Response.json({ error: "This handoff record has already changed. Refresh and try again." }, { status: 409 });
    return Response.json({ error: "The signature could not be saved. Check the encryption key and database connection." }, { status: 503 });
  }
}
