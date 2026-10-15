/**
 * Local date and time helpers live in packages/shared/src/clock.ts (@storelah/shared/clock), shared with the web
 * capture pipeline and the Expo app. Re-exported here through the src/lib/ingest/clock.ts shim, so the agent's
 * imports stay as they were.
 */
export * from "@/lib/ingest/clock";
