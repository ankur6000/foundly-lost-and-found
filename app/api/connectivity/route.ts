import { prisma } from "@/lib/prisma";
import { classifyDatabaseIssue, type DatabaseIssue } from "@/lib/database-status";

export async function GET() {
  let databaseConnected = false;
  let databaseIssue: DatabaseIssue | null = null;
  try { await prisma.user.count(); databaseConnected = true; } catch (error) { databaseIssue = classifyDatabaseIssue(error); }
  return Response.json({ appConnected: true, databaseConnected, databaseIssue, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
