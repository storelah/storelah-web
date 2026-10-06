import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { buildModelOptions } from "@/lib/ai/build-models";
import { buildModelQuotas } from "@/lib/ai/usage";

export const dynamic = "force-dynamic";

/**
 * GET -> { models, default, quotas }: the builder models an admin has switched on, in picker order
 * (src/lib/ai/build-models.ts); the one a build without a model uses (null when none is on: the builder then runs on
 * the env default and the picker hides); and how much of each one's free quota this app has left, by its own count
 * (src/lib/ai/usage.ts).
 */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  const options = await buildModelOptions();
  return NextResponse.json({ ...options, quotas: await buildModelQuotas(options.models) });
}
