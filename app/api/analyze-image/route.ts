import OpenAI from "openai";
import sharp from "sharp";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const BoxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const ModelResultSchema = z.object({
  category: z.string().max(80),
  brand: z.string().max(80).nullable(),
  color: z.string().max(80).nullable(),
  distinguishingMarks: z.array(z.string().max(120)).max(8),
  condition: z.string().max(120).nullable(),
  publicDescription: z.string().max(500),
  extractedText: z.string().max(4000),
  sensitiveTextFound: z.boolean(),
  /** Normalized [left, top, width, height] values, each on a 0“1000 scale. */
  sensitiveRegions: z.array(BoxSchema).max(20),
});

const SYSTEM_PROMPT = `You analyze photos for a community lost-and-found service. Return one JSON object with exactly these fields:
category, brand, color, distinguishingMarks (string array), condition, publicDescription,
extractedText, sensitiveTextFound (boolean), sensitiveRegions (array of [left, top, width, height]).

Describe only the visible item. Do not guess identity, ownership, or hidden details. publicDescription must be safe for a public listing: never include names, phone numbers, email addresses, street addresses, account numbers, serial numbers, license plates, or other text copied from the image. Keep it concise. extractedText is private OCR for future server-side matching; include text only when it is legible. Set sensitiveTextFound if any personal or identifying text is visible. For each sensitive text area, return a tight bounding rectangle in image-relative coordinates on a 0“1000 scale, where 0,0 is top-left and 1000,1000 is bottom-right. Include all visible sensitive areas. Do not include regions for harmless generic text. If the photo is not an item or details cannot be read, return best-effort tags and empty text rather than inventing information.`;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function containsLikelySensitiveText(text: string) {
  return /\b(passport|driver.?s license|national id|date of birth|account number|credit card|debit card|phone number|email address|street address)\b/i.test(text)
    || /\b\d{8,}\b/.test(text)
    || /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(text);
}

function sanitizePublicText(value: string, extractedText: string, sensitiveTextFound: boolean) {
  let safe = value;
  if (sensitiveTextFound) {
    const privateTokens = extractedText.match(/[\p{L}\p{N}@._+-]{3,}/gu) ?? [];
    for (const token of new Set(privateTokens)) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      safe = safe.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "giu"), "$1");
    }
  }
  safe = safe
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "")
    .replace(/\b\d{8,}\b/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;])/g, "$1")
    .trim();
  return safe;
}

function safePublicDescription(description: string, extractedText: string, sensitiveTextFound: boolean) {
  return sanitizePublicText(description, extractedText, sensitiveTextFound)
    || "Item photo analyzed. Add a few details to help identify it.";
}

async function maskSensitiveRegions(image: Buffer, regions: number[][]) {
  const rotated = await sharp(image).rotate().jpeg({ quality: 90 }).toBuffer();
  const metadata = await sharp(rotated).metadata();
  if (!metadata.width || !metadata.height) throw new Error("Could not read image dimensions.");

  const composites: sharp.OverlayOptions[] = [];
  for (const region of regions) {
    const [rawLeft, rawTop, rawWidth, rawHeight] = region;
    const left = clamp(Math.floor((rawLeft / 1000) * metadata.width), 0, metadata.width - 1);
    const top = clamp(Math.floor((rawTop / 1000) * metadata.height), 0, metadata.height - 1);
    const width = clamp(Math.ceil((rawWidth / 1000) * metadata.width), 1, metadata.width - left);
    const height = clamp(Math.ceil((rawHeight / 1000) * metadata.height), 1, metadata.height - top);
    const blurred = await sharp(rotated).extract({ left, top, width, height }).blur(18).jpeg({ quality: 85 }).toBuffer();
    composites.push({ input: blurred, left, top });
  }

  const masked = await sharp(rotated).composite(composites).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return `data:image/jpeg;base64,${masked.toString("base64")}`;
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in to report or analyze an item photo." }, { status: 401 });
  if (user.role !== "ADMIN" && user.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Reply to any administrator message or contact support before creating reports." }, { status: 403 });
  if (!process.env.GROQ_API_KEY) {
    return Response.json({ error: "Image analysis is not configured yet. Add GROQ_API_KEY to the server environment and try again." }, { status: 503 });
  }

  let imageFile: FormDataEntryValue | null;
  try {
    imageFile = (await request.formData()).get("image");
  } catch {
    return Response.json({ error: "Send a photo using the image upload field." }, { status: 400 });
  }

  if (!(imageFile instanceof File)) return Response.json({ error: "Choose an image to analyze." }, { status: 400 });
  if (imageFile.size === 0 || imageFile.size > MAX_IMAGE_BYTES) {
    return Response.json({ error: "The image must be between 1 byte and 8 MB." }, { status: 413 });
  }

  const input = Buffer.from(await imageFile.arrayBuffer());
  let normalizedImage: Buffer;
  try {
    const format = await sharp(input).metadata();
    if (!["jpeg", "png", "webp"].includes(format.format ?? "")) {
      return Response.json({ error: "Use a valid JPG, PNG, or WebP image." }, { status: 415 });
    }
    if (!format.width || !format.height || format.width * format.height > 30_000_000) {
      return Response.json({ error: "That photo is too large to process safely. Resize it and try again." }, { status: 413 });
    }
    normalizedImage = await sharp(input).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  } catch {
    return Response.json({ error: "That image could not be read. Try another photo." }, { status: 415 });
  }

  const mimeType = "image/jpeg";
  const dataUrl = `data:${mimeType};base64,${normalizedImage.toString("base64")}`;
  try {
    const groq = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1", timeout: 45_000, maxRetries: 0 });
    const completion = await groq.chat.completions.create({
      model: process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b",
      response_format: { type: "json_object" },
      max_completion_tokens: 900,
      // Groq's Qwen vision models accept `none` to skip slow chain-of-thought mode.
      // @ts-expect-error Groq-specific value not present in the OpenAI SDK union.
      reasoning_effort: "none",
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: "Analyze this item photo. Keep public copy free of visible personal text, and identify sensitive text regions for privacy masking." },
            { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
          ],
        },
      ],
    });

    const content = completion.choices[0]?.message.content;
    if (!content) throw new Error("The image service returned an empty result.");
    const parsed = ModelResultSchema.parse(JSON.parse(content));
    const regions = parsed.sensitiveRegions
      .map((box) => box.map((coordinate) => clamp(coordinate, 0, 1000)))
      .filter(([, , width, height]) => width >= 2 && height >= 2);
    const needsFallbackMask = parsed.sensitiveTextFound || containsLikelySensitiveText(parsed.extractedText);
    const maskedCoverage = regions.reduce((sum, [, , width, height]) => sum + width * height, 0);
    if (needsFallbackMask && (regions.length === 0 || maskedCoverage > 450_000)) {
      return Response.json({ error: "Sensitive text was detected but could not be safely isolated. Cover the text or take a closer photo, then scan again." }, { status: 422 });
    }
    const fallbackMaskApplied = false;
    const maskedImageDataUrl = await maskSensitiveRegions(normalizedImage, regions);

    const removePrivateOCR = needsFallbackMask || parsed.sensitiveTextFound;
    const scrub = (value: string | null) => value ? sanitizePublicText(value, parsed.extractedText, removePrivateOCR) || null : null;
    const analysis = {
      category: sanitizePublicText(parsed.category, parsed.extractedText, removePrivateOCR) || "other item",
      brand: scrub(parsed.brand),
      color: scrub(parsed.color),
      distinguishingMarks: parsed.distinguishingMarks.map((mark) => scrub(mark)).filter((mark): mark is string => Boolean(mark)),
      condition: scrub(parsed.condition),
      publicDescription: safePublicDescription(parsed.publicDescription, parsed.extractedText, removePrivateOCR),
    };
    // The local admin demo has no database. Return the safe, masked analysis without
    // creating a database-backed token so it can still be saved as a browser draft.

    const token = randomBytes(32).toString("base64url");
    await prisma.pendingImageAnalysis.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
    await prisma.pendingImageAnalysis.create({ data: {
      userId: user.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      analysisEncrypted: Uint8Array.from(encryptPrivateText(JSON.stringify({ extractedText: parsed.extractedText, visionTags: analysis }))),
      maskedImageEncrypted: Uint8Array.from(encryptPrivateText(maskedImageDataUrl.slice("data:image/jpeg;base64,".length))),
      maskedImageMime: "image/jpeg",
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    } });
    return Response.json({
      analysis,
      maskedImageDataUrl,
      fallbackMaskApplied,
      analysisToken: token,
    });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "The image analysis was unclear. Try a brighter, closer photo." }, { status: 422 });
    }
    const status = error && typeof error === "object" && "status" in error ? Number((error as { status?: unknown }).status) : 0;
    if (status === 401 || status === 403) return Response.json({ error: "Groq rejected the configured image-analysis key. Check that GROQ_API_KEY contains one complete key with no spaces, then restart Foundly." }, { status: 503 });
    if (status === 404) return Response.json({ error: "Groq could not find the vision model. Set GROQ_VISION_MODEL to qwen/qwen3.8-27b and restart Foundly." }, { status: 503 });
    if (status === 429) return Response.json({ error: "Groq is rate-limiting image scans. Wait a moment and try again." }, { status: 429 });
    if (status >= 500) return Response.json({ error: "Groq image analysis is temporarily unavailable. Your selected photo is still available; retry the scan shortly." }, { status: 503 });
    return Response.json({ error: "Image analysis is temporarily unavailable. Please try again." }, { status: 502 });
  }
}
