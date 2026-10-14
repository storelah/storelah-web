/**
 * The landing page's open roles ("We're hiring"), edited in the Payload admin (/admin/collections/positions). Server
 * only. Read through the app's owner connection like the other Payload tables the app uses (payload-tables.ts), so the
 * landing page does not load Payload itself.
 *
 * Cached for REVALIDATE_S under POSITIONS_TAG; the collection's hooks drop the cache when an admin saves or deletes a
 * role. A failed read is not cached: it returns [] for that render, so the page simply hides the section. During
 * `next build` it does not read at all (Railway builds have no database access), the same as src/instrumentation.ts.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db/client";
import { positionRequirements, positions, positionTools } from "@/lib/db/payload-tables";
import { POSITIONS_TAG } from "@/lib/positions-cache";

export type OpenPosition = { slug: string; title: string; summary: string | null; requirements: string[]; tools: string[] };

const REVALIDATE_S = 300;

async function readOpenPositions(): Promise<OpenPosition[]> {
  const rows = await db
    .select({ id: positions.id, slug: positions.slug, title: positions.title, summary: positions.summary })
    .from(positions)
    .where(eq(positions.published, true))
    .orderBy(asc(positions.order), asc(positions.id));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [requirements, tools] = await Promise.all(
    [positionRequirements, positionTools].map((t) =>
      db.select({ parentId: t.parentId, item: t.item }).from(t).where(inArray(t.parentId, ids)).orderBy(asc(t.parentId), asc(t.order)),
    ),
  );
  const itemsOf = (list: { parentId: number; item: string }[], id: number) => list.filter((i) => i.parentId === id && i.item.trim()).map((i) => i.item.trim());
  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    summary: r.summary?.trim() || null,
    requirements: itemsOf(requirements, r.id),
    tools: itemsOf(tools, r.id),
  }));
}

const cachedOpenPositions = unstable_cache(readOpenPositions, ["open-positions", "v2"], { revalidate: REVALIDATE_S, tags: [POSITIONS_TAG] });

/** Published roles, lowest `order` first. Never throws: [] when the database cannot be read. */
export async function getOpenPositions(): Promise<OpenPosition[]> {
  if (process.env.NEXT_PHASE === "phase-production-build") return [];
  try {
    return await cachedOpenPositions();
  } catch (error) {
    console.warn(`positions: could not read open roles (${error instanceof Error ? error.message : String(error)})`);
    return [];
  }
}
