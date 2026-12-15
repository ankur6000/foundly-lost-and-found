import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatISTDateTime } from "@/lib/time-format";
import sharp from "sharp";
import { decryptPrivateText } from "@/lib/encryption";
import { extractSignatureInk } from "@/lib/signature-image";

export type RegistrationPdfProfile = {
  id: string; name: string | null; email: string; phone: string | null;
  addressLine1: string | null; addressLine2: string | null; city: string | null; region: string | null;
  postalCode: string | null; country: string | null; latitude: number | null; longitude: number | null;
  profilePhotoEncrypted: Uint8Array | null; profilePhotoMime: string | null;
  signatureEncrypted: Uint8Array | null; signatureMime: string | null;
  emailVerifiedAt: Date | null; createdAt: Date;
};

const COLORS = {
  navy: rgb(0.12, 0.12, 0.19), purple: rgb(0.38, 0.29, 0.86), ink: rgb(0.16, 0.16, 0.23),
  muted: rgb(0.47, 0.47, 0.54), line: rgb(0.87, 0.86, 0.91), field: rgb(0.985, 0.983, 0.995),
  pale: rgb(0.96, 0.95, 1), white: rgb(1, 1, 1), green: rgb(0.2, 0.52, 0.33),
};

function cleanText(value: string | null | undefined) {
  return (value?.normalize("NFKD").replace(/[\u0300-\u036f]/g, "") ?? "Not provided").replace(/[^\x20-\x7E]/g, "?").replace(/\s+/g, " ").trim() || "Not provided";
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of cleanText(text).split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) { lines.push(line); line = word; }
    else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

function drawHeader(page: PDFPage, pageNumber: number, reference: string, regular: PDFFont, bold: PDFFont) {
  page.drawRectangle({ x: 0, y: 748, width: 595.28, height: 93.89, color: COLORS.navy });
  page.drawText("FOUNDLY", { x: 42, y: 807, size: 10, font: bold, color: rgb(0.78, 0.91, 0.46) });
  page.drawText("ACCOUNT REGISTRATION FORM", { x: 42, y: 777, size: 18, font: bold, color: COLORS.white });
  page.drawText("PRIVATE MEMBER RECORD", { x: 42, y: 760, size: 7, font: regular, color: rgb(0.83, 0.82, 0.9) });
  page.drawText(`REFERENCE  ${reference}`, { x: 385, y: 807, size: 8, font: bold, color: COLORS.white });
  page.drawText(`PAGE ${pageNumber} OF 2`, { x: 475, y: 760, size: 7, font: bold, color: rgb(0.83, 0.82, 0.9) });
}

function drawFooter(page: PDFPage, reference: string, pageNumber: number, regular: PDFFont, bold: PDFFont) {
  page.drawLine({ start: { x: 42, y: 49 }, end: { x: 553, y: 49 }, thickness: 0.65, color: COLORS.line });
  page.drawText("CONFIDENTIAL PROFILE INFORMATION - STORE SECURELY", { x: 42, y: 32, size: 7, font: regular, color: COLORS.muted });
  page.drawText(`${reference}  |  ${pageNumber} / 2`, { x: 443, y: 32, size: 7, font: bold, color: COLORS.purple });
}

function drawSection(page: PDFPage, title: string, y: number, bold: PDFFont) {
  page.drawRectangle({ x: 42, y: y - 2, width: 3, height: 13, color: COLORS.purple });
  page.drawText(title.toUpperCase(), { x: 53, y, size: 8, font: bold, color: COLORS.navy });
}

function drawField(page: PDFPage, label: string, value: string, x: number, y: number, width: number, height: number, regular: PDFFont, bold: PDFFont) {
  page.drawRectangle({ x, y, width, height, color: COLORS.field, borderColor: COLORS.line, borderWidth: 0.65 });
  page.drawText(cleanText(label).toUpperCase(), { x: x + 11, y: y + height - 14, size: 6.5, font: bold, color: COLORS.muted });
  const lines = wrap(value, regular, 9.5, width - 22).slice(0, height > 54 ? 3 : 2);
  lines.forEach((line, index) => page.drawText(line, { x: x + 11, y: y + height - 30 - index * 12, size: 9.5, font: regular, color: COLORS.ink }));
}

function drawContained(page: PDFPage, image: Awaited<ReturnType<PDFDocument["embedPng"]>> | null, x: number, y: number, width: number, height: number) {
  if (!image) return;
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, { x: x + (width - drawWidth) / 2, y: y + (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
}

export async function generateRegistrationConfirmationPdf(profile: RegistrationPdfProfile) {
  const pdf = await PDFDocument.create();
  const reference = `FDY-${profile.id.toUpperCase()}`;
  pdf.setTitle(`Foundly registration form ${reference}`);
  pdf.setSubject("Private two-page member registration form");
  pdf.setCreator("Foundly");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const page1 = pdf.addPage([595.28, 841.89]);
  drawHeader(page1, 1, reference, regular, bold);
  page1.drawRectangle({ x: 42, y: 696, width: 511, height: 34, color: COLORS.pale, borderColor: rgb(0.88, 0.85, 0.97), borderWidth: 0.7 });
  page1.drawText("REGISTRATION STATUS", { x: 54, y: 716, size: 6.5, font: bold, color: COLORS.muted });
  page1.drawText("ACCOUNT CREATED", { x: 54, y: 701, size: 9, font: bold, color: COLORS.green });
  page1.drawText(`ISSUED  ${profile.createdAt.toISOString().slice(0, 10)}`, { x: 420, y: 706, size: 8, font: bold, color: COLORS.navy });

  drawSection(page1, "Identity and contact", 674, bold);
  drawField(page1, "Full legal name", profile.name ?? "Not provided", 42, 612, 250, 48, regular, bold);
  drawField(page1, "Email address", profile.email, 302, 612, 251, 48, regular, bold);
  drawField(page1, "Mobile phone", profile.phone ?? "Not provided", 42, 556, 250, 46, regular, bold);
  drawField(page1, "Email verification", profile.emailVerifiedAt ? "Verified" : "Not verified", 302, 556, 251, 46, regular, bold);

  drawSection(page1, "Registered address", 528, bold);
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ");
  drawField(page1, "Address", address || "Not provided", 42, 456, 511, 58, regular, bold);
  drawSection(page1, "Location and account record", 428, bold);
  drawField(page1, "Latitude", profile.latitude === null ? "Not provided" : String(profile.latitude), 42, 368, 250, 46, regular, bold);
  drawField(page1, "Longitude", profile.longitude === null ? "Not provided" : String(profile.longitude), 302, 368, 251, 46, regular, bold);
  drawField(page1, "Account created (IST)", `${formatISTDateTime(profile.createdAt)} IST`, 42, 312, 250, 46, regular, bold);
  drawField(page1, "Profile photo", profile.profilePhotoMime ? "Included on page 2" : "Not provided", 302, 312, 251, 46, regular, bold);
  drawField(page1, "Profile signature", profile.signatureMime ? "Extracted black-ink image on page 2" : "Not provided", 42, 256, 511, 46, regular, bold);
  page1.drawText("The profile signature is a saved image mark. It is not identity verification or a cryptographic signature.", { x: 42, y: 222, size: 8, font: regular, color: COLORS.muted, maxWidth: 510 });
  drawFooter(page1, reference, 1, regular, bold);

  const page2 = pdf.addPage([595.28, 841.89]);
  drawHeader(page2, 2, reference, regular, bold);
  page2.drawText("PROFILE MEDIA ATTACHMENT", { x: 42, y: 713, size: 8, font: bold, color: COLORS.purple });
  page2.drawText("Photograph and signature", { x: 42, y: 684, size: 22, font: bold, color: COLORS.navy });
  page2.drawText("The uploaded signature is isolated from its background and embedded as black ink.", { x: 42, y: 666, size: 8.5, font: regular, color: COLORS.muted });

  page2.drawText("PROFILE PHOTOGRAPH", { x: 42, y: 635, size: 7, font: bold, color: COLORS.muted });
  page2.drawRectangle({ x: 42, y: 386, width: 220, height: 232, color: COLORS.field, borderColor: COLORS.line, borderWidth: 0.8 });
  if (profile.profilePhotoEncrypted) {
    const source = Buffer.from(decryptPrivateText(profile.profilePhotoEncrypted), "base64");
    const png = await sharp(source).rotate().png().toBuffer();
    drawContained(page2, await pdf.embedPng(png), 55, 399, 194, 206);
  } else {
    page2.drawText("No profile photograph supplied", { x: 58, y: 500, size: 8, font: regular, color: COLORS.muted });
  }

  page2.drawText("EXTRACTED PROFILE SIGNATURE", { x: 282, y: 635, size: 7, font: bold, color: COLORS.muted });
  page2.drawRectangle({ x: 282, y: 386, width: 271, height: 232, color: COLORS.white, borderColor: COLORS.line, borderWidth: 0.8 });
  page2.drawText("SIGNATURE IMAGE", { x: 296, y: 594, size: 6.5, font: bold, color: COLORS.muted });
  page2.drawLine({ start: { x: 298, y: 462 }, end: { x: 537, y: 462 }, thickness: 0.55, color: COLORS.line });
  if (profile.signatureEncrypted) {
    try {
      const raw = Buffer.from(decryptPrivateText(profile.signatureEncrypted), "base64");
      const image = await pdf.embedPng(await extractSignatureInk(raw));
      drawContained(page2, image, 298, 475, 239, 108);
    } catch {
      page2.drawText("Signature image could not be read. Update the profile signature.", { x: 298, y: 516, size: 8, font: regular, color: COLORS.muted, maxWidth: 239 });
    }
  } else {
    page2.drawText("No saved signature was supplied.", { x: 298, y: 516, size: 8, font: regular, color: COLORS.muted });
  }
  page2.drawText(cleanText(profile.name), { x: 298, y: 440, size: 9, font: bold, color: COLORS.ink });
  page2.drawText("Profile signature on file - image only", { x: 298, y: 424, size: 7, font: regular, color: COLORS.muted });
  page2.drawText(`Captured in profile record ${reference}`, { x: 298, y: 408, size: 7, font: regular, color: COLORS.muted });

  page2.drawRectangle({ x: 42, y: 226, width: 511, height: 112, color: COLORS.pale, borderColor: rgb(0.89, 0.87, 0.97), borderWidth: 0.7 });
  page2.drawText("DOCUMENT NOTES", { x: 56, y: 316, size: 7, font: bold, color: COLORS.purple });
  page2.drawText("This form confirms the profile details stored by Foundly at the time of registration.", { x: 56, y: 294, size: 9, font: bold, color: COLORS.navy });
  page2.drawText("Private profile information is included for the account holder and authorized administrators. Keep this document secure. This record does not certify identity or signature authenticity.", { x: 56, y: 274, size: 8, font: regular, color: COLORS.muted, maxWidth: 480, lineHeight: 12 });
  drawFooter(page2, reference, 2, regular, bold);
  return pdf.save();
}
