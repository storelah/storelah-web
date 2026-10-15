/**
 * Cheap, database-free checks on the current request for the simulate-account read-only rules. Kept apart from
 * simulation.ts so src/lib/db/client.ts can use it without an import cycle (simulation.ts imports the db).
 */
import { cookies, headers } from "next/headers";
import { METHOD_HEADER, SAFE_METHODS, SIMULATE_COOKIE } from "./simulation-token";

/**
 * True when this request carries a simulate cookie at all, valid or not. Deliberately the strictest reading: the
 * database layer makes such a request read-only without waiting to learn whether the simulation is still valid.
 * Outside a request (scripts, the usage queue) next/headers throws; that is never a simulation.
 */
export async function hasSimulationCookie(): Promise<boolean> {
  try {
    return (await cookies()).has(SIMULATE_COOKIE);
  } catch {
    return false;
  }
}

/**
 * Whether the current request could change something. A server action (next-action header) always counts. A route
 * handler is judged by its real method when it passes it (`realMethod`: a route left out of the proxy's matcher,
 * where the header could be the browser's own), else by the method the proxy stamped; with `strict`, a missing stamp
 * also counts as a write, so a request that somehow skipped the proxy fails closed. Page renders have no stamp
 * outside the proxy's matcher ("/" and the marketing pages), hence non-strict for them.
 */
export async function isWriteRequest(strict: boolean, realMethod?: string): Promise<boolean> {
  try {
    const h = await headers();
    if (h.has("next-action")) return true;
    const method = realMethod ?? h.get(METHOD_HEADER);
    return method ? !SAFE_METHODS.has(method.toUpperCase()) : strict;
  } catch {
    return false;
  }
}
