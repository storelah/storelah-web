import { mergePending, usePendingStore } from "@/store/pending";

beforeEach(() => usePendingStore.getState().clear());

describe("pending rows", () => {
  it("adds, moves and settles routed captures", () => {
    const { add, settle } = usePendingStore.getState();
    add({ captureId: "a", collectionId: "c1", heard: "ran 5k" });
    add({ captureId: "b", collectionId: "c1", heard: "squat" });
    add({ captureId: "a", collectionId: "c2", heard: "ran 5k" });
    expect(usePendingStore.getState().routed.map((p) => [p.captureId, p.collectionId])).toEqual([
      ["a", "c2"],
      ["b", "c1"],
    ]);
    const before = usePendingStore.getState();
    settle("zzz");
    expect(usePendingStore.getState()).toBe(before);
    settle("a");
    expect(usePendingStore.getState().routed.map((p) => p.captureId)).toEqual(["b"]);
  });

  it("lists this phone's routed captures first, then the server's others, one row per capture", () => {
    const routed = [
      { captureId: "a", collectionId: "c1", heard: "ran 5k" },
      { captureId: "x", collectionId: "c2", heard: "elsewhere" },
    ];
    expect(
      mergePending("c1", routed, [
        { captureId: "a", transcript: "ran 5k (server)" },
        { captureId: "b", transcript: "from the laptop" },
      ]),
    ).toEqual([
      { captureId: "a", transcript: "ran 5k" },
      { captureId: "b", transcript: "from the laptop" },
    ]);
    expect(mergePending("c3", routed, undefined)).toEqual([]);
  });
});
