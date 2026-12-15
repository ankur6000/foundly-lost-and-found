import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import sharp from "sharp";
import type { HandoffAgreement, Item } from "@prisma/client";
import { decryptPrivateText } from "@/lib/encryption";
import { extractSignatureInk } from "@/lib/signature-image";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

const ink = rgb(0.12, 0.12, 0.19);
const muted = rgb(0.43, 0.44, 0.52);
const purple = rgb(0.37, 0.29, 0.84);
const pale = rgb(0.96, 0.95, 0.99);
const line = rgb(0.89, 0.88, 0.93);
const white = rgb(1, 1, 1);

type AgreementItem = Pick<Item, "title" | "description" | "category" | "brand" | "color" | "distinguishingMarks" | "condition" | "modelNumber" | "serialNumberEncrypted" | "eventDate" | "locationLabel">;
type AgreementItems = { lost?: AgreementItem | null; found?: AgreementItem | null };
type PdfOptions = { revisionNote?: string };

function pdfText(value: string | null | undefined) {
  return (value || "Not provided").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?").replace(/\s+/g, " ").trim() || "Not provided";
}

function wrapText(text: string, font: PDFFont, size: number, width: number) {
  const words = pdfText(text).split(/\s+/);
  const lines: string[] = [];
  let lineText = "";
  for (const word of words) {
    const next = lineText ? `${lineText} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && lineText) { lines.push(lineText); lineText = word; }
    else lineText = next;
  }
  if (lineText) lines.push(lineText);
  return lines;
}

function paragraph(page: PDFPage, text: string, x: number, y: number, width: number, font: PDFFont, size = 9, color = muted, leading = size + 4, maxLines = 30) {
  const lines = wrapText(text, font, size, width).slice(0, maxLines);
  for (const lineText of lines) { page.drawText(lineText, { x, y, font, size, color }); y -= leading; }
  return y;
}

function label(page: PDFPage, text: string, x: number, y: number, font: PDFFont) {
  page.drawText(pdfText(text).toUpperCase(), { x, y, font, size: 6.7, color: muted });
}

function sectionHeading(page: PDFPage, text: string, x: number, y: number, font: PDFFont) {
  page.drawRectangle({ x, y: y - 1, width: 3, height: 13, color: purple });
  page.drawText(pdfText(text), { x: x + 10, y, font, size: 10, color: ink });
}

function panel(page: PDFPage, x: number, y: number, width: number, height: number, fill = white) {
  page.drawRectangle({ x, y, width, height, color: fill, borderColor: line, borderWidth: 0.75 });
}

function drawHeader(page: PDFPage, title: string, subtitle: string, pageNumber: number, recordId: string, regular: PDFFont, bold: PDFFont) {
  page.drawRectangle({ x: 0, y: 751, width: 595.28, height: 90.89, color: ink });
  page.drawText("FOUNDLY  /  PRIVATE HANDOFF RECORD", { x: 42, y: 815, font: bold, size: 7, color: rgb(0.82, 0.94, 0.51) });
  page.drawText(title, { x: 42, y: 787, font: bold, size: 15, color: white, maxWidth: 390 });
  page.drawText(subtitle, { x: 42, y: 768, font: regular, size: 7.5, color: rgb(0.85, 0.84, 0.92), maxWidth: 400 });
  page.drawText(`RECORD ${recordId}`, { x: 424, y: 815, font: bold, size: 7, color: white, maxWidth: 129 });
  page.drawText(`PAGE ${pageNumber} OF 3`, { x: 486, y: 768, font: bold, size: 7, color: rgb(0.85, 0.84, 0.92) });
}

function footer(page: PDFPage, pageNumber: number, agreement: HandoffAgreement, regular: PDFFont, bold: PDFFont) {
  page.drawLine({ start: { x: 42, y: 43 }, end: { x: 553, y: 43 }, thickness: 0.6, color: line });
  page.drawText("Confidential participant copy  ·  Foundly records the parties' statements and signatures", { x: 42, y: 27, font: regular, size: 6.5, color: muted });
  page.drawText(`${agreement.id.slice(-12).toUpperCase()}  ·  ${pageNumber} / 3`, { x: 466, y: 27, font: bold, size: 6.5, color: purple });
}

async function imageFromBytes(document: PDFDocument, bytes: Uint8Array | null, mime: string | null, encrypted = false) {
  if (!bytes || !mime) return null;
  try {
    const raw = encrypted ? Buffer.from(decryptPrivateText(bytes), "base64") : Buffer.from(bytes);
    if (mime === "image/png") return await document.embedPng(raw);
    if (mime === "image/jpeg") return await document.embedJpg(raw);
    const jpeg = await sharp(raw, { limitInputPixels: 40_000_000 }).rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    return await document.embedJpg(jpeg);
  } catch { return null; }
}

async function signatureFromBytes(document: PDFDocument, bytes: Uint8Array | null) {
  if (!bytes) return null;
  try {
    const raw = Buffer.from(decryptPrivateText(bytes), "base64");
    return await document.embedPng(await extractSignatureInk(raw));
  } catch { return null; }
}

function drawContained(page: PDFPage, image: PDFImage | null, x: number, y: number, width: number, height: number, emptyLabel = "No image supplied") {
  if (!image) {
    page.drawText(emptyLabel, { x: x + 6, y: y + height / 2 - 3, size: 6.5, color: muted, maxWidth: Math.max(10, width - 12) });
    return;
  }
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, { x: x + (width - drawWidth) / 2, y: y + (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
}

// Compact Code 39 barcode, rendered as PDF vectors so it stays crisp in print.
const code39Patterns: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw",
  "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn",
  A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn",
  F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww", O: "wnnnwnnwn",
  P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn",
  U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn",
  Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn",
  "$": "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

function drawBarcode(page: PDFPage, value: string, x: number, y: number, width: number, height: number, regular: PDFFont, bold: PDFFont) {
  const payload = value.toUpperCase().replace(/[^A-Z0-9 .$/+%-]/g, "-");
  const encoded = `*${payload}*`;
  const units = [...encoded].reduce((sum, character) => sum + [...(code39Patterns[character] || code39Patterns["-"])].reduce((part, size) => part + (size === "w" ? 3 : 1), 0), 0) + encoded.length - 1;
  const module = width / units;
  let cursor = x;
  for (const character of encoded) {
    const pattern = code39Patterns[character] || code39Patterns["-"];
    [...pattern].forEach((size, index) => {
      const elementWidth = module * (size === "w" ? 3 : 1);
      if (index % 2 === 0) page.drawRectangle({ x: cursor, y, width: elementWidth, height, color: ink });
      cursor += elementWidth;
    });
    cursor += module;
  }
  page.drawText("UNIQUE AGREEMENT BARCODE", { x, y: y + height + 7, font: bold, size: 5.8, color: muted });
  const textWidth = regular.widthOfTextAtSize(payload, 6.3);
  page.drawText(payload, { x: x + Math.max(0, (width - textWidth) / 2), y: y - 10, font: regular, size: 6.3, color: ink });
}

function formatAddress(address: string | null | undefined) {
  return address?.trim() || "Not provided";
}

function marksText(item: AgreementItem | null | undefined) {
  if (!item) return "Not provided";
  const marks = item.distinguishingMarks;
  if (Array.isArray(marks)) return marks.map((mark) => typeof mark === "string" ? mark : JSON.stringify(mark)).filter(Boolean).join(", ") || "Not provided";
  return marks && typeof marks === "object" ? JSON.stringify(marks) : "Not provided";
}

function serialText(item: AgreementItem | null | undefined) {
  if (!item?.serialNumberEncrypted) return "Not provided";
  try { return decryptPrivateText(item.serialNumberEncrypted); } catch { return "Unavailable"; }
}

function dateText(value: Date | null | undefined) {
  return value ? formatISTDate(value) : "Not recorded";
}

function drawField(page: PDFPage, title: string, value: string | null | undefined, x: number, y: number, width: number, height: number, regular: PDFFont, bold: PDFFont) {
  label(page, title, x + 9, y + height - 13, bold);
  paragraph(page, value || "Not provided", x + 9, y + height - 27, width - 18, regular, 7.2, ink, 9, 2);
}

function drawPartySummary(page: PDFPage, role: string, name: string, phone: string | null, email: string, address: string | null, x: number, y: number, width: number, regular: PDFFont, bold: PDFFont, photo?: PDFImage | null) {
  panel(page, x, y, width, 112, pale);
  label(page, role, x + 10, y + 96, bold);
  const contentX = x + (photo !== undefined ? 67 : 10);
  const contentWidth = width - (photo !== undefined ? 77 : 20);
  if (photo !== undefined) {
    panel(page, x + 10, y + 19, 47, 68, white);
    drawContained(page, photo, x + 12, y + 21, 43, 64, "Photo unavailable");
  }
  paragraph(page, name, contentX, y + 78, contentWidth, bold, 9.4, ink, 11, 1);
  page.drawText(`Phone: ${pdfText(phone)}`, { x: contentX, y: y + 54, font: regular, size: 7, color: ink, maxWidth: contentWidth });
  page.drawText("ID No.: Not collected by Foundly", { x: contentX, y: y + 40, font: regular, size: 7, color: muted, maxWidth: contentWidth });
  page.drawText(`Email: ${pdfText(email)}`, { x: contentX, y: y + 26, font: regular, size: 6.5, color: ink, maxWidth: contentWidth });
  paragraph(page, `Address: ${pdfText(address)}`, contentX, y + 12, contentWidth, regular, 6.2, ink, 8, 2);
}

function drawPartyEvidence(page: PDFPage, input: {
  role: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  photo: PDFImage | null;
  signature: PDFImage | null;
  signedAt: Date;
  ip: string;
  location: string;
}, x: number, regular: PDFFont, bold: PDFFont) {
  const y = 159; const width = 247; const height = 583;
  panel(page, x, y, width, height);
  page.drawRectangle({ x, y: y + height - 37, width, height: 37, color: pale });
  page.drawText(input.role.toUpperCase(), { x: x + 12, y: y + height - 23, font: bold, size: 7, color: purple });

  panel(page, x + 12, y + 418, 78, 112, rgb(0.985, 0.983, 0.995));
  drawContained(page, input.photo, x + 15, y + 421, 72, 106, "Photo not on file");
  label(page, "PRINTED NAME", x + 101, y + 515, bold);
  paragraph(page, input.name, x + 101, y + 495, width - 113, bold, 10, ink, 12, 3);
  label(page, "PHONE", x + 101, y + 458, bold);
  paragraph(page, input.phone || "Not provided", x + 101, y + 444, width - 113, regular, 7, ink, 9, 2);
  label(page, "EMAIL", x + 101, y + 420, bold);
  paragraph(page, input.email, x + 101, y + 406, width - 113, regular, 6.7, ink, 8, 2);

  label(page, "REGISTERED ADDRESS", x + 12, y + 393, bold);
  paragraph(page, formatAddress(input.address), x + 12, y + 378, width - 24, regular, 7, ink, 9, 3);

  label(page, "EXTRACTED BLACK-INK SIGNATURE", x + 12, y + 338, bold);
  panel(page, x + 12, y + 235, width - 24, 88);
  drawContained(page, input.signature, x + 20, y + 244, width - 40, 67, "Signature image unavailable");
  page.drawLine({ start: { x: x + 20, y: y + 242 }, end: { x: x + width - 20, y: y + 242 }, thickness: 0.6, color: line });
  paragraph(page, input.name, x + 20, y + 224, width - 40, bold, 8.5, ink, 10, 1);

  label(page, "SIGNED AT", x + 12, y + 195, bold);
  page.drawText(`${formatISTDateTime(input.signedAt)} IST`, { x: x + 12, y: y + 180, font: regular, size: 7, color: ink, maxWidth: width - 24 });
  label(page, "RECORDED SIGNING IP", x + 12, y + 153, bold);
  paragraph(page, input.ip, x + 12, y + 138, width - 24, regular, 7, ink, 9, 2);
  label(page, "OPTIONAL SIGNING LOCATION", x + 12, y + 106, bold);
  paragraph(page, input.location, x + 12, y + 91, width - 24, regular, 7, ink, 9, 2);
}

function privateAuditValue(value: Uint8Array | null) {
  if (!value) return "Not recorded";
  try { return decryptPrivateText(value); } catch { return "Unavailable"; }
}

export async function generateHandoffAgreementPdf(agreement: HandoffAgreement, items: AgreementItems = {}, options: PdfOptions = {}) {
  if (!agreement.giverSignedAt || !agreement.receiverSignedAt) throw new Error("Both participants must sign before a handoff PDF can be generated.");
  const document = await PDFDocument.create();
  document.setTitle(`Foundly Lost and Found Claim and Handover Agreement ${agreement.id}`);
  document.setSubject("Private lost and found item claim, handover, and participant signature agreement");
  if (options.revisionNote) document.setKeywords(["REVISED COPY", "Claimant photo revision"]);
  document.setCreator("Foundly Lost and Found");
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const recordId = agreement.id.slice(-12).toUpperCase();
  const foundItem = items.found;
  const lostItem = items.lost;
  const description = (foundItem?.description || lostItem?.description || "Not provided").slice(0, 430);
  const marks = [marksText(foundItem), marksText(lostItem)].filter((value) => value !== "Not provided").filter((value, index, all) => all.indexOf(value) === index).join("; ") || "Not provided";
  const serial = serialText(foundItem) !== "Not provided" ? serialText(foundItem) : serialText(lostItem);
  const makeModel = [foundItem?.brand || lostItem?.brand, foundItem?.modelNumber || lostItem?.modelNumber].filter(Boolean).join(" / ") || "Not provided";
  const itemColor = foundItem?.color || lostItem?.color || "Not provided";
  const eventLocation = foundItem?.locationLabel || lostItem?.locationLabel || "Not provided";
  const eventDate = foundItem?.eventDate || lostItem?.eventDate;
  const agreementTitle = options.revisionNote ? "Revised handoff agreement copy" : "Lost and Found Claim & Handover Agreement";
  const agreementSubtitle = options.revisionNote || "Agreement summary, claimant photo, party details, item description, and report photographs";

  const [lostReportImage, foundReportImage, giverPhoto, receiverPhoto, giverSignature, receiverSignature] = await Promise.all([
    imageFromBytes(document, agreement.lostPhotoSnapshot, agreement.lostPhotoSnapshotMime || "image/jpeg"),
    imageFromBytes(document, agreement.foundPhotoSnapshot, agreement.foundPhotoSnapshotMime || "image/jpeg"),
    imageFromBytes(document, agreement.giverPhotoEncrypted, agreement.giverPhotoMime, true),
    imageFromBytes(document, agreement.receiverPhotoEncrypted, agreement.receiverPhotoMime, true),
    signatureFromBytes(document, agreement.giverSignatureEncrypted),
    signatureFromBytes(document, agreement.receiverSignatureEncrypted),
  ]);

  const page1 = document.addPage([595.28, 841.89]);
  drawHeader(page1, agreementTitle, agreementSubtitle, 1, recordId, regular, bold);
  const agreementDate = agreement.completedAt || agreement.receiverSignedAt;
  paragraph(page1, `This agreement is entered into on ${formatISTDate(agreementDate)} (IST) by Finder / Custodian ${agreement.giverNameSnapshot} and Claimant / Owner ${agreement.receiverNameSnapshot}. Both participants sign the terms and acknowledgments on page 3.`, 42, 731, 510, regular, 8.3, ink, 11.2, 4);
  sectionHeading(page1, "PARTIES", 42, 675, bold);
  drawPartySummary(page1, "PARTY A  ·  FINDER / CUSTODIAN", agreement.giverNameSnapshot, agreement.giverPhoneSnapshot, agreement.giverEmailSnapshot, agreement.giverAddressSnapshot, 42, 550, 247, regular, bold, giverPhoto);
  drawPartySummary(page1, "PARTY B  ·  CLAIMANT / OWNER", agreement.receiverNameSnapshot, agreement.receiverPhoneSnapshot, agreement.receiverEmailSnapshot, agreement.receiverAddressSnapshot, 306, 550, 247, regular, bold, receiverPhoto);

  sectionHeading(page1, "ITEM DESCRIPTION AND IDENTIFIERS", 42, 527, bold);
  panel(page1, 42, 365, 511, 147);
  drawField(page1, "Item name", agreement.foundItemTitleSnapshot || agreement.lostItemTitleSnapshot, 49, 451, 247, 53, regular, bold);
  drawField(page1, "Item type / category", foundItem?.category || lostItem?.category, 299, 451, 247, 53, regular, bold);
  drawField(page1, "Make / model", makeModel, 49, 397, 247, 53, regular, bold);
  drawField(page1, "Color / distinctive marks", `${itemColor}  ·  ${marks}`, 299, 397, 247, 53, regular, bold);
  drawField(page1, "Serial / unique ID", serial, 49, 370, 247, 27, regular, bold);
  drawField(page1, "Found / reported", `${dateText(eventDate)}  ·  ${eventLocation}`, 299, 370, 247, 27, regular, bold);
  page1.drawText("Item description and condition", { x: 51, y: 351, font: bold, size: 6.5, color: muted });
  paragraph(page1, `Condition: ${foundItem?.condition || lostItem?.condition || "Not provided"}. ${description}`, 51, 339, 493, regular, 7, ink, 9, 2);

  sectionHeading(page1, "LINKED REPORT PHOTOGRAPHS", 42, 306, bold);
  panel(page1, 42, 166, 247, 127);
  panel(page1, 306, 166, 247, 127);
  label(page1, "LOST ITEM REPORT", 53, 278, bold);
  label(page1, "FOUND ITEM REPORT", 317, 278, bold);
  drawContained(page1, lostReportImage, 50, 174, 231, 96, "No lost-item report photo");
  drawContained(page1, foundReportImage, 314, 174, 231, 96, "No found-item report photo");
  drawBarcode(page1, `FDY-${agreement.id}`, 54, 83, 487, 22, regular, bold);
  footer(page1, 1, agreement, regular, bold);

  const page2 = document.addPage([595.28, 841.89]);
  drawHeader(page2, options.revisionNote ? "Revised copy - claim and transfer terms" : "Claim and transfer terms", options.revisionNote || "The parties' declarations and the recorded handover details", 2, recordId, regular, bold);
  sectionHeading(page2, "AGREEMENT TERMS", 42, 727, bold);
  let termsY = 700;
  termsY = paragraph(page2,
    `The Finder / Custodian confirms having discovered the item described in this agreement (Make / Model: ${makeModel}; Color / Distinctive Marks: ${itemColor} / ${marks}; Serial / Unique ID: ${serial}) on ${dateText(eventDate)} at ${eventLocation}.`,
    42, termsY, 510, regular, 9, ink, 13, 8);
  termsY -= 9;
  termsY = paragraph(page2,
    "The Claimant expressly states that they are the lawful and rightful owner of the specified item and that they have satisfactorily established their claim through verifiable proof, such as a receipt, photographic evidence, unique identifying markings, or device authentication. Foundly records the participants' statements and signatures; it does not independently determine legal ownership.",
    42, termsY, 510, regular, 9, ink, 13, 9);
  termsY -= 9;
  termsY = paragraph(page2,
    "Upon executing this agreement and completing the handover, the Finder delivers physical possession of the item to the Claimant in its current as-is condition. The Claimant acknowledges receipt and the condition of the item and releases the Finder from further custody of the item, to the extent permitted by applicable law.",
    42, termsY, 510, regular, 9, ink, 13, 8);
  termsY -= 9;
  paragraph(page2,
    "If a third party later contests ownership or establishes a conflicting claim, the Claimant agrees to assume responsibility for that claim and to indemnify and hold the Finder harmless against resulting disputes, losses, or proceedings, to the extent permitted by applicable law. Both parties confirm they entered this agreement voluntarily and signed below.",
    42, termsY, 510, regular, 9, ink, 13, 8);

  panel(page2, 42, 342, 511, 94, pale);
  page2.drawText("HANDOVER DETAILS", { x: 55, y: 416, font: bold, size: 8, color: purple });
  label(page2, "AGREED HANDOVER PLACE", 55, 395, bold);
  paragraph(page2, agreement.handoffLocationLabel || "Not recorded", 55, 380, 310, regular, 8, ink, 10, 3);
  label(page2, "LOCATION SOURCE", 385, 395, bold);
  page2.drawText(agreement.handoffLocationSource === "DEVICE" ? "Device coordinates" : agreement.handoffLocationSource === "MANUAL" ? "Manually entered" : "Not specified", { x: 385, y: 380, font: regular, size: 7.5, color: ink, maxWidth: 150 });
  if (agreement.handoffLatitude !== null && agreement.handoffLongitude !== null) {
    page2.drawText(`Coordinates: ${agreement.handoffLatitude.toFixed(5)}, ${agreement.handoffLongitude.toFixed(5)}`, { x: 55, y: 355, font: regular, size: 7, color: muted });
  }

  panel(page2, 42, 191, 511, 122);
  page2.drawText("DOCUMENT AND PRIVACY NOTE", { x: 55, y: 291, font: bold, size: 8, color: purple });
  paragraph(page2, "This private agreement contains participant names, contact and address details provided to Foundly, report details, participant photos, extracted signature images, signing timestamps, and recorded IP addresses. It is available to the two participants and authorized administrators. ID numbers are not collected or included by Foundly.", 55, 271, 484, regular, 8, muted, 11, 6);
  page2.drawText(`Agreement created ${formatISTDateTime(agreement.createdAt)} IST  ·  Completed ${agreement.completedAt ? `${formatISTDateTime(agreement.completedAt)} IST` : "Not completed"}`, { x: 55, y: 207, font: regular, size: 7, color: ink, maxWidth: 480 });
  footer(page2, 2, agreement, regular, bold);

  const page3 = document.addPage([595.28, 841.89]);
  drawHeader(page3, options.revisionNote ? "Revised copy - photos and signatures" : "Participant photos and signatures", options.revisionNote || "Both parties' photo records, printed names, and extracted signature marks", 3, recordId, regular, bold);
  const giverLocation = agreement.giverLatitude !== null && agreement.giverLongitude !== null ? `${agreement.giverLatitude.toFixed(5)}, ${agreement.giverLongitude.toFixed(5)}` : "Not shared";
  const receiverLocation = agreement.receiverLatitude !== null && agreement.receiverLongitude !== null ? `${agreement.receiverLatitude.toFixed(5)}, ${agreement.receiverLongitude.toFixed(5)}` : "Not shared";
  drawPartyEvidence(page3, {
    role: "Party A · Finder / Custodian", name: agreement.giverNameSnapshot, email: agreement.giverEmailSnapshot,
    phone: agreement.giverPhoneSnapshot, address: agreement.giverAddressSnapshot, photo: giverPhoto,
    signature: giverSignature, signedAt: agreement.giverSignedAt, ip: privateAuditValue(agreement.giverIpEncrypted), location: giverLocation,
  }, 42, regular, bold);
  drawPartyEvidence(page3, {
    role: "Party B · Claimant / Owner", name: agreement.receiverNameSnapshot, email: agreement.receiverEmailSnapshot,
    phone: agreement.receiverPhoneSnapshot, address: agreement.receiverAddressSnapshot, photo: receiverPhoto,
    signature: receiverSignature, signedAt: agreement.receiverSignedAt, ip: privateAuditValue(agreement.receiverIpEncrypted), location: receiverLocation,
  }, 306, regular, bold);
  footer(page3, 3, agreement, regular, bold);

  return document.save();
}
