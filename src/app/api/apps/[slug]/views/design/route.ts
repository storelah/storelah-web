import { BUILD_ENDED, ended } from "@/lib/ended";

/** POST: refused for everyone. Designing a card by asking the AI has ended with the builder; cards already made stay. */
export function POST() {
  return ended(BUILD_ENDED);
}
