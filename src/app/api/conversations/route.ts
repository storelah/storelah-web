import { BUILD_ENDED, ended } from "@/lib/ended";

/** GET: refused for everyone, as the builder whose chats these were has ended. The saved chats stay in the database. */
export function GET() {
  return ended(BUILD_ENDED);
}
