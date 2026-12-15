import { getAuthUser } from "@/lib/auth";
import { scanIdentityDocumentName } from "@/lib/name-document-ocr";

export const runtime = "nodejs";
export const maxDuration = 45;

const ACCEPTED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (user.role !== "USER" || user.accountStatus !== "ACTIVE") {
    return Response.json({ error: "An active member account is required to scan a name-change document." }, { status: 403 });
  }

  let form: FormData;
  try { form = await request.formData(); }
  catch { return Response.json({ error: "Choose a valid identity document." }, { status: 400 }); }
  const file = form.get("identityDocument");
  if (!(file instanceof File) || !file.size) return Response.json({ error: "Choose an identity document to scan." }, { status: 400 });
  if (file.size > 8 * 1024 * 1024 || !ACCEPTED_TYPES.has(file.type)) return Response.json({ error: "Upload a PDF, JPG, PNG, or WebP document under 8 MB." }, { status: 415 });
  const pdfPassword = String(form.get("documentPassword") || "");
  if (pdfPassword.length > 128) return Response.json({ error: "The PDF password is too long." }, { status: 400 });
  if (file.type === "application/pdf") {
    const header = Buffer.from(await file.slice(0, 5).arrayBuffer());
    if (!header.equals(Buffer.from("%PDF-"))) return Response.json({ error: "The PDF file could not be validated." }, { status: 415 });
  }

  if (!process.env.GROQ_API_KEY && !process.env.OPENAI_API_KEY) {
    return Response.json({ status: "NEEDS_REVIEW", recognizedName: null, confidence: 0, message: "Automatic OCR is not configured. Add a valid GROQ_API_KEY to .env.local and restart Foundly; you can still submit this ID for administrator review." });
  }

  try {
    const scan = await scanIdentityDocumentName(file, file.type === "application/pdf" ? pdfPassword : undefined);
    if (!scan?.fullName) {
      return Response.json({ status: "NEEDS_REVIEW", recognizedName: null, confidence: scan?.confidence ?? 0, message: "The document name could not be read confidently. You can still submit it for administrator review." });
    }
    return Response.json({ status: scan.confidence >= 0.82 ? "READ" : "NEEDS_REVIEW", recognizedName: scan.fullName, confidence: scan.confidence, provider: scan.provider, message: scan.confidence >= 0.82 ? "Name read from document." : "A possible name was read. Administrator review is required." });
  } catch (error) {
    const failure = error && typeof error === "object" ? error as { name?: unknown; message?: unknown; status?: unknown; code?: unknown } : {};
    const status = typeof failure.status === "number" ? failure.status : null;
    const name = typeof failure.name === "string" ? failure.name.slice(0, 60) : "UnknownError";
    const code = typeof failure.code === "string" || typeof failure.code === "number" ? String(failure.code).slice(0, 60) : "";
    // Keep logs useful for diagnosis without logging ID content, provider
    // response bodies, or the API key.
    console.error(`[Foundly name OCR] provider failure status=${status ?? "none"} code=${code || "none"} name=${name}`);
    const message = name === "PasswordException"
      ? code === "2" ? "That PDF password was not accepted. Check it and scan again. The password is used only to read this document and is not stored." : "This PDF is password-protected. Enter its PDF password below and scan again. The password is used only to read this document and is not stored."
      : name === "UnknownErrorException" && file.type === "application/pdf"
        ? "Foundly could not render this PDF for OCR. Download a fresh copy or upload a clear JPG/PNG scan of the ID."
        : name === "InvalidPDFException"
          ? "This PDF appears damaged or incomplete. Download it again or upload a clear JPG/PNG scan."
      : status === 401 || status === 403
      ? "The configured AI provider rejected its API key. Replace the key in .env.local and restart Foundly; you can still submit this ID for administrator review."
      : status === 429
        ? "AI OCR is temporarily rate-limited. Try again shortly or submit this ID for administrator review."
        : status === 404
          ? "The configured AI vision model is unavailable. Check GROQ_VISION_MODEL in .env.local and restart Foundly."
        : name.toLowerCase().includes("timeout")
          ? "AI OCR timed out. Try a clear JPG or PNG scan, or submit this ID for administrator review."
          : "AI OCR could not process this file. Try a clear JPG or PNG scan, or submit this ID for administrator review.";
    return Response.json({ status: "NEEDS_REVIEW", recognizedName: null, confidence: 0, message });
  }
}
