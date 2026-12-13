import { getAuthUser } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { notifyUsers } from "@/lib/notifications";
import { scanIdentityDocumentName } from "@/lib/name-document-ocr";
import { generateNameChangeConfirmationPdf, readEncryptedNameChangePhoto, readEncryptedNameChangeSignature } from "@/lib/name-change-confirmation-pdf";
import { buildNameChangeAcknowledgment } from "@/lib/name-change-acknowledgment";
import { createEmailReferenceNumber } from "@/lib/platform-email";
import { prisma } from "@/lib/prisma";
import sharp from "sharp";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const requests = await prisma.nameChangeRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, currentName: true, proposedName: true, extractedName: true, documentMime: true, status: true, reviewerNote: true, createdAt: true, reviewedAt: true } });
  return Response.json({ requests });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  let form: FormData;
  try { form = await request.formData(); } catch { return Response.json({ error: "Invalid name-change form." }, { status: 400 }); }
  const requestedName = String(form.get("proposedName") ?? "").trim();
  const confirmedOcrName = String(form.get("confirmedOcrName") ?? "").trim();
  const manualReviewRequested = String(form.get("manualReviewRequested") ?? "") === "true";
  const file = form.get("identityDocument");
  const pdfPassword = String(form.get("documentPassword") || "");
  if (requestedName.length > 100 || confirmedOcrName.length > 100 || !(file instanceof File) || !file.size) return Response.json({ error: "Upload an ID document and enter a name only if OCR cannot read it." }, { status: 400 });
  if (file.size > 8 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) return Response.json({ error: "Upload a PDF, JPG, PNG, or WebP ID image under 8 MB." }, { status: 415 });
  if (pdfPassword.length > 128) return Response.json({ error: "The PDF password is too long." }, { status: 400 });
  const original = Buffer.from(await file.arrayBuffer());
  try {
    if (file.type === "application/pdf") {
      if (!original.subarray(0, 5).equals(Buffer.from("%PDF-"))) return Response.json({ error: "The PDF file could not be validated." }, { status: 415 });
    } else {
      const metadata = await sharp(original).metadata();
      if (!metadata.width || !metadata.height || metadata.width * metadata.height > 20_000_000) return Response.json({ error: "The ID image could not be validated." }, { status: 415 });
    }
    const current = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, signatureEncrypted: true, profilePhotoEncrypted: true } });
    if (!current) return Response.json({ error: "Profile not found." }, { status: 404 });
    let extractedName: string | null = null;
    let ocrConfidence = 0;
    try {
      const ocr = await scanIdentityDocumentName(file, file.type === "application/pdf" ? pdfPassword : undefined);
      if (ocr?.fullName) { extractedName = ocr.fullName; ocrConfidence = ocr.confidence; }
    } catch (error) {
      if (error && typeof error === "object" && (error as { name?: unknown }).name === "PasswordException") {
        const code = (error as { code?: unknown }).code;
        return Response.json({ error: code === 2 ? "The PDF password was not accepted. Verify the password and resubmit." : "This PDF is password-protected. Enter its PDF password and resubmit." }, { status: 422 });
      }
      console.error("Name change verification OCR failed; queuing manual review", error instanceof Error ? { name: error.name, message: error.message.slice(0, 180) } : "unknown error");
    }
    // A confident name read from the uploaded ID is authoritative. This fixes
    // wrong or mistyped names instead of comparing OCR against the bad input.
    const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    const confirmedNameMismatch = Boolean(confirmedOcrName && extractedName && normalizeName(confirmedOcrName) !== normalizeName(extractedName));
    const autoVerified = Boolean(!manualReviewRequested && !confirmedNameMismatch && extractedName && ocrConfidence >= 0.82);
    const proposedName = manualReviewRequested || confirmedNameMismatch ? requestedName : extractedName && ocrConfidence >= 0.55 ? extractedName : requestedName;
    if (proposedName.length < 2) return Response.json({ error: "We could not read a name from this document. Upload a clearer PDF or image, or enter the new name and submit it for administrator review." }, { status: 422 });
    const nameCorrectedByOcr = Boolean(!manualReviewRequested && extractedName && extractedName.trim().toLocaleLowerCase() !== requestedName.trim().toLocaleLowerCase());
    const reviewNote = autoVerified
      ? nameCorrectedByOcr ? "High-confidence ID OCR verified the name and replaced the member-entered text." : "High-confidence ID OCR verified the requested name."
      : confirmedNameMismatch ? `The member confirmed "${confirmedOcrName}" from the initial scan, but the submission scan read "${extractedName || "no name"}". Administrator verification is required.`
      : manualReviewRequested ? `The member edited the OCR name to "${requestedName}" and requested administrator review. OCR read "${extractedName || "no name"}" (${Math.round(ocrConfidence * 100)}% confidence).`
        : extractedName ? `OCR read "${extractedName}" (${Math.round(ocrConfidence * 100)}% confidence); administrator verification is required.` : "Automated OCR could not confidently read the ID name; administrator verification is required.";
    const documentEncrypted = encryptPrivateText(original.toString("base64"));
    const referenceNumber = createEmailReferenceNumber();
    const record = await prisma.nameChangeRequest.create({
      data: { id: referenceNumber, userId: user.id, currentName: current.name || user.name || "", proposedName, extractedName, documentEncrypted: Uint8Array.from(documentEncrypted), documentMime: file.type, status: autoVerified ? "APPROVED" : "PENDING_MANUAL", reviewedAt: autoVerified ? new Date() : null, reviewerNote: reviewNote },
      select: { id: true, status: true, extractedName: true, proposedName: true },
    });
    if (autoVerified) await prisma.user.update({ where: { id: user.id }, data: { name: proposedName } });
    else {
      const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
      await notifyUsers(admins.map((admin) => admin.id), { title: "Name change needs ID review", message: "A member submitted a name change request that requires administrator review.", fieldsUpdated: ["Name change request"], href: "/admin#security", template: "NAME_CHANGE_REVIEW" });
    }
    const memberSignature = readEncryptedNameChangeSignature(current.signatureEncrypted);
    const memberPhoto = readEncryptedNameChangePhoto(current.profilePhotoEncrypted);
    const confirmationPdf = await generateNameChangeConfirmationPdf({
      requestId: record.id,
      previousName: current.name || user.name || "Not provided",
      requestedName: proposedName,
      status: autoVerified ? "Approved - name verified" : "Pending administrator review",
      createdAt: new Date(),
      note: autoVerified ? nameCorrectedByOcr ? "The name read from the identity document was used instead of the mistyped form entry." : "The requested name was verified against the identity document." : "The request was saved. An administrator will review the identity document before changing the account name.",
      profileSignature: memberSignature.bytes,
      profileSignatureOnFile: memberSignature.onFile,
      profilePhoto: memberPhoto.bytes,
      profilePhotoOnFile: memberPhoto.onFile,
    });
    const acknowledgment = buildNameChangeAcknowledgment({
      memberName: proposedName, previousName: current.name || user.name || "Not provided", requestedName: proposedName,
      status: autoVerified ? "Approved - name verified" : "Pending administrator review",
      note: autoVerified ? nameCorrectedByOcr ? "We read your name from the identity document and corrected the form entry before updating your profile." : "Your name was verified from the identity document and your profile was updated." : "Automatic OCR was uncertain. The request is waiting for administrator review; your current profile name remains unchanged.",
    });
    const email = await notifyUsers([user.id], {
      title: autoVerified ? "Your name was updated" : "Your name change request was received",
      message: acknowledgment.text,
      emailDetails: acknowledgment.details,
      emailSystemSignoff: acknowledgment.systemSignoff,
      fieldsUpdated: [autoVerified ? "Full name" : "Name change request status"],
      href: "/dashboard#my-profile",
      template: autoVerified ? "PROFILE_NAME_UPDATED" : "NAME_CHANGE_REVIEW_PENDING",
      referenceNumber,
      attachments: [{ filename: `foundly-name-change-${record.id}.pdf`, content: confirmationPdf, contentType: "application/pdf" }],
      attachmentsRequired: true,
    }).catch(() => ({ eligible: 1, sent: 0, queued: 0, failed: 1 }));
    return Response.json({ request: record, referenceNumber, autoVerified, email }, { status: 201 });
  } catch { return Response.json({ error: "Name-change request could not be secured and saved." }, { status: 503 }); }
}
