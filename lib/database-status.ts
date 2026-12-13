export type DatabaseIssue = "missing-config" | "bad-credentials" | "tls-handshake" | "schema" | "unavailable" | "unknown";

function errorDetails(error: unknown) {
  if (!error || typeof error !== "object") return { code: "", detail: "" };
  const value = error as { code?: unknown; meta?: unknown; message?: unknown };
  const meta = value.meta && typeof value.meta === "object" ? value.meta as Record<string, unknown> : {};
  return {
    code: typeof value.code === "string" ? value.code : "",
    detail: [meta.message, meta.cause, value.message].filter((part): part is string => typeof part === "string").join(" "),
  };
}

export function classifyDatabaseIssue(error: unknown): DatabaseIssue {
  if (!process.env.MONGODB_URI?.trim()) return "missing-config";
  const { code, detail } = errorDetails(error);
  if (code === "P1000") return "bad-credentials";
  if (code === "P2021" || code === "P2022") return "schema";
  if (/TLS|SSL|fatal alert|handshake/i.test(detail)) return "tls-handshake";
  if (["P1001", "P1002", "P1011", "P1017", "P2010"].includes(code)) return "unavailable";
  return "unknown";
}

export function databaseIssueMessage(issue: DatabaseIssue) {
  switch (issue) {
    case "missing-config": return "MongoDB is not configured. Add MONGODB_URI to the server environment and restart Foundly.";
    case "bad-credentials": return "MongoDB rejected the database username or password. Check the Atlas database user and URL-encode special characters in its password.";
    case "tls-handshake": return "Foundly reached the Atlas host, but its secure connection failed. Check Atlas Network Access for this server's current public IP and allow outbound TLS to port 27017; also check VPN or firewall filtering.";
    case "schema": return "MongoDB is reachable, but the Foundly database schema needs updating. Run `npx prisma db push`.";
    case "unavailable": return "Foundly cannot establish a MongoDB Atlas connection. Check the cluster status, Atlas Network Access IP list, and the server's outbound network.";
    default: return "Foundly could not query MongoDB Atlas. Check the server logs and database configuration.";
  }
}
