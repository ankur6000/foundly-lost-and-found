function retired() {
  return Response.json({ error: "Browser-only demo storage has been removed. Configure MongoDB and sign in to use Foundly." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
export const GET = retired;
export const POST = retired;
export const PATCH = retired;
export const DELETE = retired;
