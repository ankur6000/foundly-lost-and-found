import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import * as pdfLib from "pdf-lib";

const { PDFDocument, StandardFonts, rgb } = pdfLib;

const OTP_LIFETIME_MS = 5 * 60 * 1000;
export const OTP_SEND_WINDOW_MS = 2 * 60 * 60 * 1000;

export type LocalEmailOtp = {
  attemptId: string;
  email: string;
  codeHash: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
  challengeDirection: "left" | "right";
  verificationToken?: string;
  verifiedAt?: number;
};

type LocalOtpGlobals = typeof globalThis & {
  __foundlyLocalOtpByUser?: Map<string, LocalEmailOtp>;
  __foundlyLocalOtpSendTimes?: Map<string, number[]>;
};
const otpGlobals = globalThis as LocalOtpGlobals;
// Keep local-preview state across Next.js development route hot reloads.
const localOtpByUser = otpGlobals.__foundlyLocalOtpByUser ?? (otpGlobals.__foundlyLocalOtpByUser = new Map<string, LocalEmailOtp>());
const localOtpSendTimes = otpGlobals.__foundlyLocalOtpSendTimes ?? (otpGlobals.__foundlyLocalOtpSendTimes = new Map<string, number[]>());

function otpPepper() {
  const configured = process.env.OTP_PEPPER || process.env.AI_ENCRYPTION_KEY;
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return "foundly-local-preview-otp-pepper";
  throw new Error("Configure OTP_PEPPER or AI_ENCRYPTION_KEY before sending verification codes.");
}

export function createEmailOtp() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashEmailOtp(userId: string, attemptId: string, code: string) {
  return createHmac("sha256", otpPepper()).update(`${userId}:${attemptId}:${code}`).digest("hex");
}

export function matchesEmailOtp(userId: string, attemptId: string, code: string, expectedHash: string) {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(hashEmailOtp(userId, attemptId, code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newVerificationToken() {
  return randomBytes(32).toString("base64url");
}

export function normalizePhonePassword(phone: string) {
  return phone.replace(/\D/g, "").slice(-10);
}

export function localOtpStore() {
  return localOtpByUser;
}

export function localOtpCanSend(userId: string, now = Date.now()) {
  const recent = (localOtpSendTimes.get(userId) ?? []).filter((timestamp) => timestamp > now - OTP_SEND_WINDOW_MS);
  localOtpSendTimes.set(userId, recent);
  return recent.length === 0;
}

export function recordLocalOtpSend(userId: string, now = Date.now()) {
  localOtpSendTimes.set(userId, [now]);
}

export function clearLocalOtpCooldown(userId: string) {
  localOtpSendTimes.delete(userId);
}

export function otpExpiryFrom(now: number) {
  return now + OTP_LIFETIME_MS;
}

/** Creates a branded, print-ready one-time-code letter and encrypts it with AES-256. */
export async function createProtectedOtpPdf(input: {
  code: string;
  referenceNumber: string;
  expiresAt: Date;
  phonePassword: string;
  purpose?: "claim-face" | "member-card" | "signup";
}) {
  const memberCardRequest = input.purpose === "member-card";
  const signupRequest = input.purpose === "signup";
  const documentTitle = signupRequest ? "Foundly email verification" : memberCardRequest ? "Foundly member card delivery confirmation" : "Foundly secure claim verification";
  const document = await PDFDocument.create();
  document.setTitle(documentTitle);
  document.setAuthor("Foundly Account Security");
  document.setSubject(`${signupRequest ? "Account registration" : memberCardRequest ? "Member ID card email" : "Face verification"} | SR ${input.referenceNumber}`);
  const page = document.addPage([595.28, 841.89]);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.12, 0.20);
  const muted = rgb(0.40, 0.41, 0.50);
  const purple = rgb(0.37, 0.27, 0.90);
  const pale = rgb(0.97, 0.96, 1);
  const line = rgb(0.86, 0.85, 0.91);
  const drawText = (text: string, x: number, y: number, size: number, font = regular, color = ink) => page.drawText(text, { x, y, size, font, color });

  page.drawRectangle({ x: 22, y: 22, width: 551, height: 797, borderColor: line, borderWidth: 1 });
  page.drawRectangle({ x: 23, y: 705, width: 549, height: 113, color: ink });
  page.drawRectangle({ x: 42, y: 756, width: 39, height: 39, color: purple });
  drawText("F", 56, 766, 20, bold, rgb(1, 1, 1));
  drawText("foundly", 92, 771, 22, bold, rgb(1, 1, 1));
  drawText("ACCOUNT SECURITY  /  CONFIDENTIAL", 42, 730, 8, bold, rgb(0.84, 0.82, 1));
  drawText(`SERVICE REFERENCE  SR ${input.referenceNumber}`, 350, 730, 8, bold, rgb(0.91, 0.90, 1));

  drawText(signupRequest ? "Verify your email address" : memberCardRequest ? "Member card email confirmation" : "Secure claim verification", 42, 658, 25, bold);
  drawText("Your one-time code is ready", 42, 634, 13, bold, purple);
  drawText(signupRequest ? "Enter this code on the registration page to verify your email and finish creating your account." : memberCardRequest ? "Enter this code in Foundly to authorize emailing your member ID card." : "Enter this code in Foundly to confirm your email before the live face check.", 42, 610, 10, regular, muted);

  page.drawRectangle({ x: 42, y: 472, width: 511, height: 112, color: pale, borderColor: rgb(0.82, 0.79, 0.97), borderWidth: 1 });
  page.drawRectangle({ x: 43, y: 573, width: 509, height: 10, color: purple });
  drawText("ONE-TIME EMAIL CODE", 64, 548, 9, bold, purple);
  drawText(`${input.code.slice(0, 3)}  ${input.code.slice(3)}`, 64, 505, 31, bold, ink);
  drawText("Valid for 5 minutes from delivery of this email", 64, 486, 9, regular, muted);

  drawText("DOCUMENT ACCESS", 42, 438, 8, bold, purple);
  drawText(signupRequest ? "This PDF is protected with your registration mobile number." : "This PDF is protected with your registered mobile number.", 42, 417, 12, bold);
  drawText(signupRequest ? "Enter the last 10 digits of the mobile number you entered during signup." : "Enter the 10-digit mobile number saved on your Foundly profile.", 42, 397, 9, regular, muted);
  drawText("Do not include the country calling code, spaces, brackets, or a plus sign.", 42, 382, 9, regular, muted);

  page.drawRectangle({ x: 42, y: 300, width: 511, height: 55, color: rgb(0.985, 0.984, 0.995), borderColor: line, borderWidth: 1 });
  drawText("TRACKING REFERENCE", 58, 334, 8, bold, muted);
  drawText(`SR ${input.referenceNumber}`, 58, 313, 13, bold, ink);
  drawText(signupRequest ? "Requested for account registration" : memberCardRequest ? "Requested for your member ID card" : "Requested for secure claim verification", 300, 321, 8, regular, muted);

  drawText("SECURITY INFORMATION", 42, 269, 8, bold, purple);
  const securityRows = [
    "01  This code expires in 5 minutes and can be used once.",
    "02  Foundly staff will never ask you to share this code.",
    "03  If you did not request this check, delete the message and do not continue.",
  ];
  securityRows.forEach((text, index) => {
    const y = 244 - index * 23;
    page.drawRectangle({ x: 42, y: y - 5, width: 511, height: 20, borderColor: line, borderWidth: 0.6 });
    drawText(text, 52, y + 1, 8.5, regular, muted);
  });

  page.drawLine({ start: { x: 42, y: 148 }, end: { x: 553, y: 148 }, thickness: 1, color: line });
  drawText("Foundly Account Security", 42, 125, 9, bold, ink);
  drawText("Private verification document. Keep it secure and delete it after use.", 42, 108, 8, regular, muted);
  drawText(signupRequest ? "FOUNDLY  |  ACCOUNT VERIFICATION" : memberCardRequest ? "FOUNDLY  |  MEMBER CARD SECURITY" : "FOUNDLY  |  SECURE CLAIM VERIFICATION", 343, 125, 7, bold, muted);
  drawText(signupRequest ? "This code verifies the email address for this account registration." : "This code is not proof of ownership or approval of a claim.", 42, 76, 8, regular, muted);

  // Disable object streams for broad compatibility with modern PDF readers.
  const plain = await document.save({ useObjectStreams: false });
  const { configure, lock } = await import("pdf-lib-encrypt");
  configure(pdfLib);
  return lock(plain, input.phonePassword);
}
export function phonePasswordHint(phone: string) {
  const digits = normalizePhonePassword(phone);
  return digits.length === 10 ? `ending in ${digits.slice(-4)}` : "saved on your profile";
}
