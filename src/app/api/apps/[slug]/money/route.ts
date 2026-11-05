import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { serverToday } from "@/lib/money/clock";
import { loadMoney } from "@/lib/money/store";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET -> { facts }: a money app's facts, read from one snapshot (src/lib/money/store.ts), so the phone runs the same
 * engine over them and the When wheel's tally moves without a network. 404 when the app isn't this tenant's or has no
 * money engine.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/apps/[slug]/money">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const facts = await loadMoney(await currentTenantId(), slug, serverToday());
  if (!facts) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  // The engine's readonly lists, as MoneyResponse (agent/tests/money-store.test.ts checks the body against it).
  return NextResponse.json({ facts }, { headers: NO_STORE });
}
