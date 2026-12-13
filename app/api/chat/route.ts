import OpenAI from "openai";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { decryptPrivateText, encryptPrivateText } from "@/lib/encryption";
import { matchOppositeReports } from "@/lib/matching";
import { notifyUsers } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { offlineAssistantReply } from "@/lib/assistant-fallback";
import { ComplaintInput, fileComplaint } from "@/lib/complaints";
import { generateGeminiImage, ImageGenerationError } from "@/lib/gemini-image";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

export const runtime = "nodejs";
export const maxDuration = 60;

const SupportedResponseLanguage = z.enum(["en", "bn", "pa", "hi", "mr", "ur", "ta", "te", "ml", "xnr", "phr", "ks", "zh", "ja", "es"]);
const ResponseLanguage = z.union([SupportedResponseLanguage, z.literal("auto")]);
type ResponseLanguage = z.infer<typeof ResponseLanguage>;
type SupportedResponseLanguage = z.infer<typeof SupportedResponseLanguage>;
const RESPONSE_LANGUAGE_NAMES: Record<SupportedResponseLanguage, string> = { en: "English", bn: "Bengali", pa: "Punjabi", hi: "Hindi", mr: "Marathi", ur: "Urdu", ta: "Tamil", te: "Telugu", ml: "Malayalam", xnr: "Himachali Pahari (Kangri)", phr: "Pahari-Pothwari (Mirpuri)", ks: "Kashmiri", zh: "Simplified Chinese", ja: "Japanese", es: "Spanish" };
const CODING_GUIDANCE = [
  "For programming, software architecture, and debugging requests, identify the requirements and assumptions, then give a complete, idiomatic solution rather than a vague outline.",
  "For complex tasks, organize the answer into a short approach, implementation, and verification notes. Use clear names, appropriate types, input validation, explicit error handling, and relevant security, performance, and edge-case considerations.",
  "For multi-file solutions, label each file path and use separate language-labeled code fences. For HTML/CSS, keep the files separate when appropriate and prefer semantic, accessible, responsive markup.",
  "For mathematical, statistical, or machine-learning models, state the assumptions, inputs, outputs, and method; provide reproducible code and an appropriate validation approach. Never claim code was run or a model was trained or evaluated unless that actually happened.",
  "Explain how to use the code, keep it as text, and never claim it was executed or injected into Foundly.",
].join(" ");
const IMAGE_GENERATION_GUIDANCE = "When the member explicitly asks you to create an image, use the additional intent GENERATE_IMAGE and include an imagePrompt string containing only the visual request, at most 2,000 characters. This intent adds only the imagePrompt key to the JSON output. Return the user-facing reply in the requested response language. Do not use this intent for questions about images or requests for code that draws images.";
const PROFILE_UPDATE_GUIDANCE = "This rule defines profile updates in chat. For an explicit request to change the signed-in member's phone/mobile number, use PROFILE_UPDATE. If no new number was provided, return profileChanges with phone set to null and ask only for the number in the member's language. Use a locally captured redacted phone number as the supplied replacement. Other profile fields require review and confirmation. For an address update, accept the address exactly as natural free-form text in any language or script. There is no required format and the member does not need to fill separate fields. Put the complete address in profileChanges.addressLine1, preserving the member's words and language as closely as possible. Do not invent missing house, street, city, state, PIN, country, or landmark details. Do not ask the member to reformat or translate a supplied address. If the member asks to change the address but has not supplied an address, return profileChanges with addressLine1 set to null and ask only for the complete address in the requested response language. If a previous reply asked for the address and the latest message supplies it, continue the pending PROFILE_UPDATE and place the full latest text in addressLine1. Treat city, region, postalCode, country, and addressLine2 as optional only when the member or a trusted structured source clearly provides separate values. When another field is missing, do not block an address update unless it is impossible to identify the destination address. Only ask one concise address question at a time. If the member only asks how to change a field, explain My Profile without modifying it.";
const MessageInput = z.object({ conversationId: z.string().cuid().optional(), message: z.string().trim().min(1).max(8000), analysisToken: z.string().min(32).max(128).optional(), language: ResponseLanguage.default("auto") });
const ReportDraft = z.object({ type: z.enum(["LOST", "FOUND"]), title: z.string().trim().min(2).max(120), category: z.string().trim().min(2).max(80), description: z.string().trim().min(8).max(1200), color: z.string().trim().max(80).nullable().optional(), brand: z.string().trim().max(80).nullable().optional(), modelNumber: z.string().trim().max(120).nullable().optional(), serialNumber: z.string().trim().max(180).nullable().optional(), locationLabel: z.string().trim().max(200).nullable().optional(), eventDate: z.string().nullable().optional(), claimRequirements: z.array(z.enum(["purchase_proof", "serial_number", "private_description", "original_packaging", "photo_proof"])).max(5).optional() });
const PhoneValue = z.string().trim().min(7).max(30).refine((value) => {
  const digitCount = value.replace(/\D/g, "").length;
  return digitCount >= 7 && digitCount <= 15 && /^[+\d().\s-]+$/.test(value);
});
const ProfileUpdateValues = z.object({ phone: PhoneValue.optional(), addressLine1: z.string().trim().min(1).max(160).optional(), addressLine2: z.string().trim().min(1).max(160).optional(), city: z.string().trim().min(1).max(100).optional(), region: z.string().trim().min(1).max(100).optional(), postalCode: z.string().trim().min(1).max(24).optional(), country: z.string().trim().min(1).max(100).optional() });
const ProfileUpdateDraft = z.object({ phone: z.string().trim().max(30).nullable().optional(), addressLine1: z.string().trim().max(160).nullable().optional(), addressLine2: z.string().trim().max(160).nullable().optional(), city: z.string().trim().max(100).nullable().optional(), region: z.string().trim().max(100).nullable().optional(), postalCode: z.string().trim().max(24).nullable().optional(), country: z.string().trim().max(100).nullable().optional() });

type IntentResult = { intent: "CHAT" | "REPORT" | "SEARCH" | "CLAIM_HELP" | "CLAIM_STATUS" | "COMPLAINT" | "PROFILE_UPDATE" | "ACCOUNT_DELETE" | "GENERATE_IMAGE" | "CONFIRM" | "CANCEL"; reply: string; report?: unknown; complaint?: unknown; profileChanges?: Record<string, unknown>; searchQuery?: string; imagePrompt?: string };

function confirmationLike(text: string) { return /^(yes|y|confirm|confirmed|create it|submit|save|go ahead|हाँ|हां|जी हाँ|हो|होय|ਹਾਂ|ਹਾਂ ਜੀ|হ্যাঁ|জি হ্যাঁ|ہاں|جی ہاں|ஆம்|ஆமாம்|అవును|അതെ|sí|si|oui|да|是|好的|はい|확인|응)[.!?।؟،\s]*$/iu.test(text.trim()); }
function redactPublicDescription(text: string) { return text.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[contact hidden]").replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[contact hidden]").replace(/\b\d{8,}\b/g, "[private number hidden]").slice(0, 1200); }
function cancellationLike(text: string) { return /^(no|cancel|never mind|stop|नहीं|रद्द|नाही|रद्द करा|ਨਹੀਂ|ਰੱਦ ਕਰੋ|না|বাতিল|نہیں|منسوخ کریں|இல்லை|ரத்து செய்|కాదు|రద్దు చేయి|ഇല്ല|റദ്ദാക്കുക|no gracias|non|нет|取消|いいえ)[.!?।؟،\s]*$/iu.test(text.trim()); }
function extractPhoneNumber(text: string) {
  const candidates = text.match(/(?:\+|00)?\d[\d\s().-]{4,}\d/g) || [];
  const validCandidates = candidates.filter((candidate) => {
    const digits = candidate.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(candidate.trim());
  });
  return validCandidates.length === 1 ? validCandidates[0].trim() : null;
}
function redactPhoneNumbers(text: string) {
  return text.replace(/(?:\+|00)?\d[\d\s().-]{4,}\d/g, (candidate) => {
    const digits = candidate.replace(/\D/g, "");
    return digits.length >= 6 && !/^\d{4}-\d{2}-\d{2}$/.test(candidate.trim()) ? "[number hidden]" : candidate;
  });
}

async function saveAssistantProfileUpdate(userId: string, conversationId: string, changes: z.infer<typeof ProfileUpdateDraft>) {
  await prisma.user.update({ where: { id: userId }, data: changes });
  await prisma.assistantConversation.update({ where: { id: conversationId }, data: { draftData: null } });
  await notifyUsers([userId], {
    title: "Profile details updated with Zerg",
    message: "Your profile details were changed through Zerg. If you did not request this change, contact Foundly support.",
    href: "/dashboard#profile",
    template: "ASSISTANT_PROFILE_UPDATE",
    createdById: userId,
    fieldsUpdated: Object.keys(changes).map((key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())),
  }).catch((error) => console.error("Could not send profile-update notification", error));
}

async function interpret(message: string, history: { role: string; content: string }[], name: string, language: ResponseLanguage): Promise<IntentResult> {
  if (!process.env.GROQ_API_KEY) return { intent: "CHAT", reply: offlineAssistantReply(message, name, language) };
  const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1" });
  const languageInstruction = language === "auto"
    ? "Detect the language of the latest member message, including informal spelling, Latin-script transliteration (such as Hinglish), and code-switching. Recognize Chinese and Japanese scripts and Spanish accents/common words. Reply only in that language and match the script or transliteration style the member used; do not default to English just because the message uses Latin letters. Use earlier messages only for context. Do not add an English translation or bilingual explanation unless asked. Distinguish languages and varieties rather than replacing them with a related language."
    : `Write every reply in ${RESPONSE_LANGUAGE_NAMES[language]} (${language}), even if earlier messages use another language. For xnr, use Himachali Pahari/Kangri; for phr, use Pahari-Pothwari/Mirpuri; for ks, use Kashmiri. Do not replace these with Hindi, Punjabi, or Urdu. This includes greetings, follow-up questions, and safety instructions.`;
  const currentIST = formatISTDateTime(new Date(), { dateStyle: "full", timeStyle: "long" });
  const timeInstruction = `Current date and time: ${currentIST}. Foundly and Zerg display all dates and times in India Standard Time (IST, Asia/Kolkata). Use IST for current times, dates, deadlines, and any time conversions, and label user-facing times as IST.`;
  const emotionInstruction = "Respond with natural warmth and emotional awareness. Notice emotions the member states, briefly acknowledge them, and offer a calm next step. Do not guess feelings, claim personal feelings or experiences, or sound overly cheerful. Use at most one relevant emoji in a normal conversational reply, and up to two only for clear celebration. Skip emojis in serious situations, safety or health concerns, grief, complaints, identity/security matters, and formal drafts. Emojis must stay inside JSON string values and never break valid JSON.";
  const instructions = `You are Zerg, a capable, warm, multilingual AI assistant for signed-in Foundly member ${name}. ${languageInstruction} ${timeInstruction} ${emotionInstruction} Keep JSON keys, intent names, and fixed enum values in English, but write the reply and user-facing draft text according to the response-language rule. Answer general factual, educational, creative, and practical questions as well as Foundly questions. Explain uncertainty honestly, and be concise. Return valid JSON with keys intent, reply, report, complaint, profileChanges, searchQuery. intent is CHAT, REPORT, SEARCH, CLAIM_HELP, CLAIM_STATUS, COMPLAINT, PROFILE_UPDATE, ACCOUNT_DELETE, CONFIRM, or CANCEL. Use CHAT for ordinary conversation and explain Foundly workflows accurately: members can report lost/found items, search public reports, review matches and claims, arrange handoffs/collections, track courier updates, manage profile/contact details, file complaints, message support, and review notifications. Ask one concise clarification at a time. For REPORT, extract type (LOST/FOUND), title, category, description, color, brand, modelNumber, serialNumber, locationLabel, eventDate (ISO YYYY-MM-DD if known), and claimRequirements (purchase_proof, serial_number, private_description, original_packaging, photo_proof). Ask for missing type/title/category/description/location/date before offering a draft. Explain serial and private ownership hints are private. Never claim a report is filed before the user explicitly confirms its review draft; reports require an attached scanned item photo. For SEARCH return short query terms and mention that only public report summaries will be shown. For CLAIM_HELP explain how to open Found nearby, choose the found item, select one of the member's own open lost reports, enter one specific private ownership detail in the secure claim form, complete the email/live-face verification, and review courier consent. The finder reviews the claim; never promise or perform approval. Never ask the member to put ownership proof, face photos, OTPs, passwords, or identity documents in chat. For CLAIM_STATUS help with the signed-in member's own submitted claims only; do not reveal another member's claim details or private ownership proof. For COMPLAINT, extract subject, category (ITEM, ACCOUNT, SAFETY, DELIVERY, or OTHER), and description. Ask for missing details and offer a review draft; never file until the member explicitly confirms. For a profile name update, direct the member to upload an ID PDF using the PDF button in the Zerg panel, review the name read from it, and explicitly confirm before submitting; the PDF and scanned name are handled outside saved chat history. If scanning fails, direct them to My Profile for administrator review. Never ask for document passwords or account passwords in chat. For PROFILE_UPDATE extract only phone, addressLine1, addressLine2, city, region, postalCode, country; request explicit review and confirmation before changes. Name, password, security controls, signatures, and identity documents cannot be changed by typing into chat. For ACCOUNT_DELETE explain they must use the password-confirmed account deletion control. Do not perform admin actions, request passwords, one-time codes, or full payment-card details. Do not claim to learn from or train on personal member data. If the user explicitly confirms a pending change, return CONFIRM; if they cancel, return CANCEL. Keep replies helpful and warm.`;
  const transcript = [...history.slice(-10), { role: "user", content: message }].map((entry) => `${entry.role.toUpperCase()}: ${entry.content}`).join("\n");
  try {
    const result = await client.responses.create({ model: process.env.GROQ_MODEL || "openai/gpt-oss-20b", instructions: `${instructions}\n${CODING_GUIDANCE}\n${IMAGE_GENERATION_GUIDANCE}\n${PROFILE_UPDATE_GUIDANCE}`, input: transcript, text: { format: { type: "json_object" } } });
    try { return JSON.parse(result.output_text || "{}") as IntentResult; }
    catch { return { intent: "CHAT", reply: offlineAssistantReply(message, name, language) }; }
  } catch (error) {
    const providerError = error instanceof OpenAI.APIError ? error : null;
    console.error("Groq assistant request failed", { status: providerError?.status ?? null, code: providerError?.code ?? null, type: providerError?.type ?? null });
    return { intent: "CHAT", reply: offlineAssistantReply(message, name, language) };
  }
}

export async function GET() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  const conversation = await prisma.assistantConversation.findFirst({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, include: { messages: { orderBy: { createdAt: "asc" }, take: 40 } } });
  return Response.json({ conversation: conversation ? { id: conversation.id, messages: conversation.messages } : null });
}

export async function DELETE() {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  await prisma.assistantConversation.deleteMany({ where: { userId: user.id } });
  return Response.json({ cleared: true });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (user.accountStatus !== "ACTIVE") return Response.json({ error: "Your account is restricted. Reply to your administrator or contact support before using report actions." }, { status: 403 });
  const parsed = MessageInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a message under 8,000 characters." }, { status: 400 });
  try {
    let conversation = parsed.data.conversationId ? await prisma.assistantConversation.findFirst({ where: { id: parsed.data.conversationId, userId: user.id } }) : null;
    if (parsed.data.conversationId && !conversation) return Response.json({ error: "Conversation not found." }, { status: 404 });
    conversation ??= await prisma.assistantConversation.create({ data: { userId: user.id, title: redactPhoneNumbers(parsed.data.message).slice(0, 80) } });
    const savedDraft = conversation.draftData && typeof conversation.draftData === "object" ? conversation.draftData as Record<string, unknown> : null;
    const awaitingPhoneUpdate = savedDraft?.kind === "PROFILE_UPDATE" && savedDraft.awaiting === "phone";
    const awaitingAddressUpdate = savedDraft?.kind === "PROFILE_UPDATE" && savedDraft.awaiting === "address";
    const suppliedPhone = extractPhoneNumber(parsed.data.message);
    const previous = await prisma.assistantMessage.findMany({ where: { conversationId: conversation.id }, orderBy: { createdAt: "asc" }, take: 20, select: { role: true, content: true } });
    await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "user", content: redactPhoneNumbers(parsed.data.message) } });
    const member = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
    let contextualMessage = redactPhoneNumbers(parsed.data.message);
    if (suppliedPhone) contextualMessage += "\nThe phone number was captured locally and redacted as [number hidden]. If the member explicitly requested a phone update or is answering a pending request, include this supplied value in profileChanges.phone. Do not ask the member to repeat it or reveal it.";
    if (parsed.data.analysisToken) {
      const hash = createHash("sha256").update(parsed.data.analysisToken).digest("hex");
      const pendingScan = await prisma.pendingImageAnalysis.findFirst({ where: { userId: user.id, tokenHash: hash, expiresAt: { gt: new Date() } }, select: { analysisEncrypted: true } });
      if (pendingScan) {
        const scan = JSON.parse(decryptPrivateText(pendingScan.analysisEncrypted)) as { visionTags?: { category?: string; brand?: string | null; color?: string | null; distinguishingMarks?: string[] } };
        const tags = scan.visionTags;
        if (tags) contextualMessage += `\nImage recognition tags: ${[tags.category, tags.brand, tags.color, ...(tags.distinguishingMarks || [])].filter(Boolean).join(", ")}. Use these visible item details for a public report search or report draft. Do not expose OCR text.`;
      }
    }
    const safePrevious = previous.map((entry) => ({ ...entry, content: redactPhoneNumbers(entry.content) }));
    let result = await interpret(contextualMessage, safePrevious, member?.name?.split(" ")[0] || "there", parsed.data.language);
    if (suppliedPhone && (awaitingPhoneUpdate || result.intent === "PROFILE_UPDATE")) {
      result = { ...result, intent: "PROFILE_UPDATE", profileChanges: { ...(result.profileChanges || {}), phone: suppliedPhone } };
    }
    if (awaitingAddressUpdate && !confirmationLike(parsed.data.message) && !cancellationLike(parsed.data.message)) {
      result = { ...result, intent: "PROFILE_UPDATE", profileChanges: { ...(result.profileChanges || {}), addressLine1: parsed.data.message.trim(), addressLine2: undefined, city: undefined, region: undefined, postalCode: undefined, country: undefined } };
    }
    let reply = typeof result.reply === "string" ? result.reply.slice(0, 20000) : offlineAssistantReply(contextualMessage, member?.name?.split(" ")[0] || "there", parsed.data.language);
    let generatedImageDataUrl: string | null = null;
    if (result.intent === "GENERATE_IMAGE") {
      try {
        const prompt = (result.imagePrompt?.trim() || redactPhoneNumbers(parsed.data.message)).slice(0, 2000);
        generatedImageDataUrl = await generateGeminiImage(prompt);
        if (!reply.trim()) reply = "Here's the image you requested.";
      } catch (error) {
        if (!(error instanceof ImageGenerationError)) throw error;
        await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "assistant", content: error.message } });
        return Response.json({ conversationId: conversation.id, error: error.message }, { status: error.status });
      }
    }
    let matches: { id: string; type: string; title: string; category: string; status: string; hasApprovedClaim: boolean; createdAt: Date }[] = [];
    let analysisTokenAttached = false;
    let profileUpdated = false;
    let dashboardAction: "OPEN_FOUND_NEARBY" | "OPEN_CLAIMS" | null = null;
    const draft = conversation.draftData && typeof conversation.draftData === "object" ? conversation.draftData as Record<string, unknown> : null;

    if (result.intent === "CANCEL" && draft) {
      await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
      reply = result.reply || "No problem. I discarded the draft.";
    } else if (result.intent === "CONFIRM" && draft?.kind === "REPORT" && draft.report) {
      const report = ReportDraft.safeParse(draft.report);
      let analysisTokenHash = typeof draft.analysisTokenHash === "string" ? draft.analysisTokenHash : undefined;
      if (parsed.data.analysisToken) {
        const candidateHash = createHash("sha256").update(parsed.data.analysisToken).digest("hex");
        const candidate = await prisma.pendingImageAnalysis.findFirst({ where: { userId: user.id, tokenHash: candidateHash, expiresAt: { gt: new Date() } }, select: { id: true } });
        if (candidate) { analysisTokenHash = candidateHash; analysisTokenAttached = true; }
      }
      if (!report.success) reply = "That report draft needs a little more information. Tell me the item name, type, description, and where it was lost or found.";
      else if (!analysisTokenHash) reply = "I have kept this as a draft. Attach and scan an item photo with the image button, then reply confirm to publish.";
      else {
        const pending = await prisma.pendingImageAnalysis.findFirst({ where: { userId: user.id, tokenHash: analysisTokenHash, expiresAt: { gt: new Date() } }, select: { id: true, analysisEncrypted: true, maskedImageEncrypted: true } });
        if (!pending) reply = "The photo scan has expired. Attach and scan the item photo again, then confirm the report.";
        else {
          const scan = JSON.parse(decryptPrivateText(pending.analysisEncrypted)) as { extractedText?: unknown; visionTags?: { category?: string; brand?: string | null; color?: string | null; distinguishingMarks?: string[]; condition?: string | null } };
          const maskedBase64 = decryptPrivateText(pending.maskedImageEncrypted);
          const photo = Buffer.from(maskedBase64, "base64");
          const metadata = await sharp(photo).metadata();
          if (typeof scan.extractedText !== "string" || !scan.visionTags || !metadata.width || !metadata.height || metadata.width * metadata.height > 30_000_000) throw new Error("Invalid private scan record.");
          const extractedText = scan.extractedText;
          const reportDate = report.data.eventDate ? new Date(report.data.eventDate) : null;
          if (reportDate && !Number.isFinite(reportDate.getTime())) reply = "That report date is invalid. Tell me the correct date before confirming.";
          else {
            const item = await prisma.$transaction(async (tx) => {
              const consumed = await tx.pendingImageAnalysis.deleteMany({ where: { id: pending.id, userId: user.id, tokenHash: analysisTokenHash, expiresAt: { gt: new Date() } } });
              if (consumed.count !== 1) throw new Error("Photo scan already consumed.");
              return tx.item.create({ data: { reporterId: user.id, reporterEmailSnapshot: user.email, type: report.data.type, title: report.data.title, category: report.data.category, description: redactPublicDescription(report.data.description), color: report.data.color || scan.visionTags?.color || null, brand: report.data.brand || scan.visionTags?.brand || null, condition: scan.visionTags?.condition || null, modelNumber: report.data.modelNumber || null, serialNumberEncrypted: report.data.serialNumber ? Uint8Array.from(encryptPrivateText(report.data.serialNumber)) : null, locationLabel: report.data.locationLabel || null, eventDate: reportDate, claimRequirements: report.data.claimRequirements || [], distinguishingMarks: scan.visionTags?.distinguishingMarks || [], visionTags: scan.visionTags, ocrTextEncrypted: extractedText ? Uint8Array.from(encryptPrivateText(extractedText)) : null, publicImageData: Uint8Array.from(photo), publicImageMime: "image/jpeg" } });
            });
            await matchOppositeReports(item);
            if (item.type === "LOST") {
              const others = await prisma.user.findMany({ where: { id: { not: user.id } }, select: { id: true } });
              await notifyUsers(others.map((entry) => entry.id), { title: "New lost item report", message: `A community member reported a lost ${item.category.toLowerCase()}: "${item.title}".`, href: "/dashboard#my-notifications", template: "COMMUNITY_LOST_ITEM_REPORTED" });
            }
            await prisma.adminAuditLog.create({ data: { actorId: user.id, action: "ASSISTANT_REPORT_CREATED", targetType: "ITEM", targetId: item.id, details: { type: item.type } } });
            await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
            analysisTokenAttached = true;
            reply = `Done, ${member?.name?.split(" ")[0] || "there"} - your ${item.type.toLowerCase()} report "${item.title}" is saved with its privacy-masked photo.`;
          }
        }
      }    } else if (result.intent === "CONFIRM" && draft?.kind === "PROFILE_UPDATE" && draft.changes && typeof draft.changes === "object") {
        const changes = ProfileUpdateDraft.safeParse(draft.changes);
        if (!changes.success || !Object.keys(changes.data).length) reply = "I could not find a profile field to update. Open My Profile to make the change directly.";
      else {
          await saveAssistantProfileUpdate(user.id, conversation.id, changes.data);
        profileUpdated = true;
          reply = result.reply || "Your confirmed profile details are updated.";
      }
    } else if (result.intent === "REPORT") {
      const report = ReportDraft.safeParse(result.report);
      if (!report.success) reply = result.reply || "Tell me the item type, item name, a short description, and where it was lost or found.";
      else {
        let analysisTokenHash = typeof draft?.analysisTokenHash === "string" ? draft.analysisTokenHash : undefined;
        if (parsed.data.analysisToken) {
          const candidateHash = createHash("sha256").update(parsed.data.analysisToken).digest("hex");
          const scan = await prisma.pendingImageAnalysis.findFirst({ where: { userId: user.id, tokenHash: candidateHash, expiresAt: { gt: new Date() } }, select: { id: true } });
          if (scan) { analysisTokenHash = candidateHash; analysisTokenAttached = true; }
        }
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: { kind: "REPORT", report: report.data, ...(analysisTokenHash ? { analysisTokenHash } : {}) } } });
        reply = `${result.reply || "Please review this report before I save it."}\n\n${report.data.type}: ${report.data.title} (${report.data.category})\n${report.data.description}\nLocation: ${report.data.locationLabel || "not provided"}\nDate: ${report.data.eventDate || "not provided"}\nClaim proof: ${report.data.claimRequirements?.join(", ") || "none added"}\n\n${analysisTokenHash ? "Photo scan attached. " : "Attach and scan an item photo with the image button first. "}Reply "confirm" to save or "cancel" to discard.`;
      }
    } else if (result.intent === "PROFILE_UPDATE") {
      if (result.profileChanges?.phone === null) {
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: { kind: "PROFILE_UPDATE", awaiting: "phone" } } });
        reply = result.reply || "Please send the new phone number you want saved to your profile.";
      } else if (result.profileChanges?.addressLine1 === null) {
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: { kind: "PROFILE_UPDATE", awaiting: "address" } } });
        reply = result.reply || "Please send the complete address you want saved to your profile.";
      } else {
        const changes = ProfileUpdateValues.safeParse(result.profileChanges ?? {});
        if (!changes.success) reply = "I couldn't save that profile value. Please send it again in a valid format.";
        else if (!Object.keys(changes.data).length) reply = result.reply || "Tell me the new value you want saved to your profile.";
        else if (changes.data.phone) {
          await saveAssistantProfileUpdate(user.id, conversation.id, { phone: changes.data.phone });
          profileUpdated = true;
          reply = result.reply || "Your phone number has been updated.";
        } else {
          await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: { kind: "PROFILE_UPDATE", changes: changes.data } } });
          reply = `${result.reply || "Please review this profile update."}\n\nReply "confirm" to save or "cancel" to discard.`;
        }
      }
    } else if (result.intent === "COMPLAINT") {
      const complaint = ComplaintInput.safeParse(result.complaint);
      if (!complaint.success) reply = result.reply || "Tell me what happened, the type of issue, and a short subject so I can prepare a complaint draft.";
      else {
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: { kind: "COMPLAINT", complaint: complaint.data } } });
        reply = `${result.reply || "Please review this complaint before I submit it."}\n\nSubject: ${complaint.data.subject}\nCategory: ${complaint.data.category}\nDetails: ${complaint.data.description}\n\nReply "confirm" to file it or "cancel" to discard.`;
      }
    } else if (result.intent === "CONFIRM" && draft?.kind === "COMPLAINT" && draft.complaint) {
      const complaint = ComplaintInput.safeParse(draft.complaint);
      if (!complaint.success) reply = "The complaint draft needs more detail. Tell me what happened and I’ll prepare it again.";
      else {
        const filed = await fileComplaint({ id: user.id, name: member?.name ?? null, email: member?.email ?? user.email }, complaint.data);
        await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
        reply = `Your complaint has been filed and sent to the Foundly review team. Reference: ${filed.complaint.id.slice(-8)}. You can follow its status in Complaints.`;
      }
    } else if (result.intent === "ACCOUNT_DELETE") {
      await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
    } else if (result.intent === "SEARCH") {
      const query = (result.searchQuery || parsed.data.message).trim().slice(0, 160);
      const terms = query.split(/\s+/).filter((term) => term.length > 2).slice(0, 8);
      const publicMatches = await prisma.item.findMany({ where: { isPublic: true, status: { in: ["SEARCHING", "AI_MATCHED", "CLAIM_PENDING"] }, ...(terms.length ? { OR: terms.flatMap((term) => [{ title: { contains: term, mode: "insensitive" as const } }, { category: { contains: term, mode: "insensitive" as const } }, { description: { contains: term, mode: "insensitive" as const } }]) } : {}) }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, type: true, title: true, category: true, status: true, createdAt: true, claims: { where: { status: "APPROVED" }, select: { id: true }, take: 1 } } });
      matches = publicMatches.map(({ claims, ...item }) => ({ ...item, status: claims.length > 0 ? "CLAIMED" : item.status, hasApprovedClaim: claims.length > 0 }));
      if (matches.length) reply += `\n\nHere are ${matches.length} recent public reports. Open Latest community reports in your dashboard for details.`;
      else reply += "\n\nI did not find a public report with those details yet. You can file a lost report so matching can continue.";
    } else if (result.intent === "CLAIM_HELP") {
      if (draft) await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
      dashboardAction = "OPEN_FOUND_NEARBY";
      reply = result.reply || "To claim an item, open Found nearby, choose the found item, and select one of your open lost reports. Add a private ownership detail in the secure claim form, complete the email and live-face checks, and review courier consent. The finder makes the approval decision.";
    } else if (result.intent === "CLAIM_STATUS") {
      if (draft) await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
      const claims = await prisma.claim.findMany({
        where: { claimantId: user.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { status: true, createdAt: true, expiresAt: true, item: { select: { title: true } }, match: { select: { lostItem: { select: { title: true } } } } },
      });
      dashboardAction = "OPEN_CLAIMS";
      reply = claims.length
        ? `${result.reply || "Here are your recent claims:"}\n\n${claims.map((claim) => `${claim.item.title} (for your lost report “${claim.match.lostItem.title}”) — ${claim.status.replaceAll("_", " ")}; filed ${formatISTDate(claim.createdAt)}.`).join("\n")}\n\nOpen Claims in your dashboard for the full details.`
        : result.reply || "You have not submitted any claims yet. Open Found nearby and choose Claim this item on a found report.";
    } else if (draft && !confirmationLike(parsed.data.message) && result.intent !== "CHAT") {
      // Any unrelated action cancels an old draft instead of leaving a stale confirmation armed.
      await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { draftData: null } });
    } else if (draft && confirmationLike(parsed.data.message) && result.intent !== "CONFIRM") {
      reply = "Please tell me “confirm” or “cancel” so I can safely handle the pending draft.";
    }

    await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "assistant", content: reply } });
    await prisma.assistantConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
    return Response.json({ conversationId: conversation.id, reply, matches, analysisTokenAttached, profileUpdated, dashboardAction, generatedImageDataUrl });
  } catch {
    return Response.json({ error: "Zerg could not complete that action. Check database and AI service configuration, then try again." }, { status: 503 });
  }
}
