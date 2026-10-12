import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { applyBlueprint, generateBlueprint } from "@/lib/ai/blueprint";
import { currentTenantId } from "@/lib/db/tenant";
import { limitErrorMessage } from "@/lib/record-limits";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";

export const maxDuration = 300;

/** POST { prompt } -> { slug, blueprint, attempts } */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  // Loads the admin's builder toggles, so this request's default model (generateModel) follows them.
  await enabledBuildModels();
  const { prompt } = (await req.json()) as { prompt?: string };
  if (!prompt || prompt.trim().length < 5) return NextResponse.json({ error: "Describe the app you want in a sentence or two." }, { status: 400 });
  try {
    const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
    const started = Date.now();
    // One app build, timed from here until its rows are saved (build.app); a throw counts as a failed build.
    const { slug, blueprint, attempts } = await withUsageRequest({ flow: "build_app", userId, tenantId }, () =>
      timeRequest("build.app", async () => {
        const { blueprint, attempts } = await generateBlueprint(prompt.trim());
        const { slug } = await applyBlueprint(tenantId, prompt.trim(), blueprint);
        return { slug, blueprint, attempts };
      }),
    );
    return NextResponse.json({ slug, blueprint, attempts, ms: Date.now() - started });
  } catch (e) {
    console.error(e);
    // A blueprint past the table/field limits (src/lib/limits.ts) that slipped the lint is refused by the database.
    const limit = limitErrorMessage(e);
    return NextResponse.json({ error: limit ?? (e as Error).message }, { status: limit ? 400 : 500 });
  }
}
