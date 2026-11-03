import { ended, PUBLISHING_ENDED } from "@/lib/ended";

/** POST: refused for everyone, as publishing is. A template someone published earlier is already off every list. */
export function POST() {
  return ended(PUBLISHING_ENDED);
}
