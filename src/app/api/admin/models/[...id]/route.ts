import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { guardAdminApi } from "@/lib/access";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { invalidatePrices } from "@/lib/usage/queue";

type Patch = { inputPricePerMTok?: unknown; outputPricePerMTok?: unknown; currency?: unknown; active?: unknown };

/** A price per million tokens: a finite number from 0 up, at most the column's 8 integer digits. */
function price(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1e8 ? n : null;
}

/**
 * PATCH { inputPricePerMTok?, outputPricePerMTok?, currency?, active? } -> the saved model. Admins only.
 * A catch-all segment because model ids may hold a slash (typesafe-ai/jev, microsoft/mai-transcribe-2).
 * The new price applies to calls logged from now on; logged calls keep the cost they were written with.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string[] }> }) {
  const denied = await guardAdminApi();
  if (denied) return denied;
  const id = (await ctx.params).id.map(decodeURIComponent).join("/");
  const body = (await req.json().catch(() => null)) as Patch | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send a JSON object." }, { status: 400 });

  const set: Partial<typeof t.aiModels.$inferInsert> = {};
  const errors: string[] = [];
  for (const key of ["inputPricePerMTok", "outputPricePerMTok"] as const) {
    if (body[key] === undefined) continue;
    const n = price(body[key]);
    if (n === null) errors.push(`${key === "inputPricePerMTok" ? "Input" : "Output"} price must be a number of 0 or more.`);
    else set[key] = n;
  }
  if (body.currency !== undefined) {
    if (typeof body.currency === "string" && /^[A-Z]{3}$/.test(body.currency.trim().toUpperCase())) set.currency = body.currency.trim().toUpperCase();
    else errors.push("Currency must be a three-letter code, e.g. USD.");
  }
  if (body.active !== undefined) {
    if (typeof body.active === "boolean") set.active = body.active;
    else errors.push("Active must be true or false.");
  }
  if (errors.length) return NextResponse.json({ error: errors.join(" ") }, { status: 400 });
  if (Object.keys(set).length === 0) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  const [row] = await db
    .update(t.aiModels)
    .set({ ...set, updatedAt: sql`now()` })
    .where(eq(t.aiModels.id, id))
    .returning();
  if (!row) return NextResponse.json({ error: "No such model." }, { status: 404 });
  // This process costs its next flush at the new price; others pick it up within a minute (src/lib/usage/queue.ts).
  invalidatePrices();
  return NextResponse.json(row);
}
