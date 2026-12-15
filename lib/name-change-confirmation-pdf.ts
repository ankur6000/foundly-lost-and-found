import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFFont } from "pdf-lib";
import sharp from "sharp";
import { decryptPrivateText } from "@/lib/encryption";
import { extractSignatureInk } from "@/lib/signature-image";
import { formatISTDate } from "@/lib/time-format";

export type NameChangeConfirmationInput = {
  requestId: string;
  previousName: string;
  requestedName: string;
  status: string;
  createdAt: Date;
  note?: string | null;
  /** Raw saved profile signature bytes. The PDF generator extracts them as black ink. */
  profileSignature?: Uint8Array | null;
  profileSignatureOnFile?: boolean;
  /** Raw saved profile photograph bytes, kept separate from public listing images. */
  profilePhoto?: Uint8Array | null;
  profilePhotoOnFile?: boolean;
};

export function readEncryptedNameChangeSignature(encrypted: Uint8Array | null) {
  if (!encrypted) return { bytes: null, onFile: false };
  try { return { bytes: Buffer.from(decryptPrivateText(encrypted), "base64"), onFile: true }; }
  catch { return { bytes: null, onFile: true }; }
}

export function readEncryptedNameChangePhoto(encrypted: Uint8Array | null) {
  if (!encrypted) return { bytes: null, onFile: false };
  try { return { bytes: Buffer.from(decryptPrivateText(encrypted), "base64"), onFile: true }; }
  catch { return { bytes: null, onFile: true }; }
}

const COLORS = {
  navy: rgb(0.12, 0.12, 0.19), purple: rgb(0.38, 0.29, 0.86), ink: rgb(0.16, 0.16, 0.23),
  muted: rgb(0.47, 0.47, 0.54), line: rgb(0.87, 0.86, 0.91), pale: rgb(0.96, 0.95, 1),
  field: rgb(0.985, 0.983, 0.995), white: rgb(1, 1, 1), green: rgb(0.2, 0.52, 0.33),
};

function printable(value: string | null | undefined) {
  return (value?.normalize("NFKD").replace(/[\u0300-\u036f]/g, "") ?? "Not provided")
    .replace(/[^\x20-\x7E]/g, "?").replace(/\s+/g, " ").trim() || "Not provided";
}

function oneLine(value: string, font: PDFFont, size: number, width: number) {
  let result = printable(value);
  while (font.widthOfTextAtSize(result, size) > width && result.length > 8) result = `${result.slice(0, -4)}...`;
  return result;
}

function wrappedLines(value: string, font: PDFFont, size: number, width: number) {
  const result: string[] = [];
  let line = "";
  for (const word of printable(value).split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) { result.push(line); line = word; }
    else line = next;
  }
  if (line) result.push(line);
  return result;
}

function drawContained(page: ReturnType<PDFDocument["addPage"]>, image: PDFImage, x: number, y: number, width: number, height: number) {
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, { x: x + (width - drawWidth) / 2, y: y + (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
}

export async function generateNameChangeConfirmationPdf(input: NameChangeConfirmationInput) {
  const pdf = await PDFDocument.create();
  const reference = `FDY-NAME-${input.requestId.replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase().padStart(8, "0")}`;
  pdf.setTitle(`Foundly name change acknowledgment ${reference}`);
  pdf.setSubject("Private name-change acknowledgment with member and system sign-off");
  pdf.setCreator("Foundly Account Services");

  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const { navy, purple, ink, muted, line, pale, field, white, green } = COLORS;

  let signatureImage: PDFImage | null = null;
  let signatureUnavailable = input.profileSignatureOnFile === true && !input.profileSignature?.byteLength;
  if (input.profileSignature?.byteLength) {
    try {
      const extractedInk = await extractSignatureInk(Buffer.from(input.profileSignature));
      signatureImage = await pdf.embedPng(extractedInk);
    } catch { signatureUnavailable = true; }
  }

  let profilePhoto: PDFImage | null = null;
  let photoUnavailable = input.profilePhotoOnFile === true && !input.profilePhoto?.byteLength;
  if (input.profilePhoto?.byteLength) {
    try {
      const portrait = await sharp(Buffer.from(input.profilePhoto), { limitInputPixels: 40_000_000 })
        .rotate().resize(420, 420, { fit: "cover", position: "attention" }).png().toBuffer();
      profilePhoto = await pdf.embedPng(portrait);
    } catch { photoUnavailable = true; }
  }

  page.drawRectangle({ x: 0, y: 741, width: 595.28, height: 100.89, color: navy });
  page.drawText("FOUNDLY", { x: 42, y: 811, size: 10, font: bold, color: rgb(0.78, 0.91, 0.46) });
  page.drawText("FULL NAME CHANGE LETTER", { x: 42, y: 780, size: 18, font: bold, color: white });
  page.drawText("PRIVATE ACCOUNT ACKNOWLEDGMENT", { x: 42, y: 758, size: 7.5, font: regular, color: rgb(0.83, 0.82, 0.9) });
  page.drawText(reference, { x: 416, y: 811, size: 8, font: bold, color: white });

  page.drawText("Official name change acknowledgment", { x: 42, y: 706, size: 18, font: bold, color: ink });
  page.drawText(`ISSUED  ${formatISTDate(input.createdAt)}`, { x: 432, y: 687, size: 7.5, font: bold, color: navy });
  page.drawText(`Dear ${oneLine(input.requestedName, regular, 9.5, 360)},`, { x: 42, y: 669, size: 9.5, font: regular, color: ink });

  const letterText = `Foundly Account Services acknowledges the name change recorded for your account. The previous and requested names and the current review outcome are set out in this letter. ${input.note || "Please retain this acknowledgment with your account records."}`;
  wrappedLines(letterText, regular, 8.5, 500).slice(0, 5).forEach((text, index) => {
    page.drawText(text, { x: 42, y: 650 - index * 13, size: 8.5, font: regular, color: ink });
  });

  page.drawRectangle({ x: 42, y: 581, width: 511, height: 40, color: pale, borderColor: rgb(0.88, 0.85, 0.97), borderWidth: 0.8 });
  page.drawText("REVIEW OUTCOME", { x: 55, y: 605, size: 6.5, font: bold, color: muted });
  page.drawText(oneLine(input.status.toUpperCase(), bold, 9, 475), { x: 55, y: 588, size: 9, font: bold, color: /APPROV|UPDATED/i.test(input.status) ? green : purple });

  page.drawRectangle({ x: 42, y: 552, width: 3, height: 13, color: purple });
  page.drawText("FULL NAME CHANGE DETAILS", { x: 53, y: 555, size: 8, font: bold, color: navy });
  const drawRow = (label: string, value: string, y: number, shaded: boolean) => {
    page.drawRectangle({ x: 42, y, width: 511, height: 34, color: shaded ? field : white, borderColor: line, borderWidth: 0.65 });
    page.drawText(label.toUpperCase(), { x: 55, y: y + 20, size: 6, font: bold, color: muted });
    page.drawText(oneLine(value, regular, 8.5, 470), { x: 55, y: y + 7, size: 8.5, font: regular, color: ink });
  };
  drawRow("Previous full name", input.previousName, 510, true);
  drawRow("New / requested full name", input.requestedName, 472, false);
  drawRow("Acknowledgment reference", reference, 434, true);

  page.drawText("ACCOUNT HOLDER PHOTOGRAPH", { x: 42, y: 411, size: 6.5, font: bold, color: muted });
  page.drawRectangle({ x: 222, y: 275, width: 151, height: 126, color: white, borderColor: line, borderWidth: 0.8 });
  if (profilePhoto) drawContained(page, profilePhoto, 233, 286, 129, 104);
  else {
    const photoMessage = photoUnavailable ? "Saved profile photo unavailable" : "No profile photo on file";
    const photoMessageWidth = regular.widthOfTextAtSize(photoMessage, 7.5);
    page.drawText(photoMessage, { x: 222 + (151 - photoMessageWidth) / 2, y: 337, size: 7.5, font: regular, color: muted });
  }
  page.drawText("Profile photograph on file", { x: 244, y: 260, size: 6, font: regular, color: muted });

  page.drawText("MEMBER SIGNATURE & SYSTEM ACKNOWLEDGMENT", { x: 42, y: 239, size: 7.5, font: bold, color: navy });
  page.drawRectangle({ x: 42, y: 91, width: 249, height: 132, color: white, borderColor: line, borderWidth: 0.8 });
  page.drawRectangle({ x: 304, y: 91, width: 249, height: 132, color: white, borderColor: line, borderWidth: 0.8 });

  page.drawText("MEMBER PROFILE SIGNATURE", { x: 55, y: 206, size: 6.2, font: bold, color: muted });
  if (signatureImage) drawContained(page, signatureImage, 58, 146, 217, 48);
  else page.drawText(signatureUnavailable ? "Saved signature could not be extracted." : "No saved profile signature was available.", { x: 56, y: 168, size: 7.5, font: regular, color: muted, maxWidth: 220 });
  page.drawLine({ start: { x: 55, y: 139 }, end: { x: 278, y: 139 }, thickness: 0.6, color: line });
  page.drawText(oneLine(input.requestedName, bold, 8, 220), { x: 56, y: 123, size: 8, font: bold, color: ink });
  page.drawText(signatureImage ? "Saved signature · extracted black ink" : "Signature not on file for this record", { x: 56, y: 106, size: 6, font: regular, color: muted });

  page.drawText("FOUNDLY SYSTEM SIGN-OFF", { x: 317, y: 206, size: 6.2, font: bold, color: muted });
  page.drawText("Foundly", { x: 319, y: 165, size: 18, font: italic, color: purple });
  page.drawLine({ start: { x: 318, y: 151 }, end: { x: 538, y: 151 }, thickness: 0.8, color: purple });
  page.drawText("Foundly Account Services", { x: 319, y: 134, size: 8, font: bold, color: ink });
  page.drawText("Electronically issued by the Foundly system", { x: 319, y: 118, size: 6.1, font: regular, color: muted });
  page.drawText(`Issue date: ${formatISTDate(input.createdAt)}`, { x: 319, y: 103, size: 6.1, font: regular, color: muted });

  page.drawLine({ start: { x: 42, y: 57 }, end: { x: 553, y: 57 }, thickness: 0.65, color: line });
  page.drawText("SYSTEM SIGN-OFF IS AN AUTOMATED ISSUER MARK, NOT A CRYPTOGRAPHIC SIGNATURE", { x: 42, y: 39, size: 6.2, font: regular, color: muted });
  page.drawText(reference, { x: 454, y: 39, size: 7, font: bold, color: purple });
  return pdf.save();
}
