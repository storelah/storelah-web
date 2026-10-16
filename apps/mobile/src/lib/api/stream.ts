// Read a streamed response body (expo/fetch) as text as it arrives: the capture events (sse.ts) and, later, the build
// stream. `chunk` is destructured from each read on purpose: the lint rule against `.value` (Reanimated shared values)
// would flag `result.value`.

type Chunks = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
};
/** The slice of a fetch Response these helpers read: expo/fetch's FetchResponse and the global Response both fit. */
export type StreamingResponse = { body: { getReader(): Chunks } | null };

/**
 * Calls `onChunk` with each piece of decoded UTF-8 text (a multi-byte character split across reads is held back
 * until it is whole). Resolves when the body ends, or quietly once `signal` aborts; rejects on a read error.
 */
export async function readText(
  res: StreamingResponse,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = res.body?.getReader();
  if (!reader || signal?.aborted) return;
  const decoder = new TextDecoder();
  const stop = () => {
    reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (signal?.aborted) return;
      if (done) break;
      if (chunk?.length) {
        const text = decoder.decode(chunk, { stream: true });
        if (text) onChunk(text);
      }
    }
    const rest = decoder.decode();
    if (rest) onChunk(rest);
  } catch (err) {
    if (!signal?.aborted) throw err;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

/** readText split into lines (LF or CRLF, the end of line removed); a last line without a line end still counts. */
export async function readLines(
  res: StreamingResponse,
  onLine: (line: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  let buf = "";
  await readText(
    res,
    (text) => {
      buf += text;
      let nl = buf.indexOf("\n");
      while (nl !== -1) {
        onLine(buf.slice(0, nl).replace(/\r$/, ""));
        buf = buf.slice(nl + 1);
        nl = buf.indexOf("\n");
      }
    },
    signal,
  );
  if (buf && !signal?.aborted) onLine(buf.replace(/\r$/, ""));
}
