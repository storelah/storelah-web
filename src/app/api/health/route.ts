/** Railway health check. Answers without touching the database, so a deploy goes live as soon as the server responds. */
export function GET() {
  return Response.json({ ok: true });
}
