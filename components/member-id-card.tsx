"use client";

import { PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, LoaderCircle, Mail, QrCode, RotateCcw, RotateCw, ShieldCheck } from "lucide-react";
import { memberQrMatrix } from "@/lib/member-qr";
import { memberBarcodeModules } from "@/lib/member-barcode";
import { extractSignatureImage } from "@/lib/signature-client";
import { formatISTDate } from "@/lib/time-format";

export type MemberCardProfile = {
  id: string;
  name: string | null;
  email: string;
  accountStatus: string;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  createdAt: string;
};

type CardDrag = { pointerId: number; startX: number; startY: number; startRotationX: number; startRotationY: number; width: number; height: number; moved: boolean };

function printable(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?").replace(/\s+/g, " ").trim();
}

function maskedEmail(email: string) {
  const [localPart, domain] = email.split("@");
  return localPart && domain
    ? `${localPart.slice(0, Math.min(2, localPart.length))}${"*".repeat(Math.max(4, localPart.length - 2))}@${domain}`
    : "your registered address";
}

async function pngFromUrl(url: string | null, normalizeSignature = false) {
  if (!url) return null;
  let imageBlob: Blob;
  if (normalizeSignature) imageBlob = await extractSignatureImage(url);
  else {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("A saved profile image could not be loaded.");
    imageBlob = await response.blob();
  }
  const bitmap = await createImageBitmap(imageBlob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("This browser cannot prepare your profile images."); }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const encoded = canvas.toDataURL("image/png").split(",")[1];
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}

function qrPng(matrix: boolean[][]) {
  const quietZone = 4;
  const scale = 8;
  const size = (matrix.length + quietZone * 2) * scale;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare the member QR code.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#19182a";
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect((x + quietZone) * scale, (y + quietZone) * scale, scale, scale);
  }));
  const encoded = canvas.toDataURL("image/png").split(",")[1];
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}

function encodedPdf(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function buildMemberCardPdf(input: {
  profile: MemberCardProfile;
  memberId: string;
  qr: boolean[][];
  avatarUrl: string | null;
  signatureUrl: string | null;
  localMode: boolean;
  returnAddress: string;
}) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Foundly member ID card - ${input.memberId}`);
  pdf.setAuthor("Foundly");
  const page = pdf.addPage([360, 228]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.12, 0.12, 0.19);
  const purple = rgb(0.39, 0.29, 0.88);
  const ink = rgb(0.17, 0.17, 0.23);
  const muted = rgb(0.48, 0.48, 0.56);
  const line = rgb(0.88, 0.87, 0.92);
  const pale = rgb(0.96, 0.95, 1);
  const white = rgb(1, 1, 1);
  const text = (value: string | null | undefined) => printable(value || "Not provided");
  const memberName = text(input.profile.name);
  const fitText = (value: string, font: typeof regular, startSize: number, width: number) => {
    let size = startSize;
    while (size > 6 && font.widthOfTextAtSize(value, size) > width) size -= 0.5;
    if (font.widthOfTextAtSize(value, size) > width) {
      let shortened = value;
      while (shortened.length > 3 && font.widthOfTextAtSize(`${shortened.slice(0, -1)}…`, size) > width) shortened = shortened.slice(0, -1);
      return { value: `${shortened}…`, size };
    }
    return { value, size };
  };
  const drawFitted = (value: string, x: number, y: number, width: number, size: number, font = regular, color = ink) => {
    const fitted = fitText(value, font, size, width);
    page.drawText(fitted.value, { x, y, size: fitted.size, font, color });
  };
  const drawContained = (image: Awaited<ReturnType<typeof pdf.embedPng>>, x: number, y: number, width: number, height: number) => {
    const fitted = image.scaleToFit(width, height);
    page.drawImage(image, { x: x + (width - fitted.width) / 2, y: y + (height - fitted.height) / 2, width: fitted.width, height: fitted.height });
  };

  page.drawRectangle({ x: 0, y: 0, width: 360, height: 228, color: white, borderColor: line, borderWidth: 1 });
  page.drawRectangle({ x: 0, y: 174, width: 360, height: 54, color: navy });
  page.drawRectangle({ x: 0, y: 172, width: 360, height: 2, color: purple });
  page.drawText("FOUNDLY", { x: 18, y: 205, size: 14, font: bold, color: white });
  page.drawText("MEMBER IDENTIFICATION CARD", { x: 18, y: 188, size: 7, font: bold, color: rgb(0.83, 0.9, 0.68) });
  page.drawText("For identification within Foundly only", { x: 18, y: 178, size: 5.2, font: regular, color: rgb(0.78, 0.77, 0.88) });
  page.drawRectangle({ x: 273, y: 192, width: 68, height: 20, color: rgb(0.2, 0.2, 0.3), borderColor: rgb(0.37, 0.36, 0.46), borderWidth: 0.5 });
  drawFitted(input.profile.accountStatus === "ACTIVE" ? "ACTIVE MEMBER" : `ACCOUNT ${text(input.profile.accountStatus).replaceAll("_", " ").toUpperCase()}`, 278, 199, 58, 5.5, bold, rgb(0.83, 0.9, 0.68));

  page.drawRectangle({ x: 17, y: 65, width: 74, height: 99, color: pale, borderColor: line, borderWidth: 0.7 });
  const avatarBytes = await pngFromUrl(input.avatarUrl);
  if (avatarBytes) {
    drawContained(await pdf.embedPng(avatarBytes), 20, 68, 68, 93);
  } else {
    page.drawCircle({ x: 54, y: 114, size: 24, color: rgb(0.9, 0.88, 0.98) });
    const initial = memberName.slice(0, 1).toUpperCase() || "F";
    page.drawText(initial, { x: 48, y: 108, size: 18, font: bold, color: purple });
    page.drawText("PHOTO NOT ON FILE", { x: 26, y: 78, size: 5.5, font: bold, color: muted });
  }

  page.drawText("MEMBER NAME", { x: 102, y: 160, size: 5.8, font: bold, color: muted });
  drawFitted(memberName.toUpperCase(), 102, 145, 158, 13, bold, navy);
  page.drawText("UNIQUE MEMBER ID", { x: 102, y: 132, size: 5.8, font: bold, color: muted });
  drawFitted(input.memberId, 102, 121, 158, 8.2, bold, purple);
  page.drawText("REGISTERED EMAIL", { x: 102, y: 108, size: 5.5, font: bold, color: muted });
  drawFitted(text(input.profile.email), 102, 98, 158, 7, regular, ink);
  page.drawText("PHONE", { x: 102, y: 85, size: 5.5, font: bold, color: muted });
  drawFitted(text(input.profile.phone), 102, 75, 158, 7.2, regular, ink);
  page.drawText("REGISTERED ADDRESS", { x: 102, y: 62, size: 5.5, font: bold, color: muted });
  const address = [input.profile.addressLine1, input.profile.addressLine2, input.profile.city, input.profile.region, input.profile.postalCode, input.profile.country].filter(Boolean).join(", ");
  drawFitted(address || "Not provided", 102, 53, 242, 5.8, regular, ink);

  const qrBytes = qrPng(input.qr);
  page.drawRectangle({ x: 270, y: 82, width: 74, height: 82, color: white, borderColor: line, borderWidth: 0.7 });
  drawContained(await pdf.embedPng(qrBytes), 276, 91, 62, 62);
  page.drawText("SCAN MEMBER ID", { x: 280, y: 86, size: 5.3, font: bold, color: muted });

  page.drawText("SIGNATURE ON FILE", { x: 17, y: 56, size: 5.8, font: bold, color: muted });
  // Signature URLs are already the normalized, transparent black-ink PNG
  // produced when the profile signature was saved. Embed that canonical image
  // directly so a second extraction cannot thin or fade the strokes.
  const signatureBytes = await pngFromUrl(input.signatureUrl, input.localMode);
  if (signatureBytes) {
    const signatureImage = await pdf.embedPng(signatureBytes);
    const fitted = signatureImage.scaleToFit(270, 48);
    page.drawImage(signatureImage, { x: 17, y: 6, width: fitted.width, height: fitted.height });
  } else page.drawText("Signature not provided", { x: 17, y: 22, size: 6.3, font: regular, color: muted });
  // Keep a larger extracted ink mark above a clearly separated baseline.
  page.drawLine({ start: { x: 17, y: 5 }, end: { x: 287, y: 5 }, thickness: 0.7, color: line });
  page.drawText(`SINCE ${formatISTDate(input.profile.createdAt, { day: "2-digit", month: "2-digit", year: "numeric" })}`, { x: 294, y: 18, size: 5, font: bold, color: muted, maxWidth: 61 });

  const reverse = pdf.addPage([360, 228]);
  reverse.drawRectangle({ x: 0, y: 0, width: 360, height: 228, color: white, borderColor: line, borderWidth: 1 });
  reverse.drawRectangle({ x: 0, y: 174, width: 360, height: 54, color: navy });
  reverse.drawRectangle({ x: 0, y: 172, width: 360, height: 2, color: purple });
  reverse.drawText("FOUNDLY", { x: 18, y: 205, size: 14, font: bold, color: white });
  reverse.drawText("IF FOUND, PLEASE RETURN THIS CARD", { x: 18, y: 188, size: 7, font: bold, color: rgb(0.83, 0.9, 0.68) });
  reverse.drawText("RETURN TO FOUNDLY ADMINISTRATION", { x: 20, y: 151, size: 6.5, font: bold, color: muted });

  const addressWords = printable(input.returnAddress).split(/\s+/).filter(Boolean);
  const addressLines: string[] = [];
  let addressLine = "";
  for (const word of addressWords) {
    const nextLine = addressLine ? `${addressLine} ${word}` : word;
    if (regular.widthOfTextAtSize(nextLine, 8) > 320 && addressLine) {
      addressLines.push(addressLine);
      addressLine = word;
    } else addressLine = nextLine;
  }
  if (addressLine) addressLines.push(addressLine);
  addressLines.slice(0, 2).forEach((lineText, index) => reverse.drawText(lineText, { x: 20, y: 134 - index * 12, size: 8, font: regular, color: ink, maxWidth: 320 }));
  reverse.drawText("Verify the member ID in Foundly before returning the card.", { x: 20, y: 101, size: 6.5, font: regular, color: muted, maxWidth: 320 });

  reverse.drawRectangle({ x: 19, y: 28, width: 322, height: 59, color: white, borderColor: line, borderWidth: 0.7 });
  const modules = memberBarcodeModules(input.memberId);
  const barcodeX = 28;
  const barcodeY = 42;
  const barcodeWidth = 304;
  const moduleWidth = barcodeWidth / modules.length;
  for (let index = 0; index < modules.length;) {
    if (!modules[index]) { index++; continue; }
    let end = index + 1;
    while (end < modules.length && modules[end]) end++;
    reverse.drawRectangle({ x: barcodeX + index * moduleWidth, y: barcodeY, width: (end - index) * moduleWidth, height: 35, color: ink });
    index = end;
  }
  reverse.drawText(input.memberId, { x: 28, y: 32, size: 6.2, font: bold, color: ink, maxWidth: 304 });
  reverse.drawText("UNIQUE MEMBER AUTHENTICITY BARCODE", { x: 28, y: 17, size: 5.8, font: bold, color: muted });
  return pdf.save();
}

export function MemberIdCardPanel({ profile, avatarUrl, signatureUrl, localMode = false }: {
  profile: MemberCardProfile;
  avatarUrl: string | null;
  signatureUrl: string | null;
  localMode?: boolean;
}) {
  const [busy, setBusy] = useState<"download" | "otp" | "email" | null>(null);
  const [message, setMessage] = useState("");
  const [extractedSignatureUrl, setExtractedSignatureUrl] = useState("");
  const [otpDialogOpen, setOtpDialogOpen] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [otpFeedback, setOtpFeedback] = useState("");
  const [otpFeedbackError, setOtpFeedbackError] = useState(false);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);
  const [signatureReady, setSignatureReady] = useState(false);
  const [rotationX, setRotationX] = useState(0);
  const [rotationY, setRotationY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const cardDragRef = useRef<CardDrag | null>(null);
  const suppressCardClickRef = useRef(false);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const pdfPreparationRef = useRef<Promise<Uint8Array> | null>(null);
  const busyRef = useRef(false);
  const memberId = `FDY-${profile.id.replace(/[^a-z0-9]/gi, "").toUpperCase()}`;
  const qr = useMemo(() => memberQrMatrix(memberId), [memberId]);
  const barcode = useMemo(() => memberBarcodeModules(memberId), [memberId]);
  const returnAddress = process.env.NEXT_PUBLIC_FOUNDLY_RETURN_ADDRESS?.trim() || "Contact Foundly Administration through the official member portal to arrange a secure return.";
  const address = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ") || "Address not provided";
  const memberName = profile.name || "Foundly member";
  const cardFlipped = Math.cos(rotationX * Math.PI / 180) * Math.cos(rotationY * Math.PI / 180) < 0;

  function rotateToOtherSide() {
    setRotationY((current) => current + 180);
  }

  function startCardDrag(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    cardDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startRotationX: rotationX,
      startRotationY: rotationY,
      width: Math.max(1, bounds.width),
      height: Math.max(1, bounds.height),
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveCard(event: ReactPointerEvent<HTMLElement>) {
    const drag = cardDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (Math.hypot(deltaX, deltaY) > 4) {
      drag.moved = true;
      suppressCardClickRef.current = true;
      setIsDragging(true);
      setRotationY(drag.startRotationY + (deltaX / drag.width) * 360);
      setRotationX(drag.startRotationX - (deltaY / drag.height) * 360);
    }
  }

  function endCardDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = cardDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    cardDragRef.current = null;
    setIsDragging(false);
    if (drag.moved) window.setTimeout(() => { suppressCardClickRef.current = false; }, 0);
  }

  function clickCard() {
    if (suppressCardClickRef.current) {
      suppressCardClickRef.current = false;
      return;
    }
    rotateToOtherSide();
  }

  useEffect(() => {
    // Live media routes and local registration drafts both expose the extracted
    // black-ink PNG already. Reuse it in the card preview and PDF as-is.
    if (!signatureUrl) { setExtractedSignatureUrl(""); setSignatureReady(true); return; }
    if (!localMode) { setExtractedSignatureUrl(signatureUrl); setSignatureReady(true); return; }
    let active = true;
    let previewUrl = "";
    setSignatureReady(false);
    void extractSignatureImage(signatureUrl).then((ink) => {
      previewUrl = URL.createObjectURL(ink);
      if (active) { setExtractedSignatureUrl(previewUrl); setSignatureReady(true); }
      else URL.revokeObjectURL(previewUrl);
    }).catch(() => { if (active) { setExtractedSignatureUrl(""); setSignatureReady(true); } });
    return () => { active = false; if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [signatureUrl, localMode]);

  useEffect(() => {
    if (!otpExpiresAt) { setOtpSecondsLeft(0); return; }
    const update = () => setOtpSecondsLeft(Math.max(0, Math.ceil((otpExpiresAt - Date.now()) / 1000)));
    update();
    otpInputRef.current?.focus();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [otpExpiresAt]);

  async function preparePdf() {
    return buildMemberCardPdf({ profile, memberId, qr, avatarUrl, signatureUrl, localMode, returnAddress });
  }

  async function downloadCard() {
    setBusy("download"); setMessage("");
    try {
      const bytes = await preparePdf();
      const data = new Uint8Array(bytes.byteLength); data.set(bytes);
      const url = URL.createObjectURL(new Blob([data.buffer], { type: "application/pdf" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `foundly-member-card-${memberId}.pdf`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Your Foundly member ID card PDF has been downloaded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The member card PDF could not be prepared.");
    } finally { setBusy(null); }
  }

  async function requestCardOtp() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy("otp"); setMessage("");
    setOtpDialogOpen(true);
    setOtpFeedback("Sending a secure code to your registered email…");
    setOtpFeedbackError(false);
    setOtpCode("");
    setOtpExpiresAt(null);
    pdfBytesRef.current = null;
    // Prepare the personalized card while the email provider is delivering the OTP.
    // This removes image loading and PDF generation from the post-code path.
    pdfPreparationRef.current = preparePdf().then((bytes) => {
      pdfBytesRef.current = bytes;
      return bytes;
    });
    void pdfPreparationRef.current.catch(() => { pdfPreparationRef.current = null; });
    try {
      const response = await fetch("/api/profile/member-card/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: profile.phone || "" }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "The confirmation code could not be sent.");
      setOtpEmail(result.maskedEmail || maskedEmail(profile.email));
      setOtpExpiresAt(Date.now() + Number(result.expiresInSeconds || 300) * 1000);
      setOtpFeedback(result.message || "Enter the six-digit code sent to your registered email.");
      setOtpFeedbackError(false);
    } catch (error) {
      setOtpFeedback(error instanceof Error ? error.message : "The confirmation code could not be sent.");
      setOtpFeedbackError(true);
    } finally { busyRef.current = false; setBusy(null); }
  }

  async function emailCard(code = otpCode) {
    if (!/^\d{6}$/.test(code)) { setOtpFeedback("Enter the six-digit code from your email."); setOtpFeedbackError(true); return; }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy("email"); setOtpFeedback("");
    try {
      const bytes = pdfBytesRef.current ?? await (pdfPreparationRef.current ?? preparePdf());
      pdfBytesRef.current = bytes;
      const response = await fetch("/api/profile/member-card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pdfBase64: encodedPdf(bytes), memberId, otp: code }),
      });
      const result = await response.json();
      if (!response.ok || !result.sent) throw new Error(result.error || result.reason || "The card could not be emailed. Check email delivery settings.");
      setMessage(`Member ID card sent to ${maskedEmail(profile.email)}. Reference SR ${result.referenceNumber}.`);
      setOtpFeedbackError(false);
      setOtpDialogOpen(false);
      setOtpCode("");
      setOtpExpiresAt(null);
      pdfBytesRef.current = null;
      pdfPreparationRef.current = null;
    } catch (error) {
      setOtpFeedback(error instanceof Error ? error.message : "The member card email could not be sent.");
      setOtpFeedbackError(true);
    } finally { busyRef.current = false; setBusy(null); }
  }

  return <section className="dashboard-panel dashboard-wide-panel member-card-workspace" id="member-id-card">
    <div className="dashboard-panel-heading"><div><h2>Your Foundly member ID</h2><p>Download your secure membership card or email a copy to your registered address.</p></div><QrCode size={17} color="#7967dc" /></div>
    <article
      className={`member-card-preview ${isDragging ? "is-dragging" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={cardFlipped ? "Member ID card reverse side. Drag in any direction to rotate or press Enter to flip it." : "Member ID card front. Drag in any direction to rotate or press Enter to flip it."}
      aria-pressed={cardFlipped}
      onClick={clickCard}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); rotateToOtherSide(); } }}
      onPointerDown={startCardDrag}
      onPointerMove={moveCard}
      onPointerUp={endCardDrag}
      onPointerCancel={endCardDrag}
    >
      <div className="member-card-flipper" style={{ transform: `rotateX(${rotationX}deg) rotateY(${rotationY}deg)` }}>
        <section className="member-card-face member-card-front" aria-hidden={cardFlipped}>
          <div className="member-card-top"><div className="member-card-brand"><span className="member-card-mark">f</span><div><strong>foundly</strong><small>MEMBER IDENTIFICATION</small></div></div><span className={`member-card-status ${profile.accountStatus === "ACTIVE" ? "" : "restricted"}`}><i /> {profile.accountStatus.replaceAll("_", " ")}</span></div>
          <div className="member-card-main">
            <div className="member-card-photo">{avatarUrl ? <img src={avatarUrl} alt={`${memberName} profile`} /> : <span>{memberName.slice(0, 1).toUpperCase()}</span>}</div>
            <div className="member-card-details"><small>MEMBER NAME</small><strong>{memberName}</strong><small>UNIQUE MEMBER ID</small><b>{memberId}</b><div className="member-card-contact"><span>{profile.phone || "Phone not provided"}</span><span>{profile.email}</span><span>{address}</span></div></div>
            <div className="member-card-qr-wrap"><svg className="member-card-qr" viewBox="0 0 33 33" role="img" aria-label={`QR code for member ID ${memberId}`}><rect width="33" height="33" fill="#fff" />{qr.map((row, y) => row.map((dark, x) => dark ? <rect key={`${x}-${y}`} x={x + 4} y={y + 4} width="1" height="1" fill="#171626" /> : null))}</svg><small>SCAN MEMBER ID</small></div>
          </div>
          <div className="member-card-footer"><div><small>SIGNATURE ON FILE</small><span className="member-card-signature-slot">{extractedSignatureUrl ? <img src={extractedSignatureUrl} alt="Your extracted black-ink signature" /> : signatureUrl ? <span className="member-card-signature-loading">{signatureReady ? "Signature could not be read" : "Preparing extracted signature…"}</span> : <span className="member-card-signature-loading">Not provided</span>}</span></div><span>MEMBER SINCE {formatISTDate(profile.createdAt, { month: "short", day: "numeric", year: "numeric" })}</span></div>
        </section>
        <section className="member-card-face member-card-back" aria-hidden={!cardFlipped}>
          <div className="member-card-top"><div className="member-card-brand"><span className="member-card-mark">f</span><div><strong>foundly</strong><small>IF FOUND, PLEASE RETURN</small></div></div><span className="member-card-status"><i /> MEMBER CARD</span></div>
          <div className="member-card-back-content">
            <div className="member-card-return"><small>RETURN TO FOUNDLY ADMINISTRATION</small><p>{returnAddress}</p><span>Verify the unique member ID in Foundly before returning this card.</span></div>
            <div className="member-card-barcode-wrap">
              <svg className="member-card-barcode" viewBox={`0 0 ${barcode.length + 20} 52`} role="img" aria-label={`Unique Code 39 authenticity barcode for ${memberId}`} preserveAspectRatio="none">
                <rect width={barcode.length + 20} height="52" fill="#fff" />
                {barcode.map((dark, index) => dark ? <rect key={index} x={index + 10} y="3" width="1" height="34" fill="#19182a" /> : null)}
              </svg>
              <strong>{memberId}</strong>
              <small>UNIQUE MEMBER AUTHENTICITY BARCODE</small>
            </div>
          </div>
        </section>
      </div>
    </article>
    <div className="member-card-flip-controls"><div className="member-card-rotation-buttons"><button type="button" className="button button-light" onClick={rotateToOtherSide} aria-pressed={cardFlipped}><RotateCcw size={14} /> {cardFlipped ? "Show front side" : "View reverse side"}</button><button type="button" className="button button-light" aria-label="Rotate member card 360 degrees horizontally" onClick={() => setRotationY((current) => current + 360)}><RotateCw size={14} /> Spin left/right 360°</button><button type="button" className="button button-light" aria-label="Rotate member card 360 degrees vertically" onClick={() => setRotationX((current) => current + 360)}><RotateCw size={14} /> Spin up/down 360°</button></div><span>Drag in any direction to rotate. Use the controls to flip sides or spin a full turn horizontally or vertically.</span></div>
    <div className="member-card-actions"><button type="button" className="button button-primary" onClick={() => void downloadCard()} disabled={busy !== null}>{busy === "download" ? <><LoaderCircle className="spin" size={14} /> Preparing PDF…</> : <><ArrowDownToLine size={14} /> Download ID card PDF</>}</button><button type="button" className="button button-light" onClick={() => void requestCardOtp()} disabled={busy !== null}>{busy === "otp" ? <><LoaderCircle className="spin" size={14} /> Sending code…</> : <><Mail size={14} /> Email my registered address</>}</button></div>
    <p className="member-card-privacy"><ShieldCheck size={13} /> The QR code contains only your unique Foundly member ID. {localMode ? "This local demo account is stored in this browser." : "Your card is emailed only to your signed-in account address."}</p>
    {message && <p className="account-feedback" role="status">{message}</p>}
    {otpDialogOpen && <div className="member-otp-backdrop" role="presentation"><section className="member-otp-dialog" role="dialog" aria-modal="true" aria-labelledby="member-otp-title" aria-describedby="member-otp-description">
      <div className="member-otp-icon"><ShieldCheck size={20} /></div>
      <button type="button" className="member-otp-close" aria-label="Close confirmation" onClick={() => { setOtpDialogOpen(false); setOtpFeedback(""); }} disabled={busy !== null}>×</button>
      <p className="section-kicker">SECURE EMAIL DELIVERY</p>
      <h3 id="member-otp-title">Confirm your member card</h3>
      <p id="member-otp-description">{otpEmail ? <>Enter the six-digit code sent to <strong>{otpEmail}</strong>.</> : "We’re sending a one-time code to your registered email address."}</p>
      <label className="member-otp-label" htmlFor="member-card-otp">Email confirmation code</label>
      <input ref={otpInputRef} id="member-card-otp" className="member-otp-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="000000" value={otpCode} onChange={(event) => { const nextCode = event.target.value.replace(/\D/g, "").slice(0, 6); setOtpCode(nextCode); if (nextCode.length === 6 && otpSecondsLeft > 0) void emailCard(nextCode); }} disabled={!otpExpiresAt || otpSecondsLeft === 0 || busy !== null} />
      <div className="member-otp-meta"><span>{otpExpiresAt ? otpSecondsLeft ? `Code expires in ${Math.floor(otpSecondsLeft / 60)}:${String(otpSecondsLeft % 60).padStart(2, "0")}` : "Code expired. Request a new one." : "A code will be sent to your registered email."}</span><button type="button" className="member-otp-resend" onClick={() => void requestCardOtp()} disabled={busy !== null}>{busy !== null ? "Sending…" : "Resend code"}</button></div>
      {otpFeedback && <p className={`member-otp-feedback ${otpFeedbackError ? "error" : ""}`} role="status">{otpFeedback}</p>}
      <div className="member-otp-actions"><button type="button" className="button button-light" onClick={() => setOtpDialogOpen(false)} disabled={busy !== null}>Cancel</button><button type="button" className="button button-primary" onClick={() => void emailCard()} disabled={busy !== null || !otpExpiresAt || otpSecondsLeft === 0 || otpCode.length !== 6}>{busy === "email" ? <><LoaderCircle className="spin" size={14} /> Sending card…</> : <><Mail size={14} /> Verify &amp; email PDF</>}</button></div>
    </section></div>}
  </section>;
}
