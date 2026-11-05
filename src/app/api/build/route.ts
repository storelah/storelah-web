import { BUILD_ENDED, ended } from "@/lib/ended";

/** POST: refused for everyone. Building an app by chat has ended; a new app starts from one of Storelah's templates. */
export function POST() {
  return ended(BUILD_ENDED);
}
