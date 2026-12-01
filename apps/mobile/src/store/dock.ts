// The capture dock's state machine (web CaptureDock.tsx; 03-ARCHITECTURE.md "Dock"; `poc.html` v70 micTap,
// micHoldOpen). The reducer is pure: every event carries its own time, and the answer says what the dock must do about
// it (open the microphone, send what was said, throw it away), so the rules are tested without a recorder, a clock or a
// screen. The dock (features/capture/Dock.tsx) runs the effects; this store only holds the phase.
//
// The mic's own touch: the microphone opens as the finger lands (`down`), so nothing said with the press is lost, while
// it is not yet known what the press is (`how` "press": nothing is drawn yet). Lifted before MIC_HOLD_MS, it was a tap
// (`up` → "tap": the page's listening state; a second tap sends). Still down at MIC_HOLD_MS (`hold` → "hold": the
// drawer rises from the mic); letting go sends.
//
//   idle ──down (voice)──▶ recording·press ──up──▶ recording·tap ──up ≥ DOUBLE_TAP_MS──▶ idle + send
//     │                          └──hold──▶ recording·hold ──up──▶ idle + send
//     │     (recording, any)
//     │                     ├─ up < DOUBLE_TAP_MS after the start: ignored (a double tap or a bounce)
//     │                     ├─ MAX_RECORDING_MS: idle + send (a forgotten recording cannot keep the mic open)
//     │                     ├─ background / interruption: idle + send once MIN_SEND_MS long, else idle + discard
//     │                     ├─ Android back, or what it was for went away (`cancel`): idle + discard
//     │                     └─ microphone failed: idle + note
//     ├──tap (VoiceOver's activate: a whole tap): idle → recording·tap + start, recording → idle + send
//     ├──up (no voice) or tap (no voice)──▶ typing ──send / close / Android back / tap / up──▶ idle
//     └──toggleTyping (TextCapture's close, an E2E build's "Type"; no "Aa" on the dock)──▶ typing
import { create } from "zustand";

/** A stop tap this soon after the start tap is ignored: a double tap or a bounce, not a finished entry. */
export const DOUBLE_TAP_MS = 300;
/** Held this long, the press on the mic is a hold (UIKit's default long-press time): the drawer rises. */
export const MIC_HOLD_MS = 500;
/** A forgotten recording is sent on its own after this long. */
export const MAX_RECORDING_MS = 120_000;
/** How often a recording keeps the upload's and speech-to-text's connections warm (POST /api/capture/warm). */
export const WARM_EVERY_MS = 3_000;
/** Interrupted (backgrounded, a call) after at least this much recording: sent; shorter holds nothing worth sending. */
export const MIN_SEND_MS = 300;
/**
 * How long a saved card rests, green, before it moves on (into the app's list, or into its app), after its bar has run
 * to the end (progress.ts FINISH_MS); and how long a failure stays up (informational only).
 */
export const FILED_REST_MS = 700;
export const FAILED_STAY_MS = 8_000;
/** A saved row on Home rests this long with its tick before it crumples into the app's name (bin.ts). */
export const ROW_REST_MS = 1_500;
/** A hint under the orb clears itself after this long. */
export const NOTE_MS = 3_500;
/** The longest typed entry the server takes (CaptureRequest `text`). */
export const MAX_TEXT_CHARS = 2_000;

export type DockPhase = "idle" | "typing" | "recording";

/**
 * How a recording was started: "press" while the finger that started it is still down and it is not yet a hold,
 * "tap" once that finger lifted (tap again to send), "hold" once it stayed down MIC_HOLD_MS (letting go sends).
 */
export type DockHow = "press" | "tap" | "hold";

export type DockState = {
  phase: DockPhase;
  /** When the recording started (ms), for the double-tap guard and the interruption rule. */
  startedAt: number;
  /** A short hint shown by the orb ("Microphone unavailable: …"), null when there is none. */
  note: string | null;
  /** How the recording under way was started; "tap" when there is none. */
  how: DockHow;
};

export type DockEvent =
  /** A whole tap on the orb (VoiceOver's activate). `voice`: a recorder is available; without one it opens the text field. */
  | { type: "tap"; now: number; voice: boolean }
  /** A finger landed on the orb. */
  | { type: "down"; now: number; voice: boolean }
  /** That finger is still down MIC_HOLD_MS later. */
  | { type: "hold"; now: number }
  /** That finger lifted (or its touch was cancelled). */
  | { type: "up"; now: number; voice: boolean }
  /** Type instead (or back from typing): TextCapture's close, an E2E build's "Type"; the dock has no "Aa" any more. */
  | { type: "toggleTyping" }
  /** A typed entry was sent. */
  | { type: "textSent" }
  /** The app left the foreground or the audio session was interrupted. */
  | { type: "interrupted"; now: number }
  /** MAX_RECORDING_MS passed. */
  | { type: "timeout" }
  /** Android's hardware back button. */
  | { type: "back" }
  /** What the recording was for went away (a preview closed while its "Change by voice" recorded): thrown away. */
  | { type: "cancel" }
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

export const INITIAL_DOCK: DockState = { phase: "idle", startedAt: 0, note: null, how: "tap" };

const IDLE: DockState = INITIAL_DOCK;
const keep = (state: DockState, handled = false): DockResult => ({ state, effect: null, handled });
const start = (now: number, how: DockHow): DockResult => ({
  state: { phase: "recording", startedAt: now, note: null, how },
  effect: "start",
  handled: false,
});
/** A tap while recording: sent, unless it comes inside the double-tap guard. */
const stopTap = (state: DockState, now: number): DockResult =>
  now - state.startedAt < DOUBLE_TAP_MS ? keep(state) : { state: IDLE, effect: "send", handled: false };

export function dockReducer(state: DockState, event: DockEvent): DockResult {
  switch (event.type) {
    case "tap":
      if (state.phase === "recording") return stopTap(state, event.now);
      if (state.phase === "typing") return keep(IDLE);
      if (!event.voice) return keep({ ...IDLE, phase: "typing" });
      return start(event.now, "tap");
    case "down":
      if (state.phase !== "idle" || !event.voice) return keep(state);
      return start(event.now, "press");
    case "hold":
      if (state.phase !== "recording" || state.how !== "press") return keep(state);
      return keep({ ...state, how: "hold" });
    case "up":
      if (state.phase === "recording") {
        if (state.how === "press") return keep({ ...state, how: "tap" });
        if (state.how === "hold") return { state: IDLE, effect: "send", handled: false };
        return stopTap(state, event.now);
      }
      if (state.phase === "typing") return keep(IDLE);
      // With voice, a lift with nothing under way is the end of a press whose microphone failed: nothing more to do.
      return event.voice ? keep(state) : keep({ ...IDLE, phase: "typing" });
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
    case "cancel":
      return state.phase === "recording" ? { state: IDLE, effect: "discard", handled: false } : keep(state);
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
    const { phase, startedAt, note, how } = get();
    const result = dockReducer({ phase, startedAt, note, how }, event);
    const next = result.state;
    if (next.phase !== phase || next.startedAt !== startedAt || next.note !== note || next.how !== how) set(next);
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

/**
 * How the page shows the recording under way: "listening" once a tap started it (the band on Home's app pages, the
 * veil anywhere else), "drawer" while the mic is held, null while the press is still undecided or nothing records.
 */
export function useDockListening(): "listening" | "drawer" | null {
  return useDockStore((s) =>
    s.phase !== "recording" ? null : s.how === "tap" ? "listening" : s.how === "hold" ? "drawer" : null,
  );
}
