import OpenAI from "openai";
import sharp from "sharp";
import { z } from "zod";

export type IdNameScan = {
  fullName: string | null;
  confidence: number;
  looksLikeIdentityDocument: boolean;
  provider: "GROQ" | "OPENAI";
};

function parseResult(raw: string, provider: IdNameScan["provider"]): IdNameScan | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    const candidate = value.full_name ?? value.holder_name ?? value.holderName ?? value.extracted_name ?? value.name;
    const fullName = typeof candidate === "string" ? candidate.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 100) : null;
    const confidenceValue = typeof value.confidence === "number" ? value.confidence : typeof value.confidence === "string" ? Number.parseFloat(value.confidence) : NaN;
    const confidence = Number.isFinite(confidenceValue) ? Math.max(0, Math.min(1, confidenceValue)) : fullName ? 0.7 : 0;
    if (!fullName || fullName.length < 2 || /^(unknown|unreadable|null|not found|n\/a)$/i.test(fullName)) return null;
    return {
      fullName,
      confidence,
      // Some vision responses correctly read the name but omit or misclassify
      // the document-type flag. A readable name is still returned for review.
      looksLikeIdentityDocument: typeof value.looks_like_identity_document === "boolean" ? value.looks_like_identity_document : true,
      provider,
    };
  } catch {
    return null;
  }
}

async function rasterizePdfPages(input: Buffer, password?: string) {
  const [{ getDocument }, { createCanvas }] = await Promise.all([
    // The generic build detects Node.js but intentionally warns and can fail
    // on server rendering. Its legacy build is the supported Node renderer.
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("@napi-rs/canvas"),
  ]);
  // The password is used only to decode this request's PDF in memory. Never
  // persist or log it; this supports encrypted e-ID PDFs in local and live mode.
  const loadingTask = getDocument({ data: new Uint8Array(input), password: password || undefined, useSystemFonts: true });
  const pdf = await loadingTask.promise;
  const pages: Buffer[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 3); pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(2.25, 2400 / Math.max(baseViewport.width, baseViewport.height));
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
      const context = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
      await page.render({ canvas: null, canvasContext: context, viewport }).promise;
      pages.push(canvas.toBuffer("image/png"));
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }
  return pages;
}

async function scanPdfWithOpenAi(input: Buffer, filename: string, prompt: string) {
  if (!process.env.OPENAI_API_KEY) return null;
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20_000, maxRetries: 0 });
  const response = await client.responses.create({
    model: process.env.OPENAI_VISION_MODEL || "gpt-4o",
    input: [{ role: "user", content: [{ type: "input_text", text: prompt }, { type: "input_file", file_data: `data:application/pdf;base64,${input.toString("base64")}`, filename }] }],
  });
  return parseResult(response.output_text, "OPENAI");
}

async function scanImagesWithOpenAi(images: string[], prompt: string) {
  if (!process.env.OPENAI_API_KEY || !images.length) return null;
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20_000, maxRetries: 0 });
  const response = await client.responses.create({
    model: process.env.OPENAI_VISION_MODEL || "gpt-4o",
    input: [{ role: "user", content: [{ type: "input_text", text: prompt }, ...images.slice(0, 3).map((image_url) => ({ type: "input_image" as const, image_url, detail: "high" as const }))] }],
  });
  return parseResult(response.output_text, "OPENAI");
}

/** Read only the holder name; never return or persist other ID fields from this scan. */
export async function scanIdentityDocumentName(file: File, pdfPassword?: string): Promise<IdNameScan | null> {
  const input = Buffer.from(await file.arrayBuffer());
  const prompt = [
    "Carefully read every visible side and page of the identity document using visual OCR, not inference.",
    "Return only the document holder's own complete name exactly as printed. Find the field explicitly labelled Name, Full Name, Holder, or its local-language equivalent; do not mistake a father, mother, spouse, guardian, nominee, organization, or issuing authority for the holder.",
    "If the name is split across given-name and surname fields, join only those holder-name fields in their printed order. Ignore nearby relationship labels and other personal details.",
    "Do not use a name typed by the member, guess or autocorrect characters, or translate/transliterate a name when the printed name is readable.",
    "If the document has multiple scripts, return the complete Latin-script holder name when printed; otherwise return the clearest complete printed holder name in its original script.",
    "Set confidence based on how clearly the holder-name characters can actually be read; use confidence above 0.9 only when the complete name is clearly legible.",
    "Do not return ID numbers, addresses, birth dates, or any other personal data.",
    'Return one JSON object only: {"full_name": string|null, "confidence": number from 0 to 1, "looks_like_identity_document": boolean}.',
    "If the name is obscured or unreadable, use null and confidence below 0.5.",
  ].join(" ");

  if (file.type === "application/pdf") {
    if (!process.env.GROQ_API_KEY && !pdfPassword) return scanPdfWithOpenAi(input, file.name, prompt);
  }

  let sourceImages: Buffer[];
  try {
    sourceImages = file.type === "application/pdf" ? await rasterizePdfPages(input, pdfPassword) : [input];
  } catch (error) {
    // Do not fall back to sending a locked PDF to a provider: make the user
    // enter its password locally instead of silently reporting OCR unavailable.
    if (error && typeof error === "object" && (error as { name?: unknown }).name === "PasswordException") throw error;
    if (file.type === "application/pdf" && process.env.OPENAI_API_KEY) return scanPdfWithOpenAi(input, file.name, prompt);
    throw error;
  }
  if (!sourceImages.length) return file.type === "application/pdf" ? scanPdfWithOpenAi(input, file.name, prompt) : null;

  const preparedImages = await Promise.all(sourceImages.slice(0, 3).map((source) => sharp(source).rotate().resize(2600, 2600, { fit: "inside", withoutEnlargement: false }).flatten({ background: "#ffffff" }).sharpen().jpeg({ quality: 94, mozjpeg: true }).toBuffer()));
  const imageUrls = preparedImages.map((image) => `data:image/jpeg;base64,${image.toString("base64")}`);
  if (process.env.GROQ_API_KEY) {
    const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1", timeout: 20_000, maxRetries: 0 });
    const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
    const requestScan = async (scanPrompt: string, images: string[]) => {
      const response = await client.chat.completions.create({
        model,
        response_format: { type: "json_object" },
        temperature: 0,
        max_completion_tokens: 700,
        // @ts-expect-error Groq-specific value not represented in the OpenAI SDK types.
        reasoning_effort: "none",
        messages: [{ role: "user", content: [{ type: "text", text: scanPrompt }, ...images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "high" as const } }))] }],
      });
      return parseResult(response.choices[0]?.message.content ?? "", "GROQ");
    };
    try {
      // Re-read a high-contrast copy independently; for PDFs, compare the first
      // two pages again with the cleaned first page.
      const enhanced = await sharp(preparedImages[0]).greyscale().normalize().sharpen({ sigma: 1.1 }).jpeg({ quality: 94, mozjpeg: true }).toBuffer();
      const enhancedUrl = `data:image/jpeg;base64,${enhanced.toString("base64")}`;
      const retryPrompt = `${prompt} This is an independent verification pass. Re-read the holder-name field character by character from the image; do not copy or assume a name from another OCR pass.`;
      const [primaryResult, retryResult] = await Promise.allSettled([
        requestScan(prompt, imageUrls),
        requestScan(retryPrompt, [...imageUrls.slice(0, 2), enhancedUrl]),
      ]);
      if (primaryResult.status === "rejected" && retryResult.status === "rejected") throw primaryResult.reason;
      const primary = primaryResult.status === "fulfilled" ? primaryResult.value : null;
      const retry = retryResult.status === "fulfilled" ? retryResult.value : null;
      if (!primary?.fullName || !retry?.fullName) {
        const candidate = retry?.fullName ? retry : primary;
        if (!candidate?.fullName) return retry || primary;
        return { ...candidate, confidence: Math.min(candidate.confidence, 0.81) };
      }
      const best = retry.confidence > primary.confidence ? retry : primary;
      if (primary.fullName.toLocaleLowerCase().replace(/\s+/g, " ").trim() !== retry.fullName.toLocaleLowerCase().replace(/\s+/g, " ").trim()) {
        return { ...best, confidence: Math.min(best.confidence, 0.81) };
      }
      return best;
    } catch (error) {
      // If a secondary provider is configured, keep OCR available when Groq is
      // rate-limited or temporarily unreachable. Never include raw document text.
      if (!process.env.OPENAI_API_KEY) throw error;
      return scanImagesWithOpenAi(imageUrls, prompt);
    }
  }

  if (process.env.OPENAI_API_KEY) {
    if (file.type === "application/pdf" && !pdfPassword) return scanPdfWithOpenAi(input, file.name, prompt);
    return scanImagesWithOpenAi(imageUrls, prompt);
  }
  return null;
}
