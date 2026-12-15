"use client";

import { FormEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FaceClaimVerification } from "@/components/face-claim-verification";
import { UserAccountCenter } from "@/components/account-center";
import { MemberIdCardPanel } from "@/components/member-id-card";
import { ProfilePhotoPanel } from "@/components/profile-photo-panel";
import { ProfileSignaturePanel } from "@/components/profile-signature-panel";
import { LocationMapPicker } from "@/components/location-map-picker";
import { SmartUploadModal, type ReportType } from "@/components/smart-upload-modal";
import { AdminAutomationPanel, AdminDataControls, AdminMemberActions, AdminMessageCenter, AdminNameReviewPanel, AdminReportReminderButton, AdminWorkAlerts } from "@/components/admin-control-panels";
import { AdminComplaintTable, ComplaintCenter, type ComplaintRecord } from "@/components/complaint-center";
import { AdminLiveSystems, AdminResponseChart, DeviceBatteryCard, DigitalClock } from "@/components/admin-live-systems";
import { AssistantChatWidget } from "@/components/assistant-chat-widget";
import { FoundlyLoader } from "@/components/foundly-loader";
import { ConnectivityStatus } from "@/components/connectivity-status";
import { postalLookupMessage, usePostalCodeLookup } from "@/components/use-postal-code-lookup";
import { InstallAppPrompt } from "@/components/pwa-install";
import { deleteLocalDraft, getLocalDraft, listLocalDrafts, saveLocalDraft, type LocalDraft } from "@/lib/local-first";
import { deleteLocalCredential, updateLocalAccountName } from "@/lib/local-auth-client";
import { formatISTDate, formatISTDateTime, getISTMonthKey, getISTMonthStart } from "@/lib/time-format";
import { extractSignatureImage } from "@/lib/signature-client";
import { downloadLocalRegistrationPdf, type LocalRegistrationPayload } from "@/lib/local-registration-pdf";
import { recordLocalEmailAudit } from "@/lib/local-email-audit";
import { buildNameChangeAcknowledgment } from "@/lib/name-change-acknowledgment";
import type { AuditChart, AuditInsightPage, AuditLedger } from "@/lib/audit-latex";
import { distanceMeters } from "@/lib/location";
import { getBestDeviceLocation } from "@/lib/device-location";
import { PHONE_COUNTRIES } from "@/lib/phone-countries";
import { nextNewsletterRun, newsletterIntervalLabel, type NewsletterIntervalUnit } from "@/lib/newsletter-schedule";
import { notifySuccess } from "@/lib/client-feedback";
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, Check, ClipboardList, Clock3, FileSearch, Footprints, RefreshCw,
  Heart, LayoutDashboard, LoaderCircle, LogOut, Mail, MapPin, MessageCircle, Package, PenLine, Search, ShieldCheck, Sparkles,
  Truck, UserCheck, UserRound, Users, X, Send, Trash2, Plus, Radio, QrCode, CloudSun,
} from "lucide-react";
import { WeatherPanel } from "@/components/weather-panel";

type ActivityPoint = { month: string; reports: number; returned: number };
type Item = { id: string; type: string; status: string; title: string; category: string; description: string; modelNumber: string | null; serialNumber: string | null; privateHints: string | null; extractedOcrText: string | null; claimRequirements: string[]; locationLabel: string | null; latitude: number | null; longitude: number | null; locationSource: string | null; eventDate: string | null; createdAt: string; publicImageMime: string | null; localImageUrl?: string; reporterId?: string | null; brand?: string | null; color?: string | null; distinguishingMarks?: string[]; ageDays?: number; ageBand?: "red" | "yellow" | "green"; hasApprovedClaim?: boolean };
type UserOverview = {
  localMode?: boolean;
  profile: { id: string; name: string | null; email: string; phone: string | null; role: string; accountStatus: string; passwordChangedAt: string; lastLoginAt: string; addressLine1: string | null; addressLine2: string | null; city: string | null; region: string | null; postalCode: string | null; country: string | null; latitude: number | null; longitude: number | null; profilePhotoMime: string | null; signatureMime: string | null; localAvatarUrl?: string; localSignatureUrl?: string; createdAt: string };
  risk: { score: number; band: "red" | "yellow" | "green"; passwordAgeDays: number; passwordExpired: boolean; overdueReplies: number; accountStatus: string; events: { id: string; title: string; details: string; deduction: number; createdAt: string }[] };
  summary: { totalReports: number; lostReports: number; foundReports: number; returned: number; possibleMatches: number; claimedReports: number; pendingRecovery: number; complaints: number; pendingComplaints: number };
  complaints: ComplaintRecord[];
  items: Item[];
  claimableLostItems: { id: string; title: string; status: string }[];
  matches: { id: string; confidence: number; status: string; createdAt: string; locationDistanceM: number | null; lostItem: { id: string; title: string; reporterId: string | null }; foundItem: { id: string; title: string; reporterId: string | null; publicImageMime: string | null; locationLabel: string | null } }[];
  notifications: { id: string; channel: string; status: string; template: string; title: string; message: string; href: string | null; readAt: string | null; createdAt: string }[];
  agreements: { id: string; status: string; createdAt: string; completedAt: string | null; handoffLocationLabel: string | null; receiverPhotoMime: string | null; giverUserId: string; receiverUserId: string; giverNameSnapshot: string; receiverNameSnapshot: string; lostItemTitleSnapshot: string; foundItemTitleSnapshot: string; giverSignedAt: string | null; receiverSignedAt: string | null }[];
  claims: { id: string; status: string; createdAt: string; expiresAt: string; isFinder: boolean; faceSimilarity: number | null; faceVerifiedAt: string | null; faceVerificationMode?: string | null; foundItem: { id: string; title: string; reporterId: string | null }; claimant: { id: string; name: string | null; email: string } | null; lostItem: { id: string; title: string; reporterId: string | null }; agreementId: string | null; ownershipProof: string | null }[];
  communityItems: { id: string; type: string; status: string; title: string; category: string; description: string; brand: string | null; color: string | null; distinguishingMarks?: string[]; reporterId?: string | null; latitude?: number | null; longitude?: number | null; locationLabel: string | null; publicImageMime: string | null; localImageUrl?: string; createdAt: string; hasApprovedClaim?: boolean }[];
  dispatches: { id: string; mode: string; status: string; distanceM: number | null; trackingCode: string; providerAwb?: string | null; trackingUrl?: string | null; courierNameSnapshot: string | null; courierCompanySnapshot: string | null; courierPhoneSnapshot: string | null; courierEmailSnapshot: string | null; courierAddressSnapshot: string | null; pickupNameSnapshot: string; pickupAddressSnapshot: string; deliveryNameSnapshot: string; deliveryAddressSnapshot: string; createdAt: string; statusEvents: { id: string; status: string; note: string | null; createdAt: string }[]; claim: { item: { title: string }; match: { lostItem: { title: string } } } }[];
  activity: ActivityPoint[];
};

type AdminUser = { id: string; name: string | null; email: string; phone: string | null; role: string; accountStatus: string; createdAt: string; updatedAt: string; lastLoginAt: string; addressLine1: string | null; addressLine2: string | null; city: string | null; region: string | null; postalCode: string | null; country: string | null; latitude: number | null; longitude: number | null; profilePhotoMime: string | null; signatureMime: string | null; localAvatarUrl?: string; localSignatureUrl?: string; riskScore: number; riskBand: string; passwordExpired: boolean; inactivityDays: number; overdueReplies: number };
type AdminItem = { id: string; type: string; status: string; title: string; category: string; description: string; brand: string | null; color: string | null; condition: string | null; modelNumber: string | null; serialNumber: string | null; privateHints: string | null; extractedOcrText: string | null; visionTags: unknown; distinguishingMarks?: string[]; claimRequirements: string[]; locationLabel: string | null; latitude: number | null; longitude: number | null; locationSource: string | null; eventDate: string | null; createdAt: string; isPublic: boolean; publicImageMime: string | null; localImageUrl?: string; ageDays: number; ageBand: "red" | "yellow" | "green"; hasApprovedClaim: boolean; reporter: { id: string; name: string | null; email: string; phone: string | null; city: string | null } | null };
type AdminAgreement = { id: string; status: string; createdAt: string; completedAt: string | null; agreementPdfGeneratedAt?: string | null; handoffLocationLabel: string | null; handoffLatitude: number | null; handoffLongitude: number | null; giverNameSnapshot: string; giverEmailSnapshot: string; receiverNameSnapshot: string; receiverEmailSnapshot: string; lostItemTitleSnapshot: string; foundItemTitleSnapshot: string; giverSignedAt: string | null; receiverSignedAt: string | null };
type AdminCourier = { id: string; name: string; company: string; email: string; phone: string; addressLine1: string; addressLine2: string | null; city: string; region: string | null; postalCode: string | null; country: string; routingRank: number; rating: number; isActive: boolean; _count: { dispatches: number } };
type AdminDispatch = { id: string; mode: string; status: string; distanceM: number | null; trackingCode: string; providerAwb?: string | null; trackingUrl?: string | null; courierCandidates: { id: string; name: string; company: string; routingRank: number; rating: number }[]; courierNameSnapshot: string | null; courierCompanySnapshot: string | null; courierEmailSnapshot: string | null; courierPhoneSnapshot: string | null; courierAddressSnapshot: string | null; pickupNameSnapshot: string; pickupAddressSnapshot: string; deliveryNameSnapshot: string; deliveryAddressSnapshot: string; createdAt: string; dispatchedAt: string | null; deliveredAt: string | null; adminNote: string | null; statusEvents: { id: string; status: string; note: string | null; createdAt: string }[]; claim: { id: string; status: string; item: { title: string }; match: { lostItem: { title: string } }; claimant: { name: string | null; email: string } | null } };
type AdminOverview = {
  localMode?: boolean;
  localNotice?: string;
  summary: { users: number; items: number; matches: number; claims: number; notifications: number; agreements: number; couriers: number; dispatches: number; unreadNotifications: number; returned: number; pendingRecovery: number; unclaimedOver30: number; complaints: number; pendingComplaints: number; pendingSupport: number; overdueAdminReplies: number; emailResponses: number };
  itemStatuses: { status: string; count: number }[];
  activity: ActivityPoint[];
  pendingByMonth: { month: string; count: number }[];
  emailResponsesByMonth: { month: string; count: number }[];
  nameChangeRequests: { id: string; userId: string; currentName: string; proposedName: string; extractedName: string | null; documentMime: string; status: string; createdAt: string; user: { name: string | null; email: string } }[];
  settings: { unclaimedReminderEnabled: boolean; unclaimedReminderDays: number; lastReminderRunAt: string | null; lastMaintenanceRunAt: string | null; supportReplyDeadlineDays?: number; supportReminderCount?: number; newsletterEnabled?: boolean; newsletterInterval?: number; newsletterUnit?: string; newsletterNextRunAt?: string | null; lastNewsletterRunAt?: string | null };
  auditLogs: { id: string; action: string; targetType: string; targetId: string | null; details: unknown; createdAt: string; actor: { name: string | null; email: string } | null }[];
  users: AdminUser[];
  items: AdminItem[];
  matches: { id: string; confidence: number; semanticScore: number | null; visualScore: number | null; status: string; locationDistanceM: number | null; createdAt: string; lostItem: { id?: string; title: string }; foundItem: { id?: string; title: string } }[];
  claims: { id: string; status: string; attempts: number; expiresAt: string; verifiedAt: string | null; faceSimilarity: number | null; faceVerifiedAt: string | null; faceVerificationMode?: string | null; createdAt: string; ownershipProof: string | null; item: { title: string }; claimant: { name: string | null; email: string } | null }[];
  notifications: { id: string; channel: string; status: string; destination: string; template: string; title: string; message: string; href: string | null; readAt: string | null; sentAt: string | null; createdAt: string; user: { name: string | null; email: string } }[];
  agreements: AdminAgreement[];
  couriers: AdminCourier[];
  dispatches: AdminDispatch[];
  complaints: ComplaintRecord[];
  telemetry: { id: string; sessionId: string; deviceLabel: string; userAgent: string; ipAddress: string | null; latitude: number | null; longitude: number | null; recordedAt: string; user: { id: string; name: string | null; email: string } }[];
  emailResponses: { id: string; createdAt: string; thread: { subject: string; user: { name: string | null; email: string } } }[];
  heartbeats: { id: string; status: string; uptimeSeconds: number; memoryUsedMb: number; downtimeSeconds: number; recordedAt: string }[];
};

type LocalAdminMessage = { id: string; userId: string; userName: string; userEmail: string; subject: string; body: string; createdAt: string; dueAt: string; status: "OPEN" | "REPLIED" | "CLOSED"; awaitingUserReply?: boolean; priority?: boolean; remindersSent?: number; adminRepliedAt?: string; closedAt?: string; closedBy?: string; closureEmailAttemptedAt?: string };
type LocalAdminWorkspace = Pick<AdminOverview, "notifications" | "couriers" | "dispatches" | "agreements" | "complaints" | "claims" | "auditLogs" | "settings" | "telemetry"> & { messages: LocalAdminMessage[]; accountOverrides: Record<string, Partial<Pick<AdminUser, "accountStatus" | "riskScore" | "riskBand">>>; matchDecisions?: Record<string, string>; automation: { remindersEnabled: boolean; reminderDays: number; supportReplyDeadlineDays: number; supportReminderCount: number; newsletterEnabled: boolean; newsletterInterval: number; newsletterUnit: NewsletterIntervalUnit; newsletterNextRunAt: string | null; lastNewsletterRunAt: string | null } };

type LocalPayload = Record<string, unknown>;
function localText(value: unknown) { return typeof value === "string" ? value : ""; }
function localNullable(value: unknown) { const text = localText(value).trim(); return text || null; }
function localCoordinate(value: unknown) { if (typeof value === "number") return Number.isFinite(value) ? value : null; const text = localText(value).trim(); const parsed = Number(text); return text && Number.isFinite(parsed) ? parsed : null; }
function localRegisteredPhone(values: Record<string, unknown>) {
  const entered = localText(values.phone).trim();
  const digits = entered.replace(/\D/g, "");
  if (!digits) return null;
  const countryIso = localText(values.phoneCountry) || "IN";
  const dialDigits = (PHONE_COUNTRIES.find((country) => country.iso === countryIso)?.dialCode ?? "+91").replace(/\D/g, "");
  if (entered.startsWith("+") || (digits.startsWith(dialDigits) && digits.length > dialDigits.length + 6)) return `+${digits}`;
  return `+${dialDigits}${digits.replace(/^0+/, "")}`;
}
async function localProfileSignatureBase64(payload: LocalPayload) {
  const signature = payload.signatureInk instanceof Blob ? payload.signatureInk : payload.signatureUpload instanceof Blob ? payload.signatureUpload : null;
  if (signature && signature.size <= 1_000_000) {
    const bytes = new Uint8Array(await signature.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
    return btoa(binary);
  }
  const dataUrl = localText(payload.signatureDataUrl);
  const match = dataUrl.match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  return match && match[1].length <= 1_400_000 ? match[1] : undefined;
}

async function localProfilePhotoBase64(payload: LocalPayload) {
  const photo = payload.avatar instanceof Blob ? payload.avatar : null;
  if (!photo || photo.size > 4_000_000) return undefined;
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  return btoa(binary);
}

function coordinateLabel(latitude: unknown, longitude: unknown, digits = 3) {
  const parsedLatitude = localCoordinate(latitude);
  const parsedLongitude = localCoordinate(longitude);
  if (parsedLatitude === null || parsedLongitude === null) return "Not shared";
  return parsedLatitude.toFixed(digits) + ", " + parsedLongitude.toFixed(digits);
}
function localMediaUrl(cache: Map<string, string>, urls: string[], file: Blob, key: string) {
  const cached = cache.get(key);
  if (cached) return cached;
  const url = URL.createObjectURL(file);
  cache.set(key, url);
  urls.push(url);
  return url;
}
async function sendLocalAdminEmail(to: string, subject: string, message: string, fieldsUpdated?: string[], nameChange?: { previousName: string; requestedName: string; signatureBase64?: string; profilePhotoBase64?: string }, recipientName?: string) {
  const recipient = to.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.endsWith(".local")) {
    return { sent: false, configured: false, status: "SKIPPED", reason: "This local profile has no deliverable email address.", referenceNumber: null as string | null };
  }
  try {
    const payload = nameChange
      ? { kind: "ADMIN_NAME_CHANGE", to: recipient, message, ...nameChange }
      : { kind: "ADMIN_MESSAGE", to: recipient, recipientName, subject, message, fieldsUpdated };
    const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) return { sent: false, configured: Boolean(result.configured), status: "FAILED", reason: result.reason || result.error || "The email request was rejected.", referenceNumber: null as string | null };
    return { sent: Boolean(result.sent), configured: Boolean(result.configured), status: String(result.status || (result.sent ? "SENT" : result.configured ? "FAILED" : "QUEUED")), reason: result.reason || null, referenceNumber: typeof result.referenceNumber === "string" ? result.referenceNumber : null };
  } catch (error) {
    return { sent: false, configured: true, status: "FAILED", reason: error instanceof Error ? error.message : "Could not reach the local email service.", referenceNumber: null as string | null };
  }
}

async function sendLocalProfileEmail(profile: { name: string | null; email: string }, subject: string, message: string, fieldsUpdated: string[], template = "SELF_PROFILE_UPDATED") {
  const response = await fetch("/api/auth/local-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "SELF_ALERT", title: subject, message, fieldsUpdated, href: "/dashboard#my-profile" }),
  });
  const delivery = await response.json().catch(() => ({})) as { sent?: boolean; configured?: boolean; status?: string; reason?: string | null; referenceNumber?: string | null; error?: string };
  await recordLocalEmailAudit({ delivery, recipient: profile.email, recipientName: profile.name, subject, message, template, fieldsUpdated }).catch(() => undefined);
  if (!response.ok) throw new Error(delivery.reason || delivery.error || "The email request was rejected.");
  return delivery;
}

function announceLocalReportUpdate() {
  window.dispatchEvent(new Event("foundly:item-report-updated"));
  try {
    const channel = new BroadcastChannel("foundly-community-sync");
    channel.postMessage({ type: "item-report-updated" });
    channel.close();
  } catch { /* Same-tab refresh remains available if browser channels are disabled. */ }
}

function localProfileEmailResult(delivery: { sent?: boolean; reason?: string | null }, recipient: string) {
  return delivery.sent
    ? `Email confirmation sent to ${recipient}.`
    : `Email alert could not be delivered${delivery.reason ? `: ${delivery.reason}` : "."}`;
}

function localAdminEmailLog(to: string, name: string | null, title: string, body: string, delivery: Awaited<ReturnType<typeof sendLocalAdminEmail>>, template: string, createdAt: string) {
  const reference = delivery.referenceNumber ? `SR ${delivery.referenceNumber}` : null;
  const message = [reference ? `Service reference: ${reference}` : null, body, delivery.reason].filter(Boolean).join("\n\n");
  return { id: `local-email-${crypto.randomUUID()}`, channel: "EMAIL", status: delivery.status, destination: to, template, title: reference ? `${title} | ${reference}` : title, message, href: null, readAt: null, sentAt: delivery.sent ? createdAt : null, createdAt, user: { name, email: to } };
}

type LocalMatchItem = { title: string; description: string; category: string; brand?: string | null; color?: string | null; distinguishingMarks?: string[]; latitude?: number | null; longitude?: number | null };

function localMatchAssessment(left: LocalMatchItem, right: LocalMatchItem) {
  const tokenSet = (value: string) => new Set(value.toLocaleLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((token) => token.length > 2));
  const similarity = (a: Set<string>, b: Set<string>) => {
    if (!a.size && !b.size) return 0;
    const common = [...a].filter((token) => b.has(token)).length;
    return common / Math.max(1, new Set([...a, ...b]).size);
  };
  const wordScore = similarity(tokenSet(`${left.title} ${left.description}`), tokenSet(`${right.title} ${right.description}`));
  const leftCategory = left.category.trim().toLowerCase();
  const rightCategory = right.category.trim().toLowerCase();
  const sameCategory = leftCategory && rightCategory && leftCategory === rightCategory ? 1 : 0;
  const sameBrand = left.brand && right.brand && left.brand.trim().toLowerCase() === right.brand.trim().toLowerCase() ? 1 : 0;
  const sameColor = left.color && right.color && left.color.trim().toLowerCase() === right.color.trim().toLowerCase() ? 1 : 0;
  const markScore = similarity(tokenSet((left.distinguishingMarks ?? []).join(" ")), tokenSet((right.distinguishingMarks ?? []).join(" ")));
  const visualScore = Math.min(1, 0.34 * sameCategory + 0.24 * sameBrand + 0.18 * sameColor + 0.24 * markScore);
  const distanceM = distanceMeters(
    { latitude: left.latitude ?? null, longitude: left.longitude ?? null },
    { latitude: right.latitude ?? null, longitude: right.longitude ?? null },
  );
  const locationScore = distanceM === null ? 0 : Math.max(0, 1 - distanceM / 50_000);
  const confidence = Math.min(0.99, 0.67 * visualScore + 0.28 * wordScore + 0.05 * locationScore);
  return { confidence, semanticScore: wordScore, visualScore, distanceM };
}

function localUserOverview(drafts: LocalDraft[], base: UserOverview, makeUrl: (file: Blob, key: string) => string, now = new Date()): UserOverview {
  const registration = drafts.find((draft) => draft.kind === "registration" && (draft.payload as LocalPayload).values && localText(((draft.payload as LocalPayload).values as Record<string, unknown>).email).toLowerCase() === base.profile.email.toLowerCase());
  const registrationPayload = registration?.payload as LocalPayload | undefined;
  const profileValues = (registrationPayload?.values && typeof registrationPayload.values === "object" ? registrationPayload.values : {}) as Record<string, unknown>;
  const avatar = registrationPayload?.avatar instanceof Blob ? registrationPayload.avatar : null;
  const signature = registrationPayload?.signatureInk instanceof Blob ? registrationPayload.signatureInk : registrationPayload?.signatureUpload instanceof Blob ? registrationPayload.signatureUpload : null;
  const signatureDataUrl = localText(registrationPayload?.signatureDataUrl);
  const profile: UserOverview["profile"] = {
    ...base.profile,
    name: localNullable(profileValues.name) || base.profile.name,
    email: localText(profileValues.email) || base.profile.email,
    phone: localRegisteredPhone(profileValues),
    addressLine1: localNullable(profileValues.addressLine1), addressLine2: localNullable(profileValues.addressLine2), city: localNullable(profileValues.city), region: localNullable(profileValues.region), postalCode: localNullable(profileValues.postalCode), country: localNullable(profileValues.country),
    latitude: localCoordinate(profileValues.latitude), longitude: localCoordinate(profileValues.longitude),
    profilePhotoMime: avatar?.type || null, signatureMime: signature?.type || (signatureDataUrl ? "image/png" : null),
    localAvatarUrl: avatar ? makeUrl(avatar, `registration:${registration?.id}:avatar:${registration?.updatedAt}`) : undefined,
    localSignatureUrl: signature ? makeUrl(signature, `registration:${registration?.id}:signature:${registration?.updatedAt}`) : signatureDataUrl || undefined,
    createdAt: registration?.createdAt || base.profile.createdAt,
  };
  const itemDrafts = drafts.filter((draft) => draft.kind === "item-report" && (!localText((draft.payload as LocalPayload).reporterEmail) || localText((draft.payload as LocalPayload).reporterEmail).toLowerCase() === base.profile.email.toLowerCase()));
  const items: Item[] = itemDrafts.map((draft) => {
    const payload = draft.payload as LocalPayload;
    const coordinates = payload.coordinates && typeof payload.coordinates === "object" ? payload.coordinates as Record<string, unknown> : {};
    const image = payload.image instanceof Blob ? payload.image : null;
    const createdAt = draft.updatedAt || draft.createdAt;
    const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000));
    const ageBand: "red" | "yellow" | "green" = ageDays > 30 ? "red" : ageDays >= 7 ? "yellow" : "green";
    const status = ["LOCAL_SEARCHING", "LOCAL_MATCHED", "LOCAL_RETURNED", "LOCAL_CLOSED", "LOCAL_DRAFT"].includes(localText(payload.localStatus)) ? localText(payload.localStatus) : "LOCAL_SEARCHING";
    return {
      id: draft.id, type: localText(payload.type).toUpperCase() === "FOUND" ? "FOUND" : "LOST", status,
      title: localText(payload.title) || "Untitled local report", category: localText(payload.customCategory) || localText(payload.category) || "Personal items", description: localText(payload.description),
      brand: localNullable(payload.brand), color: localNullable(payload.color), distinguishingMarks: Array.isArray(payload.distinguishingMarks) ? payload.distinguishingMarks.filter((value): value is string => typeof value === "string") : [],
      modelNumber: localNullable(payload.modelNumber), serialNumber: localNullable(payload.serialNumber), privateHints: localNullable(payload.privateHints), extractedOcrText: null,
      claimRequirements: Array.isArray(payload.claimRequirements) ? payload.claimRequirements.filter((value): value is string => typeof value === "string") : [],
      locationLabel: localNullable(payload.location), latitude: localCoordinate(coordinates.latitude), longitude: localCoordinate(coordinates.longitude), locationSource: localNullable(payload.locationSource),
      eventDate: localNullable(payload.eventDate), createdAt, publicImageMime: image?.type || null, localImageUrl: image ? makeUrl(image, `report:${draft.id}:${draft.updatedAt}:image`) : undefined,
      ageDays, ageBand, hasApprovedClaim: status === "LOCAL_RETURNED",
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const communityItems: UserOverview["communityItems"] = drafts
    .filter((draft) => draft.kind === "item-report" && draft.id !== "item-report-pending")
    .map((draft) => {
      const payload = draft.payload as LocalPayload;
      const image = payload.image instanceof Blob ? payload.image : null;
      const status = localText(payload.localStatus);
      return {
        id: draft.id,
        type: localText(payload.type).toUpperCase() === "FOUND" ? "FOUND" : "LOST",
        status,
        title: localText(payload.title) || "Untitled item report",
        category: localText(payload.customCategory) || localText(payload.category) || "Personal items",
        description: localText(payload.description),
        brand: localNullable(payload.brand),
        color: localNullable(payload.color),
        distinguishingMarks: Array.isArray(payload.distinguishingMarks) ? payload.distinguishingMarks.filter((value): value is string => typeof value === "string") : [],
        reporterId: localText(payload.reporterId) || (localText(payload.reporterEmail).toLowerCase() === profile.email.toLowerCase() ? profile.id : null),
        latitude: localCoordinate((payload.coordinates as Record<string, unknown> | null)?.latitude),
        longitude: localCoordinate((payload.coordinates as Record<string, unknown> | null)?.longitude),
        locationLabel: localNullable(payload.location),
        publicImageMime: image?.type || null,
        localImageUrl: image ? makeUrl(image, `report:${draft.id}:${draft.updatedAt}:image`) : undefined,
        createdAt: draft.updatedAt || draft.createdAt,
      };
    })
    .filter((item) => ["LOCAL_SEARCHING", "LOCAL_MATCHED", "LOCAL_RETURNED"].includes(item.status));
  const matches: UserOverview["matches"] = [];
  for (const ownItem of items) for (const otherItem of communityItems) {
    if (ownItem.id === otherItem.id || ownItem.type === otherItem.type || otherItem.reporterId === profile.id) continue;
    const assessment = localMatchAssessment(ownItem, otherItem);
    if (assessment.confidence < 0.30) continue;
    const lost = ownItem.type === "LOST" ? ownItem : otherItem;
    const found = ownItem.type === "FOUND" ? ownItem : otherItem;
    matches.push({
      id: `local-match-${lost.id}-${found.id}`,
      confidence: assessment.confidence,
      status: assessment.confidence >= 0.6 ? "LOCAL_AI_MATCHED" : "LOCAL_AI_CANDIDATE",
      createdAt: lost.createdAt > found.createdAt ? lost.createdAt : found.createdAt,
      locationDistanceM: assessment.distanceM,
      lostItem: { id: lost.id, title: lost.title, reporterId: lost.id === ownItem.id ? profile.id : lost.reporterId ?? null },
      foundItem: { id: found.id, title: found.title, reporterId: found.id === ownItem.id ? profile.id : found.reporterId ?? null, publicImageMime: found.publicImageMime, locationLabel: found.locationLabel },
    });
  }
  matches.sort((a, b) => b.confidence - a.confidence);
  const complaints: ComplaintRecord[] = drafts.filter((draft) => draft.kind === "user-complaint").map((draft) => ({ id: draft.id, ...(draft.payload as Omit<ComplaintRecord, "id" | "createdAt">), createdAt: draft.createdAt, user: { id: base.profile.id, name: profile.name, email: profile.email } }));
  const claims: UserOverview["claims"] = drafts.filter((draft) => draft.kind === "user-claim").map((draft) => {
    const payload = draft.payload as LocalPayload;
    const found = items.find((item) => item.id === localText(payload.foundItemId)); const lost = items.find((item) => item.id === localText(payload.lostItemId));
    return { id: draft.id, status: localText(payload.status) || "LOCAL_PENDING_REVIEW", createdAt: draft.createdAt, expiresAt: localText(payload.expiresAt) || new Date(now.getTime() + 3 * 86_400_000).toISOString(), isFinder: true, faceSimilarity: typeof payload.faceSimilarity === "number" ? payload.faceSimilarity : null, faceVerifiedAt: null, faceVerificationMode: localText(payload.faceVerificationMode) || null, foundItem: { id: found?.id || localText(payload.foundItemId), title: found?.title || "Found item", reporterId: base.profile.id }, claimant: { id: base.profile.id, name: profile.name, email: profile.email }, lostItem: { id: lost?.id || localText(payload.lostItemId), title: lost?.title || "Lost item", reporterId: base.profile.id }, agreementId: null, ownershipProof: localText(payload.ownershipProof) || null };
  }).filter((claim) => Boolean(claim.foundItem.id && claim.lostItem.id));
  const generatedNotifications = [
    ...matches.map((match) => ({ id: `local-notice-${match.id}`, channel: "IN_APP", status: "LOCAL_SAVED", template: "POTENTIAL_MATCH", title: "Possible item match", message: `${match.lostItem.title} may match ${match.foundItem.title}. Review both local reports.`, href: "#my-matches", readAt: null, createdAt: match.createdAt })),
    ...claims.map((claim) => ({ id: `local-notice-${claim.id}`, channel: "IN_APP", status: "LOCAL_SAVED", template: "LOCAL_CLAIM", title: `Claim ${claim.status.replaceAll("_", " ").toLowerCase()}`, message: `${claim.lostItem.title} · ${claim.foundItem.title}`, href: "#my-claims", readAt: null, createdAt: claim.createdAt })),
  ];
  const workspace = drafts.find((draft) => draft.id === "admin-workspace")?.payload as LocalPayload | undefined;
  const adminNotifications = Array.isArray(workspace?.notifications) ? (workspace.notifications as AdminOverview["notifications"]).filter((notice) => notice.destination.toLowerCase() === profile.email.toLowerCase() || notice.user.email.toLowerCase() === profile.email.toLowerCase()).map(({ id, channel, status, template, title, message, href, readAt, createdAt }) => ({ id, channel, status, template, title, message, href, readAt, createdAt })) : [];
  const adminMessages = Array.isArray(workspace?.messages) ? (workspace.messages as LocalAdminMessage[]).filter((message) => message.userEmail.toLowerCase() === profile.email.toLowerCase()).map((message) => ({ id: `local-message-${message.id}`, channel: "IN_APP", status: "LOCAL_SAVED", template: "ADMIN_MESSAGE", title: message.subject, message: message.status === "REPLIED" ? `${message.body}\n\nReply deadline: ${dateTimeLabel(message.dueAt)}` : `${message.body} · Reply requested by ${dateTimeLabel(message.dueAt)}`, href: "#my-notifications", readAt: null, createdAt: message.createdAt })) : [];
  const readState = drafts.find((draft) => draft.id === "local-user-notifications")?.payload as Record<string, string> | undefined;
  const notifications = [...generatedNotifications, ...adminNotifications, ...adminMessages].map((notice) => ({ ...notice, readAt: readState?.[notice.id] || notice.readAt }));
  const agreements: UserOverview["agreements"] = Array.isArray(workspace?.agreements) ? (workspace.agreements as AdminAgreement[]).filter((agreement) => agreement.giverEmailSnapshot.toLowerCase() === profile.email.toLowerCase() || agreement.receiverEmailSnapshot.toLowerCase() === profile.email.toLowerCase()).map((agreement) => ({ id: agreement.id, status: agreement.status, createdAt: agreement.createdAt, completedAt: agreement.completedAt, handoffLocationLabel: agreement.handoffLocationLabel, receiverPhotoMime: null, giverUserId: profile.id, receiverUserId: profile.id, giverNameSnapshot: agreement.giverNameSnapshot, receiverNameSnapshot: agreement.receiverNameSnapshot, lostItemTitleSnapshot: agreement.lostItemTitleSnapshot, foundItemTitleSnapshot: agreement.foundItemTitleSnapshot, giverSignedAt: agreement.giverSignedAt, receiverSignedAt: agreement.receiverSignedAt })) : [];
  const dispatches: UserOverview["dispatches"] = Array.isArray(workspace?.dispatches) ? (workspace.dispatches as AdminDispatch[]).filter((dispatch) => dispatch.claim.claimant?.email?.toLowerCase() === profile.email.toLowerCase() || dispatch.pickupNameSnapshot === profile.name || dispatch.deliveryNameSnapshot === profile.name).map((dispatch) => ({ id: dispatch.id, mode: dispatch.mode, status: dispatch.status, distanceM: dispatch.distanceM, trackingCode: dispatch.trackingCode, providerAwb: dispatch.providerAwb ?? null, trackingUrl: dispatch.trackingUrl ?? null, courierNameSnapshot: dispatch.courierNameSnapshot, courierCompanySnapshot: dispatch.courierCompanySnapshot, courierPhoneSnapshot: dispatch.courierPhoneSnapshot, courierEmailSnapshot: dispatch.courierEmailSnapshot, courierAddressSnapshot: dispatch.courierAddressSnapshot, pickupNameSnapshot: dispatch.pickupNameSnapshot, pickupAddressSnapshot: dispatch.pickupAddressSnapshot, deliveryNameSnapshot: dispatch.deliveryNameSnapshot, deliveryAddressSnapshot: dispatch.deliveryAddressSnapshot, createdAt: dispatch.createdAt, statusEvents: dispatch.statusEvents, claim: { item: dispatch.claim.item, match: { lostItem: dispatch.claim.match.lostItem } } })) : [];
  const activity: ActivityPoint[] = Array.from({ length: 6 }, (_, index) => ({ month: formatISTDate(getISTMonthStart(now, index - 5), { month: "short" }), reports: 0, returned: 0 }));
  for (const item of items) { const itemMonth = formatISTDate(item.createdAt, { month: "short" }); const point = activity.find((entry) => entry.month === itemMonth); if (point) { point.reports += 1; if (item.status === "LOCAL_RETURNED") point.returned += 1; } }
  const summary = { totalReports: items.length, lostReports: items.filter((item) => item.type === "LOST").length, foundReports: items.filter((item) => item.type === "FOUND").length, returned: items.filter((item) => item.status === "LOCAL_RETURNED").length, possibleMatches: matches.length, claimedReports: items.filter((item) => item.status === "LOCAL_MATCHED").length, pendingRecovery: items.filter((item) => !["LOCAL_RETURNED", "LOCAL_CLOSED"].includes(item.status)).length, complaints: complaints.length, pendingComplaints: complaints.filter((complaint) => !["RESOLVED", "REJECTED", "CLOSED"].includes(complaint.status)).length };
  return { ...base, localMode: true, profile, summary, complaints, items, claimableLostItems: items.filter((item) => item.type === "LOST" && !["LOCAL_RETURNED", "LOCAL_CLOSED"].includes(item.status)).map(({ id, title, status }) => ({ id, title, status })), matches, notifications, communityItems, activity, agreements, claims, dispatches };
}

function localUserSeed(member: { id: string; email: string; name: string | null; createdAt: string }): UserOverview {
  return {
    localMode: true,
    profile: { id: member.id, name: member.name, email: member.email, phone: null, role: "USER", accountStatus: "ACTIVE", passwordChangedAt: member.createdAt, lastLoginAt: member.createdAt, addressLine1: null, addressLine2: null, city: null, region: null, postalCode: null, country: null, latitude: null, longitude: null, profilePhotoMime: null, signatureMime: null, createdAt: member.createdAt },
    risk: { score: 100, band: "green", passwordAgeDays: 0, passwordExpired: false, overdueReplies: 0, accountStatus: "ACTIVE", events: [] },
    summary: { totalReports: 0, lostReports: 0, foundReports: 0, returned: 0, possibleMatches: 0, claimedReports: 0, pendingRecovery: 0, complaints: 0, pendingComplaints: 0 },
    complaints: [], items: [], claimableLostItems: [], matches: [], notifications: [], agreements: [], claims: [], communityItems: [], dispatches: [], activity: [],
  };
}

function isLocalAdminRegistrationDraft(draft: LocalDraft) {
  if (draft.kind !== "registration") return false;
  const payload = draft.payload as LocalPayload;
  const values = payload.values && typeof payload.values === "object" ? payload.values as Record<string, unknown> : {};
  const email = localText(values.email).trim().toLowerCase();
  return draft.id === "local-admin-001" || draft.id === "local-admin" || email === "admin@foundly.local";
}

function localAdminOverview(drafts: LocalDraft[], makeUrl: (file: Blob, key: string) => string, now = new Date()): AdminOverview {
  const records = drafts as LocalDraft<LocalPayload>[];
  const signups = records.filter((draft) => draft.kind === "registration" && !isLocalAdminRegistrationDraft(draft));
  const reportDrafts = records.filter((draft) => draft.kind === "item-report");
  const users: AdminUser[] = signups.map((draft) => {
    const payload = draft.payload;
    const values = (payload.values && typeof payload.values === "object" ? payload.values : {}) as Record<string, unknown>;
    const avatar = payload.avatar instanceof Blob ? payload.avatar : null;
    const signature = payload.signatureInk instanceof Blob ? payload.signatureInk : payload.signatureUpload instanceof Blob ? payload.signatureUpload : null;
    const signatureDataUrl = localText(payload.signatureDataUrl);
    return {
      id: draft.id, name: localNullable(values.name), email: localText(values.email) || "pending-signup@local.browser", phone: localRegisteredPhone(values), role: "USER", accountStatus: payload.localAccountActive === true ? "LOCAL_ACTIVE" : "LOCAL_DRAFT",
      createdAt: draft.createdAt, updatedAt: draft.updatedAt, lastLoginAt: draft.updatedAt, addressLine1: localNullable(values.addressLine1), addressLine2: localNullable(values.addressLine2), city: localNullable(values.city), region: localNullable(values.region), postalCode: localNullable(values.postalCode), country: localNullable(values.country),
      latitude: localCoordinate(values.latitude), longitude: localCoordinate(values.longitude), profilePhotoMime: avatar?.type || null, signatureMime: signature?.type || (signatureDataUrl ? "image/png" : null), localAvatarUrl: avatar ? makeUrl(avatar, `registration:${draft.id}:avatar:${draft.updatedAt}`) : undefined, localSignatureUrl: signature ? makeUrl(signature, `registration:${draft.id}:signature:${draft.updatedAt}`) : signatureDataUrl || undefined,
      riskScore: 100, riskBand: "green", passwordExpired: false, inactivityDays: 0, overdueReplies: 0,
    };
  });
  const items: AdminItem[] = reportDrafts.map((draft) => {
    const payload = draft.payload;
    const coordinates = payload.coordinates && typeof payload.coordinates === "object" ? payload.coordinates as Record<string, unknown> : {};
    const image = payload.image instanceof Blob ? payload.image : null;
    const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(draft.createdAt).getTime()) / 86_400_000));
    const type = localText(payload.type).toUpperCase() === "FOUND" ? "FOUND" : "LOST";
    const owner = users[0];
    const requirements = Array.isArray(payload.claimRequirements) ? payload.claimRequirements.filter((item): item is string => typeof item === "string") : [];
    const distinguishingMarks = Array.isArray(payload.distinguishingMarks) ? payload.distinguishingMarks.filter((item): item is string => typeof item === "string") : [];
    const localStatus = ["LOCAL_DRAFT", "LOCAL_SEARCHING", "LOCAL_REVIEWED", "LOCAL_MATCHED", "LOCAL_RETURNED", "LOCAL_CLOSED"].includes(localText(payload.localStatus)) ? localText(payload.localStatus) : "LOCAL_DRAFT";
    return {
      id: draft.id, type, status: localStatus, title: localText(payload.title) || "Untitled item draft", category: localText(payload.customCategory) || localText(payload.category) || "Uncategorized", description: localText(payload.description), brand: localNullable(payload.brand), color: localNullable(payload.color), condition: localNullable(payload.condition),
      modelNumber: localNullable(payload.modelNumber), serialNumber: localNullable(payload.serialNumber), privateHints: localNullable(payload.privateHints), extractedOcrText: null, visionTags: { category: localText(payload.category), brand: localNullable(payload.brand), color: localNullable(payload.color), distinguishingMarks }, distinguishingMarks, claimRequirements: requirements,
      locationLabel: localNullable(payload.location), latitude: localCoordinate(coordinates.latitude), longitude: localCoordinate(coordinates.longitude), locationSource: localNullable(payload.locationSource), eventDate: localNullable(payload.eventDate), createdAt: draft.updatedAt,
      isPublic: false, publicImageMime: image?.type || null, localImageUrl: image ? makeUrl(image, `report:${draft.id}:${draft.updatedAt}:image`) : undefined, ageDays, ageBand: ageDays > 30 ? "red" : ageDays >= 7 ? "yellow" : "green", hasApprovedClaim: localStatus === "LOCAL_RETURNED",
      reporter: owner ? { id: owner.id, name: owner.name, email: owner.email, phone: owner.phone, city: owner.city } : null,
    };
  });
  const monthPoints = Array.from({ length: 6 }, (_, index) => {
    const date = getISTMonthStart(now, index - 5);
    return { key: getISTMonthKey(date), month: formatISTDate(date, { month: "short" }), reports: 0, returned: 0 };
  });
  for (const item of items) {
    const point = monthPoints.find((entry) => entry.key === getISTMonthKey(item.createdAt));
    if (point) { point.reports += 1; if (item.status === "LOCAL_RETURNED") point.returned += 1; }
  }
  const localSession = {
    id: "local-browser-session", sessionId: "local-admin-browser-session", deviceLabel: typeof navigator === "undefined" ? "Local browser" : navigator.platform || "Browser device",
    userAgent: typeof navigator === "undefined" ? "Unavailable" : navigator.userAgent, ipAddress: null, latitude: null, longitude: null,
    recordedAt: now.toISOString(), user: { id: "local-admin", name: "Local administrator", email: "admin@foundly.local" },
  };
  const matches: AdminOverview["matches"] = [];
  for (const lost of items.filter((item) => item.type === "LOST")) for (const found of items.filter((item) => item.type === "FOUND")) {
    const assessment = localMatchAssessment(lost, found);
    if (assessment.confidence >= 0.30) matches.push({ id: `local-match-${lost.id}-${found.id}`, confidence: assessment.confidence, semanticScore: assessment.semanticScore, visualScore: assessment.visualScore, status: assessment.confidence >= 0.6 ? "LOCAL_AI_MATCHED" : "LOCAL_AI_CANDIDATE", locationDistanceM: assessment.distanceM, createdAt: lost.createdAt > found.createdAt ? lost.createdAt : found.createdAt, lostItem: { id: lost.id, title: lost.title }, foundItem: { id: found.id, title: found.title } });
  }
  const complaints: ComplaintRecord[] = records.filter((draft) => draft.kind === "user-complaint").map((draft) => {
    const payload = draft.payload as Omit<ComplaintRecord, "id" | "createdAt" | "user">;
    const identityDocument = (draft.payload as LocalPayload).identityDocument instanceof Blob ? (draft.payload as LocalPayload).identityDocument as Blob : null;
    const user = users.find((entry) => entry.email.toLowerCase() === localText((draft.payload as LocalPayload).userEmail).toLowerCase()) || users[0];
    return { ...payload, id: draft.id, createdAt: draft.createdAt, serviceReference: localNullable((draft.payload as LocalPayload).serviceReference), identityDocumentUrl: identityDocument ? makeUrl(identityDocument, `complaint:${draft.id}:identity-document`) : null, user: user ? { id: user.id, name: user.name, email: user.email } : undefined };
  });
  const userClaims: AdminOverview["claims"] = records.filter((draft) => draft.kind === "user-claim").map((draft) => {
    const payload = draft.payload as LocalPayload;
    const item = items.find((row) => row.id === localText(payload.foundItemId));
    return { id: draft.id, status: localText(payload.status) || "LOCAL_PENDING_REVIEW", attempts: 1, expiresAt: localText(payload.expiresAt) || new Date(Date.parse(draft.createdAt) + 3 * 86_400_000).toISOString(), verifiedAt: null, faceSimilarity: typeof payload.faceSimilarity === "number" ? payload.faceSimilarity : null, faceVerifiedAt: null, faceVerificationMode: localText(payload.faceVerificationMode) || null, createdAt: draft.createdAt, ownershipProof: localText(payload.ownershipProof) || null, item: { title: item?.title || "Found item" }, claimant: { name: localText(payload.claimantName) || null, email: localText(payload.claimantEmail) || "" } };
  });
  return {
    localMode: true, localNotice: "Local mode shows records saved in this browser. Database-only workflows are previewed here and become active after database setup.",
    summary: { users: users.length, items: items.length, matches: matches.length, claims: userClaims.length, notifications: 0, agreements: 0, couriers: 0, dispatches: 0, unreadNotifications: 0, returned: items.filter((item) => item.status === "LOCAL_RETURNED").length, pendingRecovery: items.filter((item) => !["LOCAL_RETURNED", "LOCAL_CLOSED"].includes(item.status)).length, unclaimedOver30: items.filter((item) => item.ageDays > 30 && item.type === "LOST" && !["LOCAL_RETURNED", "LOCAL_CLOSED"].includes(item.status)).length, complaints: complaints.length, pendingComplaints: complaints.filter((complaint) => !["RESOLVED", "REJECTED", "CLOSED"].includes(complaint.status)).length, pendingSupport: 0, overdueAdminReplies: 0, emailResponses: 0 },
    itemStatuses: [...new Set(items.map((item) => item.status))].map((status) => ({ status, count: items.filter((item) => item.status === status).length })), activity: monthPoints.map(({ month, reports, returned }) => ({ month, reports, returned })), pendingByMonth: monthPoints.map(({ month, reports }) => ({ month, count: reports })), emailResponsesByMonth: monthPoints.map(({ month }) => ({ month, count: 0 })),
    nameChangeRequests: [], settings: { unclaimedReminderEnabled: false, unclaimedReminderDays: 30, lastReminderRunAt: null, lastMaintenanceRunAt: null, supportReplyDeadlineDays: 7, supportReminderCount: 2, newsletterEnabled: false, newsletterInterval: 1, newsletterUnit: "MONTH", newsletterNextRunAt: null, lastNewsletterRunAt: null }, auditLogs: [], users, items, matches, claims: userClaims, notifications: [], agreements: [], couriers: [], dispatches: [], complaints, telemetry: [localSession], emailResponses: [], heartbeats: [],
  };
}

function localWorkspaceFrom(base: AdminOverview, saved?: Partial<LocalAdminWorkspace>): LocalAdminWorkspace {
  return {
    notifications: saved?.notifications ?? base.notifications, couriers: saved?.couriers ?? base.couriers,
    dispatches: saved?.dispatches ?? base.dispatches, agreements: saved?.agreements ?? base.agreements,
    complaints: [...base.complaints, ...(saved?.complaints ?? []).filter((row) => !base.complaints.some((entry) => entry.id === row.id))], claims: [...base.claims, ...(saved?.claims ?? []).filter((row) => !base.claims.some((entry) => entry.id === row.id))], auditLogs: saved?.auditLogs ?? base.auditLogs,
    settings: saved?.settings ?? base.settings, telemetry: saved?.telemetry ?? base.telemetry,
    messages: saved?.messages ?? [], accountOverrides: saved?.accountOverrides ?? {},
    matchDecisions: saved?.matchDecisions ?? {},
    automation: {
      remindersEnabled: saved?.automation?.remindersEnabled ?? false,
      reminderDays: saved?.automation?.reminderDays ?? 30,
      supportReplyDeadlineDays: saved?.automation?.supportReplyDeadlineDays ?? 7,
      supportReminderCount: saved?.automation?.supportReminderCount ?? 2,
      newsletterEnabled: saved?.automation?.newsletterEnabled ?? false,
      newsletterInterval: saved?.automation?.newsletterInterval ?? 1,
      newsletterUnit: saved?.automation?.newsletterUnit ?? "MONTH",
      newsletterNextRunAt: saved?.automation?.newsletterNextRunAt ?? null,
      lastNewsletterRunAt: saved?.automation?.lastNewsletterRunAt ?? null,
    },
  };
}

function applyLocalWorkspace(base: AdminOverview, workspace: LocalAdminWorkspace): AdminOverview {
  const users = base.users.map((user) => ({ ...user, ...workspace.accountOverrides[user.id] }));
  const summary = {
    ...base.summary, users: users.length, items: base.items.length, matches: base.matches.length,
    claims: workspace.claims.length, notifications: workspace.notifications.length,
    unreadNotifications: workspace.notifications.filter((row) => !row.readAt).length,
    agreements: workspace.agreements.length, couriers: workspace.couriers.length,
    dispatches: workspace.dispatches.length, complaints: workspace.complaints.length,
    pendingComplaints: workspace.complaints.filter((row) => !["RESOLVED", "REJECTED", "CLOSED"].includes(row.status)).length,
    pendingSupport: workspace.messages.filter((row) => row.status === "OPEN").length,
    emailResponses: workspace.messages.filter((row) => row.status === "REPLIED").length,
    overdueAdminReplies: workspace.messages.filter((row) => row.status === "OPEN" && Date.parse(row.dueAt) < Date.now()).length,
  };
  return { ...base, ...workspace, matches: base.matches.map((match) => ({ ...match, status: workspace.matchDecisions?.[match.id] ?? match.status })), users, summary };
}

function localAudit(action: string, targetType: string, targetId: string | null, details: unknown, actorName = "Local administrator", actorEmail = "admin@foundly.local") {
  return { id: `local-audit-${crypto.randomUUID()}`, action, targetType, targetId, details, createdAt: new Date().toISOString(), actor: { name: actorName, email: actorEmail } };
}

function dateLabel(value: string) {
  return formatISTDate(value);
}
async function localThunderstormAt(latitude: number | null | undefined, longitude: number | null | undefined) {
  if (latitude == null || longitude == null) return false;
  try {
    const query = new URLSearchParams({ lat: String(latitude), lon: String(longitude) });
    const response = await fetch(`/api/weather/coordinate?${query}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    const result = await response.json() as { weather?: { current?: { weather_code?: number } } };
    return [95, 96, 99].includes(result.weather?.current?.weather_code ?? -1);
  } catch { return false; }
}
function dateTimeLabel(value: Date | string | number) {
  return `${formatISTDateTime(value)} IST`;
}
function CurrentDateTime() {
  const [label, setLabel] = useState("");
  useEffect(() => { setLabel(dateTimeLabel(new Date())); }, []);
  return <span>{label || "Loading time..."}</span>;
}
function emailReferenceLabel(title: string, message: string) {
  const reference = `${title}\n${message}`.match(/\bSR\s*(\d{12})\b/i)?.[1];
  return reference ? `SR ${reference}` : "—";
}
function statusClass(value: string) { return value.toLowerCase().replaceAll(" ", "_"); }
function itemRecordStatus(status: string, hasApprovedClaim = false) {
  if (status === "RETURNED") return { label: "RETURNED", tone: "confirmed" };
  if (status === "CLAIMED" || hasApprovedClaim) return { label: "CLAIMED", tone: "confirmed" };
  if (status === "CLAIM_PENDING") return { label: "CLAIM PENDING", tone: "pending" };
  return { label: status.replaceAll("_", " "), tone: statusClass(status) };
}
function ageRank(value?: "red" | "yellow" | "green") { return value === "red" ? 0 : value === "yellow" ? 1 : 2; }
function isRegisteredMember(user: AdminUser) { return user.role === "USER" && user.id !== "local-admin-001" && user.id !== "local-admin" && user.email.trim().toLowerCase() !== "admin@foundly.local"; }
function addressLine(user: AdminUser) { return [user.addressLine1, user.addressLine2, user.city, user.region, user.postalCode, user.country].filter(Boolean).join(", ") || "Not provided"; }

function ActivityChart({ points }: { points: ActivityPoint[] }) {
  const max = Math.max(1, ...points.flatMap((point) => [point.reports, point.returned]));
  const x = (index: number) => points.length <= 1 ? 40 : 40 + index * 280 / (points.length - 1);
  const y = (value: number) => 150 - value * 115 / max;
  const path = (key: "reports" | "returned") => points.map((point, index) => `${index ? "L" : "M"}${x(index)},${y(point[key])}`).join(" ");
  return <>
    <svg className="activity-chart" viewBox="0 0 340 190" role="img" aria-label="Monthly lost and found report activity">
      {[0, 1, 2, 3].map((line) => <g key={line}><line className="chart-gridline" x1="34" x2="326" y1={35 + line * 38} y2={35 + line * 38} /><text className="chart-label" x="4" y={38 + line * 38}>{Math.round(max * (3 - line) / 3)}</text></g>)}
      <path d={path("reports")} className="chart-line-reports" />
      <path d={path("returned")} className="chart-line-returned" />
      {points.map((point, index) => <g key={point.month}><circle cx={x(index)} cy={y(point.reports)} r="3.3" fill="#745ced" /><circle cx={x(index)} cy={y(point.returned)} r="3.3" fill="#bde26d" /><text className="chart-label" textAnchor="middle" x={x(index)} y="174">{point.month}</text></g>)}
    </svg>
    <div className="chart-legend"><span><i />Reports</span><span><i className="lime" />Returned</span></div>
  </>;
}

function PendingRecoveryChart({ points }: { points: { month: string; count: number }[] }) {
  const max = Math.max(1, ...points.map((point) => point.count));
  return <div className="pending-recovery-chart" aria-label="Open recovery reports by report month">
    {points.map((point) => <div className="pending-recovery-bar" key={point.month} title={`${point.month}: ${point.count} pending reports`}><span>{point.count}</span><div><i style={{ height: `${Math.max(4, point.count * 100 / max)}%` }} /></div><small>{point.month}</small></div>)}
  </div>;
}

function RecoveryDonut({ returned, pending }: { returned: number; pending: number }) {
  const total = returned + pending;
  const returnedPercent = total ? Math.round(returned * 100 / total) : 0;
  return <div className="recovery-donut-wrap"><div className="recovery-donut" style={{ background: `conic-gradient(#a4cf69 0 ${returnedPercent}%, #e6e1f4 ${returnedPercent}% 100%)` }}><div><strong>{returnedPercent}%</strong><span>recovered</span></div></div><div className="recovery-donut-legend"><span><i className="returned" />Returned <b>{returned}</b></span><span><i />Pending recovery <b>{pending}</b></span><small>{total} reports in this workflow</small></div></div>;
}

function PersonalItemWorkflow({ found, claimed, pending }: { found: number; claimed: number; pending: number }) {
  const total = Math.max(1, found + claimed + pending);
  const bars = [["Found reports", found, "#7967dc"], ["Claim pending", claimed, "#e6ad53"], ["Searching", pending, "#81bd8d"]] as const;
  return <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Your item workflow</h2><p>Found, claimed, and still searching</p></div><Package size={15} color="#7967dc" /></div><div className="personal-workflow-chart">{bars.map(([label, count, color]) => <div key={label}><span>{label}<b>{count}</b></span><i><em style={{ width: `${Math.max(count > 0 ? 4 : 0, count * 100 / total)}%`, background: color }} /></i></div>)}</div><small className="workflow-foot">{found + claimed + pending} active item records · private to your account</small></section>;
}

function SignOut({ compact = false, mobileOnly = false }: { compact?: boolean; mobileOnly?: boolean }) {
  const router = useRouter();
  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }
  return <button className={`${compact ? "signout-compact" : "sidebar-link"}${mobileOnly ? " dashboard-top-signout" : ""}`} onClick={signOut}><LogOut size={15} />Sign out</button>;
}

function DashboardSidebar({ name, email, image, admin = false, activeAdminLabel = "Overview", activeUserLabel = "Overview", onAdminNavigate, onUserNavigate }: { name: string | null; email: string; image?: string | null; admin?: boolean; activeAdminLabel?: string; activeUserLabel?: string; onAdminNavigate?: (label: string) => void; onUserNavigate?: (label: string) => void }) {
  const links = admin ? [
    ["Overview", "#admin-overview", LayoutDashboard], ["Weather", "#admin-weather", CloudSun], ["Members", "#admin-data", Users], ["Reports", "#admin-data", Package], ["Matches", "#admin-data", Sparkles], ["Claims", "#admin-data", ShieldCheck], ["Complaints", "#admin-data", FileSearch], ["Sessions", "#admin-data", MapPin], ["Handoffs", "#admin-data", PenLine], ["Dispatches", "#admin-data", Truck], ["Couriers", "#admin-data", Users], ["Notifications", "#admin-data", Bell], ["Security", "#admin-controls", ShieldCheck], ["Messages", "#admin-controls", Send], ["Automation", "#admin-controls", Activity], ["Downloads", "#admin-downloads", ArrowDownToLine],
  ] as const : [
    ["Overview", "#overview", LayoutDashboard], ["Weather", "#my-weather", CloudSun], ["My reports", "#my-reports", ClipboardList], ["Matches", "#my-matches", Sparkles], ["Notifications", "#my-notifications", Bell], ["Claims", "#my-claims", UserCheck], ["Complaints", "#my-complaints", FileSearch], ["Collections", "#my-dispatches", Truck], ["Handoffs", "#my-handoffs", PenLine], ["Found nearby", "#community-items", Package], ["Member ID card", "#member-id-card", QrCode], ["My profile", "#my-profile", UserRound], ["Support messages", "#my-messages", Send],
  ] as const;
  const activeLabel = admin ? activeAdminLabel : activeUserLabel;
  const onNavigate = admin ? onAdminNavigate : onUserNavigate;
  return <aside className="dashboard-sidebar">
    <Link className="brand" href="/"><span className="brand-mark"><Footprints size={19} /></span>foundly</Link>
    <span className="sidebar-label">{admin ? "ADMIN CONSOLE" : "YOUR SPACE"}</span>
    <nav className="sidebar-nav" aria-label="Dashboard navigation">{links.map(([label, href, Icon], index) => <a key={`${label}-${index}`} href={href} onClick={onNavigate ? (event) => { event.preventDefault(); onNavigate(label); } : undefined} aria-current={activeLabel === label ? "page" : undefined} className={`sidebar-link ${activeLabel === label ? "active" : ""}`}><Icon size={16} />{label}</a>)}</nav>
    <div className="sidebar-spacer" />
    {!admin && <button type="button" className="sidebar-link community-feed-link" onClick={() => onUserNavigate?.("Found nearby")}><Heart size={16} />Community feed</button>}
    <div className="sidebar-user"><div className="sidebar-avatar">{image ? <img src={image} alt="Profile" /> : (name?.[0] ?? email[0]).toUpperCase()}</div><div className="sidebar-user-meta"><strong>{name || "Foundly member"}</strong><span>{admin ? "Administrator" : email}</span></div><SignOut compact /></div>
  </aside>;
}

function StatCard({ label, value, foot, icon: Icon, tone, sparkline }: { label: string; value: number | string; foot: string; icon: typeof Package; tone?: string; sparkline?: number[] }) {
  const maximum = Math.max(1, ...(sparkline ?? []));
  return <article className="dashboard-stat"><div className="dashboard-stat-head"><span>{label}</span><i className={`dashboard-stat-icon ${tone ?? ""}`}><Icon size={16} /></i></div><strong>{value}</strong><small>{foot}</small>{sparkline && <span className={`dashboard-stat-spark ${tone ?? ""}`} aria-hidden="true">{sparkline.slice(-8).map((point, index) => <i key={index} style={{ height: `${Math.max(12, point * 100 / maximum)}%` }} />)}</span>}</article>;
}

function UserOverviewHero({ name, summary, localMode, onBrowse, onReport }: { name: string; summary: UserOverview["summary"]; localMode: boolean; onBrowse: () => void; onReport: () => void }) {
  return <section className="user-overview-hero">
    <div className="overview-hero-copy">
      <span className="overview-hero-eyebrow"><i />{localMode ? "LOCAL MEMBER SPACE" : "PERSONAL MEMBER SPACE"}</span>
      <h1>Welcome back,<strong>{name}</strong></h1>
      <p>Keep every report, possible match, and handoff moving from one clear place.</p>
      <div className="overview-hero-actions"><button className="overview-hero-primary" type="button" onClick={onReport}><Package size={15} /> Report an item <ArrowRight size={14} /></button><button className="overview-hero-secondary" type="button" onClick={onBrowse}><Sparkles size={14} /> Browse community</button></div>
      <div className="overview-hero-foot"><span><ShieldCheck size={13} /> Private by design</span><span><Activity size={13} /> Refreshes every 30 seconds</span></div>
    </div>
    <div className="overview-hero-art" aria-label={`${summary.possibleMatches} possible matches found`}>
      <div className="overview-art-orbit orbit-one" /><div className="overview-art-orbit orbit-two" />
      <div className="overview-match-card"><div className="overview-match-card-top"><span className="overview-spark-icon"><Sparkles size={15} /></span><span className="overview-live-pill"><i /> MATCHING ACTIVE</span></div><div className="overview-match-count">{summary.possibleMatches.toString().padStart(2, "0")}</div><strong>possible matches</strong><p>{summary.possibleMatches ? "Review the latest connections in your Matches workspace." : "New reports are checked as they arrive."}</p><div className="overview-match-progress"><i style={{ width: `${Math.min(100, Math.max(12, summary.possibleMatches * 14))}%` }} /></div><small>{summary.totalReports} report{summary.totalReports === 1 ? "" : "s"} in your space</small></div>
      <div className="overview-float-chip chip-reports"><span><ClipboardList size={14} /></span><div><b>{summary.totalReports}</b><small>Your reports</small></div></div>
      <div className="overview-float-chip chip-returns"><span><Heart size={14} /></span><div><b>{summary.returned}</b><small>Items returned</small></div></div>
      <div className="overview-art-glow" />
    </div>
  </section>;
}

function UserRiskDial({ score, band, passwordAgeDays, overdueReplies }: { score: number; band: "red" | "yellow" | "green"; passwordAgeDays: number; overdueReplies: number }) {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)));
  const [animatedScore, setAnimatedScore] = useState(0);
  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setAnimatedScore(safeScore);
      return;
    }
    const duration = 20_000;
    let startedAt = 0;
    let frame = 0;
    const animate = (now: number) => {
      if (!startedAt) startedAt = now;
      const progress = Math.min(1, (now - startedAt) / duration);
      setAnimatedScore(safeScore * progress);
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    };
    setAnimatedScore(0);
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [safeScore]);

  const displayScore = Math.max(0, Math.min(safeScore, animatedScore));
  const point = (angle: number, radius: number) => {
    const radians = (angle * Math.PI) / 180;
    return {
      x: Number((120 + Math.cos(radians) * radius).toFixed(3)),
      y: Number((118 + Math.sin(radians) * radius).toFixed(3)),
    };
  };
  const needle = point(180 + displayScore * 1.8, 67);
  return <section className="dashboard-panel user-risk-panel">
    <div className="dashboard-panel-heading"><div><h2>Account risk meter</h2><p>Profile health, security activity, and reply deadlines</p></div><ShieldCheck size={16} color="#7967dc" /></div>
    <div className="risk-dial-layout">
      <div className={`risk-dial ${band}`} role="img" aria-label={`Account health ${safeScore} percent, ${band} status`}>
        <svg viewBox="0 0 240 145" aria-hidden="true">
          <defs><linearGradient id="risk-dial-gradient" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#df6970" /><stop offset="45%" stopColor="#e5b956" /><stop offset="100%" stopColor="#70b77f" /></linearGradient></defs>
          <path className="risk-dial-track" d="M32 118 A88 88 0 0 1 208 118" />
          <path className="risk-dial-progress" d="M32 118 A88 88 0 0 1 208 118" pathLength="100" strokeDasharray={`${displayScore} 100`} />
          {Array.from({ length: 11 }, (_, index) => {
            const angle = 180 + index * 18;
            const outer = point(angle, 100);
            const inner = point(angle, index % 5 === 0 ? 87 : 92);
            return <line key={index} className={`risk-dial-tick ${index % 5 === 0 ? "major" : ""}`} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />;
          })}
          <text className="risk-dial-label" x="24" y="137">0</text><text className="risk-dial-label" x="115" y="25">50</text><text className="risk-dial-label" x="208" y="137">100</text>
          <line className="risk-dial-needle" x1="120" y1="118" x2={needle.x} y2={needle.y} />
          <circle className="risk-dial-hub" cx="120" cy="118" r="7" />
        </svg>
        <div className="risk-dial-value"><strong>{Math.round(displayScore)}<small>%</small></strong><span>ACCOUNT HEALTH</span></div>
      </div>
      <div className="risk-dial-summary"><span className={`status-badge risk-${band}`}>{band === "green" ? "GOOD STANDING" : band === "yellow" ? "REVIEW NEEDED" : "ACTION NEEDED"}</span><p>{safeScore < 5 ? "Sign-in is restricted. Contact support or an administrator to restore access." : band === "green" ? "Your account signals are healthy. Keep your password and support replies current." : "Review the account signals below to improve your account health."}</p><div className="risk-dial-signals"><span><Clock3 size={13} /> Password age <b>{passwordAgeDays} days</b></span><span><MessageCircle size={13} /> Overdue replies <b>{overdueReplies}</b></span></div></div>
    </div>
  </section>;
}

function AgreementSignerDialog({ agreementId, role, hasSavedSignature, hasProfilePhoto, hasAgreementPhoto, onClose }: { agreementId: string; role: "GIVER" | "RECEIVER"; hasSavedSignature: boolean; hasProfilePhoto: boolean; hasAgreementPhoto: boolean; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [useSavedSignature, setUseSavedSignature] = useState(false);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const box = canvas.getBoundingClientRect();
    return { x: (event.clientX - box.left) * canvas.width / box.width, y: (event.clientY - box.top) * canvas.height / box.height };
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (useSavedSignature) return;
    const canvas = canvasRef.current; const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    canvas.setPointerCapture(event.pointerId); drawingRef.current = true;
    const p = point(event); context.beginPath(); context.moveTo(p.x, p.y);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const context = canvasRef.current?.getContext("2d"); if (!context) return;
    const p = point(event); context.lineWidth = 3; context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = "#000000"; context.lineTo(p.x, p.y); context.stroke();
  }
  function setCurrentLocation() {
    if (!navigator.geolocation) { setMessage("Location is not available. You can still sign without sharing GPS."); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => { setLatitude(String(coords.latitude)); setLongitude(String(coords.longitude)); setMessage("Signing coordinates will be included in the private PDF."); }, () => setMessage("Location permission was not granted. You can still sign without GPS."), { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }
  function clearCanvas() { const canvas = canvasRef.current; canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height); }
  async function submit() {
    setBusy(true); setMessage("");
    try {
      const form = new FormData();
      form.set("consent", consent ? "on" : "");
      form.set("latitude", latitude); form.set("longitude", longitude);
      if (useSavedSignature) form.set("useSavedSignature", "on");
      else if (canvasRef.current) {
        const pixels = canvasRef.current.getContext("2d")?.getImageData(0, 0, canvasRef.current.width, canvasRef.current.height).data;
        const hasInk = pixels ? Array.from(pixels).some((channel, index) => index % 4 === 3 && channel > 0) : false;
        if (hasInk) form.set("signatureDataUrl", canvasRef.current.toDataURL("image/png"));
      }
      if (photo) form.set("participantPhoto", photo);
      const response = await fetch(`/api/agreements/${agreementId}/sign`, { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Signature could not be saved.");
      notifySuccess("Your handoff signature was saved and recorded.");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Signature could not be saved.");
    } finally { setBusy(false); }
  }

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="upload-dialog" role="dialog" aria-modal="true" aria-labelledby="agreement-sign-title">
      <div className="dialog-head"><div><h2 id="agreement-sign-title">Confirm this handoff</h2><p>You are signing as the {role === "GIVER" ? "person handing over the item" : "person receiving the item"}.</p></div><button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close signing form"><X size={17} /></button></div>
      <div className="dialog-content">
        <div className="privacy-note"><ShieldCheck size={14} /><span>The private PDF includes both participants&apos; photos, names, registered phone numbers and addresses, extracted signatures, signing timestamps, and IP addresses. Optional GPS is included only if shared. The completed record is visible to both participants and authorized administrators.</span></div>
        {role === "GIVER" && !hasProfilePhoto && <div className="field full receiver-photo-field"><label>Finder / custodian photo · required for the agreement</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} /></div>}
        {role === "RECEIVER" && <div className="field full receiver-photo-field"><label>Claimant photo {hasAgreementPhoto ? "· verified photo from your approved claim" : hasProfilePhoto ? "· your profile photo will be used" : "· required for this record"}</label>{!hasProfilePhoto && !hasAgreementPhoto && <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} />}</div>}
        {hasSavedSignature && <label className="consent-row saved-signature-choice"><input type="checkbox" checked={useSavedSignature} onChange={(event) => setUseSavedSignature(event.target.checked)} /><span>Use the signature saved in my Foundly profile</span></label>}
        {!useSavedSignature && <div className="signature-pad-wrap agreement-signature-pad"><canvas ref={canvasRef} className="signature-pad" width={720} height={180} onPointerDown={start} onPointerMove={move} onPointerUp={() => { drawingRef.current = false; }} onPointerCancel={() => { drawingRef.current = false; }} aria-label="Draw your handoff signature" /><span>Draw your signature to record agreement</span><button className="clear-signature" type="button" onClick={clearCanvas}>Clear</button></div>}
        <div className="location-control"><div><strong><MapPin size={14} /> Signing location</strong><span>{latitude ? `${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)} · optional` : "Not shared unless you choose"}</span></div><button type="button" onClick={setCurrentLocation}><MapPin size={12} /> Add GPS</button></div>
        {message && <p className={message.startsWith("The PDF") || message.startsWith("Signing") ? "location-message" : "auth-error"} role="status">{message}</p>}
        <label className="consent-row required-consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I confirm the handoff details and consent to including my photo, registered phone and address, signature, and signing IP in the private agreement. If I added GPS, I consent to including those coordinates too.</span></label>
        <div className="dialog-actions"><button className="button button-quiet" onClick={onClose} disabled={busy}>Cancel</button><button className="button button-primary" onClick={submit} disabled={busy || !consent}>{busy ? <><LoaderCircle className="spin" size={14} /> Saving signature…</> : <>Sign handoff <Check size={14} /></>}</button></div>
      </div>
    </section>
  </div>;
}

function ClaimDialog({ item, lostItems, profilePhotoAvailable, localMode = false, localProfile, localProfilePhotoUrl, registeredPhone, registeredEmail, onClose }: { item: UserOverview["communityItems"][number]; lostItems: UserOverview["claimableLostItems"]; profilePhotoAvailable: boolean; localMode?: boolean; localProfile?: Pick<UserOverview["profile"], "id" | "name" | "email" | "phone">; localProfilePhotoUrl?: string; registeredPhone: string | null; registeredEmail: string; onClose: () => void }) {
  const [lostItemId, setLostItemId] = useState(lostItems[0]?.id ?? "");
  const [proof, setProof] = useState("");
  const [courierConsent, setCourierConsent] = useState(false);
  const [facePhoto, setFacePhoto] = useState("");
  const [faceVerificationToken, setFaceVerificationToken] = useState("");
  const [faceSimilarity, setFaceSimilarity] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true); setError("");
    try {
      if (localMode) {
        const lost = lostItems.find((candidate) => candidate.id === lostItemId);
        if (!lost || !localProfile) throw new Error("Choose one of your local lost-item reports first.");
        if (!facePhoto || !faceVerificationToken || faceSimilarity === null) throw new Error("Complete the local face match and blink check before sending this demo claim.");
        const id = `local-user-claim-${crypto.randomUUID()}`;
        await saveLocalDraft(id, "user-claim", { foundItemId: item.id, lostItemId, status: "LOCAL_PENDING_REVIEW", expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), ownershipProof: proof.trim(), claimantName: localProfile.name || "Local member", claimantEmail: localProfile.email, claimantId: localProfile.id, claimantFacePhoto: facePhoto, faceSimilarity, faceVerificationMode: "BROWSER_PREVIEW" });
        notifySuccess("Your claim was submitted and saved locally.");
        window.location.reload(); return;
      }
      if (!faceVerificationToken || !facePhoto) throw new Error("Complete the server verified face check before sending this claim.");
      const response = await fetch(`/api/items/${item.id}/claims`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lostItemId, ownershipProof: proof, courierConsent, verificationToken: faceVerificationToken, captureImageDataUrl: facePhoto }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Claim could not be submitted.");
      notifySuccess("Your item claim was submitted successfully.");
      window.location.reload();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Claim could not be submitted."); }
    finally { setBusy(false); }
  }
  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="upload-dialog claim-dialog" role="dialog" aria-modal="true" aria-labelledby="claim-dialog-title">
      <div className="dialog-head"><div><h2 id="claim-dialog-title">Claim this found item</h2><p>Share a private ownership detail. The item holder will review it before approval.</p></div><button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close claim form"><X size={17} /></button></div>
      <div className="dialog-content">
        <div className="claim-item-summary">{item.publicImageMime && <img src={item.localImageUrl || `/api/items/${item.id}/image`} alt="Found item" />}<div><strong>{item.title}</strong><span>{item.category} · {item.locationLabel || "Place not provided"}</span></div></div>
        {localMode && <p className="local-draft-note">This local demo performs a browser-only face match and saves its preview with the claim. It is not server identity verification; connect the database for a protected claim.</p>}
        <FaceClaimVerification profilePhotoAvailable={profilePhotoAvailable} localPreview={localMode} profilePhotoUrl={localProfilePhotoUrl} requireEmailOtp registeredPhone={registeredPhone} registeredEmail={registeredEmail} onVerified={(token, score, photo) => { setFaceVerificationToken(token); setFacePhoto(photo); setFaceSimilarity(score); }} onReset={() => { setFaceVerificationToken(""); setFacePhoto(""); setFaceSimilarity(null); }} />
        <label className="auth-field">Your lost report<select value={lostItemId} onChange={(event) => setLostItemId(event.target.value)}>{lostItems.map((lost) => <option key={lost.id} value={lost.id}>{lost.title}</option>)}</select></label>
        <label className="auth-field claim-proof-field">Private ownership detail<textarea value={proof} onChange={(event) => setProof(event.target.value)} minLength={20} maxLength={1200} placeholder="Describe a feature, contents, mark, or other detail that only the owner would know." /></label>
        <label className="consent-row required-consent"><input type="checkbox" checked={courierConsent} onChange={(event) => setCourierConsent(event.target.checked)} /><span>I agree that, if the item holder approves, my saved address may be shared with an assigned courier. A detected thunderstorm can require courier delivery at any distance.</span></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="button button-quiet" onClick={onClose} disabled={busy}>Cancel</button><button className="button button-primary" onClick={submit} disabled={busy || !lostItemId || proof.trim().length < 20 || !courierConsent || !faceVerificationToken || !facePhoto || faceSimilarity === null}>{busy ? <><LoaderCircle className="spin" size={14} /> Sending claim…</> : <>{localMode ? "Save local claim" : "Send verified claim"} <ArrowRight size={14} /></>}</button></div>
      </div>
    </section>
  </div>;
}

function LocalMemberSettings({ profile }: { profile: UserOverview["profile"] }) {
  const [fields, setFields] = useState({ phone: profile.phone || "", addressLine1: profile.addressLine1 || "", addressLine2: profile.addressLine2 || "", city: profile.city || "", region: profile.region || "", postalCode: profile.postalCode || "", country: profile.country || "" });
  const [coordinates, setCoordinates] = useState({ latitude: profile.latitude, longitude: profile.longitude });
  const [coordinateDraft, setCoordinateDraft] = useState({ latitude: profile.latitude?.toFixed(6) || "", longitude: profile.longitude?.toFixed(6) || "" });
  const [allowLookup, setAllowLookup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [locationSuggestion, setLocationSuggestion] = useState<{
    addressLine1: string; city: string; region: string; postalCode: string; country: string;
    displayName: string; accuracyMeters: number | null; clearOldStreet: boolean; postalCodeVerified: boolean; postalCodeSource: string;
  } | null>(null);
  const gpsPostalCode = useRef("");
  const postalCodeForLookup = gpsPostalCode.current === fields.postalCode ? "" : fields.postalCode;
  const postalLookupState = usePostalCodeLookup(postalCodeForLookup, fields.country, (address) => setFields((current) => {
    if (gpsPostalCode.current && gpsPostalCode.current === current.postalCode) return current;
    return { ...current, city: address.city, region: address.region, country: address.country };
  }));
  async function fillAddress(latitude: number, longitude: number, accuracyMeters: number | null = locationAccuracy) {
    setLocationBusy(true);
    setFeedback("Reading the map location and postal area...");
    try {
      const url = `/api/geocode/reverse?lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(String(longitude))}${accuracyMeters !== null ? `&accuracy=${encodeURIComponent(String(accuracyMeters))}` : ""}`;
      let response = await fetch(url, { cache: "no-store" });
      if (response.status === 429) { await new Promise((resolve) => window.setTimeout(resolve, 1100)); response = await fetch(url, { cache: "no-store" }); }
      const data = await response.json() as { addressLine1?: string; city?: string; placeName?: string; region?: string; postalCode?: string; postalCodeVerified?: boolean; postalCodeSource?: string; country?: string; displayName?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "Address lookup is unavailable. You can enter the address manually.");
      // Reverse-geocoders sometimes return the nearest locality but leave
      // `city` blank. Use that locality instead of a generic postal suburb.
      const found = { addressLine1: data.addressLine1 || "", city: data.city || data.placeName || "", region: data.region || "", postalCode: data.postalCode || "", country: data.country || "" };
      if (!found.city && !found.postalCode && !found.addressLine1) throw new Error("The map service did not return an address for this point. Enter the address manually.");
      const currentPin = fields.postalCode.replace(/\s/g, "");
      const mapPin = found.postalCode.replace(/\s/g, "");
      const pinMismatch = Boolean(currentPin && mapPin && currentPin !== mapPin);
      const postalNeedsReview = !mapPin || (data.country?.toLowerCase() === "india" && !data.postalCodeVerified);
      const approximateFix = accuracyMeters !== null && accuracyMeters > 50;
      if (!postalNeedsReview) {
        gpsPostalCode.current = found.postalCode;
        setFields((current) => ({
          ...current,
          addressLine1: found.addressLine1,
          addressLine2: pinMismatch || !found.addressLine1 ? "" : current.addressLine2,
          city: found.city || current.city,
          region: found.region || current.region,
          postalCode: found.postalCode,
          country: found.country || current.country,
        }));
        setLocationSuggestion(approximateFix ? { ...found, displayName: data.displayName || "", accuracyMeters, clearOldStreet: pinMismatch, postalCodeVerified: true, postalCodeSource: data.postalCodeSource || "India Post" } : null);
        setFeedback(approximateFix
          ? `Address and verified PIN auto-filled from the best device fix (about ±${Math.round(accuracyMeters!)} m). The PIN exists in the postal directory, but the map association is approximate. ${found.addressLine1 ? "Move the map pin closer for a more precise address." : "The map returned no street or house number; enter those manually or move the pin closer."} For better automatic GPS, enable system Location Services on this computer or Precise Location for the browser on a phone.`
          : `Address and verified PIN auto-filled from the selected location${data.displayName ? ` near ${data.displayName}` : ""}. ${found.addressLine1 ? "Review and save." : "The map returned no street or house number; enter those manually."}`);
        return;
      }
      if ((accuracyMeters !== null && accuracyMeters > 50) || pinMismatch || postalNeedsReview) {
        setLocationSuggestion({ ...found, displayName: data.displayName || "", accuracyMeters, clearOldStreet: pinMismatch, postalCodeVerified: Boolean(data.postalCodeVerified), postalCodeSource: data.postalCodeSource || "map service" });
        setFeedback(postalNeedsReview
          ? "The map point was found, but it did not return a confirmed postal code. Enter your PIN manually before saving the address."
          : accuracyMeters !== null && accuracyMeters > 50
          ? `The device location is approximate (about ${Math.round(accuracyMeters)} m). Review the nearby postal area before applying it; it may not be the PIN for your exact address.`
          : "The map point returns a different postal area from your saved address. Review the map result before replacing it.");
        return;
      }
      gpsPostalCode.current = found.postalCode;
      setFields((current) => ({ ...current, addressLine1: found.addressLine1 || (pinMismatch ? "" : current.addressLine1), addressLine2: pinMismatch ? "" : current.addressLine2, city: found.city || current.city, region: found.region || current.region, postalCode: found.postalCode || current.postalCode, country: found.country || current.country }));
      setLocationSuggestion(null);
      setFeedback(`Map address filled${accuracyMeters !== null ? `; device accuracy is about ${Math.round(accuracyMeters)} m` : ""}${data.displayName ? `; nearby map label: ${data.displayName}` : ""}. Review the street details and save.`);
    } catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Address lookup is unavailable. You can enter the address manually."); }
    finally { setLocationBusy(false); }
  }
  function currentLocation(lookupAddress = allowLookup) {
    if (!navigator.geolocation) { setFeedback("Location is unavailable in this browser. You can enter the address manually."); return; }
    setLocationBusy(true);
    setLocationSuggestion(null);
    setFeedback("Finding your device location...");
    const onPosition = ({ coords }: GeolocationPosition) => {
      setCoordinates({ latitude: coords.latitude, longitude: coords.longitude });
      setCoordinateDraft({ latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) });
      setLocationAccuracy(coords.accuracy);
      if (lookupAddress) void fillAddress(coords.latitude, coords.longitude, coords.accuracy);
      else { setLocationBusy(false); setFeedback("Coordinates captured. Turn on address lookup permission to fill the address automatically."); }
    };
    const onImprovedFix = ({ coords }: GeolocationPosition) => {
      setCoordinates({ latitude: coords.latitude, longitude: coords.longitude });
      setCoordinateDraft({ latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) });
      setLocationAccuracy(coords.accuracy);
      setFeedback(`Finding the most accurate device fix... current GPS accuracy ±${Math.round(coords.accuracy)} m.`);
    };
    void getBestDeviceLocation(35_000, 20, onImprovedFix).then(onPosition).catch((error: unknown) => {
      const code = error && typeof error === "object" && "code" in error ? Number((error as { code?: unknown }).code) : 0;
      setLocationBusy(false);
      setFeedback(code === 1 ? "Location permission was denied. Allow it for this site in your browser settings, then try again." : error instanceof Error ? error.message : "Device location is unavailable. Check browser location services or enter the address manually.");
    });
  }
  function applyManualMapPoint() {
    const latitude = Number(coordinateDraft.latitude);
    const longitude = Number(coordinateDraft.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setFeedback("Enter valid latitude and longitude coordinates before updating the map.");
      return;
    }
    gpsPostalCode.current = "";
    setLocationSuggestion(null);
    setCoordinates({ latitude, longitude });
    setLocationAccuracy(null);
    setAllowLookup(true);
    void fillAddress(latitude, longitude, null);
  }
  function selectMapPoint(latitude: number, longitude: number) {
    gpsPostalCode.current = "";
    setLocationSuggestion(null);
    setCoordinates({ latitude, longitude });
    setCoordinateDraft({ latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) });
    setLocationAccuracy(null);
    setAllowLookup(true);
    void fillAddress(latitude, longitude, null);
  }
  function applyLocationSuggestion() {
    if (!locationSuggestion) return;
    const suggestion = locationSuggestion;
    if (!suggestion.postalCode || !suggestion.postalCodeVerified) {
      setFeedback("The map did not return a postal code confirmed by the postal directory. Keep the saved PIN or enter your PIN manually, then use postal lookup to fill its locality.");
      return;
    }
    gpsPostalCode.current = suggestion.postalCode;
    setFields((current) => ({
      ...current,
      addressLine1: suggestion.addressLine1 || (suggestion.clearOldStreet ? "" : current.addressLine1),
      addressLine2: suggestion.clearOldStreet ? "" : current.addressLine2,
      city: suggestion.city || current.city,
      region: suggestion.region || current.region,
      postalCode: suggestion.postalCode || current.postalCode,
      country: suggestion.country || current.country,
    }));
    setLocationSuggestion(null);
    setFeedback(`Map postal area applied${suggestion.accuracyMeters !== null ? ` with about ${Math.round(suggestion.accuracyMeters)} m device accuracy` : ""}. The map did not identify a street address, so enter or verify it manually.`);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFeedback("");
    try {
      const records = await listLocalDrafts("registration");
      const existing = records.find((draft) => localText(((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email).toLowerCase() === profile.email.toLowerCase());
      const payload = (existing?.payload ?? { values: {} }) as LocalPayload;
      const previous = (payload.values && typeof payload.values === "object" ? payload.values : {}) as Record<string, unknown>;
      const id = existing?.id || `local-profile-${profile.id}`;
      const changedFields = [
        ...Object.entries(fields).filter(([key, value]) => String(previous[key] ?? "") !== String(value ?? "")).map(([key]) => key),
        ...(String(previous.latitude ?? "") !== (coordinates.latitude === null ? "" : String(coordinates.latitude)) ? ["latitude"] : []),
        ...(String(previous.longitude ?? "") !== (coordinates.longitude === null ? "" : String(coordinates.longitude)) ? ["longitude"] : []),
      ];
      const updatedValues = { ...previous, ...fields, latitude: coordinates.latitude === null ? "" : String(coordinates.latitude), longitude: coordinates.longitude === null ? "" : String(coordinates.longitude) };
      await saveLocalDraft(id, "registration", { ...payload, localAccountActive: true, values: updatedValues });
      if (!changedFields.length) {
        setFeedback("No profile fields changed.");
        return;
      }
      window.dispatchEvent(new Event("foundly:local-profile-updated"));
      try { const channel = new BroadcastChannel("foundly-profile-sync"); channel.postMessage({ type: "profile-updated", userId: profile.id }); channel.close(); } catch { /* The browser-local dashboard refreshes from the saved profile event. */ }
      setFeedback("Profile saved in this browser. Sending an email update in the background...");
      const details = changedFields.map((key) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase()));
      const subject = "Your profile details were updated";
      const message = `The following profile details were changed in your Foundly local account: ${details.join(", ")}. If you did not make this change, secure your device and review your account.`;
      void sendLocalProfileEmail(profile, subject, message, changedFields)
        .then((delivery) => setFeedback(`Profile saved locally. ${localProfileEmailResult(delivery, profile.email)}`))
        .catch((error) => setFeedback(`Profile saved locally. Email could not be sent: ${error instanceof Error ? error.message : "mail service unavailable"}`));
    } catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Profile details could not be saved in this browser."); }
    finally { setBusy(false); }
  }
  async function saveSignature(signature: Blob) {
    const records = await listLocalDrafts("registration");
    const existing = records.find((draft) => localText(((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email).toLowerCase() === profile.email.toLowerCase());
    const payload = (existing?.payload ?? { values: {} }) as LocalPayload;
    const id = existing?.id || `local-profile-${profile.id}`;
    await saveLocalDraft(id, "registration", { ...payload, localAccountActive: true, signatureUpload: signature, signatureInk: signature, signatureDataUrl: undefined });
    window.dispatchEvent(new Event("foundly:local-profile-updated"));
    try {
      const channel = new BroadcastChannel("foundly-profile-sync");
      channel.postMessage({ type: "profile-updated", userId: profile.id });
      channel.close();
    } catch { /* The current dashboard and admin's periodic refresh still sync local records. */ }
    setFeedback("Signature saved in this browser. Sending your account update email in the background...");
    const subject = "Your profile signature was updated";
    const message = "A new extracted black-ink signature image was saved to your Foundly profile. If you did not make this change, secure your browser account and contact Foundly support.";
    try {
      const delivery = await sendLocalProfileEmail(profile, subject, message, ["Profile signature"], "SELF_PROFILE_SIGNATURE_UPDATED");
      setFeedback(`Signature saved locally. ${localProfileEmailResult(delivery, profile.email)}`);
    } catch (error) { setFeedback(`Signature saved locally. Email could not be sent: ${error instanceof Error ? error.message : "mail service unavailable"}`); }
  }
  async function saveAvatar(avatar: File) {
    const records = await listLocalDrafts("registration");
    const existing = records.find((draft) => localText(((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email).toLowerCase() === profile.email.toLowerCase());
    const payload = (existing?.payload ?? { values: {} }) as LocalPayload;
    const id = existing?.id || `local-profile-${profile.id}`;
    await saveLocalDraft(id, "registration", { ...payload, localAccountActive: true, avatar });
    window.dispatchEvent(new Event("foundly:local-profile-updated"));
    try { const channel = new BroadcastChannel("foundly-profile-sync"); channel.postMessage({ type: "profile-updated", userId: profile.id }); channel.close(); } catch { /* The dashboard refresh event still updates the local photo. */ }
    const subject = "Your profile photo was updated";
    const body = "A new profile photo was saved to your Foundly account. If you did not make this change, secure your browser account and contact support.";
    try {
      const delivery = await sendLocalProfileEmail(profile, subject, body, ["Profile photo"], "SELF_PROFILE_PHOTO_UPDATED");
      setFeedback(`Profile photo saved locally. ${localProfileEmailResult(delivery, profile.email)}`);
    } catch (error) { setFeedback(`Profile photo saved locally. Email could not be sent: ${error instanceof Error ? error.message : "mail service unavailable"}`); }
  }
  async function deleteAccount() {
    if (!window.confirm("Delete this local account, saved profile, reports, claims, complaints, and assistant history from this browser? This cannot be undone.")) return;
    setBusy(true);
    try {
      await sendLocalProfileEmail(profile, "Your Foundly local account was deleted", "Your local Foundly account and its browser records are being permanently deleted at your request.", ["Account and associated records"], "SELF_ACCOUNT_DELETED").catch(() => undefined);
      const drafts = await listLocalDrafts();
      const ownedProfileIds = new Set(drafts.filter((draft) => draft.kind === "registration" && localText((((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email)).toLowerCase() === profile.email.toLowerCase()).map((draft) => draft.id));
      await Promise.all(drafts.filter((draft) => ownedProfileIds.has(draft.id)
        || (draft.kind === "item-report" && (!localText((draft.payload as LocalPayload).reporterEmail) || localText((draft.payload as LocalPayload).reporterEmail).toLowerCase() === profile.email.toLowerCase()))
        || (draft.kind === "user-complaint" && localText((draft.payload as LocalPayload).userEmail).toLowerCase() === profile.email.toLowerCase())
        || (draft.kind === "user-claim" && localText((draft.payload as LocalPayload).claimantEmail).toLowerCase() === profile.email.toLowerCase())
        || draft.kind === "assistant-chat" || draft.id === "local-user-notifications").map((draft) => deleteLocalDraft(draft.id)));
      const workspace = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
      if (workspace?.payload) {
        const email = profile.email.toLowerCase();
        const next = { ...workspace.payload,
          messages: (workspace.payload.messages ?? []).filter((row) => row.userEmail.toLowerCase() !== email),
          notifications: (workspace.payload.notifications ?? []).filter((row) => row.destination.toLowerCase() !== email && row.user.email.toLowerCase() !== email),
          complaints: (workspace.payload.complaints ?? []).filter((row) => row.user?.email?.toLowerCase() !== email),
          claims: (workspace.payload.claims ?? []).filter((row) => row.claimant?.email?.toLowerCase() !== email),
          agreements: (workspace.payload.agreements ?? []).filter((row) => row.giverEmailSnapshot.toLowerCase() !== email && row.receiverEmailSnapshot.toLowerCase() !== email),
          dispatches: (workspace.payload.dispatches ?? []).filter((row) => row.claim.claimant?.email?.toLowerCase() !== email),
        };
        await saveLocalDraft("admin-workspace", "admin-workspace", next);
      }
      await deleteLocalCredential(profile.email);
      await fetch("/api/auth/logout", { method: "POST" }); window.location.assign("/");
    } catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Could not delete this local account."); setBusy(false); }
  }
  const memberPhotoUrl = profile.localAvatarUrl || "";
  return <section className="dashboard-panel dashboard-wide-panel local-profile-panel"><div className="dashboard-panel-heading"><div><h2>Profile and address</h2><p>Manage your contact details and choose whether to use your current map location.</p></div><ShieldCheck size={15} color="#6ca279" /></div>
    <div className="local-profile-overview"><div className="local-profile-avatar">{memberPhotoUrl ? <img src={memberPhotoUrl} alt={`${profile.name || "Member"} profile`} /> : <UserRound size={26} />}</div><div className="local-profile-identity"><span className="local-profile-status"><i /> Active local demo</span><h3>{profile.name || "Foundly Demo Member"}</h3><p><Mail size={13} /> {profile.email}</p><small>Profile changes are saved in this browser.</small></div><div className="local-profile-health"><div className="admin-risk-score green"><strong>100</strong><small>%</small></div><span>Account health</span></div></div>
    <div className="profile-edit-intro"><MapPin size={16} /><div><strong>Contact and home address</strong><span>Keep your address current for item recovery and courier handoffs. Device location is used only when you request a lookup; review the result before saving.</span></div></div>
    <form className="account-form-grid local-profile-form" onSubmit={(event) => void save(event)}>{([ ["phone", "Mobile phone"], ["addressLine1", "Street address"], ["addressLine2", "Apartment or unit"], ["city", "City / locality"], ["region", "State / region"], ["postalCode", "Postal code"], ["country", "Country"] ] as const).map(([key, label]) => <label key={key}>{label}<input value={fields[key]} onChange={(event) => { if (key === "postalCode") { gpsPostalCode.current = ""; setLocationSuggestion(null); } setFields((current) => ({ ...current, [key]: event.target.value })); }} />{key === "postalCode" && postalLookupMessage(postalLookupState) && <small className={`postal-lookup-note ${postalLookupState}`}>{postalLookupMessage(postalLookupState)}</small>}</label>)}<label className="consent-row local-location-consent"><input type="checkbox" checked={allowLookup} onChange={(event) => { const permitted = event.target.checked; setAllowLookup(permitted); if (permitted) currentLocation(true); }} /><span><strong>Auto-fill using device location</strong><small>Allow location access when prompted</small></span></label><div className="local-map-point-summary"><MapPin size={16} /><span><small>Current map point</small><strong>{coordinates.latitude === null || coordinates.longitude === null ? "No location selected" : `${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}`}</strong></span><b>{locationAccuracy ? `GPS ±${Math.round(locationAccuracy)} m` : "Map pin"}</b></div><div className="local-automation-actions"><button type="button" className="button button-light" disabled={locationBusy} onClick={() => { setAllowLookup(true); currentLocation(true); }}><MapPin size={14} /> {locationBusy ? "Finding location..." : "Use current location"}</button><button className="button button-primary" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button></div></form>
    {locationSuggestion && <div className="location-suggestion-card" role="region" aria-label="Map address suggestion">
      <div className="location-suggestion-content">
        <span className="location-suggestion-kicker">{!locationSuggestion.postalCode || !locationSuggestion.postalCodeVerified ? "PIN NEEDS MANUAL ENTRY" : locationSuggestion.accuracyMeters !== null && locationSuggestion.accuracyMeters > 50 ? "APPROXIMATE MAP AREA" : "MAP ADDRESS SUGGESTION"}</span>
        <strong>{[locationSuggestion.city, locationSuggestion.region, locationSuggestion.postalCode, locationSuggestion.country].filter(Boolean).join(", ")}</strong>
        <span>{locationSuggestion.displayName ? "Map label: " + locationSuggestion.displayName + ". " : ""}{locationSuggestion.accuracyMeters !== null && locationSuggestion.accuracyMeters > 50 ? `Your device reports about ${Math.round(locationSuggestion.accuracyMeters)} m accuracy. The postcode was withheld because it could belong to a nearby area; drag the pin or search your address/PIN. ` : "The postal area comes from the selected map point. "}{locationSuggestion.postalCode ? locationSuggestion.postalCodeVerified ? `The PIN is listed by ${locationSuggestion.postalCodeSource}. ` : "The map PIN could not be confirmed by the postal directory. " : "No PIN was confirmed for this point. "}The map may not return a street or house number. {locationSuggestion.clearOldStreet ? "Applying a different PIN clears saved street and unit fields to avoid mixing addresses. " : ""}Check the postal code against your exact address before saving.</span>
      </div>
      <div className="location-suggestion-actions">
        {locationSuggestion.accuracyMeters !== null && locationSuggestion.accuracyMeters > 50 && locationSuggestion.postalCodeVerified
          ? <span className="location-estimate-applied">Verified PIN auto-filled · refine the pin below for street accuracy</span>
          : <button type="button" className="button button-primary" disabled={!locationSuggestion.postalCode || !locationSuggestion.postalCodeVerified} onClick={applyLocationSuggestion}>{!locationSuggestion.postalCode || !locationSuggestion.postalCodeVerified ? "PIN not verified" : "Use map address"}</button>}
        <button type="button" className="button button-light" onClick={() => { setLocationSuggestion(null); setFeedback("Saved address kept. You can edit it or adjust the map point."); }}>Keep saved address</button>
      </div>
    </div>}
    <section className="profile-coordinate-controls" aria-label="Map pin coordinates">
      <div><strong>Precise map point</strong><span>Device GPS needs location permission. You can also paste coordinates from a map.</span></div>
      <div className="profile-coordinate-fields">
        <label>Latitude<input type="number" min="-90" max="90" step="any" value={coordinateDraft.latitude} onChange={(event) => setCoordinateDraft((current) => ({ ...current, latitude: event.target.value }))} placeholder="23.51009" /></label>
        <label>Longitude<input type="number" min="-180" max="180" step="any" value={coordinateDraft.longitude} onChange={(event) => setCoordinateDraft((current) => ({ ...current, longitude: event.target.value }))} placeholder="87.36998" /></label>
        <button type="button" className="button button-light" disabled={locationBusy} onClick={applyManualMapPoint}><MapPin size={13} /> Update pin &amp; address</button>
      </div>
    </section>
    {coordinates.latitude !== null && coordinates.longitude !== null && <div className="profile-location-map"><div><strong>Set your exact map point</strong><span className={`map-accuracy-pill ${locationAccuracy && locationAccuracy > 50 ? "is-approximate" : ""}`}>{locationAccuracy ? `GPS ±${Math.round(locationAccuracy)} m${locationAccuracy > 50 ? " · approximate" : ""}` : "Pin selected"}</span><a href={`https://www.google.com/maps/search/?api=1&query=${coordinates.latitude},${coordinates.longitude}`} target="_blank" rel="noreferrer">Open Google Maps</a></div><LocationMapPicker latitude={coordinates.latitude} longitude={coordinates.longitude} onSelect={selectMapPoint} /></div>}
    {feedback && <p className="account-feedback" role="status">{feedback}</p>}
    <div className="profile-media-grid"><ProfilePhotoPanel initialPhotoUrl={profile.localAvatarUrl} onSave={saveAvatar} /><ProfileSignaturePanel initialSignatureUrl={profile.localSignatureUrl} onSave={saveSignature} /></div>
    <button type="button" className="button button-danger small-action" onClick={() => void deleteAccount()} disabled={busy}><Trash2 size={13} /> Delete local account and its records</button>
  </section>;
}

function LocalUserComplaints({ profile, complaints }: { profile: UserOverview["profile"]; complaints: ComplaintRecord[] }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [category, setCategory] = useState("ITEM");
  const [proposedName, setProposedName] = useState("");
  const [manualNameEdit, setManualNameEdit] = useState(false);
  const [identityDocument, setIdentityDocument] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [nameScan, setNameScan] = useState<{ status: "READ" | "NEEDS_REVIEW"; recognizedName: string | null; confidence: number; message: string } | null>(null);
  const [scanningName, setScanningName] = useState(false);
  const nameScanSequence = useRef(0);
  async function scanNameDocument(file: File | null, password = "") {
    const sequence = ++nameScanSequence.current;
    setIdentityDocument(file);
    setNameScan(null);
    setProposedName("");
    setManualNameEdit(false);
    setFeedback("");
    if (!file) { setScanningName(false); return; }
    setScanningName(true);
    const scanForm = new FormData(); scanForm.set("identityDocument", file, file.name);
    if (file.type === "application/pdf" && password) scanForm.set("documentPassword", password);
    try {
      const response = await fetch("/api/profile/name-change/scan", { method: "POST", body: scanForm });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "OCR scan could not be started.");
      if (sequence !== nameScanSequence.current) return;
      const scan = { status: result.status === "READ" ? "READ" as const : "NEEDS_REVIEW" as const, recognizedName: typeof result.recognizedName === "string" ? result.recognizedName : null, confidence: Number(result.confidence) || 0, message: String(result.message || "Document scan finished.") };
      setNameScan(scan);
      if (scan.recognizedName) setProposedName(scan.recognizedName);
    } catch (caught) {
      if (sequence !== nameScanSequence.current) return;
      setNameScan({ status: "NEEDS_REVIEW", recognizedName: null, confidence: 0, message: `${caught instanceof Error ? caught.message : "OCR is unavailable."} You can still submit the ID for administrator review.` });
    } finally { if (sequence === nameScanSequence.current) setScanningName(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFeedback("");
    const formElement = event.currentTarget;
    const form = new FormData(event.currentTarget);
    const selectedCategory = String(form.get("category") || "OTHER");
    const isNameChange = selectedCategory === "NAME_CHANGE";
    const typedName = String(form.get("newName") || proposedName).trim();
    const extractedName = nameScan?.recognizedName?.trim() || "";
    const requestedName = manualNameEdit ? typedName : extractedName;
    const proof = identityDocument || form.get("identityDocument");
    if (isNameChange && scanningName) {
      setFeedback("Wait for the ID scan to finish. If OCR cannot read the name, you can still submit it for administrator review.");
      setBusy(false);
      return;
    }
    if (isNameChange && (requestedName.length < 2 || !(proof instanceof File) || !proof.size)) {
      setFeedback("Scan the ID to read its name, or choose Edit name for administrator review, and attach the document.");
      setBusy(false);
      return;
    }
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const serviceNumber = isNameChange ? String(100000000000 + random[0] % 900000000000) : "";
    const autoVerified = Boolean(isNameChange && !manualNameEdit && nameScan?.status === "READ" && nameScan.confidence >= 0.82 && extractedName);
    const effectiveName = autoVerified ? extractedName : requestedName;
    const subject = isNameChange ? "Name change request: " + effectiveName : String(form.get("subject") || "").trim();
    const description = isNameChange
      ? "Current name: " + (profile.name || "Not provided") + "\nName read from ID: " + (extractedName || "Not confidently readable") + "\nRequested new name: " + effectiveName + "\nService reference: SR " + serviceNumber + (autoVerified ? "\nOCR read the name confidently; the local profile update is complete." : manualNameEdit ? "\nThe member edited the OCR name; administrator review is required." : "\nOCR could not confidently verify the name; administrator review is required.")
      : String(form.get("description") || "").trim();
    const submittedAt = new Date().toISOString();
    const complaint: Omit<ComplaintRecord, "id" | "createdAt" | "user"> = {
      subject, category: selectedCategory, description, status: autoVerified ? "RESOLVED" : "OPEN", priority: "NORMAL", adminNote: autoVerified ? "Name read from the uploaded ID by OCR; member profile updated." : isNameChange ? manualNameEdit ? "Member edited the OCR name and requested manual administrator review." : "ID OCR could not confidently confirm the name. Manual administrator review is required." : null, resolvedAt: autoVerified ? submittedAt : null,
      ...(isNameChange ? { serviceReference: "SR " + serviceNumber } : {}),
    };
    try {
      await saveLocalDraft("local-complaint-" + crypto.randomUUID(), "user-complaint", {
        ...complaint, userId: profile.id, userName: autoVerified ? effectiveName : profile.name, userEmail: profile.email,
        ...(isNameChange ? { currentName: profile.name || "", proposedName: effectiveName, extractedName: extractedName || null, ocrConfidence: nameScan?.confidence ?? 0, serviceReference: "SR " + serviceNumber, identityDocument: proof } : {}),
      });
      if (isNameChange && autoVerified) {
        const registrations = await listLocalDrafts("registration");
        const existing = registrations.find((draft) => localText(((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email).toLowerCase() === profile.email.toLowerCase());
        const savedProfile = (existing?.payload ?? { values: {} }) as LocalPayload;
        const values = (savedProfile.values && typeof savedProfile.values === "object" ? savedProfile.values : {}) as Record<string, unknown>;
        await saveLocalDraft(existing?.id || `local-profile-${profile.id}`, "registration", { ...savedProfile, localAccountActive: true, values: { ...values, email: profile.email, name: effectiveName } });
        await updateLocalAccountName(profile.email, effectiveName);
      }
      window.dispatchEvent(new Event("foundly:local-profile-updated"));
      formElement.reset();
      if (isNameChange) { setProposedName(""); setManualNameEdit(false); setIdentityDocument(null); setPdfPassword(""); setNameScan(null); }
      const emailTitle = isNameChange ? (autoVerified ? "Your name change was completed | SR " : "Name change request received | SR ") + serviceNumber : "Your complaint was received";
      const emailBody = isNameChange
        ? autoVerified
          ? `Dear ${effectiveName},\n\nWe read "${effectiveName}" from your uploaded identity document and updated your local profile name. The request is complete.\n\nService reference: SR ${serviceNumber}.`
          : `Dear ${profile.name || "Foundly member"},\n\nYour name-change request for "${effectiveName}" was saved in this browser and sent to the administrator for manual ID review. ${manualNameEdit ? "You edited the name read from the document, so the administrator must review it." : "OCR could not confidently verify the printed name."} The administrator's review result will be sent to your registered email.\n\nService reference: SR ${serviceNumber}.`
        : "Foundly received your complaint: " + complaint.subject + ". It is in the local admin review queue.";
      setFeedback(isNameChange && autoVerified ? "OCR verified the ID name, updated your profile, and closed the request. Sending your confirmation email…" : "Request saved locally. Sending your email confirmation...");
      const emailProfile = autoVerified ? { ...profile, name: effectiveName } : profile;
      const delivery = await sendLocalProfileEmail(emailProfile, emailTitle, emailBody, isNameChange ? ["Name change request", "ID name OCR result", ...(autoVerified ? ["Profile name"] : [])] : ["Complaint subject", "Complaint category", "Complaint details"], isNameChange ? autoVerified ? "SELF_NAME_CHANGE_COMPLETED" : "SELF_NAME_CHANGE_REQUEST" : "SELF_COMPLAINT_RECEIVED");
      setFeedback(isNameChange
        ? (autoVerified ? "ID name matched and the profile update is complete. " : "Name change sent to the administrator for manual review. ") + localProfileEmailResult(delivery, profile.email)
        : "Complaint saved locally and shared with the admin panel. " + localProfileEmailResult(delivery, profile.email));
      setManualNameEdit(false);
      setCategory("ITEM");
    } catch (caught) {
      setFeedback(caught instanceof Error ? caught.message : "Could not save the local complaint.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="dashboard-panel dashboard-wide-panel" id="my-complaints"><div className="dashboard-panel-heading"><div><h2>Complaints & case status</h2><p>Private local records available to this browser&apos;s admin demo.</p></div><FileSearch size={15} color="#7967dc" /></div>
    <form key={category} className={`complaint-form${category === "NAME_CHANGE" ? " name-change-form" : ""}`} onSubmit={(event) => void submit(event)}><strong>File a local complaint</strong><label>Category<select name="category" value={category} onChange={(event) => { setCategory(event.target.value); setProposedName(""); setManualNameEdit(false); setIdentityDocument(null); setPdfPassword(""); setNameScan(null); setScanningName(false); nameScanSequence.current += 1; }}><option value="ITEM">Item</option><option value="NAME_CHANGE">Name change - ID verification</option><option value="ACCOUNT">Account</option><option value="SAFETY">Safety</option><option value="DELIVERY">Delivery</option><option value="OTHER">Other</option></select></label>{category === "NAME_CHANGE" ? <><label>Current name<input value={profile.name || ""} disabled readOnly /></label><div className="name-read-field"><label htmlFor="local-name-from-id">Name read from ID<input id="local-name-from-id" name="newName" required minLength={2} maxLength={100} value={proposedName} onChange={(event) => setProposedName(event.target.value)} readOnly={!manualNameEdit} placeholder={scanningName ? "Reading name from ID..." : nameScan?.recognizedName || "No name read yet"} /></label><div className="name-read-actions">{manualNameEdit ? <button type="button" className="button button-light small-action" disabled={!nameScan?.recognizedName} onClick={() => { setProposedName(nameScan?.recognizedName || ""); setManualNameEdit(false); }}>Use OCR name</button> : <button type="button" className="button button-light small-action" disabled={scanningName} onClick={() => setManualNameEdit(true)}>Edit for admin review</button>}</div><small>{manualNameEdit ? "Edited name will be sent to an administrator for manual review." : nameScan?.recognizedName ? "Name read from the document. Locked to prevent accidental edits." : "Upload an ID to read the name, or edit manually for administrator review."}</small></div><label className="complaint-description name-change-upload">Identity document (PDF, JPG, PNG, or WebP)<input name="identityDocument" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => { setPdfPassword(""); void scanNameDocument(event.target.files?.[0] || null); }} /><small>Upload starts a private server-side OCR scan. The ID stays in this browser for manual review.</small></label>{identityDocument?.type === "application/pdf" && <div className="complaint-pdf-password"><label>PDF password, if required<input type="password" value={pdfPassword} onChange={(event) => setPdfPassword(event.target.value)} autoComplete="off" placeholder="Only used to read this PDF" /></label><button className="button button-secondary" type="button" disabled={scanningName} onClick={() => void scanNameDocument(identityDocument, pdfPassword)}>{scanningName ? "Scanning..." : "Scan PDF"}</button><small>Password is used temporarily for scanning and is never saved.</small></div>}{scanningName && <p className="form-privacy-note" role="status">Scanning the uploaded ID for its printed name...</p>}{nameScan && <p className={`form-privacy-note ${nameScan.status === "READ" && nameScan.confidence >= 0.82 ? "name-scan-success" : "name-scan-review"}`} role="status">{nameScan.recognizedName ? <strong>OCR name: {nameScan.recognizedName}</strong> : nameScan.message}</p>}<label className="complaint-description">Notes (optional)<textarea name="description" maxLength={2000} /></label></> : <><label>Subject<input name="subject" required minLength={4} maxLength={120} /></label><label className="complaint-description">Details<textarea name="description" required minLength={8} maxLength={2000} /></label></>}<button className="button button-primary" disabled={busy || (category === "NAME_CHANGE" && scanningName)}><Plus size={13} /> {busy ? "Saving..." : scanningName ? "Scanning..." : category === "NAME_CHANGE" ? "Submit name change request" : "Save locally"}</button></form>
    {feedback && <p className="account-feedback" role="status">{feedback}</p>}
    <div className="complaint-list">{complaints.map((complaint) => <article key={complaint.id}><div><strong>{complaint.subject}</strong><span>{complaint.category} · {dateTimeLabel(complaint.createdAt)}</span><small>{complaint.description}</small></div><span className={"status-badge " + (complaint.status === "REJECTED" ? "rejected" : ["RESOLVED", "CLOSED"].includes(complaint.status) ? "confirmed" : "pending")}>{complaint.status === "REJECTED" ? "REJECTED · CLOSED" : complaint.status === "RESOLVED" ? "RESOLVED · CLOSED" : complaint.status}</span></article>)}{!complaints.length && <div className="empty-state">You haven&apos;t filed any complaints.</div>}</div>
    <span className="table-secondary">{profile.email}</span>
  </section>;
}
function LocalUserReportActions({ item, profile }: { item: Item; profile: UserOverview["profile"] }) {
  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const record = await getLocalDraft<LocalPayload>(item.id);
    if (!record || record.kind !== "item-report") return;
    const values = Object.fromEntries(["title", "description", "location", "modelNumber", "serialNumber", "privateHints", "localStatus"].map((key) => [key, String(form.get(key) || "").trim()]));
    const changedFields = Object.keys(values).filter((key) => String(record.payload[key] ?? "") !== String(values[key] ?? ""));
    if (!changedFields.length) { notifySuccess("No item report fields changed."); return; }
    await saveLocalDraft(item.id, "item-report", { ...record.payload, ...values });
    announceLocalReportUpdate();
    try {
      const delivery = await sendLocalProfileEmail(profile, "Your item report was updated", `Your Foundly report \u201c${item.title}\u201d was updated. Review the latest information in your dashboard.`, changedFields, "SELF_ITEM_REPORT_UPDATED");
      notifySuccess(localProfileEmailResult(delivery, profile.email));
    } catch (error) { notifySuccess(`Your report was saved locally. Email alert could not be delivered: ${error instanceof Error ? error.message : "mail service unavailable"}`); }
  }
  async function remove() {
    if (!window.confirm(`Delete your local report “${item.title}” and its photo from this browser?`)) return;
    await deleteLocalDraft(item.id);
    announceLocalReportUpdate();
    try {
      const delivery = await sendLocalProfileEmail(profile, "Your item report was deleted", `Your Foundly report \u201c${item.title}\u201d was deleted from this browser.`, ["Item report"], "SELF_ITEM_REPORT_DELETED");
      notifySuccess(localProfileEmailResult(delivery, profile.email));
    } catch (error) { notifySuccess(`Your report was deleted locally. Email alert could not be delivered: ${error instanceof Error ? error.message : "mail service unavailable"}`); }
  }
  return <details className="local-report-edit"><summary className="button button-light small-action">Edit / delete</summary><form className="local-report-edit-form" onSubmit={(event) => void update(event)}>
    <label>Title<input name="title" required maxLength={120} defaultValue={item.title} /></label><label>Status<select name="localStatus" defaultValue={item.status}><option value="LOCAL_SEARCHING">Searching</option><option value="LOCAL_MATCHED">Matched</option><option value="LOCAL_RETURNED">Returned</option><option value="LOCAL_CLOSED">Closed</option></select></label>
    <label>Location<input name="location" maxLength={200} defaultValue={item.locationLabel || ""} /></label><label>Model number<input name="modelNumber" maxLength={120} defaultValue={item.modelNumber || ""} /></label><label className="local-report-edit-wide">Private serial number<input name="serialNumber" maxLength={180} defaultValue={item.serialNumber || ""} /></label><label className="local-report-edit-wide">Private ownership hints<input name="privateHints" maxLength={500} defaultValue={item.privateHints || ""} /></label><label className="local-report-edit-wide">Description<textarea name="description" required minLength={8} maxLength={1200} defaultValue={item.description} /></label><div className="local-report-edit-actions"><button className="button button-primary small-action">Save locally</button><button className="button button-danger small-action" type="button" onClick={() => void remove()}>Delete report</button></div>
  </form></details>;
}

function LocalMemberMessageCenter({ profile }: { profile: UserOverview["profile"] }) {
  const [messages, setMessages] = useState<LocalAdminMessage[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");
  async function closeExpiredLocalMessages() {
    const record = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
    const payload = record?.payload;
    const allMessages = payload?.messages ?? [];
    const reminderLimit = payload?.automation?.supportReminderCount === 1 ? 1 : 2;
    const now = Date.now();
    const reminders: LocalAdminMessage[] = [];
    const expired: LocalAdminMessage[] = [];
    const nextAll = allMessages.map((row) => {
      if (!(row.userId === profile.id || row.userEmail.toLowerCase() === profile.email.toLowerCase())) return row;
      if (!row.awaitingUserReply || row.status !== "REPLIED") return row;
      const dueAt = Date.parse(row.dueAt);
      const startAt = Date.parse(row.adminRepliedAt || row.createdAt);
      const sent = row.remindersSent ?? 0;
      if (!Number.isFinite(dueAt) || !Number.isFinite(startAt)) return row;
      if (dueAt <= now) {
        const closed = { ...row, status: "CLOSED" as const, awaitingUserReply: false, priority: true, closedAt: new Date(now).toISOString(), closedBy: "SYSTEM" };
        expired.push(closed);
        return closed;
      }
      if (sent >= reminderLimit) return row;
      const duration = Math.max(0, dueAt - startAt);
      const threshold = reminderLimit === 1 ? 0.8 : sent === 0 ? 0.6 : 0.85;
      if (now < startAt + duration * threshold) return row;
      const reminder = { ...row, remindersSent: sent + 1 };
      reminders.push(reminder);
      return reminder;
    });
    const changed = reminders.length > 0 || expired.length > 0;
    if (changed) {
      const auditLogs = [
        ...expired.map((row) => localAudit("LOCAL_MESSAGE_AUTO_CLOSED_HIGH_PRIORITY", "message", row.id, { subject: row.subject, recipient: row.userEmail, dueAt: row.dueAt, closedAt: row.closedAt, priority: "HIGH", reminderCount: row.remindersSent ?? 0 }, "Foundly automation", "system@foundly.local")),
        ...reminders.map((row) => localAudit("LOCAL_MESSAGE_REPLY_REMINDER_SENT", "message", row.id, { subject: row.subject, recipient: row.userEmail, dueAt: row.dueAt, reminderNumber: row.remindersSent }, "Foundly automation", "system@foundly.local")),
        ...(payload?.auditLogs ?? []),
      ];
      await saveLocalDraft("admin-workspace", "admin-workspace", { ...(payload ?? {}), messages: nextAll, auditLogs });
    }
    await Promise.all([...reminders.map(async (row) => {
      const body = `A reply is still needed for “${row.subject}”. Please respond by ${dateTimeLabel(row.dueAt)}. The conversation will close automatically and be marked high priority if the deadline passes.`;
      try {
        const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "SELF_ALERT", title: `Reminder ${row.remindersSent} of ${reminderLimit}: Foundly support reply needed`, message: body, href: "/dashboard#my-messages" }) });
        const delivery = await response.json();
        await recordLocalEmailAudit({ delivery, recipient: row.userEmail, recipientName: row.userName, subject: `Reminder ${row.remindersSent} of ${reminderLimit}: Foundly support reply needed`, message: body, template: "LOCAL_SUPPORT_REPLY_REMINDER", fieldsUpdated: ["Support reply reminder"] }).catch(() => undefined);
      } catch { /* Keep the local reminder count and audit entry even if mail is unavailable. */ }
    }), ...expired.map(async (row) => {
      const body = `Your Foundly conversation “${row.subject}” was closed automatically because its reply deadline passed. It is marked high priority for administrator review and recorded in the local audit history.`;
      try {
        const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "SELF_ALERT", title: "Support conversation closed — priority review", message: body, href: "/dashboard#my-messages" }) });
        const delivery = await response.json();
        await recordLocalEmailAudit({ delivery, recipient: row.userEmail, recipientName: row.userName, subject: "Support conversation closed — priority review", message: body, template: "LOCAL_MESSAGE_AUTO_CLOSED", fieldsUpdated: ["Conversation status", "Priority"] }).catch(() => undefined);
      } catch { /* The closure is retained locally even if mail is unavailable. */ }
    })]);
    setMessages(nextAll.filter((row) => (row.userId === profile.id || row.userEmail.toLowerCase() === profile.email.toLowerCase())));
    if (expired.some((row) => (row.userId === profile.id || row.userEmail.toLowerCase() === profile.email.toLowerCase()))) setFeedback("An unanswered admin reply passed its deadline. The message was closed and marked high priority.");
  }  useEffect(() => {
    void closeExpiredLocalMessages().catch(() => undefined);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void closeExpiredLocalMessages().catch(() => undefined); }, 30_000);
    return () => window.clearInterval(timer);
  }, [profile.email]);
  async function persist(next: LocalAdminMessage[], notice: string, audit?: AdminOverview["auditLogs"][number]) {
    const record = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
    await saveLocalDraft("admin-workspace", "admin-workspace", { ...(record?.payload ?? {}), messages: [...next, ...(record?.payload.messages ?? []).filter((row) => row.userEmail.toLowerCase() !== profile.email.toLowerCase())], ...(audit ? { auditLogs: [audit, ...(record?.payload.auditLogs ?? [])] } : {}) });
    setMessages(next); setFeedback(notice);
  }
  async function closeMemberMessage(message: LocalAdminMessage) {
    if (message.status === "CLOSED") return;
    if (!window.confirm("Close and record this conversation? Once closed, neither you nor support can add messages to it.")) return;
    const closedAt = new Date().toISOString();
    const next = messages.map((row) => row.id === message.id ? { ...row, status: "CLOSED" as const, closedAt, closedBy: profile.name || profile.email, closureEmailAttemptedAt: closedAt } : row);
    const audit = localAudit("LOCAL_MESSAGE_MANUALLY_CLOSED_BY_MEMBER", "message", message.id, { subject: message.subject, closedAt, closedByRole: "USER" }, profile.name || "Local member", profile.email);
    try {
      await persist(next, "Message closed and recorded locally. You can start a new message if you need more help.", audit);
      const body = `Your Foundly conversation “${message.subject}” was closed at your request. The closure was recorded in this browser. You can start a new conversation if you need more help.`;
      const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "SELF_ALERT", title: "Support conversation closure recorded", message: body, href: "/dashboard#my-messages" }) });
      const delivery = await response.json();
      await recordLocalEmailAudit({ delivery, recipient: profile.email, recipientName: profile.name, subject: "Support conversation closure recorded", message: body, template: "LOCAL_MESSAGE_MANUALLY_CLOSED_BY_MEMBER", fieldsUpdated: ["Conversation status"] }).catch(() => undefined);
      setFeedback(`Message closed and recorded locally. Email ${delivery.sent ? "sent" : delivery.status === "NOT_CONFIGURED" ? "queued until Gmail is configured" : "could not be sent"}.`);
    }
    catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Could not close the local message."); }
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); const now = new Date();
    const row: LocalAdminMessage = { id: `local-message-${crypto.randomUUID()}`, userId: profile.id, userName: profile.name || "Local member", userEmail: profile.email, subject: String(form.get("subject") || "").trim(), body: String(form.get("body") || "").trim(), createdAt: now.toISOString(), dueAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(), status: "OPEN" };
    try { await persist([row, ...messages], "Message saved locally for the admin demo. No email was sent."); formElement.reset(); }
    catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Could not save your local message."); }
  }
  async function reply(message: LocalAdminMessage) {
    const text = replyDrafts[message.id]?.trim(); if (!text || message.status === "CLOSED") return;
    const record = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
    const deadlineDays = Math.max(1, Math.min(30, record?.payload.automation?.supportReplyDeadlineDays ?? 7));
    const now = new Date();
    const next = messages.map((row) => row.id === message.id ? { ...row, body: `${row.body}\n\nMember reply: ${text}`, status: "OPEN" as const, awaitingUserReply: false, priority: false, remindersSent: 0, dueAt: new Date(now.getTime() + deadlineDays * 86_400_000).toISOString() } : row);
    try { await persist(next, "Your reply was saved locally for the admin demo."); setReplyDrafts((current) => ({ ...current, [message.id]: "" })); }
    catch (caught) { setFeedback(caught instanceof Error ? caught.message : "Could not save your local reply."); }
  }
  return <section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>Messages to Foundly admin</h2><p>Messages and replies are saved in this browser. Closure email alerts send when Gmail is configured.</p></div><Send size={15} color="#7967dc" /></div>
    <form className="broadcast-form" onSubmit={(event) => void sendMessage(event)}><label className="auth-field">Subject<input name="subject" required minLength={4} maxLength={120} /></label><label className="auth-field">Message<textarea name="body" required minLength={8} maxLength={3000} /></label><button className="button button-primary"><Plus size={13} /> Message admin locally</button></form>
    {feedback && <p className="account-feedback" role="status">{feedback}</p>}
    <div className="complaint-list">{messages.map((message) => <article key={message.id}><div><strong>{message.subject}</strong><span>{dateTimeLabel(message.createdAt)}{message.awaitingUserReply ? ` · please reply by ${dateTimeLabel(message.dueAt)}` : ""}</span><small className="local-message-body">{message.body}</small></div><div><span className={`status-badge ${message.status === "OPEN" ? "pending" : "confirmed"}`}>{message.status === "REPLIED" ? "ADMIN REPLIED" : message.status}</span>{message.priority && <span className="support-priority-pill">HIGH PRIORITY</span>}{message.awaitingUserReply && message.status !== "CLOSED" && <div className="local-message-reply"><textarea value={replyDrafts[message.id] ?? ""} onChange={(event) => setReplyDrafts((current) => ({ ...current, [message.id]: event.target.value }))} maxLength={3000} placeholder="Reply to this admin message…" /><button className="button button-light small-action" disabled={!replyDrafts[message.id]?.trim()} onClick={() => void reply(message)}>Send reply locally</button></div>}{message.status !== "CLOSED" && <button type="button" className="button button-light small-action" onClick={() => void closeMemberMessage(message)}>Close &amp; record</button>}</div></article>)}{!messages.length && <div className="empty-state">No admin messages in this browser.</div>}</div>
  </section>;
}

export function UserDashboard() {
  const [data, setData] = useState<UserOverview | null>(null);
  const [section, setSection] = useState("Overview");
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [reportModalType, setReportModalType] = useState<ReportType | null>(null);
  const [error, setError] = useState("");
  const hasLoadedDashboard = useRef(false);
  const localMediaUrls = useRef<string[]>([]);
  const localMediaUrlCache = useRef(new Map<string, string>());
  const [signing, setSigning] = useState<{ id: string; role: "GIVER" | "RECEIVER" } | null>(null);
  const [claimingItem, setClaimingItem] = useState<UserOverview["communityItems"][number] | null>(null);
  const [courierApproval, setCourierApproval] = useState<Record<string, boolean>>({});
  const [claimActionMessage, setClaimActionMessage] = useState("");
  useEffect(() => {
    const updateAvatar = () => setAvatarVersion(Date.now());
    window.addEventListener("foundly:local-profile-updated", updateAvatar);
    return () => window.removeEventListener("foundly:local-profile-updated", updateAvatar);
  }, []);
  useEffect(() => {
    const handleAssistantAction = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "OPEN_FOUND_NEARBY") setSection("Found nearby");
      else if (action === "OPEN_CLAIMS") setSection("Claims");
      else return;
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("foundly:dashboard-action", handleAssistantAction);
    return () => window.removeEventListener("foundly:dashboard-action", handleAssistantAction);
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/dashboard/overview", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load dashboard.");
        if (!active) return;
        hasLoadedDashboard.current = true; setData(result); setError("");
      } catch (caught) { if (active && !hasLoadedDashboard.current) setError(caught instanceof Error ? caught.message : "Could not load dashboard."); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    const profileUpdated = () => void refresh();
    const reportUpdated = () => void refresh();
    window.addEventListener("foundly:local-profile-updated", profileUpdated);
    window.addEventListener("foundly:item-report-updated", reportUpdated);
    let communityChannel: BroadcastChannel | null = null;
    try { communityChannel = new BroadcastChannel("foundly-community-sync"); communityChannel.onmessage = (event) => { if (event.data?.type === "item-report-updated") reportUpdated(); }; } catch { /* Same-tab refresh and polling still work when channels are unavailable. */ }
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("foundly:local-profile-updated", profileUpdated); window.removeEventListener("foundly:item-report-updated", reportUpdated); communityChannel?.close(); localMediaUrls.current.forEach((url) => URL.revokeObjectURL(url)); localMediaUrls.current = []; localMediaUrlCache.current.clear(); };
  }, []);
  if (error) return <main className="dashboard-main"><div className="dashboard-error">{error}</div></main>;
  if (!data) return <FoundlyLoader label="Loading your Foundly space" />;
  const { profile, summary } = data;
  const myLostItems = data.claimableLostItems;
  const localMode = Boolean(data.localMode);
  const profileAddress = [profile.addressLine1, profile.addressLine2, profile.city, profile.region, profile.postalCode, profile.country].filter(Boolean).join(", ");
  const profileImage = profile.localAvatarUrl || (profile.profilePhotoMime ? `/api/profile/media/avatar${avatarVersion ? `?updated=${avatarVersion}` : ""}` : null);
  const profileSignature = profile.localSignatureUrl || (profile.signatureMime ? `/api/profile/media/signature${avatarVersion ? `?updated=${avatarVersion}` : ""}` : null);
  function navigateUserSection(label: string) {
    setSection(label);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function reviewClaim(claimId: string, decision: "APPROVE" | "REJECT") {
    setClaimActionMessage("");
    try {
      const response = await fetch(`/api/claims/${claimId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, courierConsent: courierApproval[claimId] === true }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Claim review failed.");
      notifySuccess(`Claim ${decision === "APPROVE" ? "approved" : "rejected"} and recorded.`);
      window.location.reload();
    } catch (caught) { setClaimActionMessage(caught instanceof Error ? caught.message : "Claim review failed."); }
  }
  async function markNotificationRead(id: string) {
    await fetch(`/api/notifications/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ read: true }) });
    notifySuccess("Notification marked as read.");
    window.location.reload();
  }
  return <div className="dashboard-page user-dashboard" data-section={section}>
    <DashboardSidebar name={profile.name} email={profile.email} image={profileImage} activeUserLabel={section} onUserNavigate={navigateUserSection} />
    <main className="dashboard-main">
      <div className="dashboard-topbar"><div className="dashboard-crumb">Foundly <span> / </span><strong>{section}</strong></div><div className="dashboard-top-actions"><DigitalClock /><span className="dashboard-role-pill">COMMUNITY MEMBER</span><button type="button" className="button button-primary" onClick={() => setReportModalType("LOST")}>Report an item <ArrowRight size={13} /></button><SignOut compact mobileOnly /></div></div>
      <section className="dashboard-panel connectivity-overview-panel" aria-label="Current connectivity status"><div className="dashboard-panel-heading"><div><h2>Current connectivity</h2><p>Download speed and Foundly service response</p></div><Activity size={16} color="#7967dc" /></div><ConnectivityStatus /></section>
      {section !== "Overview" && <div className="dashboard-section-heading"><span className="section-kicker">YOUR COMMUNITY SPACE</span><h1>{section}</h1><p>Manage your Foundly activity from one focused workspace.</p></div>}
      {data.localMode && <div className="dashboard-local-mode-banner"><ShieldCheck size={15} /><span><strong>Local demo account is active.</strong> Your reports, profile, and complaints are stored in this browser. Sign in to another device or connect the database to use a shared account.</span></div>}
      {section === "Weather" && <section id="my-weather"><WeatherPanel savedLatitude={profile.latitude} savedLongitude={profile.longitude} savedLocation={[profile.city, profile.region, profile.country].filter(Boolean).join(", ")} /></section>}
      <section id="overview" hidden={section !== "Overview"}>
        <UserOverviewHero name={profile.name || "neighbor"} summary={summary} localMode={localMode} onBrowse={() => navigateUserSection("Found nearby")} onReport={() => setReportModalType("LOST")} />
        <InstallAppPrompt />
        <div className="dashboard-grid">
          <StatCard label="Total reports" value={summary.totalReports} foot={`${summary.lostReports} lost · ${summary.foundReports} found`} icon={ClipboardList} sparkline={data.activity.map((point) => point.reports)} />
          <StatCard label="Possible matches" value={summary.possibleMatches} foot="Waiting for your review" icon={Sparkles} tone="match" sparkline={data.activity.map((point) => point.reports + point.returned)} />
          <StatCard label="Items returned" value={summary.returned} foot="A good thing made whole" icon={Heart} tone="returned" sparkline={data.activity.map((point) => point.returned)} />
          <StatCard label="Open complaints" value={summary.pendingComplaints} foot={`${summary.complaints} filed by you`} icon={FileSearch} tone="complaint" sparkline={data.activity.map((point) => Math.min(summary.complaints, point.reports))} />
        </div>
        <div className="dashboard-content-grid">
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Activity over time</h2><p>Your reports and successful returns</p></div><Activity size={16} color="#7967dc" /></div><ActivityChart points={data.activity} /></section>
          <PersonalItemWorkflow found={summary.foundReports} claimed={summary.claimedReports} pending={summary.pendingRecovery} />
          <DeviceBatteryCard />
          <UserRiskDial score={data.risk.score} band={data.risk.band} passwordAgeDays={data.risk.passwordAgeDays} overdueReplies={data.risk.overdueReplies} />
          <section className="dashboard-panel" id="profile-summary"><div className="dashboard-panel-heading"><div><h2>Profile at a glance</h2><p>Your personal details stay private</p></div><ShieldCheck size={16} color="#6ca279" /></div>
            <div className="profile-summary"><div className="sidebar-avatar">{profileImage ? <img src={profileImage} alt="Your profile" /> : (profile.name?.[0] ?? "F").toUpperCase()}</div><div><strong>{profile.name || "Foundly member"}</strong><span>{profile.email}</span></div></div>
            <div className="profile-details"><div className="profile-detail"><span>Mobile</span><strong>{profile.phone || "Not provided"}</strong></div><div className="profile-detail"><span>Address</span><strong title={profileAddress}>{profileAddress || "Not provided"}</strong></div><div className="profile-detail"><span>Location</span><strong>{profile.latitude !== null ? "Saved privately" : "Not shared"}</strong></div><div className="profile-detail"><span>Signature</span><strong>{profile.signatureMime ? data.localMode ? "Saved in this browser" : "Stored encrypted" : "Not added"}</strong></div><div className="profile-detail"><span>Member since</span><strong>{dateLabel(profile.createdAt)}</strong></div></div>
          </section>
        </div>
      </section>
      {section === "My profile" && (data.localMode ? <LocalMemberSettings profile={profile} /> : <UserAccountCenter profile={profile} risk={data.risk} view="profile" avatarUrl={profile.profilePhotoMime ? `/api/profile/media/avatar${avatarVersion ? `?updated=${avatarVersion}` : ""}` : null} signatureUrl={profile.signatureMime ? "/api/profile/media/signature" : null} />)}
      {section === "Member ID card" && <MemberIdCardPanel profile={profile} avatarUrl={profileImage} signatureUrl={profileSignature} localMode={localMode} />}
      {section === "Complaints" && (data.localMode ? <LocalUserComplaints profile={profile} complaints={data.complaints} /> : <ComplaintCenter complaints={data.complaints} currentName={profile.name} />)}
      {section === "Support messages" && (data.localMode ? <LocalMemberMessageCenter profile={profile} /> : <UserAccountCenter profile={profile} risk={data.risk} view="messages" />)}

      <section className="dashboard-panel dashboard-wide-panel" id="my-reports" hidden={section !== "My reports"}><div className="dashboard-panel-heading"><div><h2>My reports</h2><p>Your recent lost and found activity</p></div><button type="button" className="text-button" onClick={() => setReportModalType("LOST")}>Start a report <ArrowRight size={12} /></button></div>
        {data.items.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Type</th><th>Status / age</th><th>Location</th><th>Reported</th>{data.localMode && <th>Local actions</th>}</tr></thead><tbody>{[...data.items].sort((a, b) => ageRank(a.ageBand) - ageRank(b.ageBand) || (b.ageDays ?? 0) - (a.ageDays ?? 0)).map((item) => <tr key={item.id}><td className="table-primary">{item.publicImageMime && <img className="table-photo item-photo" src={item.localImageUrl || `/api/items/${item.id}/image`} alt="Reported item" />}{item.title}<span className="table-secondary">{item.category}{item.modelNumber ? ` · ${item.modelNumber}` : ""}</span>{item.serialNumber && <span className="table-secondary">Private serial: {item.serialNumber}</span>}{item.privateHints && <span className="table-secondary">Private hints: {item.privateHints}</span>}{item.extractedOcrText && <span className="table-secondary">Private OCR: {item.extractedOcrText}</span>}{item.claimRequirements.length > 0 && <span className="table-secondary">Claim proof: {item.claimRequirements.join(", ").replaceAll("_", " ")}</span>}</td><td>{item.type}</td><td><span className={`status-badge ${itemRecordStatus(item.status, item.hasApprovedClaim).tone}`}>{itemRecordStatus(item.status, item.hasApprovedClaim).label}</span>{item.type === "LOST" && <span className={`age-mark ${item.ageBand || "green"}`}>{item.status === "RETURNED" ? "Returned to owner" : item.hasApprovedClaim ? "Claimed" : item.ageBand === "red" ? `Unclaimed · ${item.ageDays} days` : item.ageBand === "yellow" ? `Needs attention · ${item.ageDays} days` : `Recently reported · ${item.ageDays} days`}</span>}</td><td>{item.locationLabel || "Not provided"}{item.latitude !== null && item.longitude !== null && <a className="table-secondary map-link" href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=16/${item.latitude}/${item.longitude}`} target="_blank" rel="noreferrer">View report map</a>}</td><td>{dateTimeLabel(item.createdAt)}</td>{data.localMode && <td><LocalUserReportActions item={item} profile={profile} /></td>}</tr>)}</tbody></table></div> : <div className="empty-state">Your reports will appear here. Start a lost or found report to begin your search.<br /><button type="button" className="text-button" onClick={() => setReportModalType("LOST")}>Create your first report <ArrowRight size={12} /></button></div>}
      </section>

      <div className="dashboard-content-grid dashboard-wide-panel user-matches-grid" id="my-matches" hidden={section !== "Matches" && section !== "Notifications"}>
        <section className="dashboard-panel" hidden={section !== "Matches"}><div className="dashboard-panel-heading"><div><h2>Possible matches</h2><p>Items that may connect with your reports</p></div><Sparkles size={15} color="#7967dc" /></div>
          {data.matches.length ? <div className="dash-item-list">{data.matches.slice(0, 6).map((match) => { const other = match.lostItem.reporterId === profile.id ? match.foundItem.title : match.lostItem.title; return <div className="dash-item-row" key={match.id}><div className="dash-item-art"><Sparkles size={15} /></div><div className="dash-item-main"><strong>{other}</strong><span>{match.status === "CLAIMED" ? "Ownership claim sent for review" : `${Math.round(match.confidence * 100)}% potential match · ${dateLabel(match.createdAt)}`}</span></div><span className={`status-badge ${statusClass(match.status)}`}>{match.status}</span></div>; })}</div> : <div className="empty-state">No matches yet. We&apos;ll show potential connections here.</div>}
        </section>
        <section className="dashboard-panel" id="my-notifications" hidden={section !== "Notifications"}><div className="dashboard-panel-heading"><div><h2>Recent updates</h2><p>{data.notifications.filter((notice) => !notice.readAt).length} unread · refreshes automatically</p></div><Bell size={15} color="#7967dc" /></div>
          {data.notifications.length ? <div className="dash-item-list">{data.notifications.map((notice) => <div className={`dash-item-row notification-row ${notice.readAt ? "" : "unread"}`} key={notice.id}><div className="dash-item-art"><Bell size={14} /></div><div className="dash-item-main"><strong>{notice.title || notice.template.replaceAll("_", " ")}</strong><span>{notice.message}</span><span>{notice.channel} · {dateLabel(notice.createdAt)}</span></div>{notice.href && <Link className="button button-light small-action" href={notice.href} onClick={(event) => { const targetSection = ({ "#my-matches": "Matches", "#my-claims": "Claims", "#my-notifications": "Notifications", "#my-dispatches": "Collections", "#my-handoffs": "Handoffs", "#community-items": "Found nearby" } as Record<string, string>)[notice.href || ""]; if (targetSection) { event.preventDefault(); navigateUserSection(targetSection); } }}>Open</Link>}{!notice.readAt && <button className="text-button" onClick={() => void markNotificationRead(notice.id)}>Mark read</button>}</div>)}</div> : <div className="empty-state">Your updates will appear here. Your email is {profile.email}.</div>}
        </section>
      </div>
      <section className="dashboard-panel dashboard-wide-panel" id="my-claims" hidden={section !== "Claims"}><div className="dashboard-panel-heading"><div><h2>Claims and approvals</h2><p>Finders review private proof before a claim is approved.</p></div><UserCheck size={15} color="#7967dc" /></div>
        {claimActionMessage && <p className="auth-error" role="alert">{claimActionMessage}</p>}
        {data.claims.length ? <div className="dash-item-list">{data.claims.map((claim) => <article className="claim-card" key={claim.id}><div className="claim-card-copy"><strong>{claim.foundItem.title} · {claim.status}</strong><span>{claim.isFinder ? `Claimed by ${claim.claimant?.name || claim.claimant?.email || "a member"}` : `Claim for lost report “${claim.lostItem.title}”`}</span><span>{dateLabel(claim.createdAt)} · claim expires {dateLabel(claim.expiresAt)}</span><span>Face check · {claim.faceSimilarity !== null ? `matched ${Math.round(claim.faceSimilarity * 100)}%${claim.faceVerificationMode === "BROWSER_PREVIEW" ? " · browser demo" : ""}` : data.localMode ? "not performed in local demo" : "not recorded"}{claim.faceVerifiedAt ? ` · ${dateLabel(claim.faceVerifiedAt)}` : ""}</span>{claim.isFinder && claim.ownershipProof && <p className="claim-proof"><b>Private owner details:</b> {claim.ownershipProof}</p>}</div>{((claim.status === "PENDING" && claim.isFinder) || (data.localMode && claim.status === "LOCAL_PENDING_REVIEW")) && <div className="claim-actions">{!data.localMode && <label className="consent-row"><input type="checkbox" checked={courierApproval[claim.id] === true} onChange={(event) => setCourierApproval((state) => ({ ...state, [claim.id]: event.target.checked }))} /><span>I consent to share my saved pickup address with a courier when required by distance or an active thunderstorm.</span></label>}<div><button className="button button-light small-action" onClick={() => void reviewClaim(claim.id, "REJECT")}>Reject</button><button className="button button-primary small-action" onClick={() => void reviewClaim(claim.id, "APPROVE")}>{data.localMode ? "Approve locally" : "Approve & create receipt"}</button></div></div>}</article>)}</div> : <div className="empty-state">Claims and finder approval requests will appear here.</div>}
      </section>
      <section className="dashboard-panel dashboard-wide-panel" id="community-items" hidden={section !== "Found nearby"}><div className="dashboard-panel-heading"><div><h2>Latest community reports</h2><p>Recent lost and found items posted by members</p></div><Package size={15} color="#7967dc" /></div>
        {data.communityItems.length ? <div className="community-found-grid">{data.communityItems.map((item) => <article className="community-found-card" key={item.id}>{item.publicImageMime && <img src={item.localImageUrl || `/api/items/${item.id}/image`} alt={`${item.type.toLowerCase()} item`} />}<div><span className="community-found-kicker">{item.type} · {item.category} · {dateTimeLabel(item.createdAt)}</span><strong>{item.title}</strong><p>{item.description}</p><span className="table-secondary">{item.locationLabel || "Location shared privately"}</span>{item.status === "CLAIM_PENDING" ? <span className={`status-badge ${item.hasApprovedClaim ? "confirmed" : "pending"}`}>{item.hasApprovedClaim ? "CLAIMED" : "CLAIM PENDING"}</span> : item.hasApprovedClaim ? <span className="status-badge confirmed">CLAIMED</span> : item.type === "FOUND" ? myLostItems.length ? <button className="button button-light small-action" onClick={() => setClaimingItem(item)}>Claim this item <ArrowRight size={12} /></button> : <span className="status-badge pending">Report a lost item to claim</span> : <span className="status-badge searching">Owner looking for this item</span>}</div></article>)}</div> : <div className="empty-state">New community reports appear here after members sign in.</div>}
      </section>
      <section className="dashboard-panel dashboard-wide-panel" id="my-dispatches" hidden={section !== "Collections"}><div className="dashboard-panel-heading"><div><h2>Collection receipts</h2><p>Pickup or courier details created when a finder approves a claim.</p></div><Truck size={15} color="#7967dc" /></div>
        {data.dispatches.length ? <div className="dash-item-list">{data.dispatches.map((dispatch) => <div className="dash-item-row dispatch-row" key={dispatch.id}><div className="dash-item-art"><Truck size={14} /></div><div className="dash-item-main"><strong>{dispatch.claim.match.lostItem.title} ↔ {dispatch.claim.item.title}</strong><span>{dispatch.mode === "COURIER" ? "Courier delivery" : "In-person collection"} · {dispatch.distanceM === null ? "Distance not available" : Math.round(dispatch.distanceM) + " m apart"} · {dispatch.status.replaceAll("_", " ")}</span><span>{dispatch.providerAwb ? "Carrier AWB: " + dispatch.providerAwb : "Foundly tracking reference: " + dispatch.trackingCode}</span><span>{dispatch.courierNameSnapshot ? dispatch.courierCompanySnapshot + " · " + dispatch.courierNameSnapshot + " · " + (dispatch.courierPhoneSnapshot || dispatch.courierEmailSnapshot) : dispatch.mode === "COURIER" ? "Courier assignment awaiting carrier booking" : "Meet with " + dispatch.pickupNameSnapshot}</span>{dispatch.trackingUrl && <a href={dispatch.trackingUrl} target="_blank" rel="noreferrer">Track with courier</a>}</div><a className="button button-light small-action" href={"/api/dispatches/" + dispatch.id + "/receipt"}><ArrowDownToLine size={12} /> Receipt</a></div>)}</div> : <div className="empty-state">Collection receipts appear here after a finder approves a claim.</div>}
      </section>
      {data.dispatches.some((dispatch) => dispatch.statusEvents.length > 0) && <section className="dashboard-panel dashboard-wide-panel" hidden={section !== "Collections"}><div className="dashboard-panel-heading"><div><h2>Live courier status history</h2><p>Every status update and note recorded for your collections.</p></div><Truck size={15} color="#7967dc" /></div><div className="dispatch-history-grid">{data.dispatches.map((dispatch) => <article key={dispatch.id} className="dispatch-history-card"><strong>{dispatch.trackingCode} · {dispatch.claim.item.title}</strong><ol className="dispatch-status-timeline">{dispatch.statusEvents.map((event) => <li key={event.id}><i /><div><b>{event.status.replaceAll("_", " ")}</b><span>{event.note || "Collection status updated"}</span><time>{dateTimeLabel(event.createdAt)}</time></div></li>)}</ol></article>)}</div></section>}
      <section className="dashboard-panel dashboard-wide-panel" id="my-handoffs" hidden={section !== "Handoffs"}><div className="dashboard-panel-heading"><div><h2>Handoff agreements</h2><p>Private records that document a completed item return</p></div><PenLine size={15} color="#7967dc" /></div>
        {data.agreements.length ? <div className="dash-item-list">{data.agreements.map((agreement) => {
          const isGiver = agreement.giverUserId === profile.id;
          const hasSigned = Boolean(isGiver ? agreement.giverSignedAt : agreement.receiverSignedAt);
          const otherName = isGiver ? agreement.receiverNameSnapshot : agreement.giverNameSnapshot;
          return <div className="dash-item-row handoff-row" key={agreement.id}><div className="dash-item-art"><PenLine size={14} /></div><div className="dash-item-main"><strong>{agreement.lostItemTitleSnapshot} ↔ {agreement.foundItemTitleSnapshot}</strong><span>{isGiver ? "Giver" : "Receiver"} · with {otherName} · {agreement.handoffLocationLabel || "Location not set"}</span><span>{hasSigned ? "Your signature recorded" : "Your signature is needed"} · {agreement.status}</span></div>{data.localMode ? <span className="status-badge pending">Local preview only · signature workflow not connected</span> : agreement.status === "COMPLETED" ? <div className="handoff-pdf-actions"><a className="button button-light small-action" href={`/api/agreements/${agreement.id}/pdf?revision=participant-photos`} title="Download the revised agreement with both participant photos">PDF Agreement</a></div> : !hasSigned ? <button className="button button-primary small-action" onClick={() => setSigning({ id: agreement.id, role: isGiver ? "GIVER" : "RECEIVER" })}>Review & sign</button> : <span className="status-badge pending">Awaiting other party</span>}</div>;
        })}</div> : <div className="empty-state">No handoff agreements yet. An authorized administrator can connect a lost report with a found report when both are ready for return.</div>}
      </section>
    </main>
    {signing && <AgreementSignerDialog agreementId={signing.id} role={signing.role} hasSavedSignature={Boolean(profile.signatureMime)} hasProfilePhoto={Boolean(profile.profilePhotoMime)} hasAgreementPhoto={Boolean(data.agreements.find((agreement) => agreement.id === signing.id)?.receiverPhotoMime)} onClose={() => setSigning(null)} />}
    {claimingItem && <ClaimDialog item={claimingItem} lostItems={myLostItems} profilePhotoAvailable={Boolean(profile.profilePhotoMime || (data.localMode && profile.localAvatarUrl))} localProfile={{ id: profile.id, name: profile.name, email: profile.email, phone: profile.phone }} localProfilePhotoUrl={profile.localAvatarUrl} registeredPhone={profile.phone} registeredEmail={profile.email} onClose={() => setClaimingItem(null)} />}
    <AnimatePresence>{reportModalType && <SmartUploadModal initialType={reportModalType} onClose={() => setReportModalType(null)} onPublished={() => { setReportModalType(null); navigateUserSection("My reports"); }} />}</AnimatePresence>
    <AssistantChatWidget userName={profile.name?.split(" ")[0] || "there"} />
  </div>;
}

type AdminTab = "Overview" | "Weather" | "Members" | "Reports" | "Matches" | "Claims" | "Complaints" | "Sessions" | "Handoffs" | "Dispatches" | "Couriers" | "Notifications" | "Security" | "Messages" | "Automation" | "Downloads";

const COURIER_PROVIDER_PRESETS = ["India Post", "Blue Dart", "DTDC", "XpressBees"] as const;

function LocalReportEditor({ item, onSave }: { item: AdminItem; onSave: (fields: Record<string, string>) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data.entries());
    onSave(Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value)])));
  }
  return <details className="local-report-edit">
    <summary className="button button-light small-action">Edit report details</summary>
    <form className="local-report-edit-form" onSubmit={submit}>
      <label>Title<input name="title" required maxLength={120} defaultValue={item.title} /></label>
      <label>Report type<select name="type" defaultValue={item.type}><option value="LOST">Lost</option><option value="FOUND">Found</option></select></label>
      <label>Category<input name="category" required maxLength={80} defaultValue={item.category} /></label>
      <label>Brand<input name="brand" maxLength={80} defaultValue={item.brand ?? ""} /></label>
      <label>Color<input name="color" maxLength={80} defaultValue={item.color ?? ""} /></label>
      <label>Condition<input name="condition" maxLength={120} defaultValue={item.condition ?? ""} /></label>
      <label>Model number<input name="modelNumber" maxLength={120} defaultValue={item.modelNumber ?? ""} /></label>
      <label>Serial number (private)<input name="serialNumber" maxLength={180} defaultValue={item.serialNumber ?? ""} /></label>
      <label>Location<input name="location" maxLength={200} defaultValue={item.locationLabel ?? ""} /></label>
      <label>Event date<input name="eventDate" type="date" defaultValue={item.eventDate?.slice(0, 10) ?? ""} /></label>
      <label className="local-report-edit-wide">Description<textarea name="description" required minLength={8} maxLength={1200} defaultValue={item.description} /></label>
      <label className="local-report-edit-wide">Private ownership hints<textarea name="privateHints" maxLength={1000} defaultValue={item.privateHints ?? ""} /></label>
      <input type="hidden" name="customCategory" value="" />
      <div className="local-report-edit-actions"><button className="button button-primary small-action" type="submit">Save local report</button><button className="button button-light small-action" type="button" onClick={(event) => { const details = event.currentTarget.closest("details"); if (details) details.open = false; }}>Cancel</button></div>
    </form>
  </details>;
}

function LocalMemberEditor({ member, onSave }: { member: AdminUser; onSave: (fields: Record<string, string>) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  // Existing member rows can be numerous; only resolve when an admin edits
  // the postal-code field, not for every saved row as the table loads.
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState(member.country ?? "");
  const postalLookupState = usePostalCodeLookup(postalCode, country, (address) => {
    for (const [name, value] of [["city", address.city], ["region", address.region], ["country", address.country]] as const) {
      const field = formRef.current?.elements.namedItem(name);
      if (field instanceof HTMLInputElement && value) field.value = value;
    }
    if (address.country) setCountry(address.country);
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = event.currentTarget.closest("details");
    const fields = Object.fromEntries(new FormData(event.currentTarget).entries());
    setBusy(true); setError("");
    try {
      await onSave(Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value)])));
      if (details) details.open = false;
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Profile could not be saved locally."); }
    finally { setBusy(false); }
  }
  return <details className="local-report-edit">
    <summary className="button button-light small-action">Edit</summary>
    <form ref={formRef} className="local-report-edit-form" onSubmit={submit}>
      <label>Name<input name="name" required maxLength={100} defaultValue={member.name ?? ""} /></label>
      <label>Email<input name="email" required type="email" maxLength={254} defaultValue={member.email} /></label>
      <label>Phone<input name="phone" maxLength={40} defaultValue={member.phone ?? ""} /></label>
      <label>Country<input name="country" maxLength={80} defaultValue={member.country ?? ""} onChange={(event) => setCountry(event.target.value)} /></label>
      <label className="local-report-edit-wide">Address line 1<input name="addressLine1" maxLength={160} defaultValue={member.addressLine1 ?? ""} /></label>
      <label className="local-report-edit-wide">Address line 2<input name="addressLine2" maxLength={160} defaultValue={member.addressLine2 ?? ""} /></label>
      <label>City<input name="city" maxLength={80} defaultValue={member.city ?? ""} /></label>
      <label>State / region<input name="region" maxLength={80} defaultValue={member.region ?? ""} /></label>
      <label>Postal code<input name="postalCode" maxLength={24} defaultValue={member.postalCode ?? ""} onChange={(event) => setPostalCode(event.target.value)} />{postalLookupMessage(postalLookupState) && <small className={`postal-lookup-note ${postalLookupState}`}>{postalLookupMessage(postalLookupState)}</small>}</label>
      <div className="local-report-edit-actions"><button className="button button-primary small-action" type="submit" disabled={busy}>{busy ? "Saving profile…" : "Save local profile"}</button><button className="button button-light small-action" type="button" disabled={busy} onClick={(event) => { const details = event.currentTarget.closest("details"); if (details) details.open = false; }}>Cancel</button></div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </form>
  </details>;
}

function csvCell(value: unknown) { return `"${String(value ?? "").replaceAll('"', '""')}"`; }

function AdminMemberMedia({ user, kind }: { user: AdminUser; kind: "photo" | "signature" }) {
  const [preview, setPreview] = useState<{ src: string; alt: string; label: string } | null>(null);
  const [normalizedSignatureSrc, setNormalizedSignatureSrc] = useState<string | null>(null);
  const [signaturePreparing, setSignaturePreparing] = useState(false);
  const [signatureExtractionFailed, setSignatureExtractionFailed] = useState(false);
  useEffect(() => {
    if (kind !== "signature" || !user.localSignatureUrl) { setNormalizedSignatureSrc(null); setSignaturePreparing(false); setSignatureExtractionFailed(false); return; }
    let active = true;
    let objectUrl = "";
    setNormalizedSignatureSrc(null);
    setSignaturePreparing(true);
    setSignatureExtractionFailed(false);
    void extractSignatureImage(user.localSignatureUrl).then((ink) => {
      objectUrl = URL.createObjectURL(ink);
      if (active) setNormalizedSignatureSrc(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => {
      if (active) { setNormalizedSignatureSrc(null); setSignatureExtractionFailed(true); }
    }).finally(() => { if (active) setSignaturePreparing(false); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [kind, user.localSignatureUrl]);
  useEffect(() => {
    if (!preview) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setPreview(null); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [preview]);
  const hasPhoto = Boolean(user.profilePhotoMime || user.localAvatarUrl);
  const hasSignature = Boolean(user.signatureMime || user.localSignatureUrl);
  const available = kind === "photo" ? hasPhoto : hasSignature;
  const src = kind === "photo"
    ? user.localAvatarUrl || `/api/admin/users/${user.id}/media/avatar?v=${encodeURIComponent(user.updatedAt)}`
    : user.localSignatureUrl ? normalizedSignatureSrc || (signatureExtractionFailed ? user.localSignatureUrl : "") : `/api/admin/users/${user.id}/media/signature?v=${encodeURIComponent(user.updatedAt)}`;
  const label = kind === "photo" ? "Profile photo" : "Member signature";
  const alt = `${user.name || "Member"} ${kind === "photo" ? "profile photo" : signatureExtractionFailed ? "source signature image" : "extracted black-ink signature"}`;
  const openPreview = () => setPreview({ src, alt, label });
  return <div className={`admin-member-media ${kind === "photo" ? "photo-column-media" : "signature-column-media"}`}>
    {available && (kind === "photo" || Boolean(src)) ? <figure className={kind === "photo" ? "admin-member-photo" : "admin-member-signature"}>
      <button className={`admin-media-open ${kind === "photo" ? "admin-photo-open" : "admin-signature-preview admin-signature-open"}`} type="button" title={`View ${label.toLowerCase()}`} aria-label={`View ${user.name || "member"}'s ${label.toLowerCase()}`} onClick={openPreview}>
        <img className={kind === "photo" ? "table-photo" : "admin-signature-ink-image"} src={src} alt="" />
        {kind === "signature" && <span aria-hidden="true" />}
      </button>
      <figcaption><button className="admin-media-caption" type="button" onClick={openPreview}>{signatureExtractionFailed && kind === "signature" ? "View original" : `View ${kind === "photo" ? "photo" : "signature"}`}</button></figcaption>
    </figure> : available && kind === "signature" && signaturePreparing ? <span className="admin-media-empty">Preparing extracted signature…</span> : <span className="admin-media-empty">No {kind === "photo" ? "photo" : "signature"} on file</span>}
    {preview && createPortal(
      <div className="admin-media-lightbox" role="presentation" onClick={() => setPreview(null)}>
        <section className="admin-media-lightbox-card" role="dialog" aria-modal="true" aria-label={preview.label} onClick={(event) => event.stopPropagation()}>
          <header><div><strong>{preview.label}</strong><small>{user.name || "Member"} - {user.email}</small></div><button className="icon-button" type="button" aria-label="Close media preview" onClick={() => setPreview(null)}><X size={17} /></button></header>
          <img className="admin-media-lightbox-image" src={preview.src} alt={preview.alt} />
        </section>
      </div>,
      document.body,
    )}
  </div>;
}

function AdminMemberRowActions({
  user, localMode = false, busy, onOpenMember, onDownloadPdf, onEdit, onToggleHold, onDelete,
}: {
  user: AdminUser;
  localMode?: boolean;
  busy: boolean;
  onOpenMember: (user: AdminUser) => void;
  onDownloadPdf: (user: AdminUser) => void;
  onEdit: (user: AdminUser, fields: Record<string, string>) => Promise<void>;
  onToggleHold: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}) {
  return <div className="admin-member-actions">
    {localMode ? <>
      <button className="icon-button admin-row-action" type="button" disabled={busy || user.role !== "USER"} title="Open member dashboard" aria-label={`Open ${user.name || user.email}'s dashboard`} onClick={() => onOpenMember(user)}><UserRound size={14} /></button>
      <button className="icon-button admin-row-action" type="button" title="Download registration PDF" aria-label={`Download ${user.name || user.email}'s registration PDF`} onClick={() => onDownloadPdf(user)}><ArrowDownToLine size={14} /></button>
      <LocalMemberEditor member={user} onSave={(fields) => onEdit(user, fields)} />
      <button className="icon-button admin-row-action" type="button" title={user.accountStatus === "LOCAL_HOLD" ? "Restore member access" : "Place member on hold"} aria-label={user.accountStatus === "LOCAL_HOLD" ? "Restore member access" : "Place member on hold"} onClick={() => onToggleHold(user)}><ShieldCheck size={14} /></button>
      <button className="icon-button admin-delete" type="button" title="Delete member and local records" aria-label={`Delete ${user.email}`} onClick={() => onDelete(user)}><Trash2 size={13} /></button>
    </> : <>
      <a className="icon-button admin-row-action" href={`/api/admin/users/${user.id}/registration-confirmation`} title="Download registration PDF" aria-label={`Download ${user.name || user.email}'s registration PDF`}><ArrowDownToLine size={14} /></a>
      <AdminMemberActions member={user} />
    </>}
  </div>;
}

export function AdminDashboard() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [localWorkspace, setLocalWorkspace] = useState<LocalAdminWorkspace | null>(null);
  const localWorkspaceRef = useRef<LocalAdminWorkspace | null>(null);
  const localNewsletterRunning = useRef(false);
  const [error, setError] = useState("");
  const hasLoadedDashboard = useRef(false);
  const localMediaUrls = useRef<string[]>([]);
  const localMediaUrlCache = useRef(new Map<string, string>());
  const [tab, setTab] = useState<AdminTab>("Overview");
  const [search, setSearch] = useState("");
  const [lostItemId, setLostItemId] = useState("");
  const [foundItemId, setFoundItemId] = useState("");
  const [handoffPlace, setHandoffPlace] = useState("");
  const [creatingAgreement, setCreatingAgreement] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [courierDraft, setCourierDraft] = useState({ name: "", company: "", email: "", phone: "", addressLine1: "", city: "", region: "", postalCode: "", country: "", routingRank: "100", rating: "5" });
  const [courierPostalLookup, setCourierPostalLookup] = useState<"idle" | "loading" | "found" | "empty" | "error">("idle");
  const courierPostalLookupKey = useRef("");
  const [noticeDraft, setNoticeDraft] = useState({ audience: "USERS", userId: "" });
  const [messageDraft, setMessageDraft] = useState({ userId: "", subject: "", body: "", dueAt: "" });
  const [complaintDraft, setComplaintDraft] = useState({ subject: "", category: "ITEM", description: "", priority: "NORMAL" });
  const [claimDraft, setClaimDraft] = useState({ itemId: "", claimantName: "", claimantEmail: "", ownershipProof: "" });
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [reminderDays, setReminderDays] = useState(30);
  const [supportReplyDeadlineDays, setSupportReplyDeadlineDays] = useState(7);
  const [supportReminderCount, setSupportReminderCount] = useState(2);
  const [newsletterEnabled, setNewsletterEnabled] = useState(false);
  const [newsletterInterval, setNewsletterInterval] = useState(1);
  const [newsletterUnit, setNewsletterUnit] = useState<NewsletterIntervalUnit>("MONTH");
  const [notificationEditor, setNotificationEditor] = useState<{ id: string; title: string; message: string } | null>(null);
  const [localReplyDrafts, setLocalReplyDrafts] = useState<Record<string, string>>({});
  const [dispatchStatus, setDispatchStatus] = useState<Record<string, string>>({});
  const [dispatchAwb, setDispatchAwb] = useState<Record<string, string>>({});
  const [dispatchTracking, setDispatchTracking] = useState<Record<string, string>>({});
  const [dispatchAdminNote, setDispatchAdminNote] = useState<Record<string, string>>({});
  const [expandedDispatchId, setExpandedDispatchId] = useState<string | null>(null);
  const [draftingMessage, setDraftingMessage] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data?.localMode) return;
    let active = true;
    let processing = false;
    const runSupportAutomation = async () => {
      if (processing) return;
      processing = true;
      const saved = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
      const payload = saved?.payload;
      const rows = payload?.messages ?? [];
      const reminderLimit = payload?.automation?.supportReminderCount === 1 ? 1 : 2;
      const now = Date.now();
      const reminders: LocalAdminMessage[] = [];
      const expired: LocalAdminMessage[] = [];
      const next = rows.map((row) => {
        if (!row.awaitingUserReply || row.status !== "REPLIED") return row;
        const start = Date.parse(row.adminRepliedAt || row.createdAt);
        const due = Date.parse(row.dueAt);
        if (!Number.isFinite(start) || !Number.isFinite(due)) return row;
        if (due <= now) {
          const closed = { ...row, status: "CLOSED" as const, awaitingUserReply: false, priority: true, closedAt: new Date(now).toISOString(), closedBy: "SYSTEM" };
          expired.push(closed);
          return closed;
        }
        const sent = row.remindersSent ?? 0;
        if (sent >= reminderLimit) return row;
        const threshold = reminderLimit === 1 ? 0.8 : sent === 0 ? 0.6 : 0.85;
        if (now < start + (due - start) * threshold) return row;
        const reminded = { ...row, remindersSent: sent + 1 };
        reminders.push(reminded);
        return reminded;
      });
      if (!reminders.length && !expired.length) return;
      const auditLogs = [
        ...expired.map((row) => localAudit("LOCAL_MESSAGE_AUTO_CLOSED_HIGH_PRIORITY", "message", row.id, { subject: row.subject, dueAt: row.dueAt, priority: "HIGH" }, "Foundly automation", "system@foundly.local")),
        ...reminders.map((row) => localAudit("LOCAL_MESSAGE_REPLY_REMINDER_SENT", "message", row.id, { subject: row.subject, dueAt: row.dueAt, reminderNumber: row.remindersSent }, "Foundly automation", "system@foundly.local")),
        ...(payload?.auditLogs ?? []),
      ];
      await saveLocalDraft("admin-workspace", "admin-workspace", { ...(payload ?? {}), messages: next, auditLogs });
      await Promise.all([...reminders.map(async (row) => {
        const subject = `Reminder ${row.remindersSent} of ${reminderLimit}: Foundly support reply needed`;
        const body = `A reply is still needed for “${row.subject}”. Please respond by ${dateTimeLabel(row.dueAt)}. This conversation will close automatically and be marked high priority if the deadline passes.`;
        try {
          const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ADMIN_MESSAGE", to: row.userEmail, recipientName: row.userName, subject, message: body }) });
          const delivery = await response.json();
          await recordLocalEmailAudit({ delivery, recipient: row.userEmail, recipientName: row.userName, subject, message: body, template: "LOCAL_SUPPORT_REPLY_REMINDER", fieldsUpdated: ["Support reply reminder"] }).catch(() => undefined);
        } catch { /* Local audit data remains available if email is not configured. */ }
      }), ...expired.map(async (row) => {
        const subject = "Support conversation closed — priority review";
        const body = `Your Foundly conversation “${row.subject}” was closed because the reply deadline passed. It is marked high priority for administrator review.`;
        try {
          const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ADMIN_MESSAGE", to: row.userEmail, recipientName: row.userName, subject, message: body }) });
          const delivery = await response.json();
          await recordLocalEmailAudit({ delivery, recipient: row.userEmail, recipientName: row.userName, subject, message: body, template: "LOCAL_MESSAGE_AUTO_CLOSED", fieldsUpdated: ["Conversation status", "Priority"] }).catch(() => undefined);
        } catch { /* The message still closes locally when the email provider is unavailable. */ }
      })]);
      if (active) {
        const updated = { ...(payload ?? {}), messages: next, auditLogs } as LocalAdminWorkspace;
        localWorkspaceRef.current = updated;
        setLocalWorkspace(updated);
      }
    };
    const tick = () => { void runSupportAutomation().catch(() => undefined).finally(() => { processing = false; }); };
    tick();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") tick(); }, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [data?.localMode]);
  useEffect(() => {
    const postalCode = courierDraft.postalCode.trim();
    const country = courierDraft.country.trim();
    if (tab !== "Couriers" || postalCode.length < 4) { setCourierPostalLookup("idle"); return; }
    const lookupKey = `${postalCode}|${country.toLowerCase()}`;
    if (courierPostalLookupKey.current === lookupKey) return;
    let active = true;
    const controller = new AbortController();
    setCourierPostalLookup("loading");
    const timer = window.setTimeout(() => {
      void fetch(`/api/geocode/postal-code?${new URLSearchParams({ postalCode, country })}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const result = await response.json() as { city?: string; region?: string; country?: string; error?: string };
          if (!response.ok) throw new Error(result.error || "Postal code lookup failed.");
          if (!active) return;
          if (!result.city) { setCourierPostalLookup("empty"); return; }
          courierPostalLookupKey.current = `${postalCode}|${(result.country || country).toLowerCase()}`;
          setCourierDraft((draft) => draft.postalCode.trim() === postalCode ? {
            ...draft,
            city: result.city || draft.city,
            region: result.region || draft.region,
            country: result.country || draft.country,
          } : draft);
          setCourierPostalLookup("found");
        })
        .catch((error: unknown) => {
          if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
          setCourierPostalLookup("error");
        });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [courierDraft.postalCode, courierDraft.country, tab]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/admin/overview", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load admin data.");
        if (active) { hasLoadedDashboard.current = true; setData(result); setError(""); }
      } catch (caught) {
        if (active && !hasLoadedDashboard.current) setError(caught instanceof Error ? caught.message : "Could not load admin data.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    const refreshEmailAudit = () => void refresh();
    const refreshProfile = () => void refresh();
    const refreshReports = () => void refresh();
    window.addEventListener("foundly:email-audit-updated", refreshEmailAudit);
    let profileChannel: BroadcastChannel | null = null;
    try { profileChannel = new BroadcastChannel("foundly-profile-sync"); profileChannel.onmessage = (event) => { if (event.data?.type === "profile-updated") refreshProfile(); }; } catch { /* BroadcastChannel is an optional cross-tab enhancement. */ }
    window.addEventListener("foundly:local-profile-updated", refreshProfile);
    window.addEventListener("foundly:item-report-updated", refreshReports);
    let communityChannel: BroadcastChannel | null = null;
    try { communityChannel = new BroadcastChannel("foundly-community-sync"); communityChannel.onmessage = (event) => { if (event.data?.type === "item-report-updated") refreshReports(); }; } catch { /* The periodic refresh still updates report data. */ }
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("foundly:email-audit-updated", refreshEmailAudit); window.removeEventListener("foundly:local-profile-updated", refreshProfile); window.removeEventListener("foundly:item-report-updated", refreshReports); profileChannel?.close(); communityChannel?.close(); localMediaUrls.current.forEach((url) => URL.revokeObjectURL(url)); localMediaUrls.current = []; localMediaUrlCache.current.clear(); };
  }, []);
  useEffect(() => {
    if (!data?.localMode) return;
    const checkNewsletterSchedule = async () => {
      const workspace = localWorkspaceRef.current;
      const automation = workspace?.automation;
      if (!workspace || !automation?.newsletterEnabled || localNewsletterRunning.current) return;
      const dueAt = automation.newsletterNextRunAt ? Date.parse(automation.newsletterNextRunAt) : Number.POSITIVE_INFINITY;
      if (!Number.isFinite(dueAt) || dueAt > Date.now()) return;
      localNewsletterRunning.current = true;
      const now = new Date();
      const nextRunAt = nextNewsletterRun(now, automation.newsletterInterval, automation.newsletterUnit).toISOString();
      const nextWorkspace: LocalAdminWorkspace = {
        ...workspace,
        automation: { ...automation, newsletterNextRunAt: nextRunAt, lastNewsletterRunAt: now.toISOString() },
        settings: { ...workspace.settings, newsletterEnabled: true, newsletterInterval: automation.newsletterInterval, newsletterUnit: automation.newsletterUnit, newsletterNextRunAt: nextRunAt, lastNewsletterRunAt: now.toISOString() },
        auditLogs: [localAudit("LOCAL_SCHEDULED_NEWSLETTER_STARTED", "newsletter", null, { nextRunAt, interval: automation.newsletterInterval, unit: automation.newsletterUnit }), ...workspace.auditLogs],
      };
      localWorkspaceRef.current = nextWorkspace;
      try {
        await persistLocalWorkspace(nextWorkspace, "Scheduled newsletter is due. Sending the latest issue to registered members.", false);
        await adminMutation("/api/admin/notifications", "POST", { audience: "USERS", scheduledNewsletter: true });
      } finally { localNewsletterRunning.current = false; }
    };
    const timer = window.setInterval(() => void checkNewsletterSchedule().catch((error) => setActionMessage(error instanceof Error ? error.message : "Scheduled newsletter could not be sent.")), 1_000);
    void checkNewsletterSchedule().catch((error) => setActionMessage(error instanceof Error ? error.message : "Scheduled newsletter could not be sent."));
    return () => window.clearInterval(timer);
  }, [data]);
  const rows = useMemo(() => {
    if (!data) return [];
    const source = tab === "Overview" || tab === "Members" ? data.users.filter(isRegisteredMember) : tab === "Reports" ? data.items : tab === "Matches" ? data.matches : tab === "Claims" ? data.claims : tab === "Complaints" ? data.complaints : tab === "Sessions" ? data.telemetry : tab === "Handoffs" ? data.agreements : tab === "Dispatches" ? data.dispatches : tab === "Couriers" ? data.couriers : tab === "Notifications" ? data.notifications : [];
    const ordered = tab === "Reports" ? [...data.items].sort((a, b) => ageRank(a.ageBand) - ageRank(b.ageBand) || b.ageDays - a.ageDays) : source;
    if (!search.trim()) return ordered;
    const query = search.trim().toLowerCase();
    return ordered.filter((row) => JSON.stringify(row).toLowerCase().includes(query));
  }, [data, search, tab]);

  function exportCsv() {
    const keys = tab === "Complaints" ? ["id", "subject", "category", "description", "status", "priority", "adminNote", "createdAt", "resolvedAt"] : tab === "Sessions" ? ["id", "sessionId", "deviceLabel", "ipAddress", "latitude", "longitude", "recordedAt", "userAgent"] : tab === "Members" ? ["name", "email", "phone", "role", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "latitude", "longitude", "createdAt"]
      : tab === "Reports" ? ["title", "type", "status", "category", "description", "locationLabel", "latitude", "longitude", "createdAt"]
        : tab === "Handoffs" ? ["id", "status", "lostItemTitleSnapshot", "foundItemTitleSnapshot", "giverNameSnapshot", "giverEmailSnapshot", "receiverNameSnapshot", "receiverEmailSnapshot", "handoffLocationLabel", "createdAt", "completedAt"]
          : tab === "Dispatches" ? ["trackingCode", "mode", "status", "distanceM", "courierNameSnapshot", "courierCompanySnapshot", "pickupAddressSnapshot", "deliveryAddressSnapshot", "createdAt"]
            : tab === "Couriers" ? ["name", "company", "email", "phone", "routingRank", "rating", "isActive"]
          : tab === "Notifications" ? ["id", "destination", "title", "template", "channel", "status", "message", "sentAt", "createdAt"]
          : ["id", "status", "createdAt"];
    const csv = [keys.map(csvCell).join(","), ...rows.map((row) => keys.map((key) => csvCell((row as Record<string, unknown>)[key])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `foundly-${tab.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  if (error) return <main className="dashboard-main"><div className="dashboard-error">{error} Admin access is granted only to accounts assigned the ADMIN role in the database.</div></main>;
  if (!data) return <FoundlyLoader label="Loading admin console" />;
  const emailTrackingRows = data.notifications.filter((row) => row.channel === "EMAIL").sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const latestTrackedEmail = emailTrackingRows[0];
  const emailSentCount = emailTrackingRows.filter((row) => row.status === "SENT").length;
  const emailQueuedCount = emailTrackingRows.filter((row) => row.status === "QUEUED" || row.status === "RETRYABLE").length;
  const emailFailedCount = emailTrackingRows.filter((row) => row.status === "FAILED" || row.status === "NOT_CONFIGURED").length;
  const localNewsletterRows = emailTrackingRows.filter((row) => row.template === "ADMIN_NEWSLETTER").sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const latestLocalNewsletterTime = localNewsletterRows[0]?.createdAt;
  const localNewsletterRetryCount = latestLocalNewsletterTime ? localNewsletterRows.filter((row) => row.createdAt === latestLocalNewsletterTime && (row.status === "QUEUED" || row.status === "RETRYABLE" || (row.status === "FAILED" && /tls handshake|timeout|timed out|ETIMEDOUT|ECONNRESET|socket hang up|temporarily unavailable/i.test(row.message)))).length : 0;
  const tabNames: AdminTab[] = ["Overview", "Weather", "Members", "Reports", "Matches", "Claims", "Complaints", "Sessions", "Handoffs", "Dispatches", "Couriers", "Notifications", "Security", "Messages", "Automation", "Downloads"];
  const pendingNameReviews = data.nameChangeRequests.filter((request) => request.status === "PENDING_MANUAL").length;
  const adminReviewTabCounts: Partial<Record<AdminTab, number>> = {
    Complaints: data.summary.pendingComplaints,
    Security: pendingNameReviews,
    Messages: data.summary.pendingSupport,
  };
  const metricCards = [
    ["Registered members", data.summary.users, Users, "Across all accounts"],
    ["Item reports", data.summary.items, Package, "Lost and found posts"],
    ["Potential matches", data.summary.matches, Sparkles, "Similarity candidates"],
    ["Handoff records", data.summary.agreements, PenLine, "Two-party PDF receipts"],
    ["Courier dispatches", data.summary.dispatches, Truck, `${data.summary.couriers} courier partners`],
    ["Verified returns", data.summary.returned, Heart, "Items marked returned"],
    ["Pending recovery", data.summary.pendingRecovery, FileSearch, "Still searching or awaiting claims"],
    ["30+ day priority", data.summary.unclaimedOver30, Bell, "Unclaimed lost reports"],
  ] as const;
  const newsletterPreviewStats = [
    { label: "Registered members", value: data.users.filter(isRegisteredMember).length },
    { label: "Lost and found reports", value: data.summary.items },
    { label: "Items returned", value: data.summary.returned },
    { label: "Complaints resolved", value: data.complaints.filter((item) => item.status === "RESOLVED").length },
    { label: "Open complaints", value: data.summary.pendingComplaints },
    { label: "High priority complaints", value: data.complaints.filter((item) => item.priority !== "NORMAL" && !["RESOLVED", "REJECTED", "CLOSED"].includes(item.status)).length },
    { label: "Active item matches", value: data.summary.matches },
  ];
  const newsletterMax = Math.max(1, ...newsletterPreviewStats.map((stat) => stat.value));
  const newsletterRegistrationTrend = Array.from({ length: 6 }, (_, index) => {
    const monthDate = getISTMonthStart(new Date(), index - 5);
    return { label: formatISTDate(monthDate, { month: "short" }), key: getISTMonthKey(monthDate) };
  }).map((month) => ({ label: month.label, value: data.users.filter((user) => isRegisteredMember(user) && getISTMonthKey(user.createdAt) === month.key).length }));
  const newsletterTrendMax = Math.max(1, ...newsletterRegistrationTrend.map((month) => month.value));

  function navigateAdmin(nextTab: string) {
    if (!tabNames.includes(nextTab as AdminTab)) return;
    setTab(nextTab as AdminTab); setSearch(""); setActionMessage("");
    window.requestAnimationFrame(() => document.getElementById("admin-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function persistLocalWorkspace(nextWorkspace: LocalAdminWorkspace, message: string, showToast = true) {
    if (!data?.localMode) return;
    const nextData = applyLocalWorkspace(data, nextWorkspace);
    try {
      await saveLocalDraft("admin-workspace", "admin-workspace", nextWorkspace);
      localWorkspaceRef.current = nextWorkspace; setLocalWorkspace(nextWorkspace); setData(nextData); setActionMessage(message);
      if (showToast) notifySuccess(message);
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : "Could not save this change in this browser.");
    }
  }

  async function retryLocalNewsletterEmails() {
    if (!data?.localMode) return;
    const workspace = localWorkspaceRef.current && localWorkspace ? localWorkspace : localWorkspaceFrom(data);
    const newsletters = workspace.notifications
      .filter((row) => row.channel === "EMAIL" && row.template === "ADMIN_NEWSLETTER")
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    const latestTimestamp = newsletters[0]?.createdAt;
    if (!latestTimestamp) { setActionMessage("No local newsletter email is available to retry."); return; }
    const latestIssue = newsletters.filter((row) => row.createdAt === latestTimestamp);
    const isTransient = (row: AdminOverview["notifications"][number]) => row.status === "QUEUED" || row.status === "RETRYABLE"
      || (row.status === "FAILED" && /tls handshake|timeout|timed out|ETIMEDOUT|ECONNRESET|socket hang up|temporarily unavailable/i.test(row.message));
    const pending = latestIssue.filter(isTransient);
    if (!pending.length) { setActionMessage("The latest newsletter has no queued or temporary email failures to retry."); return; }

    const lines = pending[0].message.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const impactIndex = lines.findIndex((line) => line.toUpperCase() === "FOUNDLY COMMUNITY IMPACT");
    const trendIndex = lines.findIndex((line) => /^MEMBER REGISTRATIONS/i.test(line));
    const parseRows = (start: number, end: number) => lines.slice(start, end).map((line) => {
      const match = line.match(/^(.{1,70}):\s*([\d,]+)$/);
      return match ? { label: match[1].trim(), value: Number(match[2].replace(/,/g, "")) } : null;
    }).filter((row): row is { label: string; value: number } => Boolean(row && Number.isFinite(row.value)));
    const newsletterStats = impactIndex >= 0 ? parseRows(impactIndex + 1, trendIndex > impactIndex ? trendIndex : lines.length).slice(0, 8) : [];
    const registrationTrend = trendIndex >= 0 ? parseRows(trendIndex + 1, lines.length).slice(0, 6) : [];
    if (!newsletterStats.length) { setActionMessage("The saved newsletter metrics could not be read. Create a fresh newsletter to send again."); return; }

    const recipients = pending.map((row) => {
      const member = data.users.find((user) => user.email.toLowerCase() === row.destination.toLowerCase());
      return { email: row.destination, name: member?.name || "Foundly member", city: member?.city || "your area" };
    });
    setBusy(true);
    setActionMessage("Retrying only the unsent newsletter emails…");
    try {
      const response = await fetch("/api/auth/local-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ADMIN_BROADCAST", recipients, title: "Foundly Community Newsletter", message: "This official Foundly newsletter shares current community milestones, member growth, successful returns, and service progress.", newsletterStats, registrationTrend }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The newsletter retry could not be completed.");
      const deliveryRows = (Array.isArray(result.deliveries) ? result.deliveries : []) as { recipient: string; status: string; reason?: string | null; referenceNumber?: string | null }[];
      const statuses = new Map<string, { status: string; reason?: string | null; referenceNumber?: string | null }>(deliveryRows.map((delivery) => [delivery.recipient.toLowerCase(), delivery] as const));
      const retriedAt = new Date().toISOString();
      const nextNotifications = workspace.notifications.map((row) => {
        if (!pending.some((entry) => entry.id === row.id)) return row;
        const delivery = statuses.get(row.destination.toLowerCase());
        if (!delivery) return row;
        const cleanMessage = row.message.replace(/\n\n(?:Gmail (?:delivery failed|is temporarily unavailable|rejected the message)|The email provider (?:could not be reached|returned)|Delivery detail:)[\s\S]*$/i, "");
        return {
          ...row,
          status: delivery.status,
          title: `Foundly Community Newsletter${delivery.referenceNumber ? ` | SR ${delivery.referenceNumber}` : ""}`,
          message: `${cleanMessage}${delivery.reason ? `\n\nDelivery detail: ${delivery.reason}` : "\n\nDelivery retry completed."}`,
          createdAt: retriedAt,
          sentAt: delivery.status === "SENT" ? retriedAt : null,
        };
      });
      const retryable = Number(result.retryable ?? 0);
      await persistLocalWorkspace({ ...workspace, notifications: nextNotifications, auditLogs: [localAudit("LOCAL_NEWSLETTER_EMAIL_RETRY", "newsletter", latestTimestamp, { attempted: pending.length, sent: Number(result.sent ?? 0), retryable }), ...workspace.auditLogs] }, `${result.sent ?? 0} newsletter email(s) sent on retry; ${retryable} remain temporarily unavailable. Successful recipients were not resent.`, false);
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : "The newsletter retry failed.");
    } finally { setBusy(false); }
  }

  async function openLocalMemberPanel(member: AdminUser) {
    if (!data?.localMode || member.role !== "USER") return;
    setBusy(true);
    setActionMessage("");
    try {
      const response = await fetch("/api/admin/local-member-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: member.email, name: member.name || "Foundly member" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The member dashboard could not be opened.");
      window.location.assign(result.redirect || "/dashboard");
    } catch (caught) {
      setActionMessage(caught instanceof Error ? caught.message : "The member dashboard could not be opened.");
      setBusy(false);
    }
  }

  async function adminMutation(path: string, method: string, body?: unknown) {
    const payload = body && typeof body === "object" ? body as Record<string, unknown> : null;
    if (method === "PATCH" && path.includes("/api/admin/dispatches/") && payload?.status === "DELIVERED") {
      const confirmed = window.confirm(
        "Confirm that this item was delivered to the approved owner? After confirmation, the item and dispatch will be locked and cannot be changed by the administrator."
      );
      if (!confirmed) return;
    }
    if (data?.localMode) {
      const workspace = localWorkspaceRef.current && localWorkspace ? localWorkspace : localWorkspaceFrom(data);
      const parts = path.split("?")[0].split("/").filter(Boolean);
      const payload = body && typeof body === "object" ? body as Record<string, unknown> : {};
      const now = new Date().toISOString();
      const auditLogs = [localAudit(`LOCAL_${method}_${parts.at(-2)?.toUpperCase() ?? "ADMIN_ACTION"}`, parts.at(-2) ?? "record", parts.at(-1) ?? null, payload), ...workspace.auditLogs];
      if (parts[2] === "matches" && parts[3] && method === "PATCH") {
        const match = data.matches.find((row) => row.id === parts[3]);
        const decision = String(payload.decision ?? "");
        if (!match || !["APPROVE", "REJECT", "REQUEST_DOCUMENTS"].includes(decision)) { setActionMessage("Choose an available match-review action."); return; }
        const lostItem = data.items.find((item) => item.id === match.lostItem.id);
        const foundItem = data.items.find((item) => item.id === match.foundItem.id);
        if (!lostItem || !foundItem) { setActionMessage("Both local reports must be available before review."); return; }
        const lostDraft = await getLocalDraft<Record<string, unknown>>(lostItem.id);
        const foundDraft = await getLocalDraft<Record<string, unknown>>(foundItem.id);
        const lostPayload = lostDraft?.payload ?? {};
        const foundPayload = foundDraft?.payload ?? {};
        const recipient = String(lostPayload.reporterEmail ?? "").trim().toLowerCase();
        const recipientName = String(lostPayload.reporterName ?? "Foundly member");
        if (decision === "REQUEST_DOCUMENTS") {
          const body = "An administrator reviewed the possible match for " + lostItem.title + " and requests ownership evidence such as purchase proof, a serial number, or a photo showing ownership. Add the documents to your claim or contact support.";
          const delivery = await sendLocalAdminEmail(recipient, "Additional ownership evidence requested", body, ["Claim evidence required"], undefined, recipientName);
          const emailLog = localAdminEmailLog(recipient, recipientName, "Additional ownership evidence requested", body, delivery, "MATCH_DOCUMENTS_REQUESTED", now);
          await persistLocalWorkspace({ ...workspace, notifications: [emailLog, ...workspace.notifications], auditLogs }, "Evidence request recorded locally. Email " + delivery.status.toLowerCase() + (delivery.reason ? ". " + delivery.reason : "."));
          return;
        }
        const status = decision === "APPROVE" ? "LOCAL_REVIEWED" : "LOCAL_REJECTED";
        const matchDecisions = { ...(workspace.matchDecisions ?? {}), [match.id]: status };
        let notice = "Match review saved locally.";
        if (decision === "APPROVE" && recipient && foundPayload.image instanceof Blob) {
          const reader = new FileReader();
          const dataUrl = await new Promise<string>((resolve, reject) => { reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not prepare the found item photo.")); reader.onerror = () => reject(reader.error); reader.readAsDataURL(foundPayload.image as Blob); });
          const photo = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
          if (photo) {
            const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "LOCAL_FOUND_ITEM_ALERT", recipients: [{ email: recipient, name: recipientName, lostTitle: lostItem.title, confidence: match.confidence }], foundTitle: foundItem.title, confidence: match.confidence, publicPhotoMime: photo[1], publicPhotoBase64: photo[2] }) });
            const result = await response.json();
            const delivery = result.deliveries?.[0];
            if (delivery) {
              await recordLocalEmailAudit({ delivery: { sent: delivery.status === "SENT", configured: delivery.status !== "QUEUED", retryable: delivery.status === "RETRYABLE", status: delivery.status, reason: delivery.reason, referenceNumber: delivery.referenceNumber }, recipient, recipientName, subject: delivery.subject || "Foundly match approved", message: "The local administrator approved this possible match. The item holder still reviews ownership claims.", template: "MATCH_ADMIN_APPROVED" }).catch(() => undefined);
              notice = delivery.status === "SENT" ? "Match approved locally and the found photo was emailed." : "Match approved locally; photo email status: " + delivery.status + ".";
            }
          }
        }
        const foundRecipient = String(foundPayload.reporterEmail ?? "").trim().toLowerCase();
        if (decision === "APPROVE" && foundRecipient && foundRecipient !== recipient) {
          const body = "An administrator reviewed the possible match connecting your found report " + foundItem.title + " with " + lostItem.title + ". Any ownership claim still requires your review and the claimant's verification.";
          const delivery = await sendLocalAdminEmail(foundRecipient, "Administrator reviewed a possible item match", body, ["Match review status"], undefined, String(foundPayload.reporterName ?? "Foundly member"));
          await recordLocalEmailAudit({ delivery, recipient: foundRecipient, recipientName: String(foundPayload.reporterName ?? "Foundly member"), subject: "Administrator reviewed a possible item match", message: body, template: "MATCH_ADMIN_APPROVED" }).catch(() => undefined);
        }
        await persistLocalWorkspace({ ...workspace, matchDecisions, auditLogs }, notice + " Ownership claims still require claimant verification and item-holder approval.");
        return;
      }
      if (parts[2] === "couriers" && method === "POST") {
        const row: AdminCourier = { id: `local-courier-${crypto.randomUUID()}`, name: String(payload.name ?? ""), company: String(payload.company ?? ""), email: String(payload.email ?? ""), phone: String(payload.phone ?? ""), addressLine1: String(payload.addressLine1 ?? ""), addressLine2: null, city: String(payload.city ?? ""), region: String(payload.region ?? "") || null, postalCode: String(payload.postalCode ?? "") || null, country: String(payload.country ?? ""), routingRank: Number(payload.routingRank ?? 100), rating: Number(payload.rating ?? 5), isActive: true, _count: { dispatches: 0 } };
        await persistLocalWorkspace({ ...workspace, couriers: [row, ...workspace.couriers], auditLogs }, "Courier partner saved locally. No courier service was contacted."); return;
      }
      if (parts[2] === "couriers" && parts[3]) {
        const id = parts[3];
        if (method === "DELETE" && !window.confirm("Delete this local courier partner record?")) return;
        const couriers = method === "DELETE" ? workspace.couriers.filter((row) => row.id !== id) : workspace.couriers.map((row) => row.id === id ? { ...row, ...payload, isActive: typeof payload.isActive === "boolean" ? payload.isActive : row.isActive } : row);
        await persistLocalWorkspace({ ...workspace, couriers, auditLogs }, method === "DELETE" ? "Courier record deleted from this browser." : "Courier availability updated locally."); return;
      }
      if (parts[2] === "notifications" && method === "POST") {
        const audience = String(payload.audience ?? "USERS");
        const recipients = audience === "INDIVIDUAL"
          ? data.users.filter((user) => user.id === String(payload.userId ?? "") && isRegisteredMember(user))
          : data.users.filter((user) => audience === "ADMINS" ? user.role === "ADMIN" : isRegisteredMember(user));
        if (!recipients.length) { setActionMessage(audience === "INDIVIDUAL" ? "Choose a registered member before sending this update." : "There are no registered recipients for this update."); return; }
        const targets = recipients;
        const personalize = (value: string, user: AdminUser) => value.replace(/\{\{\s*(name|city|email)\s*\}\}/gi, (_token, field: string) => {
          const key = field.toLowerCase();
          return key === "name" ? user.name || "Foundly member" : key === "city" ? user.city || "your area" : user.email;
        });
        const rawTitle = "Foundly Community Newsletter";
        const rawMessage = "This official Foundly newsletter shares current community milestones, member growth, successful returns, and service progress.";
        const newsletterStats = [
          { label: "Registered members", value: data.users.filter(isRegisteredMember).length },
          { label: "Lost and found reports", value: data.summary.items },
          { label: "Items returned", value: data.summary.returned },
          { label: "Complaints resolved", value: data.complaints.filter((item) => item.status === "RESOLVED").length },
          { label: "Open complaints", value: data.summary.pendingComplaints },
          { label: "High priority complaints", value: data.complaints.filter((item) => item.priority !== "NORMAL" && !["RESOLVED", "REJECTED", "CLOSED"].includes(item.status)).length },
          { label: "Active item matches", value: data.summary.matches },
        ];
        const newsletterMonths = Array.from({ length: 6 }, (_, index) => {
          const monthDate = getISTMonthStart(new Date(), index - 5);
          return { label: formatISTDate(monthDate, { month: "short", year: "numeric" }), key: getISTMonthKey(monthDate) };
        });
        const registrationTrend = newsletterMonths.map((month) => ({ label: month.label, value: data.users.filter((user) => isRegisteredMember(user) && getISTMonthKey(user.createdAt) === month.key).length }));
        const added = targets.map((user) => ({ id: `local-notice-${crypto.randomUUID()}`, channel: "IN_APP", status: "LOCAL_SAVED", destination: user.email, template: "ADMIN_NEWSLETTER", title: personalize(rawTitle, user), message: [personalize(rawMessage, user), "FOUNDLY COMMUNITY IMPACT", ...newsletterStats.map((stat) => `${stat.label}: ${stat.value.toLocaleString("en-US")}`), "MEMBER REGISTRATIONS · LAST 6 MONTHS", ...registrationTrend.map((month) => `${month.label}: ${month.value.toLocaleString("en-US")}`)].join("\n\n"), href: null, readAt: null, sentAt: null, createdAt: now, user: { name: user.name, email: user.email } }));
        let mailNotice = "No email was sent.";
        const sendableTargets = targets.filter((target) => target.email.includes("@") && !target.email.toLowerCase().endsWith(".local"));
        let emailLogs: AdminOverview["notifications"] = [];
        if (sendableTargets.length) {
          try {
            const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ADMIN_BROADCAST", recipients: sendableTargets.map((target) => ({ email: target.email, name: target.name || "Foundly member", city: target.city || "your area" })), title: rawTitle, message: rawMessage, newsletterStats, registrationTrend }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Local email could not be sent.");
            const deliveryRows = Array.isArray(result.deliveries) ? result.deliveries as { recipient: string; status: string; reason?: string | null; referenceNumber?: string | null }[] : [];
            emailLogs = deliveryRows.map((delivery) => {
              const recipient = sendableTargets.find((target) => target.email.toLowerCase() === delivery.recipient.toLowerCase());
              const reference = delivery.referenceNumber ? `SR ${delivery.referenceNumber}` : null;
              return { id: `local-email-${crypto.randomUUID()}`, channel: "EMAIL", status: delivery.status, destination: delivery.recipient, template: "ADMIN_NEWSLETTER", title: `${recipient ? personalize(rawTitle, recipient) : rawTitle}${reference ? ` | ${reference}` : ""}`, message: [reference ? `Service reference: ${reference}` : null, recipient ? personalize(rawMessage, recipient) : rawMessage, "FOUNDLY COMMUNITY IMPACT", ...newsletterStats.map((stat) => `${stat.label}: ${stat.value.toLocaleString("en-US")}`), "MEMBER REGISTRATIONS · LAST 6 MONTHS", ...registrationTrend.map((month) => `${month.label}: ${month.value.toLocaleString("en-US")}`), delivery.reason].filter(Boolean).join("\n\n"), href: null, readAt: null, sentAt: delivery.status === "SENT" ? now : null, createdAt: now, user: { name: recipient?.name ?? null, email: delivery.recipient } };
            });
            const deliveryError = deliveryRows.find((delivery) => delivery.reason)?.reason;
            mailNotice = `${result.sent ?? 0} email(s) sent; ${result.retryable ?? 0} need retry after a temporary provider timeout; ${result.failed ?? 0} failed; ${result.queued ?? 0} waiting for mail configuration.${deliveryError ? ` ${deliveryError}` : ""}`;
          } catch (error) { mailNotice = error instanceof Error ? error.message : "Email could not be sent."; }
        }
        await persistLocalWorkspace({ ...workspace, notifications: [...emailLogs, ...added, ...workspace.notifications], auditLogs }, `Saved ${added.length} local in-app notification record(s). ${mailNotice}`, payload.scheduledNewsletter !== true); return;
      }
      if (parts[2] === "notifications" && parts[3]) {
        const id = parts[3];
        if (method === "DELETE" && !window.confirm("Delete this local notification record?")) return;
        const notifications = method === "DELETE" ? workspace.notifications.filter((row) => row.id !== id) : workspace.notifications.map((row) => row.id === id ? { ...row, title: String(payload.title ?? row.title), message: String(payload.message ?? row.message) } : row);
        await persistLocalWorkspace({ ...workspace, notifications, auditLogs }, method === "DELETE" ? "Notification deleted locally." : "Notification updated locally."); return;
      }
      if (parts[2] === "complaints" && parts[3] && method === "PATCH") {
        const id = parts[3];
        const complaintRecord = await getLocalDraft<LocalPayload>(id);
        const savedComplaint = complaintRecord?.payload ?? {};
        const nextStatus = String(payload.status ?? savedComplaint.status ?? "OPEN");
        const rejected = nextStatus === "REJECTED";
        const resolved = nextStatus === "RESOLVED";
        const isClosed = rejected || resolved;
        const updatedNote = String(payload.adminNote ?? savedComplaint.adminNote ?? "") || null;
        if (complaintRecord?.kind === "user-complaint") await saveLocalDraft(id, "user-complaint", { ...savedComplaint, status: nextStatus, priority: String(payload.priority ?? savedComplaint.priority), adminNote: updatedNote, resolvedAt: isClosed ? now : null });
        const complaints = workspace.complaints.map((row) => row.id === id ? { ...row, status: nextStatus, priority: String(payload.priority ?? row.priority), adminNote: updatedNote, resolvedAt: isClosed ? now : null } : row);
        const isNameChange = localText(savedComplaint.category) === "NAME_CHANGE";
        const approvedNameChange = isNameChange && resolved && localText(savedComplaint.proposedName).length >= 2;
        const rejectedNameChange = isNameChange && rejected;
        const recipient = localText(savedComplaint.userEmail);
        if (approvedNameChange) {
          const registrations = await listLocalDrafts("registration");
          const registration = registrations.find((draft) => localText(((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email).toLowerCase() === recipient.toLowerCase());
          const savedProfile = (registration?.payload ?? { values: {} }) as LocalPayload;
          const values = (savedProfile.values && typeof savedProfile.values === "object" ? savedProfile.values : {}) as Record<string, unknown>;
          await saveLocalDraft(registration?.id || `local-profile-${localText(savedComplaint.userId)}`, "registration", { ...savedProfile, localAccountActive: true, values: { ...values, email: recipient, name: localText(savedComplaint.proposedName) } });
          await updateLocalAccountName(recipient, localText(savedComplaint.proposedName));
          window.dispatchEvent(new Event("foundly:local-profile-updated"));
        }
        const title = approvedNameChange ? "Your name change was approved" : rejectedNameChange ? "Your name change request was rejected" : isNameChange ? "Your name change request was reviewed" : rejected ? "Your complaint was rejected" : resolved ? "Your complaint was resolved" : "Your complaint was updated";
        const outcome = rejected ? "was rejected and closed" : resolved ? "was resolved and closed" : `is now ${nextStatus.toLowerCase().replaceAll("_", " ")}`;
        const body = `Your complaint “${localText(savedComplaint.subject) || "Foundly support case"}” ${outcome}.${updatedNote ? ` Administrator note: ${updatedNote}` : ""}`;
        const notificationBody = approvedNameChange
          ? `Dear ${localText(savedComplaint.proposedName)},\n\nThe administrator reviewed your identity document and approved your name change. Your local Foundly profile now uses ${localText(savedComplaint.proposedName)}.\n\nService reference: ${localText(savedComplaint.serviceReference) || id}.${updatedNote ? ` Administrator note: ${updatedNote}` : ""}`
          : rejectedNameChange
            ? `Your name change request for “${localText(savedComplaint.proposedName)}” was rejected and closed after administrator review.${updatedNote ? ` Administrator note: ${updatedNote}` : ""}`
            : body;
        const delivery = await sendLocalAdminEmail(recipient, title, notificationBody, [isNameChange ? "Name change review status" : "Complaint status", ...(approvedNameChange ? ["Profile name"] : []), ...(updatedNote ? ["Administrator note"] : [])]);
        const emailLog = localAdminEmailLog(recipient, localText(savedComplaint.userName) || null, title, notificationBody, delivery, rejected ? "COMPLAINT_REJECTED" : resolved ? "COMPLAINT_RESOLVED" : isNameChange ? "NAME_CHANGE_REVIEWED" : "COMPLAINT_UPDATED", now);
        const auditAction = approvedNameChange ? "LOCAL_NAME_CHANGE_APPROVED" : rejectedNameChange ? "LOCAL_NAME_CHANGE_REJECTED" : rejected ? "LOCAL_COMPLAINT_REJECTED" : resolved ? "LOCAL_COMPLAINT_RESOLVED" : "LOCAL_COMPLAINT_UPDATED";
        const statusMessage = rejectedNameChange ? "Name change request rejected and closed." : rejected ? "Complaint rejected and closed." : approvedNameChange ? "Name change approved and member profile updated." : resolved ? "Complaint resolved and closed." : "Complaint update saved locally.";
        await persistLocalWorkspace({ ...workspace, complaints, notifications: [emailLog, ...workspace.notifications], auditLogs: [localAudit(auditAction, "complaint", id, { emailStatus: delivery.status, approvedNameChange, rejected }), ...auditLogs] }, `${statusMessage} Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`); return;
      }      if (["complaints", "claims", "agreements", "dispatches"].includes(parts[2]) && parts[3] && method === "DELETE") {
        if (!window.confirm(`Delete this local ${parts[2].slice(0, -1)} record?`)) return;
        const id = parts[3];
        if (parts[2] === "complaints" || parts[2] === "claims") {
          const source = await getLocalDraft<LocalPayload>(id);
          if (source?.kind === "user-complaint" || source?.kind === "user-claim") await deleteLocalDraft(id);
        }
        const nextWorkspace = parts[2] === "complaints" ? { ...workspace, complaints: workspace.complaints.filter((row) => row.id !== id), auditLogs }
          : parts[2] === "claims" ? { ...workspace, claims: workspace.claims.filter((row) => row.id !== id), auditLogs }
            : parts[2] === "agreements" ? { ...workspace, agreements: workspace.agreements.filter((row) => row.id !== id), auditLogs }
              : { ...workspace, dispatches: workspace.dispatches.filter((row) => row.id !== id), auditLogs };
        await persistLocalWorkspace(nextWorkspace, `Local ${parts[2].slice(0, -1)} record deleted.`); return;
      }
      if (parts[2] === "claims" && parts[3] && method === "PATCH") {
        const id = parts[3];
        const claimRecord = await getLocalDraft<LocalPayload>(id);
        if (claimRecord?.kind === "user-claim") await saveLocalDraft(id, "user-claim", { ...claimRecord.payload, status: String(payload.status ?? claimRecord.payload.status) });
        const claims = workspace.claims.map((row) => row.id === id ? { ...row, status: String(payload.status ?? row.status) } : row);
        const claimPayload = claimRecord?.payload ?? {};
        const recipient = localText(claimPayload.claimantEmail);
        const title = `Your item claim was ${String(payload.status ?? "updated").toLowerCase().replaceAll("_", " ")}`;
        const body = `An administrator reviewed your claim. Its status is now ${String(payload.status ?? "updated").toLowerCase().replaceAll("_", " ")}. Sign in to review the item and next steps.`;
        const delivery = await sendLocalAdminEmail(recipient, title, body, ["Claim status"]);
        const emailLog = localAdminEmailLog(recipient, localText(claimPayload.claimantName) || null, title, body, delivery, "CLAIM_STATUS_UPDATED", now);
        await persistLocalWorkspace({ ...workspace, claims, notifications: [emailLog, ...workspace.notifications], auditLogs: [localAudit("LOCAL_CLAIM_STATUS_UPDATED", "claim", id, { emailStatus: delivery.status }), ...auditLogs] }, `Local claim review status updated. Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`); return;
      }
      if (parts[2] === "dispatches" && parts[3] && method === "PATCH") {
        const id = parts[3];
        const dispatch = workspace.dispatches.find((row) => row.id === id);
        if (!dispatch) { setActionMessage("Dispatch record not found."); return; }
        if (dispatch.status === "DELIVERED") { setActionMessage("Delivered dispatches are locked."); return; }
        const status = typeof payload.status === "string" ? payload.status : dispatch.status;
        const enteredAwb = typeof payload.providerAwb === "string" ? payload.providerAwb.trim() : "";
        const providerAwb = enteredAwb || dispatch.providerAwb || null;
        const trackingUrl = payload.trackingUrl === null ? null : typeof payload.trackingUrl === "string" ? payload.trackingUrl.trim() || null : dispatch.trackingUrl ?? null;
        const adminNote = payload.adminNote === null ? null : typeof payload.adminNote === "string" ? payload.adminNote.trim() || null : dispatch.adminNote ?? null;
        if (enteredAwb && enteredAwb.length < 3) { setActionMessage("Enter a carrier AWB with at least three characters."); return; }
        if (dispatch.mode === "COURIER" && ["DISPATCHED", "PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(status) && !providerAwb) { setActionMessage("Enter the carrier-confirmed AWB before marking this courier dispatch in transit or delivered."); return; }
        if (trackingUrl && !trackingUrl.startsWith("https://")) { setActionMessage("Courier tracking links must use HTTPS."); return; }
        const statusChanged = status !== dispatch.status;
        const dispatches = workspace.dispatches.map((row) => row.id === id ? {
          ...row,
          status,
          providerAwb,
          trackingUrl,
          adminNote,
          ...(statusChanged && status === "DISPATCHED" ? { dispatchedAt: now } : {}),
          ...(statusChanged && status === "DELIVERED" ? { deliveredAt: now } : {}),
          statusEvents: statusChanged ? [...row.statusEvents, { id: "local-event-" + crypto.randomUUID(), status, note: adminNote || "Administrator updated status to " + status.replaceAll("_", " ").toLowerCase() + " in local preview; courier was not contacted.", createdAt: now }] : row.statusEvents,
        } : row);
        if (!statusChanged) {
          await persistLocalWorkspace({ ...workspace, dispatches, auditLogs }, "Dispatch details saved locally. No courier was contacted.");
          return;
        }
        const recipient = dispatch.claim.claimant?.email ?? "";
        const title = "Your collection status was updated";
        const body = "The local preview collection status for “" + (dispatch.claim.item.title || "your item") + "” is now " + status.replaceAll("_", " ") + ". This is a browser preview; no courier service was contacted.";
        const delivery = await sendLocalAdminEmail(recipient, title, body, ["Collection status", ...(adminNote ? ["Administrator note"] : [])]);
        const emailLog = localAdminEmailLog(recipient, dispatch.claim.claimant?.name ?? null, title, body, delivery, "LOCAL_DISPATCH_STATUS", now);
        await persistLocalWorkspace({ ...workspace, dispatches, notifications: [emailLog, ...workspace.notifications], auditLogs: [localAudit("LOCAL_DISPATCH_STATUS_UPDATED", "dispatch", id, { status, emailStatus: delivery.status }), ...auditLogs] }, "Dispatch status saved locally. Email " + delivery.status.toLowerCase() + (delivery.reason ? ". " + delivery.reason : " No courier was notified."));
        return;
      }
      if (parts[2] === "items" && parts[3]) {
        const id = parts[3];
        if (method === "DELETE") {
          if (!window.confirm("Delete this local item report and its photo from this browser?")) return;
          const oldItem = await getLocalDraft<LocalPayload>(id);
          const report = oldItem?.payload ?? {};
          const recipient = localText(report.reporterEmail);
          const title = "Your item report was removed by an administrator";
          const body = `The local report “${localText(report.title) || "item report"}” was removed from this Foundly browser preview.`;
          const delivery = await sendLocalAdminEmail(recipient, title, body, ["Item report"]);
          const emailLog = localAdminEmailLog(recipient, localText(report.reporterName) || null, title, body, delivery, "ADMIN_DELETED_ITEM_REPORT", now);
          await deleteLocalDraft(id);
          await persistLocalWorkspace({ ...workspace, notifications: [emailLog, ...workspace.notifications], auditLogs: [localAudit("LOCAL_ITEM_DELETED", "item", id, { emailStatus: delivery.status }), ...auditLogs] }, `Item report deleted from this browser. Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`); return;
        }
        const draft = await getLocalDraft<Record<string, unknown>>(id);
        const report = draft?.payload ?? {};
        if (draft?.kind === "item-report") await saveLocalDraft(id, "item-report", { ...report, ...payload });
        const changedFields = Object.keys(payload).filter((key) => String(report[key] ?? "") !== String(payload[key] ?? ""));
        if (!changedFields.length) { setActionMessage("No report fields changed."); return; }
        const recipient = localText(report.reporterEmail);
        const title = "Your item report was updated by an administrator";
        const body = `An administrator updated the Foundly report “${localText(payload.title) || localText(report.title) || "item report"}”. Sign in to review its latest details.`;
        const delivery = await sendLocalAdminEmail(recipient, title, body, changedFields);
        const emailLog = localAdminEmailLog(recipient, localText(report.reporterName) || null, title, body, delivery, "ADMIN_UPDATED_ITEM_REPORT", now);
        await persistLocalWorkspace({ ...workspace, notifications: [emailLog, ...workspace.notifications], auditLogs: [localAudit("LOCAL_ITEM_UPDATED", "item", id, { emailStatus: delivery.status }), ...auditLogs] }, `Item report draft updated locally. Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`); return;
      }
      if (parts[2] === "reminders" && method === "POST") {
        const count = Number(payload.count ?? 0);
        const item = data.items.find((row) => row.id === payload.itemId);
        const notice = item ? [{ id: `local-reminder-${crypto.randomUUID()}`, channel: "IN_APP", status: "LOCAL_SAVED", destination: item.reporter?.email ?? "admin@foundly.local", template: "UNCLAIMED_REMINDER", title: `Review lost item: ${item.title}`, message: `This local report is ${item.ageDays} days old. Check its status in the admin console.`, href: null, readAt: null, sentAt: null, createdAt: now, user: { name: item.reporter?.name ?? "Local administrator", email: item.reporter?.email ?? "admin@foundly.local" } }] : [];
        const title = item ? `Reminder: your lost-item report is ${item.ageDays} days old` : "Foundly item reminder";
        const body = item ? `Your report “${item.title}” is still marked ${item.status.replaceAll("_", " ")}. Sign in to update it if the item has been recovered.` : "Please review your open Foundly item report.";
        const delivery = item ? await sendLocalAdminEmail(item.reporter?.email ?? "", title, body) : { sent: false, configured: false, status: "SKIPPED", reason: "The item reporter could not be found.", referenceNumber: null };
        const emailLog = item ? [localAdminEmailLog(item.reporter?.email ?? "", item.reporter?.name ?? null, title, body, delivery, "UNCLAIMED_REMINDER", now)] : [];
        await persistLocalWorkspace({ ...workspace, notifications: [...emailLog, ...notice, ...workspace.notifications], auditLogs: [localAudit("LOCAL_REMINDER_SENT", "item", item?.id ?? null, { emailStatus: delivery.status }), ...auditLogs] }, `Recorded ${count || notice.length} local reminder(s). Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`); return;
      }
      setActionMessage("This local-preview action has no browser-only workflow yet; no database request was made."); return;
    }
    setBusy(true); setActionMessage("");
    try {
      const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Admin action failed.");
      notifySuccess("Administrator change saved successfully.");
      window.location.reload();
    } catch (error) { setActionMessage(error instanceof Error ? error.message : "Admin action failed."); }
    finally { setBusy(false); }
  }

  function saveCourier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void adminMutation("/api/admin/couriers", "POST", { ...courierDraft, routingRank: Number(courierDraft.routingRank), rating: Number(courierDraft.rating) });
  }

  function sendBroadcast(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void adminMutation("/api/admin/notifications", "POST", { audience: noticeDraft.audience, ...(noticeDraft.audience === "INDIVIDUAL" ? { userId: noticeDraft.userId } : {}) });
  }

  async function createHandoff() {
    if (data?.localMode) {
      const lost = data.items.find((item) => item.id === lostItemId && item.type === "LOST");
      const found = data.items.find((item) => item.id === foundItemId && item.type === "FOUND");
      if (!lost || !found || !localWorkspace) { setActionMessage("Select one local lost report and one local found report first."); return; }
      const agreement: AdminAgreement = { id: `local-agreement-${crypto.randomUUID()}`, status: "LOCAL_PENDING_APPROVAL", createdAt: new Date().toISOString(), completedAt: null, handoffLocationLabel: handoffPlace || null, handoffLatitude: null, handoffLongitude: null, giverNameSnapshot: found.reporter?.name || "Finder", giverEmailSnapshot: found.reporter?.email || "", receiverNameSnapshot: lost.reporter?.name || "Claimant", receiverEmailSnapshot: lost.reporter?.email || "", lostItemTitleSnapshot: lost.title, foundItemTitleSnapshot: found.title, giverSignedAt: null, receiverSignedAt: null };
      await persistLocalWorkspace({ ...localWorkspace, agreements: [agreement, ...localWorkspace.agreements], auditLogs: [localAudit("LOCAL_HANDOFF_CREATED", "agreement", agreement.id, { lostItemId, foundItemId }), ...localWorkspace.auditLogs] }, "Handoff record created locally. It is not signed or legally executed.");
      setTab("Handoffs"); return;
    }
    setCreatingAgreement(true); setActionMessage("");
    try {
      const response = await fetch("/api/admin/agreements", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lostItemId, foundItemId, handoffLocationLabel: handoffPlace, handoffLatitude: null, handoffLongitude: null, handoffLocationSource: handoffPlace ? "MANUAL" : null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create the handoff record.");
      notifySuccess("Handoff agreement created and recorded.");
      window.location.reload();
    } catch (error) { setActionMessage(error instanceof Error ? error.message : "Could not create the handoff record."); }
    finally { setCreatingAgreement(false); }
  }

  async function saveLocalMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.localMode || !localWorkspace) return;
    const recipient = data.users.find((user) => user.id === messageDraft.userId);
    const now = new Date();
    const message: LocalAdminMessage = { id: `local-message-${crypto.randomUUID()}`, userId: recipient?.id ?? "local-admin", userName: recipient?.name ?? "Local administrator", userEmail: recipient?.email ?? "admin@foundly.local", subject: messageDraft.subject.trim(), body: messageDraft.body.trim(), createdAt: now.toISOString(), dueAt: messageDraft.dueAt ? new Date(messageDraft.dueAt).toISOString() : new Date(now.getTime() + 7 * 86_400_000).toISOString(), status: "OPEN" };
    let mailNotice = "No email was sent.";
    let emailAudit: Parameters<typeof recordLocalEmailAudit>[0] | null = null;
    if (recipient?.email && !recipient.email.toLowerCase().endsWith(".local")) {
      try {
        const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ADMIN_MESSAGE", to: recipient.email, subject: message.subject, message: message.body, replyDueAt: message.dueAt }) });
        const result = await response.json();
        emailAudit = { delivery: result, recipient: recipient.email, recipientName: recipient.name, subject: message.subject, message: message.body, template: "LOCAL_ADMIN_MESSAGE" };
        if (!response.ok || !result.sent) throw new Error(result.reason || result.error || (result.configured ? "Gmail could not send this message." : "Configure Gmail in .env.local and restart Foundly."));
        mailNotice = `Email sent to ${recipient.email}.`;
      } catch (error) { mailNotice = error instanceof Error ? error.message : "Email could not be sent."; }
    }
    await persistLocalWorkspace({ ...localWorkspace, messages: [message, ...localWorkspace.messages], auditLogs: [localAudit("LOCAL_MESSAGE_CREATED", "message", message.id, { recipient: message.userEmail }), ...localWorkspace.auditLogs] }, `Message and reply deadline recorded on this device. ${mailNotice}`);
    if (emailAudit) await recordLocalEmailAudit(emailAudit).catch(() => undefined);
    setMessageDraft({ userId: "", subject: "", body: "", dueAt: "" });
  }

  async function draftLocalMessage() {
    setDraftingMessage(true); setActionMessage("");
    const subject = messageDraft.subject.trim() || "Foundly support update";
    setMessageDraft((draft) => ({ ...draft, subject }));
    try {
      const response = await fetch("/api/admin/messages/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, context: messageDraft.body || "Write a first-contact support message asking what details would help resolve this issue.", tone: "warm" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Zerg could not draft this message.");
      setMessageDraft((draft) => ({ ...draft, body: result.draft }));
      setActionMessage("Zerg drafted the message. Review and edit it before saving or sending.");
    } catch (error) { setActionMessage(error instanceof Error ? error.message : "Zerg could not draft this message."); }
    finally { setDraftingMessage(false); }
  }

  async function replyToLocalMessage(message: LocalAdminMessage, reply: string) {
    if (!localWorkspace || message.status === "CLOSED") return;
    if (!reply?.trim()) return;
    const currentMember = data?.users.find((user) => user.id === message.userId);
    const recipientEmail = currentMember?.email || message.userEmail;
    const recipientName = currentMember?.name || message.userName;
    const repliedAt = new Date();
    const dueAt = new Date(repliedAt.getTime() + localWorkspace.automation.supportReplyDeadlineDays * 86_400_000);
    const messages = localWorkspace.messages.map((row) => row.id === message.id ? { ...row, body: `${row.body}\n\nAdmin reply: ${reply.trim()}`, status: "REPLIED" as const, awaitingUserReply: true, priority: false, remindersSent: 0, adminRepliedAt: repliedAt.toISOString(), dueAt: dueAt.toISOString() } : row);
    let mailNotice = "No email was sent.";
    let emailAudit: Parameters<typeof recordLocalEmailAudit>[0] | null = null;
    if (!recipientEmail.toLowerCase().endsWith(".local")) {
      try {
        const response = await fetch("/api/auth/local-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ADMIN_MESSAGE", to: recipientEmail, recipientName, subject: `Re: ${message.subject}`, message: reply.trim(), replyDueAt: dueAt.toISOString() }) });
        const result = await response.json();
        emailAudit = { delivery: result, recipient: recipientEmail, recipientName, subject: `Re: ${message.subject}`, message: reply.trim(), template: "LOCAL_ADMIN_REPLY" };
        if (!response.ok || !result.sent) throw new Error(result.reason || result.error || (result.configured ? "Gmail could not send this reply." : "Configure Gmail in .env.local and restart Foundly."));
        mailNotice = `Email sent to ${recipientEmail}.`;
      } catch (error) { mailNotice = error instanceof Error ? error.message : "Email could not be sent."; }
    }
    await persistLocalWorkspace({ ...localWorkspace, messages, auditLogs: [localAudit("LOCAL_MESSAGE_REPLIED", "message", message.id, { userReplyDueAt: dueAt.toISOString(), automaticReminderCount: localWorkspace.automation.supportReminderCount }), ...localWorkspace.auditLogs] }, `Reply recorded locally. ${mailNotice}`);
    if (emailAudit) await recordLocalEmailAudit(emailAudit).catch(() => undefined);
    setLocalReplyDrafts((drafts) => ({ ...drafts, [message.id]: "" }));
  }

  async function closeLocalMessage(message: LocalAdminMessage) {
    if (!localWorkspace || message.status === "CLOSED") return;
    if (!window.confirm("Close and record this conversation? Once closed, neither the member nor an administrator can add messages to it.")) return;
    const closedAt = new Date().toISOString();
    const messages = localWorkspace.messages.map((row) => row.id === message.id ? { ...row, status: "CLOSED" as const, closedAt, closedBy: "Local administrator", closureEmailAttemptedAt: closedAt } : row);
    const delivery = await sendLocalAdminEmail(message.userEmail, "Your Foundly support conversation was closed", `An administrator closed your conversation “${message.subject}”. The closure was recorded in Foundly. You can start a new message if you need more help.`);
    const emailLog = localAdminEmailLog(message.userEmail, message.userName, "Support conversation closed", `An administrator closed conversation “${message.subject}”.`, delivery, "LOCAL_MESSAGE_MANUALLY_CLOSED", closedAt);
    const audit = localAudit("LOCAL_MESSAGE_MANUALLY_CLOSED", "message", message.id, { subject: message.subject, recipient: message.userEmail, closedAt, closedBy: "Local administrator", closureEmailStatus: delivery.status });
    await persistLocalWorkspace({ ...localWorkspace, messages, notifications: [emailLog, ...localWorkspace.notifications], auditLogs: [audit, ...localWorkspace.auditLogs] }, `Message closed and recorded. Email ${delivery.sent ? "sent" : delivery.status === "SKIPPED" ? "skipped for a non-deliverable demo address" : "could not be sent"}.${delivery.reason ? ` ${delivery.reason}` : ""}`);
  }

  async function saveLocalClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!localWorkspace || !data?.localMode) return;
    const item = data.items.find((row) => row.id === claimDraft.itemId && row.type === "FOUND");
    if (!item) { setActionMessage("Choose a local found-item report."); return; }
    const now = new Date();
    const claim: AdminOverview["claims"][number] = { id: `local-claim-${crypto.randomUUID()}`, status: "LOCAL_UNVERIFIED", attempts: 0, expiresAt: new Date(now.getTime() + 3 * 86_400_000).toISOString(), verifiedAt: null, faceSimilarity: null, faceVerifiedAt: null, createdAt: now.toISOString(), ownershipProof: claimDraft.ownershipProof.trim() || null, item: { title: item.title }, claimant: { name: claimDraft.claimantName.trim(), email: claimDraft.claimantEmail.trim() } };
    await persistLocalWorkspace({ ...localWorkspace, claims: [claim, ...localWorkspace.claims], auditLogs: [localAudit("LOCAL_CLAIM_CREATED", "claim", claim.id, { itemId: item.id }), ...localWorkspace.auditLogs] }, "Unverified claim review record saved locally. No identity check was performed.");
    setClaimDraft({ itemId: "", claimantName: "", claimantEmail: "", ownershipProof: "" });
  }

  async function saveLocalComplaint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!localWorkspace) return;
    const complaint: ComplaintRecord = { id: `local-complaint-${crypto.randomUUID()}`, subject: complaintDraft.subject.trim(), category: complaintDraft.category, description: complaintDraft.description.trim(), status: "OPEN", priority: complaintDraft.priority, adminNote: null, createdAt: new Date().toISOString(), resolvedAt: null, user: { id: "local-admin", name: "Local administrator", email: "admin@foundly.local" } };
    await persistLocalWorkspace({ ...localWorkspace, complaints: [complaint, ...localWorkspace.complaints], auditLogs: [localAudit("LOCAL_COMPLAINT_CREATED", "complaint", complaint.id, {}), ...localWorkspace.auditLogs] }, "Complaint case recorded locally.");
    setComplaintDraft({ subject: "", category: "ITEM", description: "", priority: "NORMAL" });
  }

  async function saveLocalAutomation() {
    if (!localWorkspace) return;
    const days = Math.max(1, Math.min(365, Number(reminderDays) || 30));
    setReminderDays(days);
    const interval = Math.max(1, Math.min(999, Number(newsletterInterval) || 1));
    const nextRunAt = newsletterEnabled ? nextNewsletterRun(new Date(), interval, newsletterUnit).toISOString() : null;
    setNewsletterInterval(interval);
    const safeSupportDays = Math.max(1, Math.min(30, Number(supportReplyDeadlineDays) || 7));
    const safeSupportReminders = supportReminderCount === 1 ? 1 : 2;
    setSupportReplyDeadlineDays(safeSupportDays);
    setSupportReminderCount(safeSupportReminders);
    const automation = { ...localWorkspace.automation, remindersEnabled, reminderDays: days, supportReplyDeadlineDays: safeSupportDays, supportReminderCount: safeSupportReminders, newsletterEnabled, newsletterInterval: interval, newsletterUnit, newsletterNextRunAt: nextRunAt };
    const settings = { ...localWorkspace.settings, unclaimedReminderEnabled: remindersEnabled, unclaimedReminderDays: days, supportReplyDeadlineDays: safeSupportDays, supportReminderCount: safeSupportReminders, newsletterEnabled, newsletterInterval: interval, newsletterUnit, newsletterNextRunAt: nextRunAt };
    const updatedWorkspace = { ...localWorkspace, automation, settings, auditLogs: [localAudit("LOCAL_NEWSLETTER_SCHEDULE_UPDATED", "newsletter", null, { enabled: newsletterEnabled, interval, unit: newsletterUnit, nextRunAt }), ...localWorkspace.auditLogs] };
    localWorkspaceRef.current = updatedWorkspace;
    await persistLocalWorkspace(updatedWorkspace, newsletterEnabled ? `Newsletter schedule saved: ${newsletterIntervalLabel(interval, newsletterUnit)}. Next send ${dateTimeLabel(nextRunAt!)}.` : "Newsletter schedule saved and disabled. No automatic emails will be sent.");
  }

  async function toggleLocalNewsletter(enabled: boolean) {
    setNewsletterEnabled(enabled);
    const workspace = localWorkspaceRef.current ?? localWorkspace;
    if (!workspace) return;
    const interval = Math.max(1, Math.min(999, Number(newsletterInterval) || 1));
    const nextRunAt = enabled ? nextNewsletterRun(new Date(), interval, newsletterUnit).toISOString() : null;
    const automation = { ...workspace.automation, newsletterEnabled: enabled, newsletterInterval: interval, newsletterUnit, newsletterNextRunAt: nextRunAt };
    const settings = { ...workspace.settings, newsletterEnabled: enabled, newsletterInterval: interval, newsletterUnit, newsletterNextRunAt: nextRunAt };
    const message = enabled ? `Newsletter automation enabled. First send ${dateTimeLabel(nextRunAt!)}.` : "Newsletter automation disabled immediately. No further scheduled email will be sent.";
    const updatedWorkspace = { ...workspace, automation, settings, auditLogs: [localAudit("LOCAL_NEWSLETTER_SCHEDULE_TOGGLED", "newsletter", null, { enabled, interval, unit: newsletterUnit, nextRunAt }), ...workspace.auditLogs] };
    localWorkspaceRef.current = updatedWorkspace;
    await persistLocalWorkspace(updatedWorkspace, message);
  }

  async function runLocalReminders() {
    if (!localWorkspace || !data?.localMode) return;
    const agedItems = data.items.filter((item) => item.type === "LOST" && !item.hasApprovedClaim && item.ageDays >= reminderDays);
    const notices = agedItems.map((item) => ({ id: `local-reminder-${crypto.randomUUID()}`, channel: "IN_APP", status: "LOCAL_SAVED", destination: item.reporter?.email ?? "admin@foundly.local", template: "UNCLAIMED_REMINDER", title: `Unclaimed item: ${item.title}`, message: `This lost-item report is ${item.ageDays} days old. Review its status in Foundly.`, href: null, readAt: null, sentAt: null, createdAt: new Date().toISOString(), user: { name: item.reporter?.name ?? "Local administrator", email: item.reporter?.email ?? "admin@foundly.local" } }));
    const now = new Date().toISOString();
    const deliveries = await Promise.all(agedItems.map((item) => sendLocalAdminEmail(item.reporter?.email ?? "", `Reminder: your lost-item report is ${item.ageDays} days old`, `Your report “${item.title}” is still marked ${item.status.replaceAll("_", " ")}. Sign in to update it if the item has been recovered.`)));
    const emailNotices = agedItems.map((item, index) => localAdminEmailLog(item.reporter?.email ?? "", item.reporter?.name ?? null, `Reminder: your lost-item report is ${item.ageDays} days old`, `Your report “${item.title}” is still marked ${item.status.replaceAll("_", " ")}. Sign in to update it if the item has been recovered.`, deliveries[index], "UNCLAIMED_REMINDER", now));
    const sent = deliveries.filter((delivery) => delivery.sent).length;
    const failed = deliveries.filter((delivery) => delivery.status === "FAILED").length;
    const skipped = deliveries.filter((delivery) => delivery.status === "SKIPPED").length;
    await persistLocalWorkspace({ ...localWorkspace, notifications: [...emailNotices, ...notices, ...localWorkspace.notifications], settings: { ...localWorkspace.settings, lastReminderRunAt: now }, auditLogs: [localAudit("LOCAL_REMINDERS_RUN", "item", null, { count: notices.length, reminderDays, emailStatuses: deliveries.map((delivery) => delivery.status) }), ...localWorkspace.auditLogs] }, `Recorded ${notices.length} local reminder(s). Emails: ${sent} sent, ${failed} failed, ${skipped} skipped.${deliveries.find((delivery) => delivery.reason)?.reason ? ` ${deliveries.find((delivery) => delivery.reason)?.reason}` : ""}`);
  }

  async function clearLocalWorkspace() {
    if (!window.confirm("Delete all locally stored registrations, item reports, admin messages, courier drafts, and audit records from this browser? This cannot be undone.")) return;
    const drafts = await listLocalDrafts();
    await Promise.all(drafts.map((draft) => deleteLocalDraft(draft.id)));
    notifySuccess("All local records were deleted from this browser.");
    window.location.reload();
  }

  function exportLocalAudit() {
    const content = JSON.stringify({ exportedAt: new Date().toISOString(), mode: "LOCAL_BROWSER_PREVIEW", auditLogs: localWorkspace?.auditLogs ?? [], messages: localWorkspace?.messages ?? [], automation: localWorkspace?.automation ?? {} }, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `foundly-local-audit-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url);
  }

  async function exportLocalAuditPdf() {
    if (!data?.localMode) return;
    const workspace = localWorkspaceRef.current && localWorkspace ? localWorkspace : localWorkspaceFrom(data);
    const countBy = <T,>(rows: T[], key: (row: T) => string) => {
      const counts = new Map<string, number>();
      rows.forEach((row) => counts.set(key(row), (counts.get(key(row)) ?? 0) + 1));
      return [...counts].map(([label, value]) => ({ label, value }));
    };
    const safeDate = (value: string | null | undefined) => value ? `${formatISTDateTime(value, { dateStyle: "medium", timeStyle: "short" })} IST` : "--";
    const ledger = (title: string, subtitle: string, columns: string[], _widths: number[], rows: AuditLedger["rows"], pages: number, tone: AuditLedger["tone"] = "purple"): AuditLedger => ({
      title, subtitle, columns, rows: rows.slice(0, pages * 20), pages, tone,
    });
    const localItems = data.items;
    const localUsers = data.users;
    const localMatches = data.matches;
    const localClaims = data.claims;
    const localComplaints = data.complaints;
    const localMessages = workspace.messages;
    const localNotifications = data.notifications;
    const localDispatches = data.dispatches;
    const localTelemetry = data.telemetry;
    const localHeartbeats = data.heartbeats;
    const localAuditLogs = workspace.auditLogs;
    const ledgers: AuditLedger[] = [
      ledger("Local item report ledger", "Lost and found report drafts in this browser", ["Reported", "Type", "Item", "Category", "Status", "Reporter"], [88, 48, 111, 76, 88, 104], localItems.map((row) => [safeDate(row.createdAt), row.type, row.title, row.category, row.status, row.reporter?.name || "Local member"]), 16),
      ledger("Local member ledger", "Browser-local account summaries", ["Joined", "Member", "Role", "Account", "Health", "Last login"], [78, 131, 48, 85, 54, 119], localUsers.map((row) => [safeDate(row.createdAt), row.name || "Name not supplied", row.role, row.accountStatus, String(row.riskScore) + "%", safeDate(row.lastLoginAt)]), 10, "green"),
      ledger("Local match ledger", "Candidate matches in the local dashboard", ["Created", "Lost item", "Found item", "Score", "Status"], [88, 132, 132, 55, 108], localMatches.map((row) => [safeDate(row.createdAt), row.lostItem.title, row.foundItem.title, String(Math.round(row.confidence * 100)) + "%", row.status]), 6),
      ledger("Local claim ledger", "Claim status summaries; private proof is excluded", ["Created", "Item", "Claimant", "Status", "Face check"], [78, 124, 116, 98, 99], localClaims.map((row) => [safeDate(row.createdAt), row.item.title, row.claimant?.name || "Local member", row.status, row.faceVerifiedAt ? "Preview checked" : "Not checked"]), 6, "amber"),
      ledger("Local complaint ledger", "Complaint review summaries", ["Opened", "Subject", "Category", "Priority", "Status", "Member"], [78, 125, 65, 61, 75, 111], localComplaints.map((row) => [safeDate(row.createdAt), row.subject, row.category, row.priority, row.status, row.user?.name || "Local member"]), 8, "red"),
      ledger("Local support message ledger", "Message subjects, deadlines, and closure states; message bodies excluded", ["Created", "Subject", "Member", "Status", "Due", "Closed"], [78, 113, 108, 68, 96, 52], localMessages.map((row) => [safeDate(row.createdAt), row.subject, row.userName, row.status, safeDate(row.dueAt), safeDate(row.closedAt)]), 6, "amber"),
      ledger("Local notification ledger", "Browser-local notification event metadata", ["Created", "Recipient", "Channel", "Template", "Status", "Sent"], [78, 103, 58, 103, 73, 100], localNotifications.map((row) => [safeDate(row.createdAt), row.user?.name || "Local member", row.channel, row.template, row.status, safeDate(row.sentAt)]), 8, "green"),
      ledger("Local dispatch ledger", "Preview courier routes; no carrier booking is implied", ["Created", "Tracking", "Item", "Mode", "Status", "Partner"], [78, 91, 112, 70, 81, 83], localDispatches.map((row) => [safeDate(row.createdAt), row.trackingCode, row.claim.item.title, row.mode, row.status, row.courierCompanySnapshot || "Unassigned"]), 5),
      ledger("Local account health ledger", "Profile risk score and account state summary", ["Member", "Role", "Health", "Band", "Account", "Password"], [125, 47, 54, 61, 105, 123], localUsers.map((row) => [row.name || "Name not supplied", row.role, String(row.riskScore) + "%", row.riskBand, row.accountStatus, row.passwordExpired ? "Overdue" : "Current"]), 4, "red"),
      ledger("Local session activity ledger", "Browser-local session/device metadata only", ["Recorded", "Member", "Device", "Record"], [106, 139, 164, 106], localTelemetry.map((row) => [safeDate(row.recordedAt), row.user.name || "Local administrator", row.deviceLabel, row.id.slice(-12)]), 2),
      ledger("Local service availability ledger", "Availability samples available to this browser", ["Recorded", "Status", "Uptime", "Downtime", "Record"], [124, 91, 91, 91, 118], localHeartbeats.map((row) => [safeDate(row.recordedAt), row.status, String(row.uptimeSeconds) + "s", String(row.downtimeSeconds) + "s", row.id.slice(-12)]), 2, "green"),
      ledger("Local administrator audit trail", "Recorded local actions; private detail payloads excluded", ["Recorded", "Administrator", "Action", "Target", "Record ID"], [96, 105, 140, 75, 99], localAuditLogs.map((row) => [safeDate(row.createdAt), row.actor?.name || "Local administrator", row.action, row.targetType, row.targetId || "--"]), 16),
    ];
    const chartRows = (rows: Array<{ label: string; value: number }>, kind: AuditChart["kind"], tones?: Record<string, AuditChart["rows"][number]["tone"]>) =>
      rows.map((row) => ({ ...row, tone: tones?.[row.label] || "purple" as const }));
    const counts = (rows: Array<{ status: string }>) => countBy(rows, (row) => row.status.replaceAll("_", " "));
    const itemStatuses = data.itemStatuses.map((row) => ({ label: row.status.replaceAll("_", " "), value: row.count }));
    const complaintStatuses = countBy(localComplaints, (row) => row.status.replaceAll("_", " "));
    const complaintPriorities = countBy(localComplaints.filter((row) => !["RESOLVED", "REJECTED", "CLOSED"].includes(row.status)), (row) => row.priority);
    const emailStatuses = countBy(localNotifications.filter((row) => row.channel === "EMAIL"), (row) => row.status);
    const accountStatuses = countBy(localUsers, (row) => row.accountStatus);
    const overview: AuditInsightPage[] = [
      {
        title: "Local data coverage", subtitle: "Totals and newest detail rows held in this browser workspace.",
        paragraphs: ["This report is generated from the signed-in browser preview. It does not read or represent a live database snapshot."],
        table: { columns: ["DATASET", "RECORDS", "SOURCE"], rows: [
          ["Members", localUsers.length, "This browser"], ["Item reports", localItems.length, "This browser"],
          ["Candidate matches", localMatches.length, "This browser"], ["Claims", localClaims.length, "This browser"],
          ["Complaints", localComplaints.length, "This browser"], ["Support messages", localMessages.length, "This browser"],
          ["Notifications", localNotifications.length, "This browser"], ["Dispatches", localDispatches.length, "This browser"],
          ["Session samples", localTelemetry.length, "This browser"], ["Availability samples", localHeartbeats.length, "This browser"],
          ["Administrator actions", localAuditLogs.length, "This browser"],
        ] },
      },
      {
        title: "Item recovery distribution", subtitle: "Lost and found preview reports grouped by current status.",
        paragraphs: ["Open report counts are shown separately from returned or closed records."],
        charts: [{ title: "Items by report status", kind: "bar", rows: chartRows(itemStatuses, "bar", { RETURNED: "green", CLOSED: "gray", SEARCHING: "purple", MATCHED: "blue" }) }],
      },
      {
        title: "Complaint service levels", subtitle: "Complaint states and current priority distribution.",
        charts: [
          { title: "Complaints by status", kind: "pie", rows: chartRows(complaintStatuses, "pie", { RESOLVED: "green", CLOSED: "gray", OPEN: "blue", REVIEW: "amber" }) },
          { title: "Complaint priority", kind: "bar", rows: chartRows(complaintPriorities, "bar", { HIGH: "red", URGENT: "red", MEDIUM: "amber", LOW: "green" }) },
        ],
      },
      {
        title: "Notification delivery health", subtitle: "Email status and local automation schedule.",
        charts: [{ title: "Email events by status", kind: "pie", rows: chartRows(emailStatuses, "pie", { SENT: "green", FAILED: "red", NOT_CONFIGURED: "amber", QUEUED: "blue" }) }],
        paragraphs: [
          "Newsletter automation: " + (workspace.automation.newsletterEnabled ? "ON" : "OFF"),
          "Newsletter frequency: every " + workspace.automation.newsletterInterval + " " + workspace.automation.newsletterUnit.toLowerCase(),
          "Next local newsletter: " + safeDate(workspace.automation.newsletterNextRunAt),
          "Unclaimed item reminders: " + (workspace.settings.unclaimedReminderEnabled ? "ON" : "OFF") + " / every " + workspace.settings.unclaimedReminderDays + " days",
          "Browser-local scheduled tasks run only while the dashboard remains open.",
        ],
      },
      {
        title: "Recent member and item activity", subtitle: "Monthly item reports and completed returns from the dashboard activity chart.",
        charts: [
          { title: "Reports by month", kind: "bar", rows: data.activity.map((row) => ({ label: row.month, value: row.reports, tone: "purple" as const })) },
          { title: "Returns by month", kind: "bar", rows: data.activity.map((row) => ({ label: row.month, value: row.returned, tone: "green" as const })) },
        ],
      },
      {
        title: "Claims and candidate matches", subtitle: "Status distribution across the browser-local match and claim records.",
        charts: [
          { title: "Candidate matches by status", kind: "pie", rows: chartRows(counts(localMatches), "pie") },
          { title: "Claims by status", kind: "bar", rows: chartRows(counts(localClaims), "bar") },
        ],
      },
      {
        title: "Account and service controls", subtitle: "Account health and operational preview metrics.",
        metrics: [
          { label: "Members", value: localUsers.length, note: "Browser preview" },
          { label: "Open complaints", value: localComplaints.filter((row) => !["RESOLVED", "REJECTED", "CLOSED"].includes(row.status)).length, note: "Current local cases" },
          { label: "Audit actions", value: localAuditLogs.length, note: "This browser" },
          { label: "Sessions", value: localTelemetry.length, note: "Local samples" },
          { label: "Health checks", value: localHeartbeats.length, note: "Local samples" },
          { label: "Dispatches", value: localDispatches.length, note: "Preview routes" },
        ],
        charts: [{ title: "Local accounts by state", kind: "bar", rows: chartRows(accountStatuses, "bar", { ACTIVE: "green", HOLD: "amber", FROZEN: "red", BLOCKED: "red" }) }],
      },
      {
        title: "Local data boundaries", subtitle: "How to interpret the browser-only report.",
        paragraphs: [
          "All included values come from the local preview records available in this signed-in browser.",
          "This PDF is not a live server audit and does not include records from other devices or browsers.",
          "Sensitive authentication material, private OCR, claim answers, private address details, signatures, and raw IP addresses are excluded.",
          "Detailed ledger rows are capped at the stated page capacity; overview totals use the records supplied by this dashboard.",
          "Newsletter frequency: every " + workspace.automation.newsletterInterval + " " + workspace.automation.newsletterUnit.toLowerCase(),
          "Reminder frequency: every " + workspace.settings.unclaimedReminderDays + " days",
          "Generated: " + new Date().toISOString(),
        ],
      },
    ];
    const metrics = [
      { label: "Members", value: localUsers.length, note: "Browser preview" },
      { label: "Item reports", value: localItems.length, note: "Saved report drafts" },
      { label: "Matches", value: localMatches.length, note: "Local candidates" },
      { label: "Claims", value: localClaims.length, note: "Preview claims" },
      { label: "Complaints", value: localComplaints.length, note: "Local cases" },
      { label: "Audit actions", value: localAuditLogs.length, note: "This browser" },
    ];
    try {
      setActionMessage("Compiling the 100-page audit from LaTeX. The first compile may take longer while Tectonic prepares its typesetting bundle.");
      const response = await fetch("/api/admin/audit-report/local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "LOCAL PREVIEW", generatedAt: new Date().toISOString(), preparedFor: "Local Administrator", metrics, overview, ledgers }),
        signal: AbortSignal.timeout(210000),
      });
      if (!response.ok) throw new Error(await response.text());
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "foundly-local-audit-latex-" + new Date().toISOString().slice(0, 10) + ".pdf";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setActionMessage("The 100-page local audit PDF was compiled by LaTeX and downloaded.");
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : "LaTeX could not compile the local audit PDF.");
    }
  }
  async function editLocalMember(user: AdminUser, fields: Record<string, string>) {
    const adminData = data;
    if (!adminData?.localMode) throw new Error("This profile is not part of the local browser workspace.");
    const record = await getLocalDraft<Record<string, unknown>>(user.id);
    if (!record || record.kind !== "registration") throw new Error("The local registration record could not be found.");
    const payload = record.payload;
    const values = (payload.values && typeof payload.values === "object" ? payload.values : {}) as Record<string, unknown>;
    const changedFields = Object.keys(fields).filter((key) => String(values[key] ?? "") !== String(fields[key] ?? ""));
    if (!changedFields.length) { setActionMessage("No profile fields changed."); return; }
    const updates = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim() || null]));
    const updatedValues = { ...values, ...updates };
    await saveLocalDraft(user.id, "registration", { ...payload, localAccountActive: true, values: updatedValues });
    const changedName = changedFields.includes("name");
    const oldName = user.name || "Not provided";
    const newName = localText(updatedValues.name) || "Not provided";
    const emailTitle = changedName ? "Your Foundly name was updated" : "Your Foundly profile was updated";
    const nameChangeAcknowledgment = changedName ? buildNameChangeAcknowledgment({
      memberName: newName, previousName: oldName, requestedName: newName,
      status: "Approved - local administrator profile update",
      note: "A local administrator updated your Foundly profile name in this browser.",
    }) : null;
    const emailBody = nameChangeAcknowledgment
      ? `${nameChangeAcknowledgment.text}\n\n${nameChangeAcknowledgment.details.map((detail) => `${detail.label}: ${detail.value}`).join("\n")}\n\nSincerely,\n${nameChangeAcknowledgment.systemSignoff.name}\n${nameChangeAcknowledgment.systemSignoff.role}\n${nameChangeAcknowledgment.systemSignoff.note}`
      : `A Foundly administrator updated these profile fields: ${changedFields.join(", ")}. Sign in to review your contact details. Private address values are not included in this email.`;
    const updatedEmail = localText(updatedValues.email).trim().toLowerCase();
    const recipients = [...new Set([user.email.toLowerCase(), updatedEmail].filter(Boolean))];
    setData((current) => current ? { ...current, users: current.users.map((row) => row.id === user.id ? { ...row, ...updatedValues } as AdminUser : row) } : current);
    setActionMessage(changedName ? "Name updated and saved in this browser. Sending confirmation email and PDF…" : "Profile updated and saved in this browser. Sending email notification…");

    void (async () => {
      const signatureBase64 = changedName ? await localProfileSignatureBase64(payload) : undefined;
      const profilePhotoBase64 = changedName ? await localProfilePhotoBase64(payload) : undefined;
      const deliveries = await Promise.all(recipients.map((recipient) => sendLocalAdminEmail(
        recipient,
        emailTitle,
        emailBody,
        changedFields,
        changedName ? { previousName: oldName, requestedName: newName, signatureBase64, profilePhotoBase64 } : undefined,
        recipient === updatedEmail ? newName : oldName,
      )));
      const now = new Date().toISOString();
      const emailLogs = recipients.map((recipient, index) => localAdminEmailLog(recipient, recipient === updatedEmail ? newName : user.name, emailTitle, emailBody, deliveries[index], changedName ? "LOCAL_NAME_UPDATED" : "ADMIN_UPDATED_ACCOUNT", now));
      const savedWorkspace = await getLocalDraft<Partial<LocalAdminWorkspace>>("admin-workspace");
      const nextWorkspace = localWorkspaceFrom(adminData, savedWorkspace?.payload);
      const sent = deliveries.filter((delivery) => delivery.sent).length;
      const failed = deliveries.filter((delivery) => delivery.status === "FAILED").length;
      const skipped = deliveries.filter((delivery) => delivery.status === "SKIPPED").length;
      const mailSummary = `${sent} email(s) sent; ${failed} failed; ${skipped} skipped.`;
      await persistLocalWorkspace({ ...nextWorkspace, notifications: [...emailLogs, ...nextWorkspace.notifications], auditLogs: [localAudit("LOCAL_MEMBER_UPDATED", "member", user.id, { fields: changedFields, emailStatus: deliveries.map((delivery) => delivery.status) }), ...nextWorkspace.auditLogs] }, `Profile saved locally. ${mailSummary} ${deliveries.find((delivery) => delivery.reason)?.reason ?? ""}`.trim());
    })().catch((error) => setActionMessage(`Profile saved locally, but the email update failed: ${error instanceof Error ? error.message : "mail service unavailable"}`));
  }

  async function downloadMemberPdf(user: AdminUser) {
    if (!data?.localMode) return;
    try {
      const record = await getLocalDraft<LocalRegistrationPayload>(user.id);
      if (!record || record.kind !== "registration") throw new Error("This member has no local registration receipt to download.");
      await downloadLocalRegistrationPdf(record);
      setActionMessage(`Registration receipt downloaded for ${user.name || user.email}.`);
    } catch (cause) { setActionMessage(cause instanceof Error ? cause.message : "Could not prepare this local registration PDF."); }
  }

  async function deleteLocalMember(user: AdminUser) {
    const adminData = data;
    if (!adminData?.localMode) return;
    if (!window.confirm(`Delete the local registration draft for ${user.name || user.email}?`)) return;
    const email = user.email.toLowerCase();
    const deletionDelivery = await sendLocalAdminEmail(email, "Your Foundly local account was deleted", "An administrator deleted your local Foundly preview profile and its browser records.");
    const drafts = await listLocalDrafts();
    await Promise.all(drafts.filter((draft) => draft.id === user.id
      || (draft.kind === "registration" && localText((((draft.payload as LocalPayload).values as Record<string, unknown> | undefined)?.email)).toLowerCase() === email)
      || (draft.kind === "item-report" && localText((draft.payload as LocalPayload).reporterEmail).toLowerCase() === email)
      || (draft.kind === "user-complaint" && localText((draft.payload as LocalPayload).userEmail).toLowerCase() === email)
      || (draft.kind === "user-claim" && localText((draft.payload as LocalPayload).claimantEmail).toLowerCase() === email)).map((draft) => deleteLocalDraft(draft.id)));
    await deleteLocalCredential(user.email);
    const workspace = localWorkspace ?? localWorkspaceFrom(adminData);
    await persistLocalWorkspace({ ...workspace, messages: workspace.messages.filter((row) => row.userEmail.toLowerCase() !== email), notifications: workspace.notifications.filter((row) => row.destination.toLowerCase() !== email && row.user.email.toLowerCase() !== email), complaints: workspace.complaints.filter((row) => row.user?.email?.toLowerCase() !== email), claims: workspace.claims.filter((row) => row.claimant?.email?.toLowerCase() !== email), agreements: workspace.agreements.filter((row) => row.giverEmailSnapshot.toLowerCase() !== email && row.receiverEmailSnapshot.toLowerCase() !== email), dispatches: workspace.dispatches.filter((row) => row.claim.claimant?.email?.toLowerCase() !== email), auditLogs: [localAudit("LOCAL_MEMBER_DELETED", "member", user.id, { emailStatus: deletionDelivery.status }), ...workspace.auditLogs] }, `Member account and records deleted locally. Email ${deletionDelivery.status.toLowerCase()}.${deletionDelivery.reason ? ` ${deletionDelivery.reason}` : ""}`);
    setData((current) => current ? { ...current, users: current.users.filter((row) => row.id !== user.id) } : current);
  }

  async function toggleLocalMemberHold(user: AdminUser) {
    if (!localWorkspace) return;
    const profileRecord = await getLocalDraft<LocalPayload>(user.id);
    const hold = user.accountStatus !== "LOCAL_HOLD";
    const restoredStatus = profileRecord?.payload.localAccountActive === true ? "LOCAL_ACTIVE" : "LOCAL_DRAFT";
    const overrides = { ...localWorkspace.accountOverrides, [user.id]: { ...localWorkspace.accountOverrides[user.id], accountStatus: hold ? "LOCAL_HOLD" : restoredStatus, riskScore: hold ? 20 : 100, riskBand: hold ? "red" : "green" } };
    const title = hold ? "Your Foundly account was placed on hold" : "Your Foundly account hold was removed";
    const body = hold ? "An administrator placed your local preview account on hold. Contact the Foundly administrator for details." : "An administrator restored access to your local preview account.";
    const delivery = await sendLocalAdminEmail(user.email, title, body);
    const now = new Date().toISOString();
    const emailLog = localAdminEmailLog(user.email, user.name, title, body, delivery, hold ? "LOCAL_ACCOUNT_HOLD" : "LOCAL_ACCOUNT_RESTORED", now);
    await persistLocalWorkspace({ ...localWorkspace, accountOverrides: overrides, notifications: [emailLog, ...localWorkspace.notifications], auditLogs: [localAudit(hold ? "LOCAL_ACCOUNT_HOLD" : "LOCAL_ACCOUNT_RESTORED", "member", user.id, { emailStatus: delivery.status }), ...localWorkspace.auditLogs] }, `${hold ? "Local account access marked on hold." : "Local account hold removed."} Email ${delivery.status.toLowerCase()}.${delivery.reason ? ` ${delivery.reason}` : ""}`);
  }

  async function queueLocalRoute(agreement: AdminAgreement) {
    if (!localWorkspace || !data?.localMode) return;
    const lost = data.items.find((item) => item.title === agreement.lostItemTitleSnapshot && item.type === "LOST");
    const found = data.items.find((item) => item.title === agreement.foundItemTitleSnapshot && item.type === "FOUND");
    if (!lost || !found) { setActionMessage("The reports linked to this local handoff are no longer available."); return; }
    const now = new Date().toISOString();
    const candidates = [...localWorkspace.couriers].filter((row) => row.isActive).sort((a, b) => a.routingRank - b.routingRank || b.rating - a.rating).slice(0, 5).map(({ id, name, company, routingRank, rating }) => ({ id, name, company, routingRank, rating }));
    const row: AdminDispatch = { id: `local-dispatch-${crypto.randomUUID()}`, mode: "LOCAL_ROUTE_PREVIEW", status: "LOCAL_ROUTE_DRAFT", distanceM: null, trackingCode: `LOCAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, courierCandidates: candidates, courierNameSnapshot: null, courierCompanySnapshot: null, courierEmailSnapshot: null, courierPhoneSnapshot: null, courierAddressSnapshot: null, pickupNameSnapshot: agreement.giverNameSnapshot, pickupAddressSnapshot: found.locationLabel || "Location not supplied", deliveryNameSnapshot: agreement.receiverNameSnapshot, deliveryAddressSnapshot: lost.locationLabel || "Location not supplied", createdAt: now, dispatchedAt: null, deliveredAt: null, adminNote: "Preview record only. No courier was assigned or contacted.", statusEvents: [{ id: `local-status-${crypto.randomUUID()}`, status: "LOCAL_ROUTE_DRAFT", note: "Created in browser-only preview.", createdAt: now }], claim: { id: agreement.id, status: agreement.status, item: { title: found.title }, match: { lostItem: { title: lost.title } }, claimant: { name: agreement.receiverNameSnapshot, email: agreement.receiverEmailSnapshot } } };
    await persistLocalWorkspace({ ...localWorkspace, dispatches: [row, ...localWorkspace.dispatches], auditLogs: [localAudit("LOCAL_ROUTE_DRAFT_CREATED", "dispatch", row.id, { candidates: candidates.length }), ...localWorkspace.auditLogs] }, "Local courier route preview created. It is not an actual shipment.");
  }

  return <div className="dashboard-page admin-page">
    <DashboardSidebar name="Admin console" email="Authorized administrator" admin activeAdminLabel={tab} onAdminNavigate={navigateAdmin} />
    <main className="dashboard-main" id="admin-overview">
      <div className="dashboard-topbar"><div className="dashboard-crumb">Foundly <span> / </span><strong>Admin console</strong></div><div className="dashboard-top-actions"><DigitalClock /><span className="dashboard-role-pill">SYSTEM ADMIN</span><Link className="button button-light" href="/">View home <ArrowRight size={13} /></Link><SignOut compact mobileOnly /></div></div>
      <section className="dashboard-panel connectivity-overview-panel" aria-label="Current connectivity status"><div className="dashboard-panel-heading"><div><h2>Current connectivity</h2><p>Download speed and Foundly service response</p></div><Activity size={16} color="#7967dc" /></div><ConnectivityStatus /></section>
      <div className="dashboard-heading"><div><span className="section-kicker">{tab === "Weather" ? "LOCAL CONDITIONS" : "OPERATIONS & COMMUNITY HEALTH"}</span><h1>{tab === "Weather" ? "Current weather" : "Admin overview"}</h1><p>{tab === "Weather" ? "Live weather based on the administrator device location." : "Monitor accounts, reports, matches, claims, and delivery activity."}</p></div></div>
      {data.localMode && <div className="dashboard-local-mode-banner"><ShieldCheck size={15} /><span><strong>Local preview mode.</strong> Registrations, reports, admin notes, notifications, couriers, and audit changes save in this browser. Email/SMS, real courier dispatch, identity verification, and server telemetry need their connected services.</span></div>}
      <AdminWorkAlerts waitingReplies={data.summary.pendingSupport} pendingComplaints={data.summary.pendingComplaints} pendingNameReviews={pendingNameReviews} urgentComplaints={data.complaints.filter((complaint) => !["RESOLVED", "REJECTED", "CLOSED"].includes(complaint.status) && ["HIGH", "URGENT"].includes(complaint.priority)).length} overdueAdminReplies={data.summary.overdueAdminReplies} onReview={() => navigateAdmin(data.summary.pendingSupport > 0 ? "Messages" : data.summary.pendingComplaints > 0 ? "Complaints" : "Security")} />
      <nav className="admin-tabs" id="admin-tabs" aria-label="Admin data sections">{tabNames.map((name) => { const pendingCount = adminReviewTabCounts[name] ?? 0; return <button key={name} className={`admin-tab ${tab === name ? "active" : ""}`} onClick={() => navigateAdmin(name)}>{name}{pendingCount > 0 && <span className="admin-tab-pending-count" aria-label={`${pendingCount} pending items`}>{pendingCount > 99 ? "99+" : pendingCount}</span>}</button>; })}</nav>

      {tab === "Weather" && <section id="admin-weather"><WeatherPanel /></section>}

      {tab === "Downloads" && <section className="dashboard-panel dashboard-wide-panel admin-downloads-panel" id="admin-downloads">
        <div className="dashboard-panel-heading"><div><span className="section-kicker">REPORT CENTER</span><h2>Administrator downloads</h2><p>Export a fresh, access-controlled snapshot of Foundly operations.</p></div><ArrowDownToLine size={18} color="#7967dc" /></div>
        <div className="admin-download-grid">
          <article className="admin-download-card admin-download-featured"><div className="admin-download-card-icon"><FileSearch size={19} /></div><span className="admin-download-tag">{data.localMode ? "LOCAL PREVIEW · LATEX" : "LIVE DATABASE · LATEX"}</span><h3>100-page LaTeX audit report</h3><p>{data.localMode ? "A LaTeX-compiled report from saved records in this browser. It is marked as local preview and does not represent a live database audit." : "A professionally typeset LaTeX report with live totals, pie and bar charts, and expanded operational ledgers."}</p><div className="admin-download-meta"><span>{data.summary.users.toLocaleString("en-US")} members</span><span>{data.summary.items.toLocaleString("en-US")} item reports</span><span>{data.summary.pendingComplaints.toLocaleString("en-US")} open complaints</span></div>{data.localMode ? <button type="button" className="button button-primary" onClick={() => void exportLocalAuditPdf()}><ArrowDownToLine size={13} /> Download LaTeX PDF</button> : <a className="button button-primary" href="/api/admin/audit-report"><ArrowDownToLine size={13} /> Download LaTeX PDF</a>}</article>
          <article className="admin-download-card"><div className="admin-download-card-icon"><ClipboardList size={19} /></div><span className="admin-download-tag">{data.localMode ? "BROWSER RECORDS" : "LIVE DATABASE"}</span><h3>{data.localMode ? "Local audit history" : "Audit CSV export"}</h3><p>{data.localMode ? "Local messages, notifications, report drafts, and administrator actions are included in the PDF export." : "Download a spreadsheet-friendly audit export with action, account risk, deadlines, and open lost-report records."}</p>{data.localMode ? <span className="status-badge pending">Included in local preview PDF</span> : <a className="button button-light" href="/api/admin/audit.csv"><ArrowDownToLine size={13} /> Download audit CSV</a>}</article>
          {!data.localMode && <article className="admin-download-card"><div className="admin-download-card-icon"><Activity size={19} /></div><span className="admin-download-tag">GENERATED ON REQUEST</span><h3>Fresh snapshot every time</h3><p>The PDF is generated when you click download. It reflects database records and statuses at that time, and is restricted to administrator sessions.</p><div className="admin-download-meta"><span>Generated <CurrentDateTime /></span><span>Private export</span></div></article>}
        </div>
        <p className="admin-download-note"><ShieldCheck size={13} /> The PDF excludes passwords, private OCR, ownership answers, exact home addresses, signatures, and raw IP addresses. Keep downloaded reports within authorized administration channels.</p>
      </section>}

      {tab === "Overview" ? <>
        <div className="dashboard-grid">{metricCards.map(([label, value, Icon, foot]) => <StatCard key={label} label={label} value={value} foot={foot} icon={Icon} />)}</div>
        <div className="dashboard-content-grid">
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Platform activity</h2><p>Report volume and completed returns · last six months</p></div><Activity size={16} color="#7967dc" /></div><ActivityChart points={data.activity} /></section>
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Report status</h2><p>Current workflow distribution</p></div><FileSearch size={16} color="#7967dc" /></div><div className="admin-status-grid">{data.itemStatuses.map((status) => <div className="admin-status-card" key={status.status}><span>{status.status.replaceAll("_", " ")}</span><strong>{status.count}</strong></div>)}</div><div className="profile-details" style={{ marginTop: 17 }}><div className="profile-detail"><span>Claims submitted</span><strong>{data.summary.claims}</strong></div><div className="profile-detail"><span>Notification records</span><strong>{data.summary.notifications}</strong></div></div></section>
        </div>
        <div className="dashboard-content-grid admin-recovery-graphs">
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Recovered vs pending</h2><p>Live share of all reports by current state</p></div><Heart size={15} color="#7967dc" /></div><RecoveryDonut returned={data.summary.returned} pending={data.summary.pendingRecovery} /></section>
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Pending recovery trend</h2><p>Still open, grouped by report month</p></div><Activity size={15} color="#7967dc" /></div><PendingRecoveryChart points={data.pendingByMonth} /></section>
        </div>
        <div className="dashboard-grid"><StatCard label="Complaints" value={data.summary.complaints} foot={`${data.summary.pendingComplaints} need action`} icon={FileSearch} /><StatCard label="Pending support" value={data.summary.pendingSupport} foot="Messages waiting for admin" icon={Send} /><StatCard label="Admin email replies" value={data.summary.emailResponses} foot="Replies recorded" icon={Bell} /><StatCard label="Recorded downtime gaps" value={data.heartbeats.filter((beat) => beat.downtimeSeconds > 0).length} foot="While monitoring was active" icon={Activity} /></div>
        <div className="dashboard-content-grid"><AdminResponseChart points={data.emailResponsesByMonth} /><section className="dashboard-panel"><div className="dashboard-panel-heading"><div><h2>Complaint priority</h2><p>Open cases across all members</p></div><FileSearch size={15} color="#7967dc" /></div><div className="admin-status-grid complaint-priority-grid"><div className="admin-status-card complaint-priority-open"><span>Open / review</span><strong>{data.summary.pendingComplaints}</strong></div><div className="admin-status-card complaint-priority-high"><span>High priority</span><strong>{data.complaints.filter((item) => item.priority !== "NORMAL" && !["RESOLVED", "REJECTED", "CLOSED"].includes(item.status)).length}</strong></div><div className="admin-status-card complaint-priority-resolved"><span>Resolved</span><strong>{data.complaints.filter((item) => item.status === "RESOLVED").length}</strong></div></div></section></div>
        <AdminLiveSystems initial={data.heartbeats} />
      </> : null}

      {tab === "Handoffs" && <section className="dashboard-panel dashboard-wide-panel handoff-create-panel"><div className="dashboard-panel-heading"><div><h2>Create a handoff agreement</h2><p>Connect an owner&apos;s lost report to a different member&apos;s found report. Both participants must sign.</p></div><ShieldCheck size={16} color="#7967dc" /></div>
        <div className="handoff-create-grid">
          <label className="auth-field">Lost report<select value={lostItemId} onChange={(event) => setLostItemId(event.target.value)}><option value="">Choose lost item…</option>{data.items.filter((item) => item.type === "LOST").map((item) => <option value={item.id} key={item.id}>{item.title} · {item.reporter?.name || item.reporter?.email}</option>)}</select></label>
          <label className="auth-field">Found report<select value={foundItemId} onChange={(event) => setFoundItemId(event.target.value)}><option value="">Choose found item…</option>{data.items.filter((item) => item.type === "FOUND" && item.reporter?.id !== data.items.find((candidate) => candidate.id === lostItemId)?.reporter?.id).map((item) => <option value={item.id} key={item.id}>{item.title} · {item.reporter?.name || item.reporter?.email}</option>)}</select></label>
          <label className="auth-field handoff-place-field">Handoff place (manual)<input value={handoffPlace} onChange={(event) => setHandoffPlace(event.target.value)} maxLength={200} placeholder="Public pickup place or meeting point" /></label>
          <button className="button button-primary" onClick={createHandoff} disabled={creatingAgreement || !lostItemId || !foundItemId}>{creatingAgreement ? "Creating…" : "Create record"} <ArrowRight size={13} /></button>
        </div>
        {actionMessage && <p className="auth-error" role="alert">{actionMessage}</p>}
      </section>}

      {tab === "Couriers" && <section className="dashboard-panel dashboard-wide-panel handoff-create-panel"><div className="dashboard-panel-heading"><div><h2>Add a courier partner</h2><p>Active partners are ranked and the best available of the top five receives each courier assignment.</p></div><Truck size={16} color="#7967dc" /></div>
        <div className="courier-provider-picker"><div><strong>Choose a courier provider</strong><small>Quick-fill a provider name, then enter its verified dispatch contact and office details to add it.</small></div><div className="courier-provider-options">{COURIER_PROVIDER_PRESETS.map((provider) => <button type="button" className={`courier-provider-option${courierDraft.company === provider ? " is-selected" : ""}`} aria-pressed={courierDraft.company === provider} key={provider} onClick={() => setCourierDraft((draft) => ({ ...draft, company: provider }))}>{provider}</button>)}</div></div>
        <p className={`courier-postal-status ${courierPostalLookup}`} aria-live="polite">{courierPostalLookup === "loading" ? "Looking up the city and region from postal code…" : courierPostalLookup === "found" ? "City found from postal code. Review the auto-filled state and country before saving." : courierPostalLookup === "empty" || courierPostalLookup === "error" ? "A city could not be verified for this postal code. Enter it manually." : "Enter a postal code to autofill the courier location."}</p>
        <form className="courier-form" onSubmit={saveCourier}>
          {([["name", "Courier contact name"], ["company", "Courier company"], ["email", "Dispatch email"], ["phone", "Phone"], ["addressLine1", "Office street address"], ["city", "City"], ["region", "State / region"], ["postalCode", "Postal code"], ["country", "Country"], ["routingRank", "Routing rank (1 is highest)"], ["rating", "Service rating (1“5)"]] as const).map(([key, label]) => <label className="auth-field" key={key}>{label}<input required value={courierDraft[key]} onChange={(event) => setCourierDraft((draft) => ({ ...draft, [key]: event.target.value }))} type={key === "email" ? "email" : key === "routingRank" || key === "rating" ? "number" : "text"} min={key === "routingRank" ? 1 : key === "rating" ? 1 : undefined} max={key === "routingRank" ? 999 : key === "rating" ? 5 : undefined} step={key === "rating" ? "0.1" : "1"} /></label>)}
          <button className="button button-primary" disabled={busy}><Plus size={14} /> Add courier partner</button>
        </form>
        {actionMessage && <p className="auth-error" role="alert">{actionMessage}</p>}
      </section>}

        {tab === "Notifications" && <section className="dashboard-panel dashboard-wide-panel handoff-create-panel"><div className="dashboard-panel-heading"><div><h2>Foundly community newsletter</h2><p>A ready-to-send official update with current service statistics and member registration activity.</p></div><Radio size={16} color="#7967dc" /></div>
        <div className="admin-status-grid email-tracking-summary"><div className="admin-status-card"><span>Email events recorded</span><strong>{emailTrackingRows.length}</strong></div><div className="admin-status-card"><span>Sent</span><strong>{emailSentCount}</strong></div><div className="admin-status-card"><span>Queued</span><strong>{emailQueuedCount}</strong></div><div className="admin-status-card"><span>Failed / not configured</span><strong>{emailFailedCount}</strong></div><div className="admin-status-card"><span>Latest SR · status</span><strong className="email-tracking-reference">{latestTrackedEmail ? `${emailReferenceLabel(latestTrackedEmail.title, latestTrackedEmail.message)} · ${latestTrackedEmail.status}` : "No email sent yet"}</strong></div></div>
        <p className="local-automation-note">The newsletter is generated from the latest dashboard data and personalized with each recipient’s name. Its subject and content are prepared for you.</p>
        <section className="newsletter-preview" aria-label="Newsletter email preview"><div className="newsletter-preview-heading"><span><strong>Foundly community impact</strong><small>Animated email banner, current metrics, and personalized 24-page PDF report</small></span><span className="newsletter-live-pill"><i /> Live preview</span></div><div className="newsletter-motion-banner" role="img" aria-label="Animated Foundly community report banner"><img className="newsletter-banner-art" src="/foundly-community-banner.png" alt="" /><div className="newsletter-banner-bars" aria-hidden="true">{[36, 62, 88, 54, 76, 100, 67, 92].map((height, index) => <i key={index} style={{ "--bar-height": `${height}%`, "--bar-delay": `${index * -0.14}s` } as React.CSSProperties} />)}</div><i className="newsletter-banner-orb" aria-hidden="true" /></div><div className="newsletter-preview-grid">{newsletterPreviewStats.map((stat) => <article className="newsletter-preview-stat" key={stat.label}><div><span>{stat.label}</span><strong>{stat.value.toLocaleString("en-US")}</strong></div><div className="newsletter-preview-track"><i style={{ width: `${stat.value === 0 ? 0 : Math.max(5, stat.value / newsletterMax * 100)}%` }} /></div></article>)}</div><div className="newsletter-registration-chart"><strong>New member registrations · last 6 months</strong><div>{newsletterRegistrationTrend.map((month) => <article key={month.label}><span>{month.value}</span><div><i style={{ height: `${month.value === 0 ? 3 : Math.max(7, month.value / newsletterTrendMax * 58)}px` }} /></div><small>{month.label}</small></article>)}</div></div><p>Every recipient receives the same current system totals, a personal greeting, and a unique service reference. The personalized 24-page PDF is attached to the email.</p></section>
        <form className="newsletter-send-form" onSubmit={sendBroadcast}>
          <label className="auth-field">Recipient list<select value={noticeDraft.audience} onChange={(event) => setNoticeDraft((draft) => ({ ...draft, audience: event.target.value, userId: event.target.value === "INDIVIDUAL" ? draft.userId : "" }))}><option value="USERS">All registered members · {data.users.filter(isRegisteredMember).length}</option><option value="INDIVIDUAL">One selected member</option></select></label>
          {noticeDraft.audience === "INDIVIDUAL" && <label className="auth-field">Select member<select required value={noticeDraft.userId} onChange={(event) => setNoticeDraft((draft) => ({ ...draft, userId: event.target.value }))}><option value="">Choose a member</option>{data.users.filter(isRegisteredMember).map((user) => <option key={user.id} value={user.id}>{user.name || user.email} · {user.email}{user.city ? ` · ${user.city}` : ""}</option>)}</select></label>}
          <div className="newsletter-send-actions"><button className="button button-primary" disabled={busy || (noticeDraft.audience === "INDIVIDUAL" && !noticeDraft.userId)}><Send size={14} /> {busy ? "Preparing newsletter…" : "Send newsletter"}</button>{data.localMode && localNewsletterRetryCount > 0 && <button type="button" className="button button-light" disabled={busy} onClick={() => void retryLocalNewsletterEmails()}><RefreshCw size={13} /> Retry {localNewsletterRetryCount} unsent email{localNewsletterRetryCount === 1 ? "" : "s"}</button>}</div>
        </form>
        {actionMessage && <p className="auth-error" role="alert">{actionMessage}</p>}
      </section>}

      {["Security", "Messages", "Automation"].includes(tab) && <div className="admin-control-stack" id="admin-controls">
        {tab === "Security" && <><AdminNameReviewPanel requests={data.nameChangeRequests} /><section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>Account risk overview</h2><p>Search members to inspect their risk signals and change account access.</p></div><ShieldCheck size={16} color="#7967dc" /></div><div className="admin-risk-summary">{data.users.filter(isRegisteredMember).map((user) => <article className="admin-risk-member" key={user.id}><div className={`admin-risk-score ${user.riskBand}`}><strong>{user.riskScore}</strong><small>%</small></div><div><strong>{user.name || user.email}</strong><span>{user.email}</span><small>{user.accountStatus} · {user.passwordExpired ? "Password overdue" : "Password current"} · {user.overdueReplies} overdue reply(s)</small></div>{!data.localMode ? <AdminMemberActions member={user} /> : <button className="button button-light small-action" onClick={() => void toggleLocalMemberHold(user)}>{user.accountStatus === "LOCAL_HOLD" ? "Restore local access" : "Place on local hold"}</button>}</article>)}{!data.users.some(isRegisteredMember) && <div className="empty-state">No member accounts to review.</div>}</div></section></>}
        {tab === "Messages" && (data.localMode ? <section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>Local message center</h2><p>Messages and deadlines are saved in this browser. Unanswered messages close automatically after their due time.</p></div><div className="admin-tools"><button className="button button-light small-action" type="button" onClick={() => navigateAdmin("Notifications")}>Bulk or individual email</button><Send size={16} color="#7967dc" /></div></div><form className="broadcast-form" onSubmit={(event) => void saveLocalMessage(event)}><label className="auth-field">Member<select value={messageDraft.userId} onChange={(event) => setMessageDraft((draft) => ({ ...draft, userId: event.target.value }))}><option value="">Local administrator / general record</option>{data.users.filter(isRegisteredMember).map((user) => <option value={user.id} key={user.id}>{user.name || user.email} · {user.email}</option>)}</select></label><label className="auth-field">Subject<input required maxLength={120} value={messageDraft.subject} onChange={(event) => setMessageDraft((draft) => ({ ...draft, subject: event.target.value }))} /></label><label className="auth-field">Message<textarea required minLength={4} maxLength={3000} value={messageDraft.body} onChange={(event) => setMessageDraft((draft) => ({ ...draft, body: event.target.value }))} /></label><button type="button" className="button button-light small-action" disabled={draftingMessage} onClick={() => void draftLocalMessage()}>{draftingMessage ? "Zerg is drafting…" : "Draft with Zerg"}</button><label className="auth-field">Reply deadline (default 7 days)<input type="datetime-local" value={messageDraft.dueAt} onChange={(event) => setMessageDraft((draft) => ({ ...draft, dueAt: event.target.value }))} /></label><button className="button button-primary"><Plus size={13} /> Save &amp; send if member selected</button></form><div className="complaint-list">{(localWorkspace?.messages ?? []).map((message) => <article key={message.id}><div><strong>{message.subject}</strong><span>{message.userName} · {message.userEmail} · due {dateTimeLabel(message.dueAt)}</span><small className="local-message-body">{message.body}</small><small>{message.status === "CLOSED" ? `Closed ${message.closedAt ? dateTimeLabel(message.closedAt) : ""} · ${message.closedBy || "system"}` : ""}</small></div><div><span className={`status-badge ${message.status === "OPEN" ? "pending" : "confirmed"}`}>{message.status === "REPLIED" ? "ADMIN REPLIED" : message.status}</span>{message.priority && <span className="support-priority-pill">HIGH PRIORITY</span>}{message.status !== "CLOSED" && !message.awaitingUserReply && <div className="local-message-reply"><textarea aria-label={`Reply to ${message.userName}`} placeholder="Write a local reply…" maxLength={3000} value={localReplyDrafts[message.id] ?? ""} onChange={(event) => setLocalReplyDrafts((drafts) => ({ ...drafts, [message.id]: event.target.value }))} /><button className="button button-light small-action" disabled={!localReplyDrafts[message.id]?.trim()} onClick={() => void replyToLocalMessage(message, localReplyDrafts[message.id] ?? "")}>Record reply</button></div>}{message.status !== "CLOSED" && <button className="button button-light small-action" onClick={() => void closeLocalMessage(message)}>Close &amp; record</button>}{message.status !== "CLOSED" && <button className="icon-button admin-delete" aria-label="Delete local message" onClick={() => localWorkspace && void persistLocalWorkspace({ ...localWorkspace, messages: localWorkspace.messages.filter((row) => row.id !== message.id), auditLogs: [localAudit("LOCAL_MESSAGE_DELETED", "message", message.id, {}), ...localWorkspace.auditLogs] }, "Message removed locally.")}><Trash2 size={13} /></button>}</div></article>)}{!localWorkspace?.messages.length && <div className="empty-state">No local messages yet. Use the form to create a review record.</div>}</div>{actionMessage && <p className="account-feedback" role="status">{actionMessage}</p>}</section> : <AdminMessageCenter users={data.users.filter(isRegisteredMember).map(({ id, name, email }) => ({ id, name, email }))} onBroadcast={() => navigateAdmin("Notifications")} />)}
        {tab === "Automation" && (data.localMode ? <section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>Local automation & audit</h2><p>Schedule community newsletters, configure item reminders, and export this browser&apos;s audit history.</p></div><Activity size={16} color="#7967dc" /></div><div className="newsletter-auto-settings"><div className="newsletter-auto-heading"><div><strong>Automated community newsletter</strong><small>Sends the current newsletter and professional PDF to every registered member email.</small></div><span className={`automation-state-pill ${newsletterEnabled ? "is-on" : ""}`}>{newsletterEnabled ? "ACTIVE" : "OFF"}</span></div><div className="newsletter-auto-controls"><label className="newsletter-schedule-toggle"><input type="checkbox" role="switch" checked={newsletterEnabled} onChange={(event) => void toggleLocalNewsletter(event.target.checked)} /><span className="newsletter-switch-track" aria-hidden="true"><i /></span><span>Enable automatic email</span></label><label className="newsletter-interval-field">Send every<input type="number" min={1} max={999} value={newsletterInterval} onChange={(event) => setNewsletterInterval(Number(event.target.value))} /></label><label className="newsletter-unit-field">Frequency<select value={newsletterUnit} onChange={(event) => setNewsletterUnit(event.target.value as NewsletterIntervalUnit)}><option value="SECOND">Seconds</option><option value="MINUTE">Minutes</option><option value="HOUR">Hours</option><option value="MONTH">Months</option></select></label></div><div className="newsletter-auto-meta"><span>Next send: {newsletterEnabled && localWorkspace?.automation.newsletterNextRunAt ? dateTimeLabel(localWorkspace.automation.newsletterNextRunAt) : "Set when saved"}</span><span>Last send: {localWorkspace?.automation.lastNewsletterRunAt ? dateTimeLabel(localWorkspace.automation.lastNewsletterRunAt) : "Never"}</span></div></div><div className="local-automation-settings"><label className="auth-field local-automation-field">Reminder schedule<input type="number" min={1} max={365} value={reminderDays} onChange={(event) => setReminderDays(Number(event.target.value))} /></label><label className="local-automation-toggle"><span><strong>Automatic reminders</strong><small>Enable reminder previews for aging reports</small></span><input type="checkbox" checked={remindersEnabled} onChange={(event) => setRemindersEnabled(event.target.checked)} /></label><label className="auth-field local-automation-field">Member reply deadline (days)<select value={supportReplyDeadlineDays} onChange={(event) => setSupportReplyDeadlineDays(Number(event.target.value))}><option value={1}>1 day</option><option value={2}>2 days</option><option value={3}>3 days</option><option value={5}>5 days</option><option value={7}>7 days</option><option value={10}>10 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select></label><label className="auth-field local-automation-field">Member reminders<select value={supportReminderCount} onChange={(event) => setSupportReminderCount(Number(event.target.value))}><option value={1}>1 reminder</option><option value={2}>2 reminders</option></select></label><div className="local-automation-actions"><button className="button button-primary" onClick={() => void saveLocalAutomation()}>Save automation settings</button><button className="button button-light" onClick={() => void runLocalReminders()}>Run reminder preview</button><button className="button button-light" onClick={exportLocalAudit}><ArrowDownToLine size={12} /> Export audit JSON</button></div><p className="local-automation-note">Local scheduled newsletters run while the admin dashboard is open. Closing this browser pauses local automation; database mode uses the protected server scheduler.</p><button className="button button-danger local-automation-delete" onClick={() => void clearLocalWorkspace()}><Trash2 size={13} /> Delete all local records</button></div>{actionMessage && <p className="account-feedback" role="status">{actionMessage}</p>}<div className="admin-status-grid" style={{ marginTop: 18 }}><div className="admin-status-card"><span>Local audit events</span><strong>{localWorkspace?.auditLogs.length ?? 0}</strong></div><div className="admin-status-card"><span>Reminder records</span><strong>{data.notifications.filter((row) => row.template === "UNCLAIMED_REMINDER").length}</strong></div><div className="admin-status-card"><span>Automation mode</span><strong>{newsletterEnabled ? "NEWSLETTER ON" : "OFF"}</strong></div></div></section> : <><AdminAutomationPanel settings={data.settings} lastRunAt={data.settings.lastMaintenanceRunAt} /><AdminDataControls /></>)}
      </div>}

      {tab === "Complaints" && <>{data.localMode && <section className="dashboard-panel dashboard-wide-panel"><div className="dashboard-panel-heading"><div><h2>Record a local case</h2><p>Use this for local-preview moderation notes. It is stored only in this browser.</p></div><FileSearch size={16} color="#7967dc" /></div><form className="complaint-form" onSubmit={(event) => void saveLocalComplaint(event)}><label>Subject<input required minLength={4} maxLength={120} value={complaintDraft.subject} onChange={(event) => setComplaintDraft((draft) => ({ ...draft, subject: event.target.value }))} /></label><label>Category<select value={complaintDraft.category} onChange={(event) => setComplaintDraft((draft) => ({ ...draft, category: event.target.value }))}><option value="ITEM">Item</option><option value="ACCOUNT">Account</option><option value="SAFETY">Safety</option><option value="DELIVERY">Delivery</option><option value="OTHER">Other</option></select></label><label>Priority<select value={complaintDraft.priority} onChange={(event) => setComplaintDraft((draft) => ({ ...draft, priority: event.target.value }))}><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></label><label className="complaint-description">Details<textarea required minLength={10} maxLength={4000} value={complaintDraft.description} onChange={(event) => setComplaintDraft((draft) => ({ ...draft, description: event.target.value }))} /></label><button className="button button-primary"><Plus size={13} /> Save local case</button></form>{actionMessage && <p className="account-feedback" role="status">{actionMessage}</p>}</section>}<AdminComplaintTable complaints={rows as ComplaintRecord[]} onSave={(id, update) => void adminMutation(`/api/admin/complaints/${id}`, "PATCH", update)} onDelete={data.localMode ? (id) => void adminMutation(`/api/admin/complaints/${id}`, "DELETE") : undefined} busy={busy} /></>}

      {!(["Security", "Messages", "Automation", "Complaints", "Downloads", "Weather"] as string[]).includes(tab) && <section className="dashboard-panel dashboard-wide-panel" id="admin-data">
        <div className="dashboard-panel-heading"><div><h2>{tab === "Overview" ? "Latest member registrations" : `${tab} data`}</h2><p>{tab === "Members" ? "Contact, address, profile media, and stored location" : tab === "Reports" ? "All item data and reporter associations" : tab === "Overview" ? "Newest accounts across the community" : `Latest ${tab.toLowerCase()} records`}</p></div><div className="admin-tools"><label className="admin-panel-search-wrap"><Search size={13} /><input className="admin-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search records" aria-label="Search admin data" /></label><button className="admin-export" onClick={exportCsv}><ArrowDownToLine size={12} /> Export CSV</button></div></div>
        {actionMessage && (tab === "Members" || tab === "Overview") && <p className="account-feedback" role="status">{actionMessage}</p>}
        <div className="table-wrap" key={tab}>
          {tab === "Overview" && <table className="data-table admin-member-table admin-member-table-overview"><thead><tr><th>Member</th><th>Contact</th><th>Private address</th><th>Location</th><th>Profile photo</th><th>Member signature</th><th>Account health</th><th>Role / joined / last login</th><th>Actions</th></tr></thead><tbody>{rows.slice(0, 8).map((raw) => { const user = raw as AdminUser; return <tr key={user.id}><td className="table-primary">{user.name || "Name not provided"}<span className="table-secondary">{user.email}</span></td><td>{user.phone || "No phone"}</td><td>{addressLine(user)}</td><td>{coordinateLabel(user.latitude, user.longitude, 3)}<span className="table-secondary">{[user.city, user.region, user.country].filter(Boolean).join(", ") || "Not shared"}</span></td><td className="admin-member-photo-cell"><AdminMemberMedia user={user} kind="photo" /></td><td className="admin-member-signature-cell"><AdminMemberMedia user={user} kind="signature" /></td><td><span className={`admin-health-pill ${user.riskBand}`}>{user.riskScore}%</span><span className="table-secondary">{user.accountStatus}{user.passwordExpired ? " · password overdue" : ""}</span>{user.overdueReplies > 0 && <span className="table-secondary">{user.overdueReplies} overdue replies</span>}</td><td><span className={`status-badge ${user.role === "ADMIN" ? "confirmed" : ""}`}>{user.role}</span><span className="table-secondary">Joined {dateLabel(user.createdAt)}</span><span className="table-secondary">Last login {dateTimeLabel(user.lastLoginAt)}</span></td><td className="admin-member-actions-cell"><AdminMemberRowActions user={user} busy={busy} onOpenMember={(member) => void openLocalMemberPanel(member)} onDownloadPdf={(member) => void downloadMemberPdf(member)} onEdit={editLocalMember} onToggleHold={(member) => void toggleLocalMemberHold(member)} onDelete={(member) => void deleteLocalMember(member)} /></td></tr>; })}</tbody></table>}
{tab === "Members" && <table className="data-table admin-member-table admin-member-table-full"><thead><tr><th>Member</th><th>Contact</th><th>Private address</th><th>Location</th><th>Profile photo</th><th>Member signature</th><th>Account health</th><th>Role / joined / last login</th><th>Actions</th></tr></thead><tbody>{rows.map((raw) => { const user = raw as AdminUser; return <tr key={user.id}><td className="table-primary">{user.name || "Name not provided"}<span className="table-secondary">{user.email}</span></td><td>{user.phone || "No phone"}</td><td>{addressLine(user)}</td><td>{coordinateLabel(user.latitude, user.longitude, 3)}</td><td className="admin-member-photo-cell"><AdminMemberMedia user={user} kind="photo" /></td><td className="admin-member-signature-cell"><AdminMemberMedia user={user} kind="signature" /></td><td><span className={`admin-health-pill ${user.riskBand}`}>{user.riskScore}%</span><span className="table-secondary">{user.accountStatus}{user.passwordExpired ? " · password overdue" : ""}</span>{user.overdueReplies > 0 && <span className="table-secondary">{user.overdueReplies} overdue replies</span>}</td><td><span className={`status-badge ${user.role === "ADMIN" ? "confirmed" : ""}`}>{user.role}</span><span className="table-secondary">Joined {dateLabel(user.createdAt)}</span><span className="table-secondary">Last login {dateTimeLabel(user.lastLoginAt)}</span></td><td className="admin-member-actions-cell"><AdminMemberRowActions user={user} busy={busy} onOpenMember={(member) => void openLocalMemberPanel(member)} onDownloadPdf={(member) => void downloadMemberPdf(member)} onEdit={editLocalMember} onToggleHold={(member) => void toggleLocalMemberHold(member)} onDelete={(member) => void deleteLocalMember(member)} /></td></tr>; })}</tbody></table>}
          {tab === "Reports" && <table className="data-table"><thead><tr><th>Photo / item report</th><th>Type / status</th><th>Reported by</th><th>Contact</th><th>Location / coordinates</th><th>Reported at</th><th>Reminder / actions</th></tr></thead><tbody>{rows.map((raw) => { const item = raw as AdminItem; return <tr key={item.id}><td className="table-primary">{item.publicImageMime && <img className="table-photo item-photo" src={item.localImageUrl || `/api/items/${item.id}/image`} alt="Masked item report" />}{item.title}<span className="table-secondary">{[item.category, item.brand, item.color, item.condition].filter(Boolean).join(", ")}</span><span className="table-secondary">Model: {item.modelNumber || "—"} · Serial: {item.serialNumber || "—"}</span>{item.privateHints && <span className="table-secondary">Private hint: {item.privateHints}</span>}{item.extractedOcrText && <span className="table-secondary">Private OCR: {item.extractedOcrText}</span>}{item.claimRequirements.length > 0 && <span className="table-secondary">Claim evidence: {item.claimRequirements.join(", ").replaceAll("_", " ")}</span>}<span className="table-secondary">{item.description}</span>{data.localMode && <div className="admin-tools"><LocalReportEditor item={item} onSave={(fields) => void adminMutation("/api/admin/items/" + item.id, "PATCH", fields)} /><button className="icon-button admin-delete" aria-label={`Delete local report ${item.title}`} onClick={() => void adminMutation(`/api/admin/items/${item.id}`, "DELETE")}><Trash2 size={13} /></button></div>}</td><td>{item.type}<span className="table-secondary"><span className={`status-badge ${itemRecordStatus(item.status, item.hasApprovedClaim).tone}`}>{itemRecordStatus(item.status, item.hasApprovedClaim).label}</span></span>{data.localMode && <select className="admin-status-select" aria-label={`Local status for ${item.title}`} value={item.status} onChange={(event) => void adminMutation("/api/admin/items/" + item.id, "PATCH", { localStatus: event.target.value })}><option value="LOCAL_DRAFT">Draft</option><option value="LOCAL_SEARCHING">Searching</option><option value="LOCAL_REVIEWED">Reviewed</option><option value="LOCAL_MATCHED">AI matched</option><option value="LOCAL_RETURNED">Returned</option><option value="LOCAL_CLOSED">Closed</option></select>}{item.type === "LOST" && <span className={`age-mark ${item.ageBand}`}>{item.status === "RETURNED" ? "Returned to owner" : item.hasApprovedClaim ? "Claimed" : item.ageBand === "red" ? `Unclaimed · ${item.ageDays} days` : item.ageBand === "yellow" ? `Needs attention · ${item.ageDays} days` : `Recently reported · ${item.ageDays} days`}</span>}</td><td>{item.reporter?.name || "Guest"}<span className="table-secondary">{item.reporter?.email}</span></td><td>{item.reporter?.phone || "—"}</td><td>{item.locationLabel || "Not provided"}<span className="table-secondary">{item.latitude !== null && item.longitude !== null ? <a className="map-link" href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=16/${item.latitude}/${item.longitude}`} target="_blank" rel="noreferrer">{coordinateLabel(item.latitude, item.longitude, 4)} · {item.locationSource || "location"}</a> : "Manual place only"}</span></td><td>{dateTimeLabel(item.createdAt)}</td><td>{item.type === "LOST" && item.ageDays > 30 && !item.hasApprovedClaim && !data.localMode ? <AdminReportReminderButton itemId={item.id} /> : data.localMode && item.type === "LOST" ? <button className="button button-light small-action" onClick={() => void adminMutation("/api/admin/reminders", "POST", { count: 1, itemId: item.id })}>Reminder record</button> : "—"}</td></tr>; })}</tbody></table>}
          {tab === "Matches" && <table className="data-table"><thead><tr><th>Lost item</th><th>Found item</th><th>Confidence</th><th>Semantic</th><th>Visual</th><th>Distance</th><th>Status</th><th>Created</th><th>Review action</th></tr></thead><tbody>{rows.map((raw) => { const row = raw as AdminOverview["matches"][number]; return <tr key={row.id}><td className="table-primary">{row.lostItem.title}</td><td>{row.foundItem.title}</td><td>{Math.round(row.confidence * 100)}%</td><td>{row.semanticScore === null ? "—" : Math.round(row.semanticScore * 100) + "%"}</td><td>{row.visualScore === null ? "—" : Math.round(row.visualScore * 100) + "%"}</td><td>{row.locationDistanceM === null ? "—" : Math.round(row.locationDistanceM) + " m"}</td><td><span className={"status-badge " + statusClass(row.status)}>{row.status}</span></td><td>{dateLabel(row.createdAt)}</td><td>{["SUGGESTED", "LOCAL_AI_CANDIDATE"].includes(row.status) && <div className="admin-tools"><button className="button button-light small-action" disabled={busy} onClick={() => void adminMutation("/api/admin/matches/" + row.id, "PATCH", { decision: "APPROVE" })}>Approve match</button><button className="button button-light small-action" disabled={busy} onClick={() => void adminMutation("/api/admin/matches/" + row.id, "PATCH", { decision: "REQUEST_DOCUMENTS" })}>Request proof</button><button className="button button-light small-action" disabled={busy} onClick={() => void adminMutation("/api/admin/matches/" + row.id, "PATCH", { decision: "REJECT" })}>Reject</button></div>}</td></tr>; })}</tbody></table>}
          {tab === "Claims" && <>{data.localMode && <form className="broadcast-form" onSubmit={(event) => void saveLocalClaim(event)}><label className="auth-field">Found-item report<select required value={claimDraft.itemId} onChange={(event) => setClaimDraft((draft) => ({ ...draft, itemId: event.target.value }))}><option value="">Choose a found report</option>{data.items.filter((item) => item.type === "FOUND").map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label className="auth-field">Claimant name<input required value={claimDraft.claimantName} onChange={(event) => setClaimDraft((draft) => ({ ...draft, claimantName: event.target.value }))} /></label><label className="auth-field">Claimant email<input required type="email" value={claimDraft.claimantEmail} onChange={(event) => setClaimDraft((draft) => ({ ...draft, claimantEmail: event.target.value }))} /></label><label className="auth-field">Private proof note (avoid sensitive ID numbers)<textarea maxLength={500} value={claimDraft.ownershipProof} onChange={(event) => setClaimDraft((draft) => ({ ...draft, ownershipProof: event.target.value }))} /></label><button className="button button-primary"><Plus size={13} /> Record unverified claim</button></form>}<table className="data-table"><thead><tr><th>Claimant</th><th>Claimed item</th><th>Private ownership proof</th><th>Face check</th><th>Status</th><th>Attempts</th><th>Verified / expiry</th></tr></thead><tbody>{rows.map((raw) => { const row = raw as AdminOverview["claims"][number]; return <tr key={row.id}><td className="table-primary">{row.claimant?.name || "Guest"}<span className="table-secondary">{row.claimant?.email || "No account"}</span></td><td>{row.item.title}</td><td>{row.ownershipProof || "No private proof provided"}</td><td>{row.faceSimilarity !== null ? <><span className="age-mark green">{row.faceVerificationMode === "BROWSER_PREVIEW" ? "Preview match" : "Matched"} · {Math.round(row.faceSimilarity * 100)}%</span><span className="table-secondary">{row.faceVerificationMode === "BROWSER_PREVIEW" ? "Browser demo only" : row.faceVerifiedAt ? dateLabel(row.faceVerifiedAt) : "Verified"}</span></> : "Not verified"}</td><td><span className={`status-badge ${statusClass(row.status)}`}>{row.status}</span>{data.localMode && <div className="admin-tools">{!['LOCAL_REVIEWED', 'LOCAL_REJECTED'].includes(row.status) && <><button className="button button-light small-action" onClick={() => void adminMutation(`/api/admin/claims/${row.id}`, "PATCH", { status: "LOCAL_REVIEWED" })}>Mark reviewed</button><button className="button button-light small-action" onClick={() => void adminMutation(`/api/admin/claims/${row.id}`, "PATCH", { status: "LOCAL_REJECTED" })}>Reject</button></>}<button className="icon-button admin-delete" aria-label="Delete local claim" onClick={() => void adminMutation(`/api/admin/claims/${row.id}`, "DELETE")}><Trash2 size={13} /></button></div>}</td><td>{row.attempts}</td><td>{row.verifiedAt ? dateLabel(row.verifiedAt) : "Not verified"}<span className="table-secondary">Expires {dateLabel(row.expiresAt)}</span></td></tr>; })}</tbody></table></>}
          {tab === "Handoffs" && <table className="data-table"><thead><tr><th>Record</th><th>Lost report</th><th>Found report</th><th>Giver</th><th>Receiver</th><th>Location</th><th>Signatures</th><th>PDF / route</th></tr></thead><tbody>{rows.map((raw) => { const agreement = raw as AdminAgreement; return <tr key={agreement.id}><td className="table-primary">{agreement.id.slice(-10)}<span className="table-secondary">{dateLabel(agreement.createdAt)}</span></td><td>{agreement.lostItemTitleSnapshot}</td><td>{agreement.foundItemTitleSnapshot}</td><td>{agreement.giverNameSnapshot}<span className="table-secondary">{agreement.giverEmailSnapshot}</span></td><td>{agreement.receiverNameSnapshot}<span className="table-secondary">{agreement.receiverEmailSnapshot}</span></td><td>{agreement.handoffLocationLabel || "Not set"}{agreement.handoffLatitude !== null && agreement.handoffLongitude !== null && <a className="table-secondary map-link" href={`https://www.openstreetmap.org/?mlat=${agreement.handoffLatitude}&mlon=${agreement.handoffLongitude}#map=16/${agreement.handoffLatitude}/${agreement.handoffLongitude}`} target="_blank" rel="noreferrer">Open map</a>}</td><td>{agreement.giverSignedAt ? "Giver signed" : "Giver pending"}<span className="table-secondary">{agreement.receiverSignedAt ? "Receiver signed" : "Receiver pending"}</span></td><td>{agreement.status === "COMPLETED" ? <><div className="handoff-pdf-actions"><a className="button button-light small-action" href={`/api/agreements/${agreement.id}/pdf?revision=participant-photos`} title="Download the revised agreement with both participant photos">PDF Agreement</a></div><span className="table-secondary">{agreement.agreementPdfGeneratedAt ? `Archived ${dateLabel(agreement.agreementPdfGeneratedAt)}` : "Archived on first PDF request"}</span></> : <><span className="status-badge pending">{agreement.status === "LOCAL_PENDING_APPROVAL" ? "Local draft · unsigned" : "Pending"}</span>{data.localMode && <><button className="button button-light small-action" onClick={() => void queueLocalRoute(agreement)}>Route preview</button><button className="icon-button admin-delete" aria-label="Delete local handoff" onClick={() => void adminMutation(`/api/admin/agreements/${agreement.id}`, "DELETE")}><Trash2 size={13} /></button></>}</>}</td></tr>; })}</tbody></table>}
          {tab === "Dispatches" && <section className="dashboard-panel dashboard-wide-panel admin-dispatch-panel">
            <div className="dashboard-panel-heading">
              <div><h2>Courier dispatches</h2><p>Open a dispatch to review its full route and update its status.</p></div>
              <Truck size={16} color="#7967dc" />
            </div>
            {rows.length > 0 && <div className="admin-dispatch-list">{rows.map((raw) => {
              const dispatch = raw as AdminDispatch;
              const expanded = expandedDispatchId === dispatch.id;
              const delivered = dispatch.status === "DELIVERED";
              const currentStatus = dispatchStatus[dispatch.id] ?? dispatch.status;
              const currentAwb = dispatchAwb[dispatch.id] ?? dispatch.providerAwb ?? "";
              const currentTracking = dispatchTracking[dispatch.id] ?? dispatch.trackingUrl ?? "";
              const currentNote = dispatchAdminNote[dispatch.id] ?? dispatch.adminNote ?? "";
              const statusNeedsAwb = dispatch.mode === "COURIER" && ["DISPATCHED", "PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(currentStatus) && currentAwb.trim().length < 3;
              const invalidAwb = (Boolean(dispatch.providerAwb) && !currentAwb.trim()) || (currentAwb.trim().length > 0 && currentAwb.trim().length < 3);
              const statusOptions = ["READY_FOR_PICKUP", "QUEUED", "DISPATCHED", "PICKED_UP", "IN_TRANSIT", "DELIVERED", "FAILED", "CANCELLED"];
              return <article className={"admin-dispatch-card" + (expanded ? " is-expanded" : "")} key={dispatch.id}>
                <button type="button" className="admin-dispatch-toggle" aria-expanded={expanded} aria-controls={expanded ? "admin-dispatch-" + dispatch.id : undefined} onClick={() => setExpandedDispatchId(expanded ? null : dispatch.id)}>
                  <span className="admin-dispatch-toggle-copy">
                    <span className="admin-dispatch-kicker">TRACKING REFERENCE</span>
                    <strong>{dispatch.trackingCode}</strong>
                    <small>{dispatch.claim.item.title} · Lost report: {dispatch.claim.match.lostItem.title}</small>
                  </span>
                  <span className="admin-dispatch-toggle-status">
                    <span className={delivered ? "admin-dispatch-delivered" : "status-badge " + statusClass(dispatch.status)}>{delivered ? <><Check size={13} aria-hidden="true" /> DELIVERED · LOCKED</> : dispatch.status.replaceAll("_", " ")}</span>
                    <span className="admin-dispatch-expand-label">{expanded ? "Hide details" : "Open details"}</span>
                  </span>
                </button>
                <div className="admin-dispatch-summary-grid">
                  <div><small>Claimant</small><strong>{dispatch.claim.claimant?.name || "Name not provided"}</strong></div>
                  <div><small>Pickup</small><strong>{dispatch.pickupNameSnapshot || "Not provided"} · {dispatch.pickupAddressSnapshot || "Address not provided"}</strong></div>
                  <div><small>Delivery</small><strong>{dispatch.deliveryNameSnapshot || "Not provided"} · {dispatch.deliveryAddressSnapshot || "Address not provided"}</strong></div>
                  <div><small>Courier</small><strong>{dispatch.courierCompanySnapshot || "Not assigned"}</strong></div>
                </div>
                {expanded && <div className="admin-dispatch-expanded" id={"admin-dispatch-" + dispatch.id}>
                  <div className="admin-dispatch-facts">
                    <section>
                      <h3>Item and claim</h3>
                      <dl>
                        <div><dt>Found item</dt><dd>{dispatch.claim.item.title}</dd></div>
                        <div><dt>Lost item</dt><dd>{dispatch.claim.match.lostItem.title}</dd></div>
                        <div><dt>Claim status</dt><dd>{dispatch.claim.status.replaceAll("_", " ")}</dd></div>
                        <div><dt>Claimant</dt><dd>{dispatch.claim.claimant?.name || "Name not provided"}{dispatch.claim.claimant?.email ? <span className="admin-dispatch-secondary">{dispatch.claim.claimant.email}</span> : <span className="admin-dispatch-secondary">No account contact</span>}</dd></div>
                      </dl>
                    </section>
                    <section>
                      <h3>Courier and carrier</h3>
                      <dl>
                        <div><dt>Partner</dt><dd>{dispatch.courierCompanySnapshot || "Not assigned"}{dispatch.courierNameSnapshot && <span className="admin-dispatch-secondary">{dispatch.courierNameSnapshot}</span>}</dd></div>
                        <div><dt>Courier contact</dt><dd>{dispatch.courierEmailSnapshot || "No email"}<span className="admin-dispatch-secondary">{dispatch.courierPhoneSnapshot || "No phone"}</span></dd></div>
                        <div><dt>Courier office</dt><dd>{dispatch.courierAddressSnapshot || "Not provided"}</dd></div>
                        <div><dt>Carrier AWB</dt><dd>{dispatch.providerAwb || "Not booked"}</dd></div>
                        <div><dt>Carrier tracking</dt><dd>{dispatch.trackingUrl && dispatch.trackingUrl.startsWith("https://") ? <a className="map-link" href={dispatch.trackingUrl} target="_blank" rel="noreferrer">Open carrier tracking</a> : "No tracking link"}</dd></div>
                        {dispatch.courierCandidates.length > 0 && <div><dt>Suggested partners</dt><dd>{dispatch.courierCandidates.map((candidate) => candidate.company + " (rank " + candidate.routingRank + ")").join(", ")}</dd></div>}
                      </dl>
                    </section>
                    <section>
                      <h3>Route and dates</h3>
                      <dl>
                        <div><dt>Mode</dt><dd>{dispatch.mode.replaceAll("_", " ")}</dd></div>
                        <div><dt>Route distance</dt><dd>{dispatch.distanceM === null ? "Not available" : new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(dispatch.distanceM / 1000) + " km"}</dd></div>
                        <div><dt>Created</dt><dd>{dateTimeLabel(dispatch.createdAt)}</dd></div>
                        <div><dt>Dispatched</dt><dd>{dispatch.dispatchedAt ? dateTimeLabel(dispatch.dispatchedAt) : "Not dispatched"}</dd></div>
                        <div><dt>Delivered</dt><dd>{delivered ? dispatch.deliveredAt ? dateTimeLabel(dispatch.deliveredAt) : "Confirmed" : "Not delivered"}</dd></div>
                      </dl>
                    </section>
                    <section>
                      <h3>Pickup</h3>
                      <dl><div><dt>Contact</dt><dd>{dispatch.pickupNameSnapshot || "Not provided"}</dd></div><div><dt>Address</dt><dd>{dispatch.pickupAddressSnapshot || "Not provided"}</dd></div></dl>
                    </section>
                    <section>
                      <h3>Delivery</h3>
                      <dl><div><dt>Contact</dt><dd>{dispatch.deliveryNameSnapshot || "Not provided"}</dd></div><div><dt>Address</dt><dd>{dispatch.deliveryAddressSnapshot || "Not provided"}</dd></div></dl>
                    </section>
                    <section>
                      <h3>Administrator note</h3>
                      <p className="admin-dispatch-note">{dispatch.adminNote || "No administrator note"}</p>
                    </section>
                    <section className="admin-dispatch-events">
                      <h3>Status history</h3>
                      {dispatch.statusEvents.length > 0 ? <ol>{dispatch.statusEvents.map((event) => <li key={event.id}><div><strong>{event.status.replaceAll("_", " ")}</strong><time>{dateTimeLabel(event.createdAt)}</time></div><p>{event.note || "No note"}</p></li>)}</ol> : <p className="admin-dispatch-note">No status updates have been recorded.</p>}
                    </section>
                  </div>
                  {delivered ? <div className="admin-dispatch-locked"><strong><Check size={15} aria-hidden="true" /> Delivered and locked</strong><span>This dispatch can no longer be changed.</span></div> : <form className="admin-dispatch-update" onSubmit={(event) => {
                    event.preventDefault();
                    const update: Record<string, unknown> = {};
                    if (currentStatus !== dispatch.status) update.status = currentStatus;
                    if (currentAwb.trim() !== (dispatch.providerAwb ?? "")) update.providerAwb = currentAwb.trim() || undefined;
                    if (currentTracking.trim() !== (dispatch.trackingUrl ?? "")) update.trackingUrl = currentTracking.trim() || null;
                    if (currentNote.trim() !== (dispatch.adminNote ?? "")) update.adminNote = currentNote.trim() || null;
                    if (!Object.keys(update).length) { setActionMessage("No dispatch details changed."); return; }
                    void adminMutation("/api/admin/dispatches/" + dispatch.id, "PATCH", update);
                  }}>
                    <div className="admin-dispatch-update-heading"><div><h3>Update dispatch</h3><p>Saving “Delivered” asks you to confirm and locks this dispatch after it is recorded.</p></div></div>
                    <div className="admin-dispatch-update-grid">
                      <label className="auth-field">Status<select value={currentStatus} onChange={(event) => setDispatchStatus((draft) => ({ ...draft, [dispatch.id]: event.target.value }))}>{[dispatch.status, ...statusOptions.filter((status) => status !== dispatch.status)].map((status) => <option value={status} key={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
                      <label className="auth-field">Carrier AWB<input value={currentAwb} minLength={3} maxLength={120} required={Boolean(dispatch.providerAwb) || statusNeedsAwb} placeholder="Carrier-confirmed reference" onChange={(event) => setDispatchAwb((draft) => ({ ...draft, [dispatch.id]: event.target.value }))} /></label>
                      <label className="auth-field">Carrier tracking URL<input type="url" value={currentTracking} maxLength={1000} placeholder="https://…" onChange={(event) => setDispatchTracking((draft) => ({ ...draft, [dispatch.id]: event.target.value }))} /><small>Carrier links must use HTTPS.</small></label>
                      <label className="auth-field admin-dispatch-note-field">Administrator note<textarea value={currentNote} maxLength={1000} onChange={(event) => setDispatchAdminNote((draft) => ({ ...draft, [dispatch.id]: event.target.value }))} /></label>
                    </div>
                    <div className="admin-dispatch-update-actions">{(statusNeedsAwb || invalidAwb) && <p role="status">Enter a valid carrier AWB with at least three characters before saving this courier status.</p>}{actionMessage && <p role="status">{actionMessage}</p>}<button className="button button-primary" disabled={busy || statusNeedsAwb || invalidAwb}>Save dispatch update</button></div>
                  </form>}
                </div>}
              </article>;
            })}</div>}
          </section>}
          {tab === "Couriers" && <table className="data-table"><thead><tr><th>Partner / contact</th><th>Office address</th><th>Routing rank</th><th>Rating</th><th>Dispatches</th><th>Availability</th><th>Actions</th></tr></thead><tbody>{rows.map((raw) => { const courier = raw as AdminCourier; return <tr key={courier.id}><td className="table-primary">{courier.company}<span className="table-secondary">{courier.name}</span><span className="table-secondary">{courier.email} · {courier.phone}</span></td><td>{[courier.addressLine1, courier.addressLine2, courier.city, courier.region, courier.postalCode, courier.country].filter(Boolean).join(", ")}</td><td>{courier.routingRank}</td><td>{courier.rating.toFixed(1)} / 5</td><td>{courier._count.dispatches}</td><td><span className={`status-badge ${courier.isActive ? "confirmed" : "pending"}`}>{courier.isActive ? "ACTIVE" : "PAUSED"}</span></td><td><button className="button button-light small-action" onClick={() => void adminMutation(`/api/admin/couriers/${courier.id}`, "PATCH", { isActive: !courier.isActive })}>{courier.isActive ? "Pause" : "Activate"}</button> <button className="icon-button admin-delete" aria-label={`Remove ${courier.company}`} onClick={() => void adminMutation(`/api/admin/couriers/${courier.id}`, "DELETE") }><Trash2 size={13} /></button></td></tr>; })}</tbody></table>}
          {tab === "Sessions" && <table className="data-table"><thead><tr><th>User</th><th>Device label</th><th>IP</th><th>Consented location</th><th>Recorded</th><th>Session</th></tr></thead><tbody>{rows.map((raw) => { const row = raw as AdminOverview["telemetry"][number]; return <tr key={row.id}><td className="table-primary">{row.user.name || "Member"}<span className="table-secondary">{row.user.email}</span></td><td>{row.deviceLabel}<span className="table-secondary">{row.userAgent}</span></td><td>{row.ipAddress || "Unavailable"}</td><td>{row.latitude !== null && row.longitude !== null ? <a className="map-link" href={`https://www.openstreetmap.org/?mlat=${row.latitude}&mlon=${row.longitude}#map=16/${row.latitude}/${row.longitude}`} target="_blank" rel="noreferrer">{coordinateLabel(row.latitude, row.longitude, 5)}</a> : "Not shared"}</td><td>{dateTimeLabel(row.recordedAt)}</td><td>{row.sessionId.slice(-10)}</td></tr>; })}</tbody></table>}          {tab === "Notifications" && <table className="data-table"><thead><tr><th>Recipient</th><th>Service reference</th><th>Title / message</th><th>Channel</th><th>Status / read</th><th>Sent / queued</th><th>Actions</th></tr></thead><tbody>{rows.map((raw) => { const row = raw as AdminOverview["notifications"][number]; const isEditing = notificationEditor?.id === row.id; const reference = emailReferenceLabel(row.title, row.message); return <tr key={row.id}><td className="table-primary">{row.user.name || "Member"}<span className="table-secondary">{row.destination || row.user.email}</span></td><td><span className={`email-reference-badge ${reference === "—" ? "unassigned" : ""}`}>{reference}</span></td><td>{isEditing ? <><input className="admin-inline-input" value={notificationEditor.title} onChange={(event) => setNotificationEditor({ ...notificationEditor, title: event.target.value })} /><textarea className="admin-inline-textarea" value={notificationEditor.message} onChange={(event) => setNotificationEditor({ ...notificationEditor, message: event.target.value })} /></> : <><strong>{row.title}</strong><span className="table-secondary">{row.message}</span></>}</td><td>{row.channel}<span className="table-secondary">{row.template}</span></td><td><span className={`status-badge ${statusClass(row.status)}`}>{row.status}</span><span className="table-secondary">{row.readAt ? "Read" : "Unread"}</span></td><td>{dateLabel(row.sentAt || row.createdAt)}</td><td>{isEditing ? <><button className="button button-primary small-action" disabled={busy} onClick={() => void adminMutation(`/api/admin/notifications/${row.id}`, "PATCH", { title: notificationEditor.title, message: notificationEditor.message })}>Save</button><button className="text-button" onClick={() => setNotificationEditor(null)}>Cancel</button></> : <>{row.channel !== "EMAIL" && <button className="button button-light small-action" onClick={() => setNotificationEditor({ id: row.id, title: row.title, message: row.message })}>Edit</button>}<button className="icon-button admin-delete" aria-label="Delete notification" onClick={() => void adminMutation(`/api/admin/notifications/${row.id}`, "DELETE")}><Trash2 size={13} /></button></>}</td></tr>; })}</tbody></table>}
          {!rows.length && tab !== "Overview" && <div className="empty-state">No {tab.toLowerCase()} records match this view.</div>}
        </div>
      </section>}
      <p className="admin-privacy-note"><ShieldCheck size={13} /> Private profile data is visible here only because this account has administrator access. Treat exports as confidential.</p>
    </main>
    <AssistantChatWidget userName="Administrator" />
  </div>;
}




