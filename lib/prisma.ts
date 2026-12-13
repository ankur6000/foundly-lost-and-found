import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { foundlyPrisma?: PrismaClient };

export const prisma = globalForPrisma.foundlyPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.foundlyPrisma = prisma;
