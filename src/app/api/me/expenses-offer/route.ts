import { postSeenOnce } from "../seen-once";

/**
 * POST -> { ok: true }: the phone's "Set up Expenses" popup was answered, Set up now or Later (round 93), so it isn't
 * offered again on any device. Takes no body.
 */
export async function POST(req: Request) {
  return postSeenOnce(req, "expensesOffer");
}
