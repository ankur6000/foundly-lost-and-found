import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;

function getEncryptionKey() {
  const encoded = process.env.AI_ENCRYPTION_KEY;
  if (!encoded) throw new Error("AI_ENCRYPTION_KEY is not configured.");
  const key = Buffer.from(encoded, "base64");
  if (key.byteLength !== 32) throw new Error("AI_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

/** Encrypt private OCR or verification data before writing it to the database. */
export function encryptPrivateText(value: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

/** Decrypt only in trusted server code, never in a public route response. */
export function decryptPrivateText(envelope: Uint8Array): string {
  const data = Buffer.from(envelope);
  if (data.byteLength < IV_BYTES + TAG_BYTES) throw new Error("Encrypted value is malformed.");
  const iv = data.subarray(0, IV_BYTES);
  const tag = data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = data.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
