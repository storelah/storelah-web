/**
 * Seeds the open roles shown in the landing page's "We're looking for co-founders" section (payload.positions, edited
 * in /admin/collections/positions). Usage: pnpm positions:seed [--force]
 *
 * Idempotent, keyed by slug. A role that already exists is left exactly as an admin saved it (including unpublished
 * or reworded); only missing slugs are added. --force rewrites the seeded roles from this file (title, summary, order,
 * bullets) and publishes them again, for when the copy here changes on purpose. It runs in pnpm release.
 * Also retires the roles an earlier version seeded (RETIRED_SLUGS), once.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import { positionRequirements, positions, positionTools } from "@/lib/db/payload-tables";

type Seed = { slug: string; title: string; order: number; summary: string; requirements: string[]; tools: string[] };

const ROLES: Seed[] = [
  {
    slug: "cofounder-sales",
    title: "Sales",
    order: 1,
    summary: "Turn a voice-first app into a daily habit across Malaysia and Singapore.",
    requirements: [
      "Customer acquisition strategy for consumer apps",
      "Go-to-market in Malaysia and Singapore",
      "Owns CAC, LTV and funnel metrics",
      "Partnerships with SMEs, hawkers and communities",
      "B2C plus a light B2B pipeline",
      "Fluent Bahasa Malaysia and English",
    ],
    tools: ["A modern CRM", "Product analytics and attribution", "Paid social and referral programmes", "WhatsApp, TikTok and community channels", "Subscription pricing"],
  },
  {
    slug: "cofounder-ai-engineering",
    title: "AI engineering",
    order: 2,
    summary: "Make talking to storelah effortless, in any mix of English and Malay.",
    requirements: [
      "LLM structured output and validation",
      "Prompt evaluation, tracing and regression tests",
      "Speech recognition and voice pipelines, Malay-English code-switching",
      "Ships production web apps end to end",
      "Data modelling for flexible, user-defined schemas",
      "Measures latency and cost per call",
    ],
    tools: ["Hosted and open-weight LLMs", "LLM tracing and evaluation tooling", "Schema validation for model output", "Realtime speech and audio streaming", "Relational databases"],
  },
];

/**
 * Roles an earlier version of this script seeded, replaced by the two co-founder roles above. They are unpublished,
 * never deleted (the owner connection cannot delete Payload rows), and only in the run that first adds the co-founder
 * roles, so a later deploy never undoes an admin who publishes one of them again.
 */
const RETIRED_SLUGS = ["co-founder", "head-of-sales", "ai-engineer"];

/** Array row ids as Payload makes them (24 hex characters). */
const itemId = () => randomBytes(12).toString("hex");

async function main() {
  const force = process.argv.includes("--force");
  const existing = await db.select({ id: positions.id, slug: positions.slug }).from(positions).where(inArray(positions.slug, ROLES.map((r) => r.slug)));
  const idBySlug = new Map(existing.map((r) => [r.slug, r.id]));

  if (existing.length === 0) {
    const retired = await db
      .update(positions)
      .set({ published: false, updatedAt: new Date() })
      .where(inArray(positions.slug, RETIRED_SLUGS))
      .returning({ slug: positions.slug });
    for (const r of retired) console.log(`positions:seed: ${r.slug} unpublished (retired)`);
  }

  for (const role of ROLES) {
    let id = idBySlug.get(role.slug);
    if (id !== undefined && !force) {
      console.log(`positions:seed: ${role.slug} exists, left as is`);
      continue;
    }
    await db.transaction(async (tx) => {
      const values = { title: role.title, order: role.order, summary: role.summary, published: true, updatedAt: new Date() };
      if (id === undefined) {
        [{ id }] = await tx.insert(positions).values({ slug: role.slug, ...values }).returning({ id: positions.id });
      } else {
        await tx.update(positions).set(values).where(eq(positions.id, id));
      }
      const parentId = id!;
      for (const [table, items] of [[positionRequirements, role.requirements], [positionTools, role.tools]] as const) {
        // The owner connection cannot delete Payload rows (drizzle/0000_baseline.sql grants it select, insert, update), so bullets are
        // rewritten in place by position and missing ones added; bullets an admin added beyond this list stay.
        const current = await tx.select({ id: table.id, order: table.order }).from(table).where(eq(table.parentId, parentId));
        const byOrder = new Map(current.map((c) => [c.order, c.id]));
        for (const [i, item] of items.entries()) {
          const at = byOrder.get(i + 1);
          if (at) await tx.update(table).set({ item }).where(eq(table.id, at));
          else await tx.insert(table).values({ id: itemId(), parentId, order: i + 1, item });
        }
      }
    });
    console.log(`positions:seed: ${role.slug} ${idBySlug.has(role.slug) ? "rewritten" : "added"}`);
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
