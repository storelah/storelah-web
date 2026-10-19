// The held voice drawer's unsent edits (HeldVoiceSettle): a revise that fails after another table was picked must not
// bring the old table's values back into the next revise.
import { reviseData } from "@storelah/shared/voice/contracts";
import { createEditPatch } from "@storelah/shared/voice/edit-patch";

describe("held voice drawer edits", () => {
  it("edit, pick another table, then the first revise rejects: nothing is restored", async () => {
    const patch = createEditPatch();
    const revise = jest.fn<Promise<void>, [unknown]>();
    let reject!: (e: Error) => void;
    revise.mockImplementationOnce(() => new Promise<void>((_, r) => (reject = r)));
    revise.mockResolvedValue(undefined);

    // flushEdits under table A, in flight.
    patch.add({ date: "2026-10-19", where: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 } });
    const batch = patch.take();
    const inFlight = revise({ data: reviseData(batch.data) }).catch(() => patch.restore(batch));
    // pick(B): edits dropped, a new generation.
    patch.clear();
    reject(new Error("Timed out."));
    await inFlight;

    expect(patch.peek()).toEqual({});
    // B's next revise carries only what was typed under B.
    patch.add({ amount: 12 });
    const next = patch.take();
    await revise({ data: reviseData(next.data) });
    expect(revise).toHaveBeenLastCalledWith({ data: { amount: 12 } });
  });

  it("without a pick, a failed revise keeps its edits for the next send", async () => {
    const patch = createEditPatch();
    patch.add({ distance: 5 });
    const batch = patch.take();
    await Promise.reject(new Error("offline")).catch(() => patch.restore(batch));
    expect(patch.peek()).toEqual({ distance: 5 });
  });
});
