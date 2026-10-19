/**
 * The held voice drawer's unsent edits (web HeldCaptureDrawer, Expo HeldVoiceSettle): what was typed and not yet sent
 * to the agent with ingest.revise. Edits belong to one table: picking another `clear()`s them and starts a new
 * generation. A revise that fails gives its edits back (`restore`) only while that table is still the one picked, so
 * an old table's values never ride along with the new table's next revise.
 */
export type EditBatch = { data: Record<string, unknown>; generation: number };

export function createEditPatch() {
  let pending: Record<string, unknown> = {};
  let generation = 0;
  return {
    /** Adds typed values (newer ones win). */
    add(changed: Record<string, unknown>): void {
      Object.assign(pending, changed);
    },
    /** Takes everything pending, to send, with the generation it belongs to. */
    take(): EditBatch {
      const data = pending;
      pending = {};
      return { data, generation };
    },
    /** A failed send: its edits are pending again (values typed since win), unless another table was picked meanwhile. */
    restore(batch: EditBatch): boolean {
      if (batch.generation !== generation) return false;
      pending = { ...batch.data, ...pending };
      return true;
    },
    /** Another table was picked: the edits are dropped, and any send still in flight can no longer restore its own. */
    clear(): void {
      pending = {};
      generation += 1;
    },
    /** What is pending now (tests). */
    peek(): Readonly<Record<string, unknown>> {
      return pending;
    },
  };
}
export type EditPatch = ReturnType<typeof createEditPatch>;
