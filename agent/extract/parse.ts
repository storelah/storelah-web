/**
 * The deterministic value parsers now live in src/lib/ingest/parse.ts, shared with the web capture pipeline's fast
 * path. Re-exported here so the agent's imports stay as they were.
 */
export * from "@/lib/ingest/parse";
