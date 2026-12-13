import { cookies } from "next/headers";
import { GOOGLE_SIGNUP_COOKIE, verifyGoogleSignupToken } from "@/lib/google-signup";

export async function GET() {
  const jar = await cookies();
  const identity = verifyGoogleSignupToken(jar.get(GOOGLE_SIGNUP_COOKIE)?.value);
  if (!identity) return Response.json({ error: "Google registration session expired." }, { status: 401 });
  return Response.json({ name: identity.name, email: identity.email, verified: true });
}
