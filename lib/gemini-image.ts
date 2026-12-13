import { z } from "zod";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const ImageBlock = z.object({
  data: z.string().min(1).max(MAX_BASE64_LENGTH),
  mime_type: z.literal("image/png"),
}).passthrough();

function extractGeneratedImage(payload: unknown) {
  if (!payload || typeof payload !== "object") return null;
  const response = payload as Record<string, unknown>;
  const candidates: unknown[] = [response.output_image, response.outputImage];
  if (Array.isArray(response.output)) candidates.push(...response.output);
  if (Array.isArray(response.steps)) {
    for (const step of response.steps) {
      if (step && typeof step === "object" && Array.isArray((step as Record<string, unknown>).content)) {
        candidates.push(...((step as Record<string, unknown>).content as unknown[]));
      }
    }
  }
  for (const candidate of candidates) {
    const parsed = ImageBlock.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function getProviderErrorMessage(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("error" in payload)) return null;
  const providerError = payload.error;
  if (!providerError || typeof providerError !== "object" || !("message" in providerError)) return null;
  return typeof providerError.message === "string" ? providerError.message : null;
}

export class ImageGenerationError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ImageGenerationError";
  }
}

export async function generateGeminiImage(prompt: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new ImageGenerationError("Image generation is not configured. Add GEMINI_API_KEY to the server environment.", 503);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);
  let response: Response;
  try {
    response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
        "Api-Revision": "2026-05-20",
      },
      body: JSON.stringify({
        model: "gemini-nano-banana-2.1",
        input: [{ type: "text", text: prompt }],
        store: false,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.error("Gemini image generation request failed", { reason: timedOut ? "timeout" : "network" });
    throw new ImageGenerationError(
      timedOut ? "Image generation took too long. Please try again." : "Could not reach Google's image service. Please try again.",
      timedOut ? 504 : 502,
    );
  } finally {
    clearTimeout(timeout);
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Gemini image generation was rejected", { status: response.status });
    const providerMessage = getProviderErrorMessage(result);
    const freeTierImageQuotaUnavailable = response.status === 429
      && /limit:\s*0\s+requests per day on Free Tier/i.test(providerMessage || "");
    const message = response.status === 401 || response.status === 403
      ? "Google rejected the image-generation API key. Check GEMINI_API_KEY and image API access."
      : response.status === 429
        ? freeTierImageQuotaUnavailable
          ? "Gemini image generation is unavailable on this Google AI Studio project's Free Tier (quota: 0). Enable billing for the project linked to GEMINI_API_KEY, then try again. Paid image requests may incur charges. Check project limits at https://aistudio.google.com/rate-limit?timeRange=last-28-days."
          : "Google's image service is at its current quota limit. Please wait for the quota to reset or upgrade the linked project."
        : response.status === 400
          ? "Google could not process that image request. Try changing the prompt."
          : "Google's image service could not generate the image. Please try again.";
    throw new ImageGenerationError(message, response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status);
  }

  const image = extractGeneratedImage(result);
  if (!image) {
    throw new ImageGenerationError("Google returned no image. Try revising the image request.", 502);
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image.data)) {
    throw new ImageGenerationError("Google returned invalid image data. Please try again.", 502);
  }

  const bytes = Buffer.from(image.data, "base64");
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < pngSignature.length || bytes.length > MAX_IMAGE_BYTES || !bytes.subarray(0, 8).equals(pngSignature)) {
    throw new ImageGenerationError("Google returned an invalid image or one exceeding the supported size.", 502);
  }
  return `data:${image.mime_type};base64,${image.data}`;
}
