import {
  DOUBLE_TAP_MS,
  INITIAL_DOCK,
  MIN_SEND_MS,
  dockReducer,
  useDockStore,
  type DockEvent,
  type DockState,
} from "@/store/dock";

const recordingAt = (startedAt: number): DockState => ({ phase: "recording", startedAt, note: null });
const typing: DockState = { ...INITIAL_DOCK, phase: "typing" };

describe("dockReducer", () => {
  it("starts recording on a tap when voice is available", () => {
    const r = dockReducer(INITIAL_DOCK, { type: "tap", now: 1_000, voice: true });
    expect(r.state).toEqual(recordingAt(1_000));
    expect(r.effect).toBe("start");
  });

  it("opens the text field on a tap when there is no voice", () => {
    const r = dockReducer(INITIAL_DOCK, { type: "tap", now: 1_000, voice: false });
    expect(r.state.phase).toBe("typing");
    expect(r.effect).toBeNull();
  });

  it("ignores a stop tap inside the double-tap guard, and sends after it", () => {
    const early = dockReducer(recordingAt(1_000), { type: "tap", now: 1_000 + DOUBLE_TAP_MS - 1, voice: true });
    expect(early.state).toEqual(recordingAt(1_000));
    expect(early.effect).toBeNull();
    const late = dockReducer(recordingAt(1_000), { type: "tap", now: 1_000 + DOUBLE_TAP_MS, voice: true });
    expect(late.state.phase).toBe("idle");
    expect(late.effect).toBe("send");
  });

  it("sends a recording on its own at the time limit", () => {
    expect(dockReducer(recordingAt(0), { type: "timeout" })).toMatchObject({
      state: { phase: "idle" },
      effect: "send",
    });
    expect(dockReducer(INITIAL_DOCK, { type: "timeout" }).effect).toBeNull();
  });

  it("sends an interrupted recording once it is long enough, else throws it away", () => {
    const long = dockReducer(recordingAt(0), { type: "interrupted", now: MIN_SEND_MS });
    expect(long).toMatchObject({ state: { phase: "idle" }, effect: "send" });
    const short = dockReducer(recordingAt(0), { type: "interrupted", now: MIN_SEND_MS - 1 });
    expect(short).toMatchObject({ state: { phase: "idle" }, effect: "discard" });
    expect(dockReducer(typing, { type: "interrupted", now: 9_999 }).state).toBe(typing);
  });

  it("uses Android back to cancel a recording or close the text field, and lets it through when idle", () => {
    expect(dockReducer(recordingAt(0), { type: "back" })).toMatchObject({
      state: { phase: "idle" },
      effect: "discard",
      handled: true,
    });
    expect(dockReducer(typing, { type: "back" })).toMatchObject({
      state: { phase: "idle" },
      effect: null,
      handled: true,
    });
    expect(dockReducer(INITIAL_DOCK, { type: "back" })).toMatchObject({ effect: null, handled: false });
  });

  it("toggles typing, but never in the middle of a recording", () => {
    expect(dockReducer(INITIAL_DOCK, { type: "toggleTyping" }).state.phase).toBe("typing");
    expect(dockReducer(typing, { type: "toggleTyping" }).state.phase).toBe("idle");
    expect(dockReducer(recordingAt(0), { type: "toggleTyping" }).state.phase).toBe("recording");
  });

  it("closes the text field when a typed entry is sent", () => {
    expect(dockReducer(typing, { type: "textSent" }).state.phase).toBe("idle");
  });

  it("a tap on the orb while typing closes the field without recording", () => {
    const r = dockReducer(typing, { type: "tap", now: 5, voice: true });
    expect(r.state.phase).toBe("idle");
    expect(r.effect).toBeNull();
  });

  it("shows a microphone failure as a note and clears it", () => {
    const failed = dockReducer(recordingAt(0), { type: "micFailed", message: "Microphone unavailable: denied" });
    expect(failed.state).toEqual({ phase: "idle", startedAt: 0, note: "Microphone unavailable: denied" });
    expect(dockReducer(failed.state, { type: "clearNote" }).state.note).toBeNull();
  });

  it("starting a recording clears an old note", () => {
    const r = dockReducer({ ...INITIAL_DOCK, note: "old" }, { type: "tap", now: 1, voice: true });
    expect(r.state.note).toBeNull();
  });
});

describe("useDockStore", () => {
  afterEach(() => useDockStore.getState().reset());

  it("applies events and returns their effect", () => {
    const run = (e: DockEvent) => useDockStore.getState().dispatch(e);
    expect(run({ type: "tap", now: 10, voice: true }).effect).toBe("start");
    expect(useDockStore.getState().phase).toBe("recording");
    expect(run({ type: "tap", now: 20, voice: true }).effect).toBeNull();
    expect(run({ type: "tap", now: 10 + DOUBLE_TAP_MS, voice: true }).effect).toBe("send");
    expect(useDockStore.getState().phase).toBe("idle");
  });
});
