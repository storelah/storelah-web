/**
 * The record builder now lives in src/lib/ingest/record.ts, shared with the web capture pipeline's fast path.
 * Re-exported here so the agent's imports stay as they were.
 */
export * from "@/lib/ingest/record";
