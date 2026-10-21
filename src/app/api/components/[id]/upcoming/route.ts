import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { getUpcomingContext } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { upcomingPage } from "@/lib/records";
import { UPCOMING_DEFAULTS } from "@/lib/registry/components";
import { isUuid } from "@/lib/route-checks";
import { failureCode } from "@/lib/ingest/capture-log";

/**
 * GET ?after=<entry id> -> { rows, nextCursor }. An Upcoming card's open entries in its own order (soonest due first),
 * a page of 50 at a time after the entry given: the phone's Home keeps listing a to-do table's open tasks past the
 * card's own few. Which entries count as open, and the window back, come from the stored config, never the client.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/components/[id]/upcoming">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const after = new URL(req.url).searchParams.get("after");
  if (after != null && !isUuid(after)) return NextResponse.json({ error: "after must be an entry id" }, { status: 400 });
  const tenantId = await currentTenantId();
  try {
    const card = await getUpcomingContext(tenantId, id);
    if (!card) return NextResponse.json({ error: "Component not found" }, { status: 404 });
    const { config } = card;
    const page = await upcomingPage(
      tenantId,
      card.collection,
      {
        dateField: config.dateField,
        titleField: config.titleField,
        statusField: config.statusField,
        doneValue: config.doneValue,
        overdueDays: config.overdueDays ?? UPCOMING_DEFAULTS.overdueDays,
      },
      after,
    );
    return NextResponse.json(page satisfies ResponseOf<"componentUpcoming">);
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[components/upcoming] could not load a page of ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load more. Try again." }, { status: 500 });
  }
}
