import { getAuthUser } from "@/lib/auth";

export async function GET() {
  const user = await getAuthUser();
  return user ? Response.json({ user }) : Response.json({ user: null }, { status: 401 });
}
