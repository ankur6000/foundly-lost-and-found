import { getLocalDraft, listLocalDrafts, saveLocalDraft, deleteLocalDraft } from "@/lib/local-first";

type LocalCredential = { email: string; name: string; salt: string; verifier: string; iterations: number };
const ITERATIONS = 310_000;

function encode(value: Uint8Array) {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function decode(value: string) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function credentialId(email: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase())));
  return `local-account-${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function verifierFor(password: string, salt: Uint8Array, iterations: number) {
  const encodedPassword = new TextEncoder().encode(password).buffer as ArrayBuffer;
  const saltBuffer = Uint8Array.from(salt).buffer as ArrayBuffer;
  const key = await crypto.subtle.importKey("raw", encodedPassword, "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations }, key, 256));
}

export async function findLocalCredential(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const record = await getLocalDraft<LocalCredential>(await credentialId(normalizedEmail)).catch(() => null);
  const credential = record?.payload;
  if (!credential || credential.email !== normalizedEmail || typeof credential.name !== "string" || credential.iterations < 100_000 || credential.iterations > 1_000_000) return null;
  return { email: credential.email, name: credential.name };
}

/** Finds a local account by its saved credential or active registration receipt. */
export async function findLocalAccount(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const credential = await findLocalCredential(normalizedEmail);
  if (credential) return credential;

  const registrations = await listLocalDrafts("registration").catch(() => []);
  for (const registration of registrations) {
    const payload = registration.payload as { values?: Record<string, string>; localAccountActive?: boolean };
    const savedEmail = payload?.values?.email?.trim().toLowerCase();
    const savedName = payload?.values?.name?.trim();
    if (payload?.localAccountActive === true && savedEmail === normalizedEmail && savedName) return { email: savedEmail, name: savedName };
  }
  return null;
}

export async function saveLocalCredential(email: string, name: string, password: string) {
  if (!globalThis.crypto?.subtle) throw new Error("Secure browser password storage is unavailable. Use localhost or HTTPS for local sign-in.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const verifier = await verifierFor(password, salt, ITERATIONS);
  const credential: LocalCredential = { email: email.trim().toLowerCase(), name: name.trim(), salt: encode(salt), verifier: encode(verifier), iterations: ITERATIONS };
  await saveLocalDraft(await credentialId(email), "local-account", credential);
}

/** Update only the display name while preserving the locally stored password verifier. */
export async function updateLocalAccountName(email: string, name: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const id = await credentialId(normalizedEmail);
  const record = await getLocalDraft<LocalCredential>(id).catch(() => null);
  if (!record?.payload || record.payload.email !== normalizedEmail) return;
  await saveLocalDraft(id, "local-account", { ...record.payload, name: name.trim() });
}

export async function activateLocalRegistration(email: string, name: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const registrations = await listLocalDrafts("registration");
  const existing = registrations.find((draft) => {
    const payload = draft.payload as { values?: Record<string, unknown> };
    return typeof payload.values?.email === "string" && payload.values.email.trim().toLowerCase() === normalizedEmail;
  });
  if (existing) {
    const payload = existing.payload as { values?: Record<string, unknown>; [key: string]: unknown };
    const savedName = typeof payload.values?.name === "string" ? payload.values.name : "";
    const requestedName = name.trim();
    const activeName = requestedName && requestedName !== "Foundly member" ? requestedName : savedName || requestedName || "Foundly member";
    await saveLocalDraft(existing.id, "registration", {
      ...payload,
      localAccountActive: true,
      values: { ...(payload.values ?? {}), email: normalizedEmail, name: activeName },
    });
    return;
  }
  const localId = (await credentialId(normalizedEmail)).replace("local-account-", "");
  await saveLocalDraft(`local-profile-${localId}`, "registration", {
    values: { email: normalizedEmail, name: name.trim() || "Foundly member" },
    localAccountActive: true,
  });
}

export async function verifyLocalCredential(email: string, password: string) {
  if (!globalThis.crypto?.subtle) return null;
  const record = await getLocalDraft<LocalCredential>(await credentialId(email)).catch(() => null);
  const credential = record?.payload;
  if (!credential || credential.email !== email.trim().toLowerCase() || credential.iterations < 100_000 || credential.iterations > 1_000_000) return null;
  try {
    const expected = decode(credential.verifier);
    const actual = await verifierFor(password, decode(credential.salt), credential.iterations);
    let difference = expected.length ^ actual.length;
    for (let index = 0; index < Math.max(expected.length, actual.length); index++) difference |= (expected[index] ?? 0) ^ (actual[index] ?? 0);
    return difference === 0 ? { email: credential.email, name: credential.name } : null;
  } catch { return null; }
}

export async function deleteLocalCredential(email: string) {
  await deleteLocalDraft(await credentialId(email)).catch(() => undefined);
}
