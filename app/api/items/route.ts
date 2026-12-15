import sharp from "sharp";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { matchOppositeReports } from "@/lib/matching";
import { decryptPrivateText, encryptPrivateText } from "@/lib/encryption";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const ItemSchema = z.object({
  type: z.enum(["LOST", "FOUND"]),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(8).max(1200),
  category: z.string().trim().min(2).max(80),
  brand: z.string().trim().max(80).nullable(),
  color: z.string().trim().max(80).nullable(),
  condition: z.string().trim().max(120).nullable(),
  modelNumber: z.string().trim().max(120).nullable().default(null),
  serialNumber: z.string().trim().max(180).nullable().default(null),
  privateHints: z.string().trim().max(1000).nullable().default(null),
  claimRequirements: z.array(z.enum(["purchase_proof", "serial_number", "private_description", "original_packaging", "photo_proof"])).max(5).default([]),
  distinguishingMarks: z.array(z.string().trim().max(120)).max(8),
  locationLabel: z.string().trim().max(200).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  locationSource: z.enum(["DEVICE", "MANUAL"]).nullable(),
  eventDate: z.string().nullable(),
  analysisToken: z.string().min(32).max(128),
});

function nullableFormValue(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  return value || null;
}

function optionalNumber(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

function redactContactDetails(value: string) {
  return value
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[contact details hidden]")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[contact details hidden]")
    .replace(/\b\d{8,}\b/g, "[private number hidden]");
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in to publish an item report." }, { status: 401 });
  if (user.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Reply to any administrator message or contact support before posting items." }, { status: 403 });
  let form: FormData;
  try { form = await request.formData(); } catch { return Response.json({ error: "Invalid report form." }, { status: 400 }); }

  let distinguishingMarks: unknown;
  let claimRequirements: unknown;
  try { distinguishingMarks = JSON.parse(String(form.get("distinguishingMarks") ?? "[]")); claimRequirements = JSON.parse(String(form.get("claimRequirements") ?? "[]")); } catch { return Response.json({ error: "Invalid item details." }, { status: 400 }); }
  const parsed = ItemSchema.safeParse({
    type: form.get("type"), title: form.get("title"), description: form.get("description"), category: form.get("category"),
    brand: nullableFormValue(form, "brand"), color: nullableFormValue(form, "color"), condition: nullableFormValue(form, "condition"),
    modelNumber: nullableFormValue(form, "modelNumber"), serialNumber: nullableFormValue(form, "serialNumber"), privateHints: nullableFormValue(form, "privateHints"), claimRequirements,
    distinguishingMarks, locationLabel: nullableFormValue(form, "locationLabel"), eventDate: nullableFormValue(form, "eventDate"),
    latitude: optionalNumber(form, "latitude"), longitude: optionalNumber(form, "longitude"),
    locationSource: nullableFormValue(form, "locationSource"),
    analysisToken: String(form.get("analysisToken") ?? ""),
  });
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check the report details." }, { status: 400 });
  if ((parsed.data.latitude === null) !== (parsed.data.longitude === null)) return Response.json({ error: "Location needs both coordinates." }, { status: 400 });

  const tokenHash = createHash("sha256").update(parsed.data.analysisToken).digest("hex");
  let pendingAnalysis: { id: string; analysisEncrypted: Uint8Array; maskedImageEncrypted: Uint8Array } | null = null;
  let scanned: { extractedText: string; visionTags: { category: string; brand: string | null; color: string | null; distinguishingMarks: string[]; condition: string | null } };
  let imageData: Buffer;
  try {
    pendingAnalysis = await prisma.pendingImageAnalysis.findFirst({ where: { userId: user.id, tokenHash, expiresAt: { gt: new Date() } }, select: { id: true, analysisEncrypted: true, maskedImageEncrypted: true } });
    if (!pendingAnalysis) return Response.json({ error: "This scanned photo expired or was already used. Analyze it again before publishing." }, { status: 400 });
    const decoded = JSON.parse(decryptPrivateText(pendingAnalysis.analysisEncrypted)) as { extractedText?: unknown; visionTags?: unknown };
    if (typeof decoded.extractedText !== "string" || !decoded.visionTags || typeof decoded.visionTags !== "object") throw new Error("Invalid analysis payload.");
    scanned = { extractedText: decoded.extractedText.slice(0, 4000), visionTags: decoded.visionTags as typeof scanned.visionTags };
    const base64 = decryptPrivateText(pendingAnalysis.maskedImageEncrypted);
    imageData = Buffer.from(base64, "base64");
    const metadata = await sharp(imageData).metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > 30_000_000) throw new Error("Invalid masked image.");
    imageData = await sharp(imageData).rotate().resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch (error) {
    if (error instanceof Error && error.message === "Invalid masked image.") return Response.json({ error: "The masked photo could not be read. Analyze it again." }, { status: 415 });
    return Response.json({ error: "A valid AI scan is required before publishing. Analyze the item photo again." }, { status: 400 });
  }
  const imageMime = "image/jpeg";

  const eventDate = parsed.data.eventDate ? new Date(parsed.data.eventDate) : null;
  if (eventDate && !Number.isFinite(eventDate.getTime())) return Response.json({ error: "Enter a valid date." }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const consumed = await tx.pendingImageAnalysis.deleteMany({ where: { id: pendingAnalysis!.id, userId: user.id, tokenHash, expiresAt: { gt: new Date() } } });
      if (consumed.count !== 1) throw new Error("SCAN_TOKEN_ALREADY_USED");
      return tx.item.create({
      data: {
        reporterId: user.id,
        reporterEmailSnapshot: user.email,
        type: parsed.data.type,
        title: parsed.data.title,
        description: redactContactDetails(parsed.data.description),
        category: parsed.data.category,
        brand: parsed.data.brand ?? scanned.visionTags.brand,
        color: parsed.data.color ?? scanned.visionTags.color,
        condition: parsed.data.condition,
        modelNumber: parsed.data.modelNumber,
        serialNumberEncrypted: parsed.data.serialNumber ? Uint8Array.from(encryptPrivateText(parsed.data.serialNumber)) : null,
        privateHintsEncrypted: parsed.data.privateHints ? Uint8Array.from(encryptPrivateText(parsed.data.privateHints)) : null,
        claimRequirements: parsed.data.claimRequirements,
        distinguishingMarks: parsed.data.distinguishingMarks.length ? parsed.data.distinguishingMarks : scanned.visionTags.distinguishingMarks,
        visionTags: scanned.visionTags,
        ocrTextEncrypted: scanned.extractedText ? Uint8Array.from(encryptPrivateText(scanned.extractedText)) : null,
        locationLabel: parsed.data.locationLabel,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        locationSource: parsed.data.locationSource,
        eventDate,
        publicImageData: Uint8Array.from(imageData),
        publicImageMime: imageMime,
      },
      select: { id: true, reporterId: true, title: true, description: true, type: true, status: true, category: true, brand: true, color: true, distinguishingMarks: true, visionTags: true, latitude: true, longitude: true, publicImageData: true, publicImageMime: true, createdAt: true },
    });
    });
    const notifications: (() => Promise<unknown>)[] = [
      () => matchOppositeReports(item),
      () => notifyUsers([user.id], {
        title: "Your item report was received",
        message: `Your ${item.type.toLowerCase()} item report “${item.title}” is now in Foundly. We’ll notify you when a possible match or status update is available.`,
        fieldsUpdated: ["Item report", "Item photo"],
        href: "/dashboard#my-reports",
        template: "ITEM_REPORT_RECEIVED",
        inApp: false,
      }),
    ];
    if (item.type === "LOST") {
      notifications.push(async () => {
        const users = await prisma.user.findMany({ where: { id: { not: user.id } }, select: { id: true } });
        return notifyUsers(users.map((member) => member.id), {
        title: "New lost item report",
        message: `A community member reported a lost ${item.category.toLowerCase()}: “${item.title}”. Check your found-item reports or share anything you have found.`,
        href: `/dashboard#my-notifications`,
        template: "COMMUNITY_LOST_ITEM_REPORTED",
        });
      });
    }
    // Persist the report response immediately; matching and email delivery may
    // involve multiple recipients and provider timeouts, so finish them after
    // the response while recording delivery results in the notification log.
    after(async () => {
      await Promise.allSettled(notifications.map((send) => send()));
    });
    return Response.json({ item }, { status: 201 });
  } catch {
    return Response.json({ error: "The report could not be saved. The scan may already have been used; analyze it again and retry." }, { status: 503 });
  }
}
