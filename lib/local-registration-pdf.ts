import { PHONE_COUNTRIES } from "@/lib/phone-countries";
import { extractSignatureImage } from "@/lib/signature-client";
import type { LocalDraft } from "@/lib/local-first";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

export type LocalRegistrationPayload = {
  values: Record<string, string>;
  avatar?: Blob;
  signatureUpload?: Blob;
  signatureDataUrl?: string;
  signatureInk?: Blob;
  localReference?: string;
  localAccountActive?: boolean;
  emailStatus?: "SENT" | "FAILED" | "NOT_CONFIGURED";
  emailReason?: string;
};

function printable(value: unknown) {
  return (typeof value === "string" ? value : "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?").replace(/\s+/g, " ").trim() || "Not provided";
}

async function pngBytes(source: Blob | string) {
  const input = typeof source === "string" ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(input);
  const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("This browser cannot prepare the profile images for PDF."); }
  context.drawImage(bitmap, 0, 0); bitmap.close();
  const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Profile image conversion failed.")), "image/png"));
  return new Uint8Array(await image.arrayBuffer());
}

export async function generateLocalRegistrationPdf(record: LocalDraft<LocalRegistrationPayload>) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle("Foundly local registration form"); pdf.setCreator("Foundly");
  const regular = await pdf.embedFont(StandardFonts.Helvetica); const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.12, 0.12, 0.19); const purple = rgb(0.38, 0.29, 0.86); const ink = rgb(0.16, 0.16, 0.23);
  const muted = rgb(0.47, 0.47, 0.54); const line = rgb(0.87, 0.86, 0.91); const field = rgb(0.985, 0.983, 0.995); const pale = rgb(0.96, 0.95, 1); const white = rgb(1, 1, 1);
  const profile = record.payload.values ?? {};
  const savedReference = record.payload.localReference ?? "";
  const reference = /^FDY-LOCAL-[A-Z0-9]{8}$/.test(savedReference) ? savedReference : `FDY-LOCAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const phoneCountry = PHONE_COUNTRIES.find((country) => country.iso === profile.phoneCountry);
  const phone = profile.phone ? `${phoneCountry?.dialCode || ""} ${profile.phone}`.trim() : "Not provided";
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ") || "Not provided";
  const localAccountActive = record.payload.localAccountActive === true;

  const wrap = (value: string, font: { widthOfTextAtSize: (text: string, size: number) => number }, size: number, width: number) => {
    const rows: string[] = []; let row = "";
    for (const word of printable(value).split(" ")) {
      const next = row ? `${row} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && row) { rows.push(row); row = word; } else row = next;
    }
    if (row) rows.push(row);
    return rows;
  };
  const header = (page: import("pdf-lib").PDFPage, number: number) => {
    page.drawRectangle({ x: 0, y: 748, width: 595.28, height: 93.89, color: navy });
    page.drawText("FOUNDLY", { x: 42, y: 807, size: 10, font: bold, color: rgb(0.78, 0.91, 0.46) });
    page.drawText("REGISTRATION CONFIRMATION LETTER", { x: 42, y: 777, size: 17, font: bold, color: white });
    page.drawText("LOCAL PRE-REGISTRATION COPY  |  ACTIVATION REQUIRES ONLINE SUBMISSION", { x: 42, y: 760, size: 6.5, font: regular, color: rgb(0.83, 0.82, 0.9) });
    page.drawText(`REFERENCE  ${reference}`, { x: 385, y: 807, size: 8, font: bold, color: white });
    page.drawText(`PAGE ${number} OF 2`, { x: 475, y: 760, size: 7, font: bold, color: rgb(0.83, 0.82, 0.9) });
  };
  const footer = (page: import("pdf-lib").PDFPage, number: number) => {
    page.drawLine({ start: { x: 42, y: 49 }, end: { x: 553, y: 49 }, thickness: 0.65, color: line });
    page.drawText("PRIVATE PROFILE DRAFT - SAVED IN THIS BROWSER ONLY", { x: 42, y: 32, size: 7, font: regular, color: muted });
    page.drawText(`${reference}  |  ${number} / 2`, { x: 443, y: 32, size: 7, font: bold, color: purple });
  };
  const section = (page: import("pdf-lib").PDFPage, title: string, y: number) => {
    page.drawRectangle({ x: 42, y: y - 2, width: 3, height: 13, color: purple });
    page.drawText(title.toUpperCase(), { x: 53, y, size: 8, font: bold, color: navy });
  };
  const drawField = (page: import("pdf-lib").PDFPage, label: string, value: string, x: number, y: number, width: number, height: number) => {
    page.drawRectangle({ x, y, width, height, color: field, borderColor: line, borderWidth: 0.65 });
    page.drawText(printable(label).toUpperCase(), { x: x + 11, y: y + height - 14, size: 6.5, font: bold, color: muted });
    wrap(value, regular, 9.5, width - 22).slice(0, height > 54 ? 3 : 2).forEach((text, index) => page.drawText(text, { x: x + 11, y: y + height - 30 - index * 12, size: 9.5, font: regular, color: ink }));
  };
  const page1 = pdf.addPage([595.28, 841.89]);
  header(page1, 1);
  page1.drawRectangle({ x: 42, y: 694, width: 511, height: 36, color: pale, borderColor: rgb(0.88, 0.85, 0.97), borderWidth: 0.7 });
  page1.drawText("REGISTRATION STATUS", { x: 54, y: 716, size: 6.5, font: bold, color: muted });
  page1.drawText(localAccountActive ? "LOCAL DEMO ACCOUNT ACTIVE ON THIS DEVICE" : "RECEIVED LOCALLY - ACTIVATION PENDING", { x: 54, y: 700, size: 9, font: bold, color: purple });
  page1.drawText(`RECEIVED  ${formatISTDate(record.updatedAt)}`, { x: 430, y: 708, size: 7, font: bold, color: navy });

  page1.drawText(`Dear ${printable(profile.name)},`, { x: 42, y: 669, size: 9, font: bold, color: ink });
  page1.drawText("Thank you for registering with Foundly. This letter confirms that your profile details were received", { x: 42, y: 652, size: 8.5, font: regular, color: ink });
  page1.drawText(localAccountActive ? `on this device under reference ${reference}. This local demo profile is active in this browser.` : `on this device under reference ${reference}. Submit your registration online to activate your account.`, { x: 42, y: 639, size: 8.5, font: regular, color: ink });

  section(page1, "Identity and contact", 604);
  drawField(page1, "Full name", profile.name, 42, 542, 250, 48); drawField(page1, "Email address", profile.email, 302, 542, 251, 48);
  drawField(page1, "Mobile phone", phone, 42, 486, 250, 46); drawField(page1, "Email verification", "Not verified by this local copy", 302, 486, 251, 46);
  section(page1, "Registered address", 458);
  drawField(page1, "Address", address, 42, 386, 511, 58);
  section(page1, "Location and account record", 358);
  drawField(page1, "Latitude", profile.latitude, 42, 298, 250, 46); drawField(page1, "Longitude", profile.longitude, 302, 298, 251, 46);
  drawField(page1, "Saved to this browser (IST)", `${formatISTDateTime(record.updatedAt)} IST`, 42, 242, 250, 46);
  drawField(page1, "Account status", localAccountActive ? "Active local demo · this browser only" : "Activation pending", 302, 242, 251, 46);
  drawField(page1, "Profile photograph", record.payload.avatar ? "Included in the accompanying profile copy" : "Not provided", 42, 186, 250, 46);
  drawField(page1, "Profile signature", record.payload.signatureUpload || record.payload.signatureDataUrl ? "Extracted ink included on page 2" : "Not provided", 302, 186, 251, 46);
  page1.drawText(localAccountActive ? "This confirms a local demo profile only. It is stored in this browser and is not a shared server account." : "This confirmation is a local receipt only. Foundly has not created or activated a server account from this browser copy.", { x: 42, y: 150, size: 7.5, font: regular, color: muted, maxWidth: 510 });
  footer(page1, 1);

  const page2 = pdf.addPage([595.28, 841.89]);
  header(page2, 2);
  page2.drawText("PROFILE MEDIA ATTACHMENT", { x: 42, y: 713, size: 8, font: bold, color: purple });
  page2.drawText("Photograph and signature", { x: 42, y: 684, size: 22, font: bold, color: navy });
  page2.drawText("Uploaded signature marks are isolated from the paper background and embedded as ink.", { x: 42, y: 666, size: 8.5, font: regular, color: muted });
  page2.drawText("PROFILE PHOTOGRAPH", { x: 42, y: 635, size: 7, font: bold, color: muted });
  page2.drawRectangle({ x: 42, y: 386, width: 220, height: 232, color: field, borderColor: line, borderWidth: 0.8 });
  page2.drawText("EXTRACTED PROFILE SIGNATURE", { x: 282, y: 635, size: 7, font: bold, color: muted });
  page2.drawRectangle({ x: 282, y: 386, width: 271, height: 232, color: white, borderColor: line, borderWidth: 0.8 });
  page2.drawText("SIGNATURE IMAGE", { x: 296, y: 594, size: 6.5, font: bold, color: muted });
  page2.drawLine({ start: { x: 298, y: 462 }, end: { x: 537, y: 462 }, thickness: 0.55, color: line });

  const embedImage = async (source: Blob | string | undefined, signature = false) => {
    if (!source) return null;
    const normalized = signature ? await extractSignatureImage(source) : source;
    return pdf.embedPng(await pngBytes(normalized));
  };
  if (record.payload.avatar) {
    const image = await embedImage(record.payload.avatar);
    if (image) { const scale = Math.min(194 / image.width, 206 / image.height); page2.drawImage(image, { x: 55 + (194 - image.width * scale) / 2, y: 399 + (206 - image.height * scale) / 2, width: image.width * scale, height: image.height * scale }); }
  } else page2.drawText("No profile photograph supplied", { x: 58, y: 500, size: 8, font: regular, color: muted });

  const signatureSource = record.payload.signatureInk || record.payload.signatureUpload || record.payload.signatureDataUrl;
  if (signatureSource) {
    try {
      const image = await embedImage(signatureSource, true);
      if (image) { const scale = Math.min(239 / image.width, 108 / image.height); page2.drawImage(image, { x: 298 + (239 - image.width * scale) / 2, y: 475 + (108 - image.height * scale) / 2, width: image.width * scale, height: image.height * scale }); }
    } catch {
      page2.drawText("No visible signature ink was detected. Choose a clear, high-contrast signature image.", { x: 298, y: 516, size: 8, font: regular, color: muted, maxWidth: 239 });
    }
  } else page2.drawText("No saved signature was supplied.", { x: 298, y: 516, size: 8, font: regular, color: muted });
  page2.drawText(printable(profile.name), { x: 298, y: 440, size: 9, font: bold, color: ink });
  page2.drawText("Profile signature on file - image only", { x: 298, y: 424, size: 7, font: regular, color: muted });
  page2.drawText(`Captured in local record ${reference}`, { x: 298, y: 408, size: 7, font: regular, color: muted });

  page2.drawRectangle({ x: 42, y: 226, width: 511, height: 112, color: pale, borderColor: rgb(0.89, 0.87, 0.97), borderWidth: 0.7 });
  page2.drawText("DOCUMENT NOTES", { x: 56, y: 316, size: 7, font: bold, color: purple });
  page2.drawText(localAccountActive ? "This local demo account is active in the current browser." : "This local form confirms a signup draft saved on this device.", { x: 56, y: 294, size: 9, font: bold, color: navy });
  page2.drawText(localAccountActive ? "The profile is not synchronized with a database or another device. Passwords are never stored in the local receipt." : "The draft is not an active account. Passwords are never saved in this local copy. Complete registration after database access is available.", { x: 56, y: 274, size: 8, font: regular, color: muted, maxWidth: 480, lineHeight: 12 });
  footer(page2, 2);

  return pdf.save();
}

export async function downloadLocalRegistrationPdf(record: LocalDraft<LocalRegistrationPayload>) {
  const bytes = await generateLocalRegistrationPdf(record);
  const reference = /^FDY-LOCAL-[A-Z0-9]{8}$/.test(record.payload.localReference ?? "") ? record.payload.localReference! : "FDY-LOCAL";
  const body = new ArrayBuffer(bytes.byteLength); new Uint8Array(body).set(bytes);
  const url = URL.createObjectURL(new Blob([body], { type: "application/pdf" }));
  const link = document.createElement("a"); link.href = url; link.download = `foundly-local-registration-${reference.toLowerCase()}.pdf`; link.style.display = "none";
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
