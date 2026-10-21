/**
 * The model answered, but its reply still failed the schema or the lint after the repair turn: the answer is unusable,
 * not the provider down. Thrown by generateValidatedJson (qwen.ts). A capture holds such an entry for the person
 * instead of retrying it (src/lib/ingest/read-entry.ts); any other error from a model call is the provider's, and the
 * capture job retries it. Its own module so model-free code can tell the two apart without loading the provider.
 */
export class InvalidModelOutputError extends Error {
  override name = "InvalidModelOutputError";
}
