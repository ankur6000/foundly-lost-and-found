import { createHash } from "node:crypto";
import { decryptPrivateText, encryptPrivateText } from "@/lib/encryption";
import { generateHandoffAgreementPdf } from "@/lib/handoff-agreement-pdf";
import { prisma } from "@/lib/prisma";
import { formatISTDate } from "@/lib/time-format";

const itemFields = {
  title: true, description: true, category: true, brand: true, color: true, distinguishingMarks: true,
  condition: true, modelNumber: true, serialNumberEncrypted: true, eventDate: true, locationLabel: true,
} as const;

/** Returns the exact encrypted agreement copy archived for admin and participant delivery. */
export async function getHandoffAgreementArchive(agreementId: string) {
  const agreement = await prisma.handoffAgreement.findUnique({ where: { id: agreementId } });
  if (!agreement) throw new Error("HANDOFF_NOT_FOUND");
  if (agreement.status !== "COMPLETED" || !agreement.giverSignedAt || !agreement.receiverSignedAt) throw new Error("HANDOFF_NOT_COMPLETE");

  if (agreement.agreementPdfEncrypted) {
    return {
      bytes: Buffer.from(decryptPrivateText(agreement.agreementPdfEncrypted), "base64"),
      sha256: agreement.agreementPdfSha256,
      generatedAt: agreement.agreementPdfGeneratedAt,
    };
  }

  const [lost, found] = await Promise.all([
    prisma.item.findUnique({ where: { id: agreement.lostItemId }, select: itemFields }),
    prisma.item.findUnique({ where: { id: agreement.foundItemId }, select: itemFields }),
  ]);
  const bytes = Buffer.from(await generateHandoffAgreementPdf(agreement, { lost, found }));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const generatedAt = new Date();
  const encrypted = encryptPrivateText(bytes.toString("base64"));

  await prisma.handoffAgreement.updateMany({
    where: { id: agreementId, agreementPdfEncrypted: null },
    data: { agreementPdfEncrypted: Uint8Array.from(encrypted), agreementPdfSha256: sha256, agreementPdfGeneratedAt: generatedAt },
  });

  // Read the winning copy in case two requests attempted the first archive together.
  const archived = await prisma.handoffAgreement.findUnique({
    where: { id: agreementId },
    select: { agreementPdfEncrypted: true, agreementPdfSha256: true, agreementPdfGeneratedAt: true },
  });
  if (!archived?.agreementPdfEncrypted) throw new Error("HANDOFF_ARCHIVE_FAILED");
  return {
    bytes: Buffer.from(decryptPrivateText(archived.agreementPdfEncrypted), "base64"),
    sha256: archived.agreementPdfSha256,
    generatedAt: archived.agreementPdfGeneratedAt,
  };
}

export async function getHandoffAgreementPhotoRevision(agreementId: string) {
  const agreement = await prisma.handoffAgreement.findUnique({ where: { id: agreementId } });
  if (!agreement) throw new Error("HANDOFF_NOT_FOUND");
  if (agreement.status !== "COMPLETED" || !agreement.giverSignedAt || !agreement.receiverSignedAt) throw new Error("HANDOFF_NOT_COMPLETE");

  const [lost, found, giver, claimant] = await Promise.all([
    prisma.item.findUnique({ where: { id: agreement.lostItemId }, select: itemFields }),
    prisma.item.findUnique({ where: { id: agreement.foundItemId }, select: itemFields }),
    prisma.user.findUnique({
      where: { id: agreement.giverUserId },
      select: { profilePhotoEncrypted: true, profilePhotoMime: true },
    }),
    prisma.user.findUnique({
      where: { id: agreement.receiverUserId },
      select: { profilePhotoEncrypted: true, profilePhotoMime: true },
    }),
  ]);
  const selectParticipantPhoto = (
    profileBytes: Uint8Array | null,
    profileMime: string | null,
    savedBytes: Uint8Array | null,
    savedMime: string | null,
  ) => {
    if (profileBytes?.length && profileMime) return { bytes: profileBytes, mime: profileMime, source: "profile" as const };
    if (savedBytes?.length && savedMime) return { bytes: savedBytes, mime: savedMime, source: "saved" as const };
    return null;
  };
  const giverPhoto = selectParticipantPhoto(giver?.profilePhotoEncrypted ?? null, giver?.profilePhotoMime ?? null, agreement.giverPhotoEncrypted, agreement.giverPhotoMime);
  const claimantPhoto = selectParticipantPhoto(claimant?.profilePhotoEncrypted ?? null, claimant?.profilePhotoMime ?? null, agreement.receiverPhotoEncrypted, agreement.receiverPhotoMime);
  if (!giverPhoto) throw new Error("HANDOFF_GIVER_PHOTO_NOT_FOUND");
  if (!claimantPhoto) throw new Error("HANDOFF_CLAIMANT_PHOTO_NOT_FOUND");

  const addedProfiles = [
    ...(giverPhoto.source === "profile" ? ["Party A"] : []),
    ...(claimantPhoto.source === "profile" ? ["Party B"] : []),
  ];
  const photoChange = addedProfiles.length ? `Used current profile photo${addedProfiles.length === 1 ? "" : "s"} for ${addedProfiles.join(" and ")}` : "Used both saved handoff photos";
  const revisionNote = `REVISED COPY - ${photoChange} ${formatISTDate(new Date())} IST.`;
  const revisedAgreement = {
    ...agreement,
    giverPhotoEncrypted: Uint8Array.from(giverPhoto.bytes),
    giverPhotoMime: giverPhoto.mime,
    receiverPhotoEncrypted: Uint8Array.from(claimantPhoto.bytes),
    receiverPhotoMime: claimantPhoto.mime,
  };
  const bytes = Buffer.from(await generateHandoffAgreementPdf(revisedAgreement, { lost, found }, { revisionNote }));
  return {
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    generatedAt: new Date(),
  };
}
