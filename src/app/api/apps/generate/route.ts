import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { applyBlueprint, generateBlueprint } from "@/lib/ai/blueprint";
import { currentTenantId } from "@/lib/db/tenant";
import { MAX_PROMPT_CHARS, PROMPT_TOO_LONG } from "@/lib/ai/prompt-limits";
import { rateLimit } from "@/lib/rate-limit";
import { limitErrorMessage } from "@/lib/record-limits";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";
import { jsonObject } from "@/lib/route-checks";

export const maxDuration = 300;

/** POST { prompt } (5 to MAX_PROMPT_CHARS characters) -> { slug, blueprint, attempts }; 429 past the per-user limits. */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const body = ((await jsonObject(req)) ?? {}) as { prompt?: unknown };
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (prompt.length < 5) return NextResponse.json({ error: "Describe the app you want in a sentence or two." }, { status: 400 });
  if (prompt.length > MAX_PROMPT_CHARS) return NextResponse.json({ error: PROMPT_TOO_LONG }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const limited = await rateLimit("generate", userId);
  if (limited) return limited;
  // Loads the admin's builder toggles, so this request's default model (generateModel) follows them.
  await enabledBuildModels();
  try {
    const started = Date.now();
    // One app build, timed from here until its rows are saved (build.app); a throw counts as a failed build.
    const { slug, blueprint, attempts } = await withUsageRequest({ flow: "build_app", userId, tenantId }, () =>
      timeRequest("build.app", async () => {
        const { blueprint, attempts } = await generateBlueprint(prompt);
        const { slug } = await applyBlueprint(tenantId, prompt, blueprint);
        return { slug, blueprint, attempts };
      }),
    );
    return NextResponse.json({ slug, blueprint, attempts, ms: Date.now() - started });
  } catch (e) {
    console.error("[apps/generate] build failed", e);
    // A blueprint past the table/field limits (src/lib/limits.ts) that slipped the lint is refused by the database.
    const limit = limitErrorMessage(e);
    return NextResponse.json({ error: limit ?? "Could not build the app. Try again." }, { status: limit ? 400 : 500 });
  }
}
