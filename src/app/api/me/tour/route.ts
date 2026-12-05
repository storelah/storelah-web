import { postSeenOnce } from "../seen-once";

/** POST -> { ok: true }: the phone's first-open tour was finished or skipped (round 93). Takes no body. */
export async function POST(req: Request) {
  return postSeenOnce(req, "tour");
}
