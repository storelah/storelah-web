import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { trashRecords } from "@/lib/record-trash";
import { jsonObject } from "@/lib/route-checks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST { ids } -> { batchId, count }. Deletes entries from a collection at once; POST /api/records/restore undoes it. */
export async function POST(req: Request, ctx: RouteContext<"/api/collections/[id]/records/delete">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const { ids } = ((await jsonObject(req)) ?? {}) as { ids?: unknown };
  if (!UUID.test(id) || !Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === "string" && UUID.test(x))) {
    return NextResponse.json({ error: "ids must be a list of entry ids" }, { status: 400 });
  }
  const done = await trashRecords(await currentTenantId(), id, ids as string[], "person");
  if (done && "error" in done) return NextResponse.json({ error: done.error }, { status: 409 });
  return done ? NextResponse.json(done) : NextResponse.json({ error: "Those entries were not found." }, { status: 404 });
}
