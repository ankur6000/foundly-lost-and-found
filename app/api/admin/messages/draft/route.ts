import OpenAI from "openai";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { offlineMessageDraft } from "@/lib/assistant-fallback";

export const runtime = "nodejs";
const DraftInput = z.object({ subject: z.string().trim().min(1).max(120), context: z.string().trim().min(1).max(3000), tone: z.enum(["warm", "formal", "concise"]).default("warm") });

export async function POST(request: Request) {
  const admin = await getAuthUser();
  if (!admin) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (admin.role !== "ADMIN") return Response.json({ error: "Admin access required." }, { status: 403 });
  const parsed = DraftInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Add a subject and message context before drafting." }, { status: 400 });
  const localDraft = () => Response.json({ draft: offlineMessageDraft(parsed.data.subject, parsed.data.context, parsed.data.tone), fallback: true });
  if (!process.env.GROQ_API_KEY) return localDraft();
  try {
    const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1" });
    const result = await client.responses.create({ model: process.env.GROQ_MODEL || "openai/gpt-oss-20b", instructions: "You are Zerg, Foundly's professional email-writing assistant. Draft an email body that directly addresses the supplied subject and responds to the supplied context. Use a suitable greeting, a clear subject-relevant opening, a concise explanation grounded only in the context, a useful next step or focused question, and a courteous Foundly sign-off. If the context is empty or only asks for a draft, write a first-contact email specific to the subject and ask for the most useful missing information. Never invent a status, completed action, policy, deadline, identity, or promise. Never request passwords, one-time codes, full payment numbers, or full identity-document numbers. Match the requested tone, keep under 180 words, and return only the email body without a subject heading or commentary.", input: `Tone: ${parsed.data.tone}\nEmail subject: ${parsed.data.subject}\nMember message or relevant context:\n${parsed.data.context}` });
    const draft = result.output_text.trim().slice(0, 4000);
    if (!draft) throw new Error("The AI returned an empty draft.");
    return Response.json({ draft });
  } catch (error) {
    const providerError = error instanceof OpenAI.APIError ? error : null;
    console.error("Groq email draft failed", { status: providerError?.status ?? null, code: providerError?.code ?? null, type: providerError?.type ?? null });
    return localDraft();
  }
}
