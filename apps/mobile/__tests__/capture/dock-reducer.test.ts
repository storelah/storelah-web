import {
  DOUBLE_TAP_MS,
  INITIAL_DOCK,
  MIN_SEND_MS,
  MIC_HOLD_MS,
  dockReducer,
  useDockStore,
  type DockEvent,
  type DockHow,
  type DockState,
} from "@/store/dock";

const recordingAt = (startedAt: number, how: DockHow = "tap"): DockState => ({
  phase: "recording",
  startedAt,
  note: null,
  how,
});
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
    expect(failed.state).toEqual({ ...INITIAL_DOCK, note: "Microphone unavailable: denied" });
    expect(dockReducer(failed.state, { type: "clearNote" }).state.note).toBeNull();
  });

  it("starting a recording clears an old note", () => {
    const r = dockReducer({ ...INITIAL_DOCK, note: "old" }, { type: "tap", now: 1, voice: true });
    expect(r.state.note).toBeNull();
  });
});

// The orb's own touch (Dock.tsx): the microphone opens as the finger lands; lifted before MIC_HOLD_MS it was a tap
// (recording on the page, tap again to send); still down at MIC_HOLD_MS it is a hold (the drawer; letting go sends).
describe("dockReducer: touch and hold", () => {
  const down = (now: number, voice = true): DockEvent => ({ type: "down", now, voice });
  const up = (now: number, voice = true): DockEvent => ({ type: "up", now, voice });

  it("opens the microphone as the finger lands, before it is known whether it is a tap or a hold", () => {
    const r = dockReducer(INITIAL_DOCK, down(1_000));
    expect(r.state).toEqual(recordingAt(1_000, "press"));
    expect(r.effect).toBe("start");
  });

  it("is a tap when the finger lifts before the hold: it keeps recording, and a second tap sends", () => {
    const pressed = dockReducer(INITIAL_DOCK, down(0)).state;
    const tapped = dockReducer(pressed, up(120));
    expect(tapped.state).toEqual(recordingAt(0, "tap"));
    expect(tapped.effect).toBeNull();
    // The second press: nothing as it lands, sent as it lifts.
    const again = dockReducer(tapped.state, down(2_000));
    expect(again.state).toBe(tapped.state);
    expect(again.effect).toBeNull();
    expect(dockReducer(again.state, up(2_080))).toMatchObject({ state: { phase: "idle" }, effect: "send" });
  });

  it("ignores a second tap inside the double-tap guard", () => {
    const tapped = dockReducer(dockReducer(INITIAL_DOCK, down(0)).state, up(80)).state;
    const r = dockReducer(tapped, up(DOUBLE_TAP_MS - 1));
    expect(r.state).toBe(tapped);
    expect(r.effect).toBeNull();
  });

  it("becomes a hold at MIC_HOLD_MS with the finger still down, and letting go sends", () => {
    expect(MIC_HOLD_MS).toBe(500);
    const pressed = dockReducer(INITIAL_DOCK, down(0)).state;
    const held = dockReducer(pressed, { type: "hold", now: MIC_HOLD_MS });
    expect(held.state).toEqual(recordingAt(0, "hold"));
    expect(held.effect).toBeNull();
    expect(dockReducer(held.state, up(4_000))).toMatchObject({ state: { phase: "idle" }, effect: "send" });
  });

  it("never turns a tap's recording, or no recording, into a hold", () => {
    const tapped = recordingAt(0, "tap");
    expect(dockReducer(tapped, { type: "hold", now: 2_000 }).state).toBe(tapped);
    expect(dockReducer(INITIAL_DOCK, { type: "hold", now: 2_000 }).state).toBe(INITIAL_DOCK);
    // The microphone failed while the finger was down: the hold that follows changes nothing.
    const failed = dockReducer(recordingAt(0, "press"), { type: "micFailed", message: "denied" }).state;
    expect(dockReducer(failed, { type: "hold", now: MIC_HOLD_MS }).state).toBe(failed);
    expect(dockReducer(failed, up(MIC_HOLD_MS + 10)).state).toBe(failed);
  });

  it("without voice, opens the text field as the finger lifts, and closes it on the next", () => {
    expect(dockReducer(INITIAL_DOCK, down(0, false)).state).toBe(INITIAL_DOCK);
    const opened = dockReducer(INITIAL_DOCK, up(50, false));
    expect(opened.state.phase).toBe("typing");
    expect(dockReducer(opened.state, up(900, false)).state.phase).toBe("idle");
  });

  it("a hold interrupted, timed out or backed out of ends as a recording does", () => {
    const held = recordingAt(0, "hold");
    expect(dockReducer(held, { type: "interrupted", now: 1_000 })).toMatchObject({ effect: "send" });
    expect(dockReducer(held, { type: "timeout" })).toMatchObject({ state: INITIAL_DOCK, effect: "send" });
    expect(dockReducer(held, { type: "back" })).toMatchObject({ effect: "discard", handled: true });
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
