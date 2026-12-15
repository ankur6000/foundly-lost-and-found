import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getAuthUser } from "@/lib/auth";
import { decryptPrivateText } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import { extractSignatureInk } from "@/lib/signature-image";
import { formatISTDateTime } from "@/lib/time-format";

export const runtime = "nodejs";

function printable(value: string | null | undefined) {
  return (value || "Not provided").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?");
}

export async function GET(_request: Request, context: { params: Promise<{ dispatchId: string }> }) {
  const user = await getAuthUser();
  if (!user) return new Response("Sign in required", { status: 401 });
  const { dispatchId } = await context.params;
  try {
    const dispatch = await prisma.deliveryDispatch.findUnique({
      where: { id: dispatchId },
      include: {
        claim: { select: { claimantId: true, item: { select: { reporterId: true, title: true } } } },
        agreement: { select: { giverNameSnapshot: true, receiverNameSnapshot: true, giverSignatureEncrypted: true, receiverSignatureEncrypted: true, giverSignedAt: true, receiverSignedAt: true } },
      },
    });
    if (!dispatch) return new Response("Receipt not found", { status: 404 });
    const isParty = user.id === dispatch.claim.claimantId || user.id === dispatch.claim.item.reporterId;
    if (user.role !== "ADMIN" && !isParty) return new Response("Forbidden", { status: 403 });

    const pdf = await PDFDocument.create();
    pdf.setTitle(`Foundly collection receipt ${dispatch.trackingCode}`);
    pdf.setSubject("Lost and found collection route receipt");
    pdf.setCreator("Foundly Lost and Found");
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page = pdf.addPage([595.28, 841.89]);
    const ink = rgb(0.12, 0.12, 0.19);
    const muted = rgb(0.43, 0.44, 0.52);
    const purple = rgb(0.37, 0.29, 0.84);
    const pale = rgb(0.96, 0.95, 0.99);
    const line = rgb(0.89, 0.88, 0.93);
    page.drawRectangle({ x: 0, y: 744, width: 595.28, height: 97.89, color: ink });
    page.drawText("FOUNDLY", { x: 42, y: 809, font: bold, size: 9, color: rgb(0.82, 0.94, 0.51) });
    page.drawText("Collection receipt", { x: 42, y: 775, font: bold, size: 24, color: rgb(1, 1, 1) });
    page.drawText(printable(dispatch.trackingCode), { x: 390, y: 808, font: bold, size: 11, color: rgb(1, 1, 1) });
    page.drawText(`Created ${formatISTDateTime(dispatch.createdAt, { dateStyle: "short", timeStyle: "short" })} IST`, { x: 390, y: 790, font: regular, size: 8, color: rgb(0.85, 0.84, 0.92) });

    let y = 711;
    page.drawText("ROUTE SUMMARY", { x: 42, y, font: bold, size: 8, color: muted }); y -= 20;
    page.drawText(dispatch.mode === "IN_PERSON" ? "In-person collection" : "Courier delivery", { x: 42, y, font: bold, size: 17, color: ink });
    page.drawText(`Status: ${printable(dispatch.status.replaceAll("_", " "))}`, { x: 380, y: y + 2, font: bold, size: 9, color: purple }); y -= 17;
    page.drawText(`Item: ${printable(dispatch.claim.item.title)}`, { x: 42, y, font: regular, size: 10, color: ink }); y -= 19;
    page.drawRectangle({ x: 42, y: y - 56, width: 510, height: 68, color: pale });
    page.drawText("Reported map distance", { x: 56, y: y - 10, font: bold, size: 8, color: muted });
    page.drawText(dispatch.distanceM === null ? "Coordinates not available; courier selected" : `${Math.round(dispatch.distanceM)} metres`, { x: 56, y: y - 28, font: bold, size: 11, color: ink });
    page.drawText("Routing rule", { x: 306, y: y - 10, font: bold, size: 8, color: muted });
    page.drawText("Under 100 m: pickup  |  100 m or more: courier", { x: 306, y: y - 28, font: regular, size: 9, color: ink });
    const pickupMap = dispatch.pickupLatitude !== null && dispatch.pickupLongitude !== null ? `${dispatch.pickupLatitude.toFixed(5)}, ${dispatch.pickupLongitude.toFixed(5)}` : "Not shared";
    const deliveryMap = dispatch.deliveryLatitude !== null && dispatch.deliveryLongitude !== null ? `${dispatch.deliveryLatitude.toFixed(5)}, ${dispatch.deliveryLongitude.toFixed(5)}` : "Not shared";
    page.drawText(`Pickup map: ${pickupMap}  |  Delivery map: ${deliveryMap}`, { x: 56, y: y - 48, font: regular, size: 7, color: muted });
    y -= 83;

    page.drawText("PARTICIPANTS", { x: 42, y, font: bold, size: 8, color: muted }); y -= 17;
    page.drawText("HANDING OVER THE ITEM", { x: 42, y, font: bold, size: 7, color: muted });
    page.drawText("RECEIVING THE ITEM", { x: 306, y, font: bold, size: 7, color: muted }); y -= 14;
    page.drawText(printable(dispatch.pickupNameSnapshot), { x: 42, y, font: bold, size: 10, color: ink });
    page.drawText(printable(dispatch.deliveryNameSnapshot), { x: 306, y, font: bold, size: 10, color: ink }); y -= 15;
    page.drawText(printable(dispatch.pickupPhoneSnapshot), { x: 42, y, font: regular, size: 8, color: muted });
    page.drawText(printable(dispatch.deliveryPhoneSnapshot), { x: 306, y, font: regular, size: 8, color: muted }); y -= 17;

    page.drawText("PICKUP ADDRESS", { x: 42, y, font: bold, size: 7, color: muted });
    page.drawText("DELIVERY ADDRESS", { x: 306, y, font: bold, size: 7, color: muted }); y -= 13;
    const wrap = (value: string, x: number, top: number) => {
      const words = printable(value).split(/\s+/); let line = ""; let currentY = top;
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (regular.widthOfTextAtSize(next, 8) > 220 && line) { page.drawText(line, { x, y: currentY, font: regular, size: 8, color: ink }); currentY -= 12; line = word; }
        else line = next;
      }
      if (line) page.drawText(line, { x, y: currentY, font: regular, size: 8, color: ink });
    };
    wrap(dispatch.pickupAddressSnapshot, 42, y);
    wrap(dispatch.deliveryAddressSnapshot, 306, y);
    y -= 55;

    page.drawRectangle({ x: 42, y: y - 105, width: 510, height: 116, borderColor: rgb(0.89, 0.88, 0.93), borderWidth: 0.8, color: rgb(1, 1, 1) });
    page.drawText(dispatch.mode === "COURIER" ? "COURIER PARTNER" : "IN-PERSON COLLECTION", { x: 56, y: y - 10, font: bold, size: 8, color: muted });
    page.drawText(dispatch.mode === "COURIER" ? (dispatch.courierCompanySnapshot ? `${printable(dispatch.courierCompanySnapshot)} · ${printable(dispatch.courierNameSnapshot)}` : "No courier assigned yet") : `Meet with ${printable(dispatch.pickupNameSnapshot)}`, { x: 56, y: y - 29, font: bold, size: 12, color: ink });
    page.drawText(dispatch.mode === "COURIER" ? `Contact: ${printable(dispatch.courierPhoneSnapshot)}  |  ${printable(dispatch.courierEmailSnapshot)}` : `Collection place: ${printable(dispatch.pickupAddressSnapshot)}`, { x: 56, y: y - 47, font: regular, size: 8, color: ink, maxWidth: 480 });
    page.drawText(dispatch.mode === "COURIER" ? `Courier office: ${printable(dispatch.courierAddressSnapshot)}` : "No courier is required for this route.", { x: 56, y: y - 64, font: regular, size: 8, color: ink, maxWidth: 480 });
    page.drawText(dispatch.mode === "COURIER" && dispatch.status === "QUEUED" ? "Dispatch assignment is queued for courier confirmation." : "Keep this receipt. Both participants and authorized administrators can access it.", { x: 56, y: y - 88, font: regular, size: 8, color: muted, maxWidth: 480 });

    const agreement = dispatch.agreement;
    if (agreement.giverSignedAt && agreement.receiverSignedAt) {
      const signatureImage = async (encrypted: Uint8Array | null) => {
        if (!encrypted) return null;
        try {
          const raw = Buffer.from(decryptPrivateText(encrypted), "base64");
          return await pdf.embedPng(await extractSignatureInk(raw));
        } catch { return null; }
      };
      const [giverSignature, receiverSignature] = await Promise.all([
        signatureImage(agreement.giverSignatureEncrypted), signatureImage(agreement.receiverSignatureEncrypted),
      ]);
      page.drawText("SIGNED HANDOFF CONFIRMATION", { x: 42, y: 310, font: bold, size: 8, color: purple });
      const drawSignatureField = (name: string, image: Awaited<ReturnType<typeof signatureImage>>, x: number) => {
        page.drawRectangle({ x, y: 202, width: 246, height: 94, color: rgb(1, 1, 1), borderColor: line, borderWidth: 0.7 });
        page.drawText(printable(name), { x: x + 12, y: 277, font: bold, size: 8, color: ink, maxWidth: 222 });
        page.drawText("EXTRACTED SIGNATURE", { x: x + 12, y: 262, font: regular, size: 6.5, color: muted });
        if (image) {
          const scale = Math.min(220 / image.width, 48 / image.height);
          const width = image.width * scale; const height = image.height * scale;
          page.drawImage(image, { x: x + 12 + (220 - width) / 2, y: 210 + (48 - height) / 2, width, height });
        } else page.drawText("Signature image unavailable", { x: x + 12, y: 232, font: regular, size: 7, color: muted });
        page.drawLine({ start: { x: x + 12, y: 210 }, end: { x: x + 234, y: 210 }, thickness: 0.5, color: line });
      };
      drawSignatureField(agreement.giverNameSnapshot, giverSignature, 42);
      drawSignatureField(agreement.receiverNameSnapshot, receiverSignature, 306);
    }

    page.drawLine({ start: { x: 42, y: 45 }, end: { x: 553, y: 45 }, thickness: 0.6, color: rgb(0.89, 0.88, 0.93) });
    page.drawText("Foundly private collection receipt · Created when the claim was approved.", { x: 42, y: 29, font: regular, size: 7, color: muted });
    const bytes = await pdf.save();
    const body = new Uint8Array(bytes.byteLength); body.set(bytes);
    return new Response(body.buffer, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="foundly-${dispatch.trackingCode}-receipt.pdf"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Receipt generation failed. Check the MongoDB connection.", { status: 503 });
  }
}
