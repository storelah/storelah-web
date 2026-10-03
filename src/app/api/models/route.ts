import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { buildModelQuotas } from "@/lib/ai/usage";

export const dynamic = "force-dynamic";

/** GET -> { quotas }: how much of each builder model's free quota this app has left, by its own count (src/lib/ai/usage.ts). */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  return NextResponse.json({ quotas: await buildModelQuotas() });
}
