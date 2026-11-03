import { BUILD_ENDED, ended } from "@/lib/ended";

/** GET: refused for everyone. It listed the builder's models, and building an app by chat has ended. */
export function GET() {
  return ended(BUILD_ENDED);
}
