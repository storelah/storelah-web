/**
 * End-to-end check of the two LangSmith projects without the browser:
 *  1. one text capture through the real pipeline (writes a capture row for the given tenant)
 *  2. one app design from a prompt (not applied; nothing is written)
 * then reads the newest run of each project back from LangSmith.
 * Usage: pnpm trace:check [tenantId] ["entry text"]
 */
import "dotenv/config";
import { Client } from "langsmith";
import { generateBlueprint } from "@/lib/ai/blueprint";
import { runCapture } from "@/lib/ai/pipeline";
import { PROJECTS, tracingEnabled } from "@/lib/ai/tracing";
import { pool } from "@/lib/db/client";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";

async function main() {
  const tenantId = process.argv[2] ?? DEMO_TENANT_ID;
  const text = process.argv[3] ?? "nasi lemak lima ringgit, bayar cash";
  console.log(`tracing ${tracingEnabled() ? "on" : "OFF (set LANGSMITH_TRACING=true and LANGSMITH_API_KEY)"}`);

  console.log(`\n[ingest] "${text}"`);
  const t0 = Date.now();
  const r = await runCapture({ tenantId, kind: "text", text });
  const d = r.capture.decision as Record<string, unknown>;
  console.log(`status ${r.capture.status} | confidence ${r.capture.confidence} | ${Date.now() - t0} ms | timings`, r.capture.timings);
  console.log("decided by", d.model, "| app", d.app, "| table", r.capture.decision && (d.target as { label?: string } | null)?.label);
  console.log("app distribution", d.appProbabilities, "| table distribution", d.targetProbabilities);
  console.log("labels", d.labels);

  console.log("\n[build] designing (not saving) an app from a prompt");
  const t1 = Date.now();
  const { blueprint, attempts } = await generateBlueprint("Water intake tracker: glasses per day with the time, and a weekly chart.");
  console.log(`ok in ${Date.now() - t1} ms, ${attempts} attempt(s): ${blueprint.app.name} with ${blueprint.collections.length} table(s), ${blueprint.components.length} component(s)`);

  if (tracingEnabled()) {
    const client = new Client();
    await client.awaitPendingTraceBatches();
    await new Promise((res) => setTimeout(res, 3000));
    for (const project of Object.values(PROJECTS)) {
      const runs: { name: string; status: string; start_time?: string; total_tokens?: number }[] = [];
      try {
        for await (const run of client.listRuns({ projectName: project, isRoot: true, limit: 1 })) runs.push(run as never);
        const run = runs[0];
        console.log(`\n[langsmith] ${project}: ${run ? `newest root run "${run.name}" (${run.status}) at ${run.start_time}` : "no runs found"}`);
      } catch (e) {
        console.log(`\n[langsmith] ${project}: could not list runs: ${(e as Error).message}`);
      }
    }
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e.message ?? e);
  await pool.end();
  process.exit(1);
});
