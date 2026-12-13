import { prisma } from "@/lib/prisma";

const COLLECTION = "SignupEmailVerifications";

export type SignupEmailVerification = {
  _id: string;
  email: string;
  name: string;
  phoneDigits: string;
  attemptId: string;
  codeHash: string;
  attempts: number;
  expiresAtMs: number;
  sentAtMs: number;
  verifiedAtMs: number | null;
  referenceNumber: string;
};

type MongoFindResult = { cursor?: { firstBatch?: unknown[] } };

async function command(input: Record<string, unknown>) {
  return prisma.$runCommandRaw(input as never) as Promise<unknown>;
}

export async function readSignupEmailVerification(email: string) {
  const raw = await command({ find: COLLECTION, filter: { _id: email }, limit: 1 }) as MongoFindResult;
  const document = raw.cursor?.firstBatch?.[0];
  return document && typeof document === "object" ? document as SignupEmailVerification : null;
}

export async function writeSignupEmailVerification(verification: SignupEmailVerification) {
  const { _id: email, ...fields } = verification;
  await command({
    update: COLLECTION,
    updates: [{ q: { _id: email }, u: { $set: fields }, upsert: true }],
  });
}

export async function pruneExpiredSignupEmailVerifications(now: number) {
  await command({ delete: COLLECTION, deletes: [{ q: { expiresAtMs: { $lte: now } }, limit: 0 }] });
}

export async function incrementSignupEmailVerificationAttempts(email: string, attemptId: string, now: number) {
  const raw = await command({
    update: COLLECTION,
    updates: [{ q: { _id: email, attemptId, attempts: { $lt: 5 }, expiresAtMs: { $gt: now }, verifiedAtMs: null }, u: { $inc: { attempts: 1 } }, upsert: false }],
  }) as { n?: number };
  return raw.n === 1;
}

export async function markSignupEmailVerificationComplete(email: string, attemptId: string, now: number) {
  const raw = await command({
    update: COLLECTION,
    updates: [{ q: { _id: email, attemptId, attempts: { $lte: 5 }, expiresAtMs: { $gt: now }, verifiedAtMs: null }, u: { $set: { verifiedAtMs: now } }, upsert: false }],
  }) as { n?: number };
  return raw.n === 1;
}

export async function deleteSignupEmailVerification(email: string, attemptId?: string) {
  await command({ delete: COLLECTION, deletes: [{ q: { _id: email, ...(attemptId ? { attemptId } : {}) }, limit: 1 }] });
}
