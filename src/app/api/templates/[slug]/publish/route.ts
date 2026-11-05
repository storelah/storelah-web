import { ended, PUBLISHING_ENDED } from "@/lib/ended";

/** POST: refused for everyone. People no longer publish templates; Storelah lists only its own. */
export function POST() {
  return ended(PUBLISHING_ENDED);
}
