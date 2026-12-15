import sharp from "sharp";
import { z } from "zod";
import { cookies } from "next/headers";
import { createSession, hashPassword } from "@/lib/auth";
import { encryptPrivateText } from "@/lib/encryption";
import { extractSignatureInk } from "@/lib/signature-image";
import { GOOGLE_SIGNUP_COOKIE, verifyGoogleSignupToken } from "@/lib/google-signup";
import { prisma } from "@/lib/prisma";
import { generateRegistrationConfirmationPdf } from "@/lib/registration-confirmation-pdf";
import { sendPlatformEmail } from "@/lib/platform-email";
import { normalizePhonePassword } from "@/lib/face-verification-otp";
import { deleteSignupEmailVerification, readSignupEmailVerification } from "@/lib/signup-email-verification";
import { classifyDatabaseIssue, databaseIssueMessage } from "@/lib/database-status";

export const runtime = "nodejs";

const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const MAX_SIGNATURE_BYTES = 1024 * 1024;
const RegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/, "Enter a valid mobile number with country code."),
  password: z.string().max(128).optional().default(""),
  addressLine1: z.string().trim().min(1, "Enter your street address.").max(160),
  addressLine2: z.string().trim().min(1, "Enter your apartment, suite, or unit. If not applicable, enter N/A.").max(160),
  city: z.string().trim().min(1, "Enter your city or locality.").max(100),
  region: z.string().trim().min(1, "Enter your state or region.").max(100),
  postalCode: z.string().trim().min(1, "Enter your postal code.").max(24),
  country: z.string().trim().min(1, "Enter your country.").max(100),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
});

function optionalNumber(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

async function encryptedAvatar(value: FormDataEntryValue | null) {
  if (!(value instanceof File) || value.size === 0) return { data: null, mime: null };
  if (value.size > MAX_AVATAR_BYTES) throw new Error("PROFILE_PHOTO_TOO_LARGE");
  const input = Buffer.from(await value.arrayBuffer());
  const metadata = await sharp(input).metadata();
  if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || !metadata.width || !metadata.height || metadata.width * metadata.height > 20_000_000) {
    throw new Error("PROFILE_PHOTO_INVALID");
  }
  const image = await sharp(input).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  return { data: encryptPrivateText(image.toString("base64")), mime: "image/webp" };
}

async function encryptedSignature(fileValue: FormDataEntryValue | null, dataUrlValue: FormDataEntryValue | null) {
  let input: Buffer | null = null;
  if (fileValue instanceof File && fileValue.size > 0) {
    if (fileValue.size > MAX_SIGNATURE_BYTES) throw new Error("SIGNATURE_TOO_LARGE");
    input = Buffer.from(await fileValue.arrayBuffer());
  } else if (typeof dataUrlValue === "string" && dataUrlValue) {
    const match = dataUrlValue.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error("SIGNATURE_INVALID");
    input = Buffer.from(match[2], "base64");
    if (input.length > MAX_SIGNATURE_BYTES) throw new Error("SIGNATURE_TOO_LARGE");
  }
  if (!input) return { data: null, mime: null };
  const png = await extractSignatureInk(input);
  return { data: encryptPrivateText(png.toString("base64")), mime: "image/png" };
}

export async function POST(request: Request) {
  let form: FormData;
  try { form = await request.formData(); } catch { return Response.json({ error: "Invalid registration form." }, { status: 400 }); }
  if (form.get("consent") !== "on") return Response.json({ error: "Please accept the profile data consent to create your account." }, { status: 400 });
  const cookieJar = await cookies();
  const googleIdentity = verifyGoogleSignupToken(cookieJar.get(GOOGLE_SIGNUP_COOKIE)?.value);
  const googleSignup = form.get("googleSignup") === "on";

  const parsed = RegistrationSchema.safeParse({
    name: form.get("name"), email: form.get("email"), phone: form.get("phone"), password: String(form.get("password") ?? ""),
    addressLine1: form.get("addressLine1"), addressLine2: form.get("addressLine2"), city: form.get("city"),
    region: form.get("region"), postalCode: form.get("postalCode"), country: form.get("country"),
    latitude: optionalNumber(form, "latitude"), longitude: optionalNumber(form, "longitude"),
  });
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check the registration fields and try again." }, { status: 400 });
  if (googleSignup && (!googleIdentity || googleIdentity.email !== parsed.data.email || googleIdentity.name !== parsed.data.name)) return Response.json({ error: "Google verification expired. Continue with Google again." }, { status: 401 });
  if (!googleSignup && (parsed.data.password.length < 10 || !/[A-Za-z]/.test(parsed.data.password) || !/[0-9]/.test(parsed.data.password))) return Response.json({ error: "Use a password with at least 10 characters, a letter, and a number." }, { status: 400 });
  let signupVerificationId: string | null = null;
  if (!googleSignup) {
    const attemptId = String(form.get("emailVerificationAttemptId") ?? "");
    if (!attemptId) return Response.json({ error: "Verify your email with the code in the protected PDF before creating your account." }, { status: 403 });
    try {
      const verification = await readSignupEmailVerification(parsed.data.email);
      const phoneDigits = normalizePhonePassword(parsed.data.phone);
      if (!verification || verification.attemptId !== attemptId || verification.phoneDigits !== phoneDigits || !verification.verifiedAtMs || verification.expiresAtMs <= Date.now()) {
        return Response.json({ error: "Email verification is missing or expired. Verify your email again before creating your account." }, { status: 403 });
      }
      signupVerificationId = verification.attemptId;
    } catch {
      return Response.json({ error: "Email verification could not be checked. Confirm MongoDB is connected and try again." }, { status: 503 });
    }
  }
  if ((parsed.data.latitude === null) !== (parsed.data.longitude === null)) return Response.json({ error: "Location needs both latitude and longitude." }, { status: 400 });
  const signatureValue = form.get("signature");
  const signatureFileValue = form.get("signatureFile");
  const hasSignatureUpload = signatureFileValue instanceof File && signatureFileValue.size > 0;
  const hasSignatureDrawing = typeof signatureValue === "string" && signatureValue.length > 0;
  if (form.get("signatureConsent") !== "on") return Response.json({ error: "Confirm that you want your required signature encrypted and saved to your profile." }, { status: 400 });
  if (!hasSignatureDrawing && !hasSignatureUpload) return Response.json({ error: "Draw or upload your profile signature before creating an account." }, { status: 400 });

  try {
    const avatar = await encryptedAvatar(form.get("avatar"));
    if (!avatar.data) return Response.json({ error: "Add a profile photo before creating an account." }, { status: 400 });
    const signature = await encryptedSignature(form.get("signatureFile"), form.get("signature"));
    if (!signature.data) return Response.json({ error: "Add a readable profile signature before creating an account." }, { status: 400 });
    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone || null,
        passwordHash: googleSignup ? null : await hashPassword(parsed.data.password),
        addressLine1: parsed.data.addressLine1 || null,
        addressLine2: parsed.data.addressLine2 || null,
        city: parsed.data.city || null,
        region: parsed.data.region || null,
        postalCode: parsed.data.postalCode || null,
        country: parsed.data.country || null,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        profilePhotoEncrypted: avatar.data ? Uint8Array.from(avatar.data) : null,
        profilePhotoMime: avatar.mime,
        signatureEncrypted: signature.data ? Uint8Array.from(signature.data) : null,
        signatureMime: signature.mime,
        profileConsentAt: new Date(),
        emailVerifiedAt: new Date(),
      },
      select: { id: true, name: true, email: true, phone: true, addressLine1: true, addressLine2: true, city: true, region: true, postalCode: true, country: true, latitude: true, longitude: true, profilePhotoEncrypted: true, profilePhotoMime: true, signatureEncrypted: true, signatureMime: true, emailVerifiedAt: true, createdAt: true },
    });
    if (googleSignup) cookieJar.delete(GOOGLE_SIGNUP_COOKIE);
    if (signupVerificationId) await deleteSignupEmailVerification(user.email, signupVerificationId).catch(() => undefined);
    await createSession(user.id, request);
    let emailDelivery: Awaited<ReturnType<typeof sendPlatformEmail>> = { sent: false, configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL), reason: null };
    try {
      const pdf = await generateRegistrationConfirmationPdf(user);
      emailDelivery = await sendPlatformEmail({
        to: user.email,
        recipientName: user.name || "Foundly member",
        subject: "Your Foundly account and registration record",
        text: `Hello ${user.name || "Foundly member"},\n\nYour Foundly account has been created. Your private, two-page registration confirmation is attached as a PDF. Keep it with your personal records.\n\nRegistration reference: FDY-${user.id.toUpperCase()}`,
        action: { label: "Open your dashboard", url: "/dashboard" },
        attachments: [{ filename: `foundly-registration-${user.id}.pdf`, content: pdf, contentType: "application/pdf" }],
      });
    } catch (error) {
      console.error("Registration email preparation failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    }
    await prisma.notification.create({ data: {
      userId: user.id, channel: "EMAIL", status: emailDelivery.sent ? "SENT" : "FAILED",
      destination: user.email, template: "ACCOUNT_REGISTERED", title: `Account created${emailDelivery.referenceNumber ? ` | SR ${emailDelivery.referenceNumber}` : ""}`, message: `Your private registration confirmation email was prepared.${emailDelivery.referenceNumber ? `\n\nService reference: SR ${emailDelivery.referenceNumber}` : ""}`,
      href: "/registration/confirmation", sentAt: emailDelivery.sent ? new Date() : null,
    } }).catch(() => undefined);
    return Response.json({
      ok: true,
      registrationRef: `FDY-${user.id.toUpperCase()}`,
      emailSent: emailDelivery.sent,
      redirect: `/registration/confirmation?ref=${encodeURIComponent(user.id)}&mail=${emailDelivery.sent ? "sent" : "pending"}`,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "PROFILE_PHOTO_TOO_LARGE") return Response.json({ error: "Profile photo must be 4 MB or smaller." }, { status: 413 });
    if (error instanceof Error && error.message === "PROFILE_PHOTO_INVALID") return Response.json({ error: "Use a valid JPG, PNG, or WebP profile photo." }, { status: 415 });
    if (error instanceof Error && error.message === "SIGNATURE_TOO_LARGE") return Response.json({ error: "Signature image must be 1 MB or smaller." }, { status: 413 });
    if (error instanceof Error && ["SIGNATURE_INVALID", "SIGNATURE_EMPTY"].includes(error.message)) return Response.json({ error: "Use a valid signature image with visible ink." }, { status: 415 });
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return Response.json({ error: "An account with this email already exists. Try signing in." }, { status: 409 });
    if (error instanceof Error && error.message.includes("AI_ENCRYPTION_KEY")) {
      return Response.json({ error: "Private profile encryption is not configured correctly. Restart Foundly after adding a valid AI_ENCRYPTION_KEY to .env.local." }, { status: 503 });
    }
    const errorCode = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    console.error("Registration persistence failed", { errorName: error instanceof Error ? error.name : "UnknownError", errorCode: errorCode || undefined });
    if (["P2021", "P2022"].includes(errorCode)) {
      return Response.json({ error: "The MongoDB schema is out of date. Run `npx prisma db push`, then retry registration." }, { status: 503 });
    }
    if (["P1000", "P1001", "P1002", "P1011", "P1012", "P1013", "P1017", "P2010"].includes(errorCode)) {
      return Response.json({ error: databaseIssueMessage(classifyDatabaseIssue(error)) }, { status: 503 });
    }
    return Response.json({ error: "Registration could not be completed. Confirm the database and encryption key are configured." }, { status: 503 });
  }
}
