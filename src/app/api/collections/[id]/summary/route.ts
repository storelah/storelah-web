import { NextResponse } from "next/server";
import { UUID_PATTERN, type ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { collectionSummary } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

const NO_STORE = { "cache-control": "no-store" };
const UUID = new RegExp(UUID_PATTERN);

/** GET -> {total, pending, today}: how many entries the table shows, the entries still being filled in, and today's entries with the day's total; 404 when not this tenant's. */
export async function GET(_req: Request, ctx: RouteContext<"/api/collections/[id]/summary">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const body = UUID.test(id) ? await collectionSummary(await currentTenantId(), id) : null;
  if (!body) return NextResponse.json({ error: "Table not found" }, { status: 404, headers: NO_STORE });
  return NextResponse.json(body satisfies ResponseOf<"collectionSummary">, { headers: NO_STORE });
}
