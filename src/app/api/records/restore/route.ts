import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { restoreRecords } from "@/lib/record-trash";
import { jsonObject } from "@/lib/route-checks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST { batchId } -> { restored }. Undo for a delete (src/lib/record-trash.ts). */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const { batchId } = ((await jsonObject(req)) ?? {}) as { batchId?: unknown };
  if (typeof batchId !== "string" || !UUID.test(batchId)) return NextResponse.json({ error: "batchId is required" }, { status: 400 });
  const restored = await restoreRecords(await currentTenantId(), batchId, "person");
  if (typeof restored === "object") return NextResponse.json({ error: restored.error }, { status: 409 });
  return restored ? NextResponse.json({ restored }) : NextResponse.json({ error: "Those entries can no longer be restored." }, { status: 410 });
}
