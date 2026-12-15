import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { createSession } from "@/lib/auth";
import { GOOGLE_SIGNUP_COOKIE, issueGoogleSignupToken } from "@/lib/google-signup";
import { prisma } from "@/lib/prisma";
import { classifyDatabaseIssue } from "@/lib/database-status";

type GoogleProfile = {
  email?: string;
  email_verified?: boolean;
  verified_email?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
};
type GoogleAccount = Prisma.UserGetPayload<{ select: { id: true; name: true; role: true; accountStatus: true } }>;

function safeNetworkFailure(error: unknown) {
  const value = error as { name?: unknown; cause?: { code?: unknown } } | null;
  return {
    name: typeof value?.name === "string" ? value.name : "UnknownError",
    causeCode: typeof value?.cause?.code === "string" ? value.cause.code : undefined,
  };
}

function issueSignupCookie(response: NextResponse, email: string, name: string) {
  response.cookies.set(GOOGLE_SIGNUP_COOKIE, issueGoogleSignupToken({ email, name }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return response;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");
  const jar = await cookies();
  const expectedState = jar.get("foundly_google_state")?.value;
  const flow = jar.get("foundly_google_flow")?.value || "login";
  jar.delete("foundly_google_state");
  jar.delete("foundly_google_flow");
  const login = (reason: string) => NextResponse.redirect(new URL(`${flow === "register" ? "/register" : "/login"}?error=${encodeURIComponent(reason)}`, request.url));
  if (providerError === "access_denied") return login("google-cancelled");
  if (providerError) return login("google-oauth-rejected");
  if (!code || !state || !expectedState || state !== expectedState) return login("google-state");
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return login("google-not-configured");
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
  const redirectUri = new URL("/api/auth/google/callback", origin).toString();
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Google OAuth token request could not reach the provider", safeNetworkFailure(error));
    return login("google-provider-unavailable");
  }
  if (!tokenResponse.ok) return login("google-oauth-rejected");

  let accessToken: string | undefined;
  try { accessToken = (await tokenResponse.json() as { access_token?: string }).access_token; }
  catch { return login("google-oauth-rejected"); }
  if (!accessToken) return login("google-oauth-rejected");

  let profileResponse: Response;
  try {
    profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Google OAuth profile request could not reach the provider", safeNetworkFailure(error));
    return login("google-provider-unavailable");
  }
  if (!profileResponse.ok) return login("google-profile-unavailable");

  let profile: GoogleProfile;
  try { profile = await profileResponse.json() as GoogleProfile; }
  catch { return login("google-profile-unavailable"); }
  // Google v2 userinfo uses `verified_email`; OpenID userinfo uses `email_verified`.
  if (!profile.email || !(profile.email_verified === true || profile.verified_email === true)) return login("google-email-unverified");

  const email = profile.email.toLowerCase();
  const googleName = profile.name?.trim() || [profile.given_name, profile.family_name].filter(Boolean).join(" ").trim() || email.split("@")[0];
  let user: GoogleAccount | null;
  try {
    user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, role: true, accountStatus: true } });
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
    console.error("Google identity was verified but Foundly could not query its database", { errorCode });
    // Keep verified name and email available on the signup form during an Atlas
    // outage. Account creation still requires MongoDB and the signed cookie.
    if (flow === "register") {
      return issueSignupCookie(
        NextResponse.redirect(new URL(`/register?google=1&error=database-unavailable-signup-${classifyDatabaseIssue(error)}`, origin)),
        email,
        googleName,
      );
    }
    return login(`database-unavailable-${classifyDatabaseIssue(error)}`);
  }

  if (!user) {
    return issueSignupCookie(NextResponse.redirect(new URL("/register?google=1", origin)), email, googleName);
  }
  if (user.accountStatus !== "ACTIVE") return NextResponse.redirect(new URL("/login?error=account-restricted", request.url));
  try {
    await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date(), ...(user.name ? {} : { name: googleName }) } });
    await prisma.assistantConversation.deleteMany({ where: { userId: user.id } });
    await createSession(user.id, request);
    return NextResponse.redirect(new URL(user.role === "ADMIN" ? "/admin" : "/dashboard", origin));
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
    console.error("Google identity was verified but Foundly could not create a session", { errorCode });
    return login(`database-unavailable-${classifyDatabaseIssue(error)}`);
  }
}
