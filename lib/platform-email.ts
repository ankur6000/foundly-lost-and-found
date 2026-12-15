import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import nodemailer from "nodemailer";
import { getISTYearMonth } from "@/lib/time-format";

export type PlatformEmailAttachment = {
  filename: string;
  content: Uint8Array;
  contentType: string;
  contentId?: string;
};

export type PlatformNewsletter = {
  intro?: string;
  stats: { label: string; value: number }[];
  registrationTrend?: { label: string; value: number }[];
  generatedAt?: string;
};

export type PlatformEmailInput = {
  to: string;
  recipientName?: string;
  subject: string;
  text: string;
  referenceNumber?: string;
  fieldsUpdated?: string[];
  details?: { label: string; value: string }[];
  systemSignoff?: { name: string; role: string; note?: string };
  action?: { label: string; url: string };
  attachments?: PlatformEmailAttachment[];
  newsletter?: PlatformNewsletter;
};

export type PlatformEmailResult = { sent: boolean; configured: boolean; retryable?: boolean; reason: string | null; referenceNumber?: string };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

function actionUrl(value: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const resolved = value.startsWith("/") ? new URL(value, base) : new URL(value);
  const appUrl = new URL(base);
  const sameOrigin = resolved.origin === appUrl.origin;
  const sameLocalHost = ["localhost", "127.0.0.1"].includes(resolved.hostname) && ["localhost", "127.0.0.1"].includes(appUrl.hostname) && resolved.port === appUrl.port;
  if ((!sameOrigin && !sameLocalHost) || (resolved.protocol !== "https:" && resolved.hostname !== "localhost" && resolved.hostname !== "127.0.0.1")) return null;
  return resolved.toString();
}

export function createEmailReferenceNumber() {
  return randomInt(100_000_000_000, 1_000_000_000_000).toString();
}

function emailFieldLabel(field: string) {
  const labels: Record<string, string> = {
    name: "Full name",
    email: "Email address",
    phone: "Mobile phone",
    addressLine1: "Street address",
    addressLine2: "Apartment or unit",
    city: "City",
    region: "State or region",
    postalCode: "Postal code",
    country: "Country",
    latitude: "Map latitude",
    longitude: "Map longitude",
    localStatus: "Report status",
    location: "Reported location",
    publicImageDataUrl: "Item photo",
    accountStatus: "Account status",
    role: "Account role",
    requirePasswordChange: "Password reset requirement",
    title: "Item title",
    category: "Item category",
    description: "Item description",
    brand: "Brand",
    color: "Color",
    condition: "Item condition",
    modelNumber: "Model number",
    serialNumber: "Serial number",
    privateHints: "Private ownership hints",
    locationLabel: "Reported location",
    eventDate: "Incident date",
    status: "Report status",
  };
  const trimmed = field.trim();
  return labels[trimmed] || trimmed.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function prepareEmail(input: PlatformEmailInput): PlatformEmailInput & { referenceNumber: string } {
  const referenceMatch = input.subject.match(/\bSR[\s:#-]*(\d{12})\b/i) || input.text.match(/\bSR[\s:#-]*(\d{12})\b/i);
  const referenceNumber = input.referenceNumber && /^\d{12}$/.test(input.referenceNumber)
    ? input.referenceNumber
    : referenceMatch?.[1] || createEmailReferenceNumber();
  const existingFields = input.text.match(/^\s*Fields updated\s*:\s*(.+)$/im)?.[1];
  const fieldsUpdated = [...new Set((input.fieldsUpdated?.length ? input.fieldsUpdated : existingFields?.split(/[,;]+/) || [])
    .map((field) => field.trim()).filter(Boolean))];
  const subjectBase = input.subject.replace(/\s*(?:[|·-]\s*)?SR[\s:#-]*\d{12}\s*$/i, "").trim();
  const cleanText = input.text
    .replace(/^\s*Service reference\s*:\s*SR\s*\d{12}\s*$/gim, "")
    .replace(/^\s*Fields updated\s*:\s*.*$/gim, "")
    .trim();
  const greeting = cleanText.match(/^(?:hello|hi|dear)\s+([^,\n]{1,100}),?\s*(?:\r?\n|$)/i);
  const recipientName = (input.recipientName || greeting?.[1] || "Foundly member").replace(/[\r\n<>]/g, " ").trim().slice(0, 100) || "Foundly member";
  const bodyText = greeting ? cleanText.slice(greeting[0].length).trim() : cleanText;
  return { ...input, recipientName, subject: `${subjectBase} | SR ${referenceNumber}`, text: bodyText, referenceNumber, fieldsUpdated };
}

function emailCategory(subject: string, newsletter?: PlatformNewsletter) {
  if (newsletter) return "COMMUNITY NEWSLETTER";
  const normalized = subject.toLowerCase();
  if (/password|recover|reset|security|sign.?in/.test(normalized)) return "ACCOUNT SECURITY";
  if (/match|claim|found|lost|item|pickup|courier|handoff/.test(normalized)) return "ITEM UPDATE";
  if (/welcome|register|account created/.test(normalized)) return "WELCOME TO FOUNDLY";
  return "FOUNDLY ACCOUNT UPDATE";
}

function emailOutcome(input: PlatformEmailInput) {
  const copy = `${input.subject}\n${input.text}`.toLowerCase();
  if (/\b(rejected|rejection|declined|not approved)\b/.test(copy)) return { label: "REJECTED · CASE CLOSED", tone: "rejected" as const };
  if (/\b(?:was|has been|is|request was)\s+approved\b|\bapproved successfully\b/.test(copy)) return { label: "APPROVED", tone: "approved" as const };
  if (/\b(?:was|has been|is)\s+resolved\b|\bresolved and closed\b/.test(copy)) return { label: "RESOLVED · CASE CLOSED", tone: "resolved" as const };
  return null;
}

function createHtml(input: PlatformEmailInput & { referenceNumber: string }) {
  const paragraphs = input.text.split(/\n{2,}/).map((paragraph) =>
    `<p style="Margin:0 0 16px;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.75;white-space:pre-line">${escapeHtml(paragraph)}</p>`,
  ).join("");
  const messagePanel = paragraphs ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:0 0 22px"><tr><td bgcolor="#f8f7ff" style="background-color:#f8f7ff;border:1px solid #e3e0f2;border-bottom:0;border-radius:8px 8px 0 0;color:#5941d5;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:11px 14px">MESSAGE DETAILS | SR ${input.referenceNumber}</td></tr><tr><td style="border:1px solid #e3e0f2;border-radius:0 0 8px 8px;padding:17px 16px 2px">${paragraphs}</td></tr></table>` : "";
  const target = input.action ? actionUrl(input.action.url) : null;
  const action = target ? `<tr><td style="padding:8px 0 18px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#6548ed" style="border-radius:10px"><a href="${escapeHtml(target)}" style="border:1px solid #6548ed;border-radius:10px;color:#ffffff;display:inline-block;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;line-height:20px;padding:14px 23px;text-align:center;text-decoration:none">${escapeHtml(input.action!.label)} &nbsp; &rarr;</a></td></tr></table></td></tr><tr><td style="padding:0 0 20px;color:#77788b;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6">If the button does not open, copy this secure link into your browser:<br><a href="${escapeHtml(target)}" style="color:#5941d5;word-break:break-all">${escapeHtml(target)}</a></td></tr>` : "";
  const trackingRows = [
    `<tr><td style="border:1px solid #e3e0f2;border-bottom:0;color:#77778b;font-family:Arial,Helvetica,sans-serif;font-size:12px;padding:12px 14px;width:38%">Service reference</td><td style="border:1px solid #e3e0f2;border-bottom:0;color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;letter-spacing:.5px;padding:12px 14px">SR ${input.referenceNumber}</td></tr>`,
    ...(input.fieldsUpdated?.length ? [`<tr><td style="border:1px solid #e3e0f2;color:#77778b;font-family:Arial,Helvetica,sans-serif;font-size:12px;padding:12px 14px;vertical-align:top">Fields updated</td><td style="border:1px solid #e3e0f2;color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;padding:12px 14px">${input.fieldsUpdated.map((field) => escapeHtml(emailFieldLabel(field))).join("<br>")}</td></tr>`] : []),
  ].join("");
  const trackingPanel = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse"><tr><td colspan="2" bgcolor="#f8f7ff" style="background-color:#f8f7ff;border:1px solid #e3e0f2;color:#5941d5;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:10px 14px">EMAIL TRACKING DETAILS</td></tr>${trackingRows}</table>`;
  const detailRows = (input.details ?? []).slice(0, 8).map((detail, index, rows) => {
    const last = index === rows.length - 1;
    const border = last ? "1px solid #e3e0f2" : "1px solid #e3e0f2;border-bottom:0";
    return `<tr><td style="border:${border};color:#77778b;font-family:Arial,Helvetica,sans-serif;font-size:12px;padding:11px 14px;width:38%;vertical-align:top">${escapeHtml(detail.label)}</td><td style="border:${border};color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;padding:11px 14px">${escapeHtml(detail.value)}</td></tr>`;
  }).join("");
  const detailsPanel = detailRows ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin-top:16px"><tr><td colspan="2" bgcolor="#fbfaff" style="background-color:#fbfaff;border:1px solid #e3e0f2;border-bottom:0;color:#5941d5;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:10px 14px">NAME CHANGE ACKNOWLEDGMENT</td></tr>${detailRows}</table>` : "";
  const newsletterStats = (input.newsletter?.stats ?? []).slice(0, 8);
  const maxNewsletterValue = Math.max(1, ...newsletterStats.map((stat) => Math.max(0, Math.floor(stat.value))));
  const newsletterRows = newsletterStats.map((stat) => {
    const value = Math.max(0, Math.floor(stat.value));
    const width = value === 0 ? 0 : Math.max(6, Math.round(value / maxNewsletterValue * 100));
    return `<tr><td style="border:1px solid #e3e0f2;border-bottom:0;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:12px;padding:11px 12px;width:38%">${escapeHtml(stat.label.slice(0, 70))}</td><td style="border:1px solid #e3e0f2;border-bottom:0;padding:9px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;padding:0 0 6px">${value.toLocaleString("en-US")}</td></tr><tr><td bgcolor="#f0edff" height="7" style="height:7px;background-color:#f0edff;border-radius:5px;font-size:1px;line-height:1px"><table role="presentation" width="${width}%" height="7" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#7055e8" height="7" style="height:7px;background-color:#7055e8;border-radius:5px;font-size:1px;line-height:1px">&nbsp;</td></tr></table></td></tr></table></td></tr>`;
  }).join("");
  const newsletterPanel = input.newsletter && newsletterRows
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:0 0 22px"><tr><td colspan="2" bgcolor="#f8f7ff" style="background-color:#f8f7ff;border:1px solid #e3e0f2;color:#5941d5;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:11px 14px">FOUNDLY COMMUNITY IMPACT</td></tr>${newsletterRows}<tr><td colspan="2" style="border:1px solid #e3e0f2;border-top:0;color:#858598;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.5;padding:10px 12px">A snapshot of community activity when this newsletter was prepared.</td></tr></table>`
    : "";
  const registrationTrend = (input.newsletter?.registrationTrend ?? []).slice(-6);
  const maxRegistrationCount = Math.max(1, ...registrationTrend.map((point) => Math.max(0, Math.floor(point.value))));
  const registrationRows = registrationTrend.map((point) => {
    const value = Math.max(0, Math.floor(point.value));
    const width = value === 0 ? 0 : Math.max(5, Math.round(value / maxRegistrationCount * 100));
    return `<tr><td style="border:1px solid #e3e0f2;border-bottom:0;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:11px;padding:9px 11px;width:25%">${escapeHtml(point.label.slice(0, 18))}</td><td style="border:1px solid #e3e0f2;border-bottom:0;color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;padding:9px 11px;width:15%">${value.toLocaleString("en-US")}</td><td style="border:1px solid #e3e0f2;border-bottom:0;padding:9px 11px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#f0edff" height="7" style="height:7px;background-color:#f0edff;border-radius:5px;font-size:1px;line-height:1px"><table role="presentation" width="${width}%" height="7" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#806af1" height="7" style="height:7px;background-color:#806af1;border-radius:5px;font-size:1px;line-height:1px">&nbsp;</td></tr></table></td></tr></table></td></tr>`;
  }).join("");
  const registrationChart = registrationRows
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:0 0 22px"><tr><td colspan="3" bgcolor="#f8f7ff" style="background-color:#f8f7ff;border:1px solid #e3e0f2;color:#5941d5;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:11px 14px">MEMBER REGISTRATIONS · LAST 6 MONTHS</td></tr>${registrationRows}<tr><td colspan="3" style="border:1px solid #e3e0f2;border-top:0;color:#858598;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.5;padding:9px 11px">New accounts created in each calendar month.</td></tr></table>`
    : "";
  const newsletterIntro = input.newsletter?.intro?.trim()
    ? `<p style="Margin:0 0 16px;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.75;white-space:pre-line">${escapeHtml(input.newsletter.intro)}</p>`
    : "";
  const newsletterAttachmentNote = input.newsletter && input.attachments?.some((attachment) => attachment.contentType === "application/pdf")
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:0 0 20px"><tr><td style="border:1px solid #dcd6f7;background:#fbfaff;color:#49445f;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;padding:12px 14px"><strong style="color:#5941d5">Attached:</strong> your personalized 24-page Foundly community report, with member growth, pie charts, recovery progress, support activity, and reporting notes.</td></tr></table>`
    : "";
  const newsletterHero = input.newsletter && input.attachments?.some((attachment) => attachment.contentId === "foundly-community-animation")
    ? `<tr><td style="padding:0 0 20px"><img src="cid:foundly-community-animation" width="550" alt="Foundly community impact, member growth, recovery, and support" style="display:block;width:100%;max-width:550px;height:auto;border:0;border-radius:12px;background-color:#211f35"></td></tr>`
    : "";
  const systemSignoff = input.systemSignoff ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:2px 0 20px"><tr><td style="border-left:3px solid #6548ed;padding:3px 0 3px 14px"><div style="color:#5941d5;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-style:italic;line-height:1.2">Foundly</div><div style="color:#26243a;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;line-height:1.6">${escapeHtml(input.systemSignoff.name)}</div><div style="color:#77778b;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5">${escapeHtml(input.systemSignoff.role)}</div>${input.systemSignoff.note ? `<div style="color:#8a8b96;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.5">${escapeHtml(input.systemSignoff.note)}</div>` : ""}</td></tr></table>` : "";
  const preheader = escapeHtml(input.text.replace(/\s+/g, " ").slice(0, 140));
  const closingSignature = '<tr><td style="padding:8px 0 22px;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7">Warm regards,<br><strong style="color:#26243a;font-weight:700">Admin</strong></td></tr>';
  const category = emailCategory(input.subject, input.newsletter);
  const displaySubject = input.subject.replace(/\s*\|\s*SR\s*\d{12}\s*$/i, "");
  const salutation = `<tr><td style="padding:0 0 20px;color:#45465a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7">Dear <strong style="color:#26243a;font-weight:700">${escapeHtml(input.recipientName || "Foundly member")}</strong>,</td></tr>`;
  const outcome = emailOutcome(input);
  const outcomeNotice = outcome
    ? `<tr><td style="padding:0 0 20px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="border:1px solid ${outcome.tone === "rejected" ? "#efb9bd" : "#b9dfc2"};border-radius:7px;background-color:${outcome.tone === "rejected" ? "#fff1f2" : "#effaf1"};color:${outcome.tone === "rejected" ? "#ad2634" : "#237a45"};font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:.3px;padding:10px 14px">${outcome.label}</td></tr></table></td></tr>`
    : "";
  const year = getISTYearMonth(new Date()).year;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="x-apple-disable-message-reformatting">
    <title>${escapeHtml(input.subject)}</title>
  </head>
  <body style="Margin:0;background-color:#f4f4f8;padding:0">
    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${preheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f4f8">
      <tr><td align="center" style="padding:36px 14px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:620px">
          <tr><td style="background-color:#211f35;border-radius:16px 16px 0 0;padding:24px 34px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              <tr>
                <td><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                  <td align="center" width="38" height="38" bgcolor="#6548ed" style="background-color:#6548ed;border-radius:11px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:19px;font-weight:bold">f</td>
                  <td style="padding-left:11px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:800;letter-spacing:-1px">foundly</td>
                </tr></table></td>

              </tr>
            </table>
          </td></tr>
          <tr><td bgcolor="#6548ed" style="background-color:#6548ed;border-left:1px solid #6548ed;border-right:1px solid #6548ed;padding:0 22px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
              <td align="center" width="33%" style="border-right:1px solid #8d7bf3;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:.45px;line-height:1.45;padding:12px 6px">PRIVATE<br>MEMBER UPDATES</td>
              <td align="center" width="34%" style="border-right:1px solid #8d7bf3;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:.45px;line-height:1.45;padding:12px 6px">CLEAR<br>SERVICE REFERENCES</td>
              <td align="center" width="33%" style="color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:.45px;line-height:1.45;padding:12px 6px">COMMUNITY<br>SUPPORT</td>
            </tr></table>
          </td></tr>
          <tr><td style="background-color:#ffffff;border-left:1px solid #e7e6ef;border-right:1px solid #e7e6ef;padding:36px 34px 24px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              <tr><td style="padding:0 0 12px"><span style="background-color:#f1efff;border-radius:20px;color:#5941d5;display:inline-block;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1px;padding:7px 10px">${category}</span></td></tr>
              <tr><td><h1 style="Margin:0 0 21px;color:#222136;font-family:Arial,Helvetica,sans-serif;font-size:27px;font-weight:700;letter-spacing:-.5px;line-height:1.3">${escapeHtml(displaySubject)}</h1></td></tr>
              ${salutation}
              ${outcomeNotice}
              ${newsletterHero}
              ${newsletterIntro ? `<tr><td>${newsletterIntro}</td></tr>` : ""}
              ${newsletterAttachmentNote ? `<tr><td>${newsletterAttachmentNote}</td></tr>` : ""}
              ${newsletterPanel ? `<tr><td style="padding:0 0 22px">${newsletterPanel}</td></tr>` : ""}
              ${registrationChart ? `<tr><td style="padding:0 0 22px">${registrationChart}</td></tr>` : ""}
              <tr><td style="padding:0 0 22px">${trackingPanel}</td></tr>
              ${detailsPanel ? `<tr><td style="padding:0 0 22px">${detailsPanel}</td></tr>` : ""}
              ${messagePanel ? `<tr><td>${messagePanel}</td></tr>` : ""}
              ${systemSignoff ? `<tr><td>${systemSignoff}</td></tr>` : ""}
              ${action}
              ${closingSignature}
              <tr><td style="padding:4px 0 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="border-top:1px solid #eeedf3;font-size:1px;line-height:1px">&nbsp;</td></tr></table></td></tr>
              <tr><td style="padding:14px 0 6px;color:#77788b;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7">Your privacy matters. Foundly will never ask you to share your password or one-time sign-in code by email.</td></tr>
            </table>
          </td></tr>
          <tr><td style="background-color:#fafaff;border:1px solid #e7e6ef;border-top:0;border-radius:0 0 16px 16px;padding:20px 34px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
              <td width="50%" valign="top" style="padding:0 16px 16px 0;color:#55566a;font-family:Arial,Helvetica,sans-serif">
                <p style="Margin:0 0 6px;font-size:14px;font-weight:bold">What next?</p>
                <p style="Margin:0;color:#77788b;font-size:11px;line-height:1.65">Use the secure button above or sign in to review this Foundly update.</p>
              </td>
              <td width="50%" valign="top" style="border-left:1px dashed #d8d6e2;padding:0 0 16px 16px;color:#55566a;font-family:Arial,Helvetica,sans-serif">
                <p style="Margin:0 0 6px;font-size:14px;font-weight:bold">Need assistance?</p>
                <p style="Margin:0;color:#77788b;font-size:11px;line-height:1.65">Open Support messages from your dashboard to contact the Foundly administrator.</p>
              </td>
            </tr></table>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="border-top:1px solid #e7e6ef;padding-top:13px">
              <p style="Margin:0 0 6px;color:#55566a;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold">Foundly Support</p>
              <p style="Margin:0;color:#858598;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.65">This is an automated service message about your Foundly account or an item update. Please do not reply to this email.<br>&copy; ${year} Foundly. Helping belongings find their way home.</p>
            </td></tr></table>
          </td></tr>
          <tr><td align="center" style="padding:16px 8px 0;color:#a0a0ae;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.5">You received this message because an action on Foundly is associated with this email address.</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function createText(input: PlatformEmailInput & { referenceNumber: string }) {
  const target = input.action ? actionUrl(input.action.url) : null;
  const displaySubject = input.subject.replace(/\s*\|\s*SR\s*\d{12}\s*$/i, "");
  const lines = ["FOUNDLY", "Lost and found, brought together.", "", displaySubject, "", `Dear ${input.recipientName || "Foundly member"},`, "", `Service reference: SR ${input.referenceNumber}`];
  const outcome = emailOutcome(input);
  if (outcome) lines.push("", `STATUS: ${outcome.label}`);
  if (input.newsletter?.intro) lines.push("", input.newsletter.intro);
  if (input.newsletter?.stats.length) {
    lines.push("", "FOUNDLY COMMUNITY IMPACT");
    for (const stat of input.newsletter.stats.slice(0, 8)) lines.push(`${stat.label}: ${Math.max(0, Math.floor(stat.value)).toLocaleString("en-US")}`);
  }
  if (input.newsletter?.registrationTrend?.length) {
    lines.push("", "MEMBER REGISTRATIONS · LAST 6 MONTHS");
    for (const month of input.newsletter.registrationTrend.slice(-6)) lines.push(`${month.label}: ${Math.max(0, Math.floor(month.value)).toLocaleString("en-US")}`);
  }
  if (input.newsletter && input.attachments?.some((attachment) => attachment.contentType === "application/pdf")) lines.push("", "Attached: your personalized 24-page Foundly community report with pie charts, member growth, recovery progress, support activity, and reporting notes.");
  if (input.fieldsUpdated?.length) lines.push(`Fields updated: ${input.fieldsUpdated.map(emailFieldLabel).join(", ")}`);
  if (input.details?.length) {
    lines.push("", "NAME CHANGE ACKNOWLEDGMENT");
    for (const detail of input.details.slice(0, 8)) lines.push(`${detail.label}: ${detail.value}`);
  }
  lines.push("", input.text.trim());
  if (input.systemSignoff) lines.push("", "Sincerely,", input.systemSignoff.name, input.systemSignoff.role, input.systemSignoff.note || "");
  if (target) lines.push("", `${input.action!.label}: ${target}`);
  lines.push("", "Warm regards,", "ADMIN", "", "Foundly Support", "This is an automated service message. Please do not reply.", "We will never ask you to share your password or one-time sign-in code by email.");
  return lines.join("\n");
}
function attachmentPayload(attachments: PlatformEmailAttachment[] = []) {
  const totalBytes = attachments.reduce((sum, attachment) => sum + attachment.content.byteLength, 0);
  if (totalBytes > 8 * 1024 * 1024) throw new Error("Email attachments are limited to 8 MB.");
  return attachments.map((attachment) => ({ filename: attachment.filename.replace(/[\r\n"/\\]/g, "_").slice(0, 120), content: Buffer.from(attachment.content).toString("base64"), content_type: attachment.contentType, ...(attachment.contentId ? { content_id: attachment.contentId } : {}) }));
}

let newsletterBannerCache: Promise<Uint8Array | null> | null = null;

async function withNewsletterBanner(input: PlatformEmailInput): Promise<PlatformEmailInput> {
  if (!input.newsletter || input.attachments?.some((attachment) => attachment.contentId === "foundly-community-animation")) return input;
  try {
    newsletterBannerCache ??= readFile(resolve(process.cwd(), "public", "foundly-community-animation.gif")).catch(() => null);
    const content = await newsletterBannerCache;
    if (!content) return input;
    return {
      ...input,
      attachments: [...(input.attachments ?? []), { filename: "foundly-community-animation.gif", content, contentType: "image/gif", contentId: "foundly-community-animation" }],
    };
  } catch {
    // Email still goes out with the newsletter copy and PDF if static media is unavailable.
    return input;
  }
}

function configuredCredentials() {
  return { apiKey: process.env.RESEND_API_KEY, from: process.env.RESEND_FROM_EMAIL };
}

function configuredBrevoCredentials() {
  return { apiKey: process.env.BREVO_API_KEY?.trim(), from: process.env.BREVO_FROM_EMAIL?.trim() };
}

let gmailTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
let gmailTransporterPort: number | null = null;

function gmailCredentials() {
  const user = process.env.GMAIL_USER?.trim();
  const password = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  return user && password ? { user, password } : null;
}

function configuredGmailPort() {
  const parsedPort = Number(process.env.GMAIL_SMTP_PORT || 587);
  return Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 587;
}

function smtpTimeoutMs() {
  const configured = Number(process.env.GMAIL_SMTP_TIMEOUT_MS || 15_000);
  return Number.isInteger(configured) ? Math.min(120_000, Math.max(5_000, configured)) : 15_000;
}

function createGmailTransporter(user: string, password: string, port: number, pool: boolean) {
  const timeout = smtpTimeoutMs();
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    pool,
    ...(pool ? { maxConnections: 2, maxMessages: 50 } : {}),
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: Math.max(timeout * 2, 30_000),
    tls: { minVersion: "TLSv1.2", servername: "smtp.gmail.com" },
    auth: { user, pass: password },
  });
}

function getGmailTransporter() {
  const credentials = gmailCredentials();
  if (!credentials) return null;
  const port = configuredGmailPort();
  if (!gmailTransporter || gmailTransporterPort !== port) {
    gmailTransporter?.close();
    gmailTransporter = createGmailTransporter(credentials.user, credentials.password, port, true);
    gmailTransporterPort = port;
  }
  return { transporter: gmailTransporter, user: credentials.user, password: credentials.password, port };
}

function transientSmtpError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const mailError = error as { code?: unknown; command?: unknown; responseCode?: unknown; message?: unknown };
  if (typeof mailError.command === "string" && /^(?:DATA|BDAT|QUIT)\b/i.test(mailError.command)) return false;
  if (typeof mailError.responseCode === "number") return mailError.responseCode >= 400 && mailError.responseCode < 500;
  const code = typeof mailError.code === "string" ? mailError.code.toUpperCase() : "";
  if (["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "ECONNREFUSED"].includes(code)) return true;
  return typeof mailError.message === "string" && /tls handshake timed out|connection timed out|socket hang up|unexpected socket close|temporary.*(?:smtp|mail)|server closed connection/i.test(mailError.message);
}

function gmailFailure(error: unknown, referenceNumber: string, retryable: boolean): PlatformEmailResult {
  const mailError = error && typeof error === "object" ? error as { message?: unknown; responseCode?: unknown; code?: unknown } : null;
  const detail = typeof mailError?.message === "string" ? mailError.message.replace(/[\r\n\t]+/g, " ").slice(0, 180) : "Gmail could not deliver the message.";
  const responseCode = typeof mailError?.responseCode === "number" ? ` (${mailError.responseCode})` : "";
  const code = typeof mailError?.code === "string" ? ` ${mailError.code}` : "";
  const prefix = retryable ? "Gmail is temporarily unavailable" : "Gmail rejected the message";
  const retryNote = retryable ? " Automatic retries were attempted; check delivery status and retry if it remains unsent." : "";
  return { sent: false, configured: true, retryable, reason: `${prefix}${responseCode}${code}: ${detail}.${retryNote}`, referenceNumber };
}

function gmailMessage(prepared: PlatformEmailInput & { referenceNumber: string }, user: string, attachments: ReturnType<typeof attachmentPayload>) {
  return {
    from: `Foundly <${user}>`,
    to: prepared.to,
    subject: prepared.subject,
    text: createText(prepared),
    html: createHtml(prepared),
    attachments: attachments.map((attachment) => ({ filename: attachment.filename, content: Buffer.from(attachment.content, "base64"), contentType: attachment.content_type, ...(attachment.content_id ? { cid: attachment.content_id, contentDisposition: "inline" } : {}) })),
  };
}

function emailProvider() {
  const provider = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (provider === "gmail") return "gmail";
  if (provider === "brevo") return "brevo";
  return "resend";
}

function brevoSender(from: string) {
  const match = from.match(/^(.+?)\s*<([^<>]+)>$/);
  return match ? { name: match[1].trim(), email: match[2].trim() } : { email: from };
}

async function sendBrevoEmail(input: PlatformEmailInput): Promise<PlatformEmailResult> {
  input = await withNewsletterBanner(input);
  const prepared = prepareEmail(input);
  const { apiKey, from } = configuredBrevoCredentials();
  if (!apiKey || !from) {
    return { sent: false, configured: false, reason: "Brevo is selected but BREVO_API_KEY or BREVO_FROM_EMAIL is missing.", referenceNumber: prepared.referenceNumber };
  }
  let attachments: ReturnType<typeof attachmentPayload>;
  try {
    attachments = attachmentPayload(prepared.attachments);
  } catch (error) {
    return { sent: false, configured: true, reason: error instanceof Error ? error.message : "Email attachment could not be prepared.", referenceNumber: prepared.referenceNumber };
  }
  const body = JSON.stringify({
    sender: brevoSender(from),
    to: [{ email: prepared.to }],
    subject: prepared.subject,
    textContent: createText(prepared),
    htmlContent: createHtml(prepared),
    ...(attachments.length ? {
      attachment: attachments.map((attachment) => ({
        name: attachment.filename,
        content: attachment.content,
      })),
    } : {}),
  });
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20_000),
        body,
      });
      if (response.ok) return { sent: true, configured: true, reason: null, referenceNumber: prepared.referenceNumber };
      if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        continue;
      }
      return { sent: false, configured: true, retryable: response.status === 429 || response.status >= 500, reason: `The Brevo email provider returned HTTP ${response.status}.`, referenceNumber: prepared.referenceNumber };
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 700));
    }
  }
  const detail = lastError instanceof Error ? lastError.message.replace(/[\r\n\t]+/g, " ").slice(0, 160) : "network timeout";
  return { sent: false, configured: true, retryable: true, reason: `The Brevo email provider could not be reached after retry: ${detail}.`, referenceNumber: prepared.referenceNumber };
}

async function sendGmailEmail(input: PlatformEmailInput): Promise<PlatformEmailResult> {
  input = await withNewsletterBanner(input);
  const prepared = prepareEmail(input);
  const connection = getGmailTransporter();
  if (!connection) return { sent: false, configured: false, reason: "Gmail is selected but GMAIL_USER or GMAIL_APP_PASSWORD is missing.", referenceNumber: prepared.referenceNumber };
  let attachments: ReturnType<typeof attachmentPayload>;
  try { attachments = attachmentPayload(prepared.attachments); }
  catch (error) { return { sent: false, configured: true, reason: error instanceof Error ? error.message : "Email attachment could not be prepared.", referenceNumber: prepared.referenceNumber }; }
  const mail = gmailMessage(prepared, connection.user, attachments);
  try {
    await connection.transporter.sendMail(mail);
    return { sent: true, configured: true, reason: null, referenceNumber: prepared.referenceNumber };
  } catch (error) {
    if (!transientSmtpError(error)) return gmailFailure(error, prepared.referenceNumber, false);

    // Drop a stale pooled socket before retrying. A 587 STARTTLS handshake can
    // be blocked on some networks, so try Gmail's implicit TLS port once.
    connection.transporter.close();
    gmailTransporter = null;
    gmailTransporterPort = null;
    const retryPort = connection.port === 587 ? 465 : connection.port;
    await new Promise((resolve) => setTimeout(resolve, 650));
    const fallback = createGmailTransporter(connection.user, connection.password, retryPort, false);
    try {
      await fallback.sendMail(mail);
      return { sent: true, configured: true, reason: null, referenceNumber: prepared.referenceNumber };
    } catch (retryError) {
      return gmailFailure(retryError, prepared.referenceNumber, transientSmtpError(retryError));
    } finally {
      fallback.close();
    }
  }
}

export async function sendPlatformEmail(input: PlatformEmailInput): Promise<PlatformEmailResult> {
  input = await withNewsletterBanner(input);
  const prepared = prepareEmail(input);
  if (emailProvider() === "gmail") return sendGmailEmail(prepared);
  if (emailProvider() === "brevo") return sendBrevoEmail(prepared);
  const { apiKey, from } = configuredCredentials();
  if (!apiKey || !from) return { sent: false, configured: false, reason: "Email delivery is not configured; the notification remains in Foundly.", referenceNumber: prepared.referenceNumber };
  let attachments: ReturnType<typeof attachmentPayload>;
  try { attachments = attachmentPayload(prepared.attachments); }
  catch (error) { return { sent: false, configured: true, reason: error instanceof Error ? error.message : "Email attachment could not be prepared.", referenceNumber: prepared.referenceNumber }; }
  const body = JSON.stringify({
    from,
    to: [prepared.to],
    subject: prepared.subject,
    text: createText(prepared),
    html: createHtml(prepared),
    ...(attachments.length ? { attachments } : {}),
  });
  const idempotencyKey = `foundly-email-${prepared.referenceNumber}`;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        signal: AbortSignal.timeout(20_000),
        body,
      });
      if (response.ok) return { sent: true, configured: true, reason: null, referenceNumber: prepared.referenceNumber };
      if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        continue;
      }
      return { sent: false, configured: true, retryable: response.status === 429 || response.status >= 500, reason: `The email provider returned HTTP ${response.status}.`, referenceNumber: prepared.referenceNumber };
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 700));
    }
  }
  const detail = lastError instanceof Error ? lastError.message.replace(/[\r\n\t]+/g, " ").slice(0, 160) : "network timeout";
  return { sent: false, configured: true, retryable: true, reason: `The email provider could not be reached after retry: ${detail}.`, referenceNumber: prepared.referenceNumber };
}

/** Sends individualized transactional emails in Resend's documented 100-message batches. */
export async function sendPlatformEmailBatch(inputs: PlatformEmailInput[], idempotencyKey?: string): Promise<PlatformEmailResult[]> {
  if (!inputs.length) return [];
  inputs = await Promise.all(inputs.map(withNewsletterBanner));
  // Provider batch APIs do not support binary attachments consistently.
  // Preserve each personalized message and attachment with the single-send API,
  // while limiting parallel sends to avoid SMTP/provider bursts for newsletters.
  if (inputs.some((input) => input.attachments?.length)) {
    const results: PlatformEmailResult[] = [];
    const provider = emailProvider();
    const batchSize = provider === "gmail" ? 2 : provider === "brevo" ? 5 : 10;
    for (let offset = 0; offset < inputs.length; offset += batchSize) {
      results.push(...await Promise.all(inputs.slice(offset, offset + batchSize).map((input) => sendPlatformEmail(input))));
    }
    return results;
  }
  if (emailProvider() === "gmail") {
    const results: PlatformEmailResult[] = [];
    for (let offset = 0; offset < inputs.length; offset += 2) {
      const chunk = inputs.slice(offset, offset + 2);
      results.push(...await Promise.all(chunk.map(sendGmailEmail)));
    }
    return results;
  }
  if (emailProvider() === "brevo") {
    const results: PlatformEmailResult[] = [];
    for (let offset = 0; offset < inputs.length; offset += 5) {
      const chunk = inputs.slice(offset, offset + 5);
      results.push(...await Promise.all(chunk.map(sendBrevoEmail)));
    }
    return results;
  }
  const preparedInputs = inputs.map(prepareEmail);
  const { apiKey, from } = configuredCredentials();
  if (!apiKey || !from) return preparedInputs.map((input) => ({ sent: false, configured: false, reason: "Email delivery is not configured; the notification remains in Foundly.", referenceNumber: input.referenceNumber }));
  const results: PlatformEmailResult[] = [];
  for (let offset = 0; offset < preparedInputs.length; offset += 100) {
    const chunk = preparedInputs.slice(offset, offset + 100);
    const body = JSON.stringify(chunk.map((input) => ({ from, to: [input.to], subject: input.subject, text: createText(input), html: createHtml(input) })));
    const batchKey = idempotencyKey ? `${idempotencyKey}-${offset}` : randomUUID();
    let completed = false;
    for (let attempt = 0; attempt < 2 && !completed; attempt++) {
      try {
        const response = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": batchKey },
          signal: AbortSignal.timeout(20_000),
          body,
        });
        if (response.ok) {
          results.push(...chunk.map((input) => ({ sent: true, configured: true, reason: null, referenceNumber: input.referenceNumber })));
          completed = true;
        } else if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise((resolve) => setTimeout(resolve, 700));
        } else {
          results.push(...chunk.map((input) => ({ sent: false, configured: true, retryable: response.status === 429 || response.status >= 500, reason: `The email provider returned HTTP ${response.status}.`, referenceNumber: input.referenceNumber })));
          completed = true;
        }
      } catch (error) {
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 700));
        else {
          const detail = error instanceof Error ? error.message.replace(/[\r\n\t]+/g, " ").slice(0, 140) : "network timeout";
          results.push(...chunk.map((input) => ({ sent: false, configured: true, retryable: true, reason: `The email provider could not be reached after retry: ${detail}.`, referenceNumber: input.referenceNumber })));
          completed = true;
        }
      }
    }
  }
  return results;
}
