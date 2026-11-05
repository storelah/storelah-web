import { BUILD_ENDED, ended } from "@/lib/ended";

/** GET: refused for everyone, as the builder whose chat this was has ended. The saved chat stays in the database. */
export function GET() {
  return ended(BUILD_ENDED);
}
