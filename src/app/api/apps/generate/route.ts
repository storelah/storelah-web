import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { applyBlueprint, generateBlueprint } from "@/lib/ai/blueprint";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";

export const maxDuration = 300;

/** POST { prompt } -> { slug, blueprint, attempts } */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const { prompt } = (await req.json()) as { prompt?: string };
  if (!prompt || prompt.trim().length < 5) return NextResponse.json({ error: "Describe the app you want in a sentence or two." }, { status: 400 });
  try {
    const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
    const started = Date.now();
    const { blueprint, attempts } = await withUsageRequest({ flow: "build_app", userId, tenantId }, () => generateBlueprint(prompt.trim()));
    const { slug } = await applyBlueprint(tenantId, prompt.trim(), blueprint);
    return NextResponse.json({ slug, blueprint, attempts, ms: Date.now() - started });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
