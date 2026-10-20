/**
 * The held voice drawer's unsent edits (web HeldCaptureDrawer, Expo HeldVoiceSettle): what was typed and not yet sent
 * to the agent with ingest.revise. Edits belong to one table: picking another `clear()`s them and starts a new
 * generation. A revise that fails gives its edits back (`restore`) only while that table is still the one picked, and
 * only the values no later send has carried and nothing typed since has replaced: a correction already sent (5, then
 * 6) is never overwritten by the older send failing late.
 */
export type EditBatch = { data: Record<string, unknown>; generation: number; seq: number };

export function createEditPatch() {
  let pending: Record<string, unknown> = {};
  let generation = 0;
  let seq = 0;
  /** key -> the latest batch that carried it. */
  let lastTaken = new Map<string, number>();
  const inFlight = new Set<Promise<unknown>>();
  return {
    /** A send on its way: `idle()` waits for it. Returns the same promise. */
    track<T>(send: Promise<T>): Promise<T> {
      inFlight.add(send);
      const done = () => void inFlight.delete(send);
      send.then(done, done);
      return send;
    },
    /**
     * Resolves once every tracked send has settled (failed ones included). Save waits for this before it flushes and
     * confirms, so a send that fails late is restored and sent again before the confirm, never after it.
     */
    async idle(): Promise<void> {
      while (inFlight.size) await Promise.allSettled([...inFlight]);
    },
    /** Adds typed values (newer ones win). */
    add(changed: Record<string, unknown>): void {
      Object.assign(pending, changed);
    },
    /** Takes everything pending, to send, with the generation it belongs to and its place in the order of sends. */
    take(): EditBatch {
      const data = pending;
      pending = {};
      seq += 1;
      for (const k of Object.keys(data)) lastTaken.set(k, seq);
      return { data, generation, seq };
    },
    /**
     * A failed send: each of its values is pending again unless another table was picked meanwhile, a later send
     * carried that key, or a newer value for it is pending. True when anything came back.
     */
    restore(batch: EditBatch): boolean {
      if (batch.generation !== generation) return false;
      const back = Object.entries(batch.data).filter(([k]) => !(k in pending) && (lastTaken.get(k) ?? 0) <= batch.seq);
      if (back.length === 0) return false;
      pending = { ...Object.fromEntries(back), ...pending };
      return true;
    },
    /** Another table was picked: the edits are dropped, and any send still in flight can no longer restore its own. */
    clear(): void {
      pending = {};
      generation += 1;
      lastTaken = new Map();
    },
    /** What is pending now (tests). */
    peek(): Readonly<Record<string, unknown>> {
      return pending;
    },
  };
}
export type EditPatch = ReturnType<typeof createEditPatch>;
