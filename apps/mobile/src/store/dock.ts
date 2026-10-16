// The capture dock's state machine (web CaptureDock.tsx; 03-ARCHITECTURE.md "Dock"). The reducer is pure: every event
// carries its own time, and the answer says what the dock must do about it (open the microphone, send what was said,
// throw it away), so the rules are tested without a recorder, a clock or a screen. The dock (features/capture/Dock.tsx)
// runs the effects; this store only holds the phase.
//
//   idle ──tap (voice)──▶ recording ──tap ≥ DOUBLE_TAP_MS──▶ idle + send
//     │                     ├─ tap < DOUBLE_TAP_MS: ignored (a double tap or a bounce)
//     │                     ├─ MAX_RECORDING_MS: idle + send (a forgotten recording cannot keep the mic open)
//     │                     ├─ background / interruption: idle + send once MIN_SEND_MS long, else idle + discard
//     │                     ├─ Android back: idle + discard
//     │                     └─ microphone failed: idle + note
//     ├──tap (no voice) or "Aa"──▶ typing ──send / close / Android back / tap──▶ idle
import { create } from "zustand";

/** A stop tap this soon after the start tap is ignored: a double tap or a bounce, not a finished entry. */
export const DOUBLE_TAP_MS = 300;
/** A forgotten recording is sent on its own after this long. */
export const MAX_RECORDING_MS = 120_000;
/** How often a recording keeps the upload's and speech-to-text's connections warm (POST /api/capture/warm). */
export const WARM_EVERY_MS = 3_000;
/** Interrupted (backgrounded, a call) after at least this much recording: sent; shorter holds nothing worth sending. */
export const MIN_SEND_MS = 300;
/** How much the orb grows while recording. */
export const ARMED_SCALE = 1.25;
/** How long a ticked card rests before it leaves, and how long a failure stays up (informational only). */
export const FILED_REST_MS = 350;
export const FAILED_STAY_MS = 8_000;
/** A hint under the orb clears itself after this long. */
export const NOTE_MS = 3_500;
/** The longest typed entry the server takes (CaptureRequest `text`). */
export const MAX_TEXT_CHARS = 2_000;

export type DockPhase = "idle" | "typing" | "recording";

export type DockState = {
  phase: DockPhase;
  /** When the recording started (ms), for the double-tap guard and the interruption rule. */
  startedAt: number;
  /** A short hint shown by the orb ("Microphone unavailable: …"), null when there is none. */
  note: string | null;
};

export type DockEvent =
  /** The orb was tapped. `voice`: a recorder is available here; without one the orb opens the text field. */
  | { type: "tap"; now: number; voice: boolean }
  /** The "Aa" badge: type instead (or back from typing). */
  | { type: "toggleTyping" }
  /** A typed entry was sent. */
  | { type: "textSent" }
  /** The app left the foreground or the audio session was interrupted. */
  | { type: "interrupted"; now: number }
  /** MAX_RECORDING_MS passed. */
  | { type: "timeout" }
  /** Android's hardware back button. */
  | { type: "back" }
  | { type: "micFailed"; message: string }
  | { type: "clearNote" };

/** What the dock does after an event: open the microphone, stop it and send, or stop it and throw it away. */
export type DockEffect = "start" | "send" | "discard" | null;

export type DockResult = {
  state: DockState;
  effect: DockEffect;
  /** Android back: the dock used the press (the screen must not also go back). */
  handled: boolean;
};

export const INITIAL_DOCK: DockState = { phase: "idle", startedAt: 0, note: null };

const IDLE: DockState = INITIAL_DOCK;
const keep = (state: DockState, handled = false): DockResult => ({ state, effect: null, handled });

export function dockReducer(state: DockState, event: DockEvent): DockResult {
  switch (event.type) {
    case "tap":
      if (state.phase === "recording") {
        if (event.now - state.startedAt < DOUBLE_TAP_MS) return keep(state);
        return { state: IDLE, effect: "send", handled: false };
      }
      if (state.phase === "typing") return keep(IDLE);
      if (!event.voice) return keep({ ...IDLE, phase: "typing" });
      return { state: { phase: "recording", startedAt: event.now, note: null }, effect: "start", handled: false };
    case "toggleTyping":
      if (state.phase === "recording") return keep(state);
      return keep(state.phase === "typing" ? IDLE : { ...IDLE, phase: "typing" });
    case "textSent":
      return keep(state.phase === "typing" ? IDLE : state);
    case "interrupted":
      if (state.phase !== "recording") return keep(state);
      return { state: IDLE, effect: event.now - state.startedAt >= MIN_SEND_MS ? "send" : "discard", handled: false };
    case "timeout":
      if (state.phase !== "recording") return keep(state);
      return { state: IDLE, effect: "send", handled: false };
    case "back":
      if (state.phase === "recording") return { state: IDLE, effect: "discard", handled: true };
      if (state.phase === "typing") return keep(IDLE, true);
      return keep(state);
    case "micFailed":
      return keep({ ...IDLE, note: event.message });
    case "clearNote":
      return state.note == null ? keep(state) : keep({ ...state, note: null });
  }
}

type DockStore = DockState & {
  /** Applies `event` and returns what the dock must do about it. */
  dispatch: (event: DockEvent) => DockResult;
  reset: () => void;
};

export const useDockStore = create<DockStore>()((set, get) => ({
  ...INITIAL_DOCK,
  dispatch: (event) => {
    const { phase, startedAt, note } = get();
    const result = dockReducer({ phase, startedAt, note }, event);
    if (result.state.phase !== phase || result.state.startedAt !== startedAt || result.state.note !== note) {
      set(result.state);
    }
    return result;
  },
  reset: () => set(INITIAL_DOCK),
}));

export function useDockPhase(): DockPhase {
  return useDockStore((s) => s.phase);
}

export function useDockNote(): string | null {
  return useDockStore((s) => s.note);
}
