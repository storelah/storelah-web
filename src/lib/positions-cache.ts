/**
 * The cache tag for the landing page's open positions (src/lib/positions.ts). Kept apart so the Payload collection's
 * hooks can drop the cache without importing the database client.
 */
import { revalidateTag } from "next/cache";

export const POSITIONS_TAG = "positions";

/** Drops the cached positions so the next render reads them fresh. A no-op outside a Next request (scripts, migrations). */
export function invalidatePositions() {
  try {
    revalidateTag(POSITIONS_TAG, { expire: 0 });
  } catch {
    // Not inside a Next.js request: nothing is cached here to drop.
  }
}
