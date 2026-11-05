import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { runCommand } from "@/lib/money/store";
import { numbersCommand } from "@/lib/route-checks";

/**
 * POST { command } -> { ok, changed, rows, recounts? }: one change to a money app's numbers, as the person gives it
 * (src/lib/money/store.ts runCommand). Sent again, it writes nothing and says `changed: false`. A refusal is 409 with
 * the engine's words; 404 when the app isn't this tenant's or has no money engine.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/numbers">) {
  const denied = await guardApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const command = numbersCommand(await req.json().catch(() => null));
  if (!command) return NextResponse.json({ error: "That isn't a change to your numbers." }, { status: 400 });
  const outcome = await runCommand(await currentTenantId(), slug, command, "person");
  if (!outcome) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!outcome.ok) return NextResponse.json({ error: outcome.refusal }, { status: 409 });
  const body: ResponseOf<"numbers"> = { ok: true, changed: outcome.changed, rows: [...outcome.rows], ...(outcome.recounts ? { recounts: [...outcome.recounts] } : {}) };
  return NextResponse.json(body);
}
