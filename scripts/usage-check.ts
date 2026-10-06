/**
 * Checks the consumption log end to end: real model calls (one JSON, one streamed, one failing) inside a usage
 * request land in ai_usage_log (forced to USAGE_CALL_LOG=all here) with tokens, cost, step and payload; a database outage during the flush never reaches
 * the caller; the buffer stays capped. Makes two short calls on the extract model (a few hundred tokens).
 * Usage: pnpm usage:check
 */
import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
// The check reads its calls back from the per-call log, which by default keeps only errors and a sample.
process.env.USAGE_CALL_LOG = "all";
import { streamText } from "ai";
import { extractModel, generateValidatedJson } from "@/lib/ai/qwen";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { currentUsage, withUsageRequest, withUsageStep } from "@/lib/usage/context";
import { flushUsage, logModelCall, setUsageWriter, usageQueueStats } from "@/lib/usage/queue";
import { aiModels } from "@/lib/db/payload-tables";

const BOGUS = "no-such-model-usage-check";

function assert(ok: unknown, what: string) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) process.exitCode = 1;
}

async function realCalls() {
  console.log("\n1. Real calls inside a usage request");
  let requestId = "";
  // The stream is created inside the request but read outside it, as a response body is: the log must still attribute it.
  const stream = await withUsageRequest({ flow: "build_chat", userId: null, tenantId: null, step: "chat" }, async () => {
    requestId = currentUsage()!.requestId;
    const started = Date.now();
    const json = await withUsageStep(
      "verify-json",
      () =>
        generateValidatedJson<{ ok: boolean }>({
          model: extractModel(),
          system: "You answer with JSON only. My api_key=sk-test1234567890abcdefXYZ must never be logged.",
          prompt: 'Return {"ok": true}.',
          schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
          temperature: 0,
        }),
      "build_app",
    );
    console.log(`   JSON call returned ${JSON.stringify(json.value)} in ${Date.now() - started} ms`);
    // A failing call: a model id Model Studio does not have (env is read per call).
    const saved = process.env.QWEN_MODEL_EXTRACT;
    process.env.QWEN_MODEL_EXTRACT = BOGUS;
    try {
      await withUsageStep("verify-error", () => generateValidatedJson({ model: extractModel(), system: "x", prompt: "y", schema: { type: "object" } }));
    } catch (e) {
      console.log(`   failing call threw as expected: ${(e as Error).message.slice(0, 80)}`);
    } finally {
      if (saved === undefined) delete process.env.QWEN_MODEL_EXTRACT;
      else process.env.QWEN_MODEL_EXTRACT = saved;
    }
    return streamText({ model: extractModel(), prompt: "Say hello in three words.", temperature: 0 });
  });
  let text = "";
  for await (const chunk of stream.textStream) text += chunk;
  console.log(`   streamed: ${JSON.stringify(text)}`);

  await flushUsage();
  const rows = await db.select().from(t.aiUsageLog).where(eq(t.aiUsageLog.requestId, requestId)).orderBy(t.aiUsageLog.id);
  for (const r of rows) {
    console.log(
      `   #${r.id} ${r.flow}/${r.step} ${r.model} ${r.status} in=${r.inputTokens} out=${r.outputTokens} cost=${(r.inputCost + r.outputCost).toFixed(8)} ${r.currency} ${r.durationMs}ms user=${r.userId ?? "-"}` +
        (r.error ? ` error="${r.error.slice(0, 60)}"` : ""),
    );
  }
  const ok = rows.filter((r) => r.status === "ok");
  assert(rows.length >= 3, `${rows.length} calls logged under one request id (JSON, failing, streamed)`);
  assert(ok.some((r) => r.step === "verify-json" && r.flow === "build_app" && r.inputTokens > 0 && r.inputCost + r.outputCost > 0), "JSON call: tokens and a cost, step and flow from withUsageStep");
  assert(ok.some((r) => r.step === "chat" && r.flow === "build_chat" && r.outputTokens > 0), "streamed call read outside the request: logged on finish, attributed to it");
  assert(rows.some((r) => r.status === "error" && r.model === BOGUS && r.error), "failing call logged with status error and its message");
  const payload = JSON.stringify(rows.find((r) => r.step === "verify-json")?.payload ?? {});
  assert(payload.includes('"system"') && payload.includes('"response"'), "payload carries system and response sections");
  assert(!payload.includes("sk-test1234567890"), "secret-looking text redacted from the payload");
  assert(rows.every((r) => JSON.stringify(r.payload ?? {}).length <= 8_000), "every payload within 8 KB");
  console.log(`   payload of the JSON call: ${payload.slice(0, 300)}…`);

  // The check's real calls stay in the log (they were spent) but filed as "other", out of the product's figures.
  await db.update(t.aiUsageLog).set({ flow: "other" }).where(eq(t.aiUsageLog.requestId, requestId));
  // Leave no trace of the bogus model in the catalogue the admin prices from.
  await db.delete(t.aiUsageLog).where(eq(t.aiUsageLog.model, BOGUS));
  await db.delete(t.aiUsageDaily).where(eq(t.aiUsageDaily.model, BOGUS));
  await db.delete(aiModels).where(eq(aiModels.modelId, BOGUS));
  await db.delete(t.modelUsage).where(eq(t.modelUsage.model, BOGUS));
}

async function failureIsolation() {
  console.log("\n2. A failing flush never reaches the caller");
  setUsageWriter(async () => {
    throw new Error("simulated database outage");
  });
  const before = usageQueueStats();
  // What a call site does: log, then return its own result.
  const caller = () =>
    withUsageRequest({ flow: "ingest" }, () => {
      logModelCall({ model: "qwen3.8-flash", inputTokens: 10, outputTokens: 5, durationMs: 1 });
      return "caller's result";
    });
  const t0 = performance.now();
  const result = caller();
  const took = performance.now() - t0;
  assert(result === "caller's result", "caller got its result while the database is down");
  assert(took < 5, `logging took ${took.toFixed(3)} ms (synchronous, no I/O)`);
  let threw = false;
  await flushUsage().catch(() => (threw = true));
  const after = usageQueueStats();
  assert(!threw, "flushUsage() resolved, did not throw");
  assert(after.failures > before.failures && after.buffered >= 1, `batch kept for a retry (failures ${after.failures}, buffered ${after.buffered})`);

  // Context survives into work started from inside the request, like the capture route's response stream.
  const seen = await withUsageRequest({ flow: "ingest", userId: "u-test" }, () =>
    new Promise<string | undefined>((resolve) => {
      new ReadableStream({
        async start() {
          await new Promise((r) => setTimeout(r, 20));
          resolve(currentUsage()?.userId ?? undefined);
        },
      });
    }),
  );
  assert(seen === "u-test", "context carried into a ReadableStream started inside the request");

  console.log("\n3. The buffer is capped during an outage");
  for (let i = 0; i < 6_000; i++) logModelCall({ model: "qwen3.8-flash", durationMs: 0 });
  const capped = usageQueueStats();
  assert(capped.buffered <= 5_000 && capped.dropped >= 1_000, `buffer ${capped.buffered} (cap 5000), ${capped.dropped} oldest dropped`);

  // Drain the synthetic rows without writing them, then restore the real writer.
  setUsageWriter(async () => {});
  await flushUsage();
  setUsageWriter(null);
  assert(usageQueueStats().buffered === 0, "buffer drained once the writer recovers");
}

async function main() {
  await realCalls();
  await failureIsolation();
  const leftovers = await db.select({ id: aiModels.modelId }).from(aiModels).where(inArray(aiModels.modelId, [BOGUS]));
  assert(leftovers.length === 0, "test model removed from the catalogue");
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => {});
  process.exit(1);
});
