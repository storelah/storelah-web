/**
 * Push-to-talk for the capture-reply voice channel (dispatch purpose "capture_reply").
 *
 * Why: on a laptop loudspeaker the agent's own voice comes back through the open mic. With VAD turn detection that
 * echo is "the user speaking" and the agent cut itself off mid-sentence; echo filtering cannot fully fix an open mic
 * next to a speaker (2026-10-06). So in this channel the agent hears ONLY while the user holds the nav-bar mic:
 *
 *   page publishes the mic muted ─▶ hold: unmute + RPC voice.turn_start ─▶ release: mute + RPC voice.turn_end
 *
 *   start(): stop the agent's speech now (holding is an explicit barge-in), drop any partial user turn, accept audio
 *   end():   stop accepting audio, commit the held turn (the SDK flushes the STT with a little silence, waits for the
 *            final transcript, then runs onUserTurnCompleted: the ingest router or the LLM, as for any spoken turn)
 *
 * The session runs with `turnDetection: "manual"` (sessionTurnHandling): the SDK starts no turn and no interruption on
 * VAD, so nothing heard between holds (there is nothing: the agent's input audio is off) can stop it. The STT's Silero
 * gate still runs, so only speech is sent to (and billed by) the ASR. An empty or noise-only committed turn is ignored
 * by the turn filter with nothing said (IngestAgent.onUserTurnCompleted).
 *
 * Verified against @livekit/agents 1.9.1: AgentSession.interrupt(), clearUserTurn(), commitUserTurn(), input
 * .setAudioEnabled(), and AgentActivity.commitUserTurn({ audioDetached }) (session._activity), which pushes the silence
 * that flushes the STT when the input is detached; AgentSession.commitUserTurn() alone does not take that option.
 */
import type { voice } from "@livekit/agents";
import type { ActivityTracker } from "@/lib/audio/activity";
import { buildInterruption, type AgentConfig } from "../config";
import type { DispatchPurpose } from "../contracts";
import { ACTIVITY_LINE } from "../livekit/activity";

/** What push-to-talk drives on the session. `fromSession` adapts a real AgentSession; tests pass a fake. */
export type PttSession = {
  /** Stops the agent's current and queued speech. */
  interrupt(): void;
  /** Drops the user turn being heard (its transcript so far). */
  clearUserTurn(): void;
  /** Turns the agent's audio input on or off (off: frames are dropped before VAD and STT). */
  setAudioEnabled(on: boolean): void;
  /** Ends the user turn: its transcript goes to onUserTurnCompleted. */
  commitUserTurn(): void;
};

/** The longest "Working out what you said" stays on when no committed turn ever arrives. */
export const HEARING_MAX_MS = 4000;

type Hooks = {
  activity?: ActivityTracker | null;
  /** The echo rule's hold state (EchoGuard.hold): speech while holding is the user's. */
  hold?: (on: boolean) => void;
  log?: (line: string) => void;
};

export class PushToTalk {
  #held = false;
  #hearing: (() => void) | null = null;
  #hearingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly session: PttSession,
    private readonly hooks: Hooks = {},
  ) {}

  /** The user is holding the mic. */
  get held(): boolean {
    return this.#held;
  }

  /** Called once before the session starts: nothing is heard until the first hold. */
  init(): void {
    this.session.setAudioEnabled(false);
  }

  /**
   * The mic was pressed (voice.turn_start). Always stops the agent's speech; the rest happens once per hold, so a
   * retried start does not throw away what the user has said since the first one.
   */
  start(): { started: boolean } {
    this.#safe("interrupt", () => this.session.interrupt());
    if (this.#held) return { started: false };
    this.#held = true;
    this.#endHearing();
    this.#safe("clearUserTurn", () => this.session.clearUserTurn());
    this.session.setAudioEnabled(true);
    this.hooks.hold?.(true);
    return { started: true };
  }

  /** The mic was released (voice.turn_end): listen no more and commit the turn. Without a hold: nothing. */
  end(): { committed: boolean } {
    if (!this.#held) return { committed: false };
    this.#held = false;
    this.session.setAudioEnabled(false);
    this.hooks.hold?.(false);
    this.#safe("commitUserTurn", () => this.session.commitUserTurn());
    this.#endHearing();
    const end = this.hooks.activity?.begin("thinking", ACTIVITY_LINE.hearing) ?? null;
    if (end) {
      this.#hearing = end;
      this.#hearingTimer = setTimeout(() => this.#endHearing(), HEARING_MAX_MS);
      this.#hearingTimer.unref?.();
    }
    return { committed: true };
  }

  /** The committed turn reached onUserTurnCompleted: its transcript is known. */
  committed(): void {
    this.#endHearing();
  }

  dispose(): void {
    this.#endHearing();
  }

  #endHearing(): void {
    if (this.#hearingTimer) clearTimeout(this.#hearingTimer);
    this.#hearingTimer = null;
    const end = this.#hearing;
    this.#hearing = null;
    end?.();
  }

  #safe(what: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      // interrupt() throws when the speech playing does not allow interruptions; the hold still starts.
      (this.hooks.log ?? console.warn)(`[agent] push-to-talk ${what} failed: ${(e as Error).message}`);
    }
  }
}

type CommitOpts = { audioDetached?: boolean; throwIfNotReady?: boolean };

/** The real session behind PttSession. */
export function fromSession(session: voice.AgentSession): PttSession {
  return {
    interrupt: () => {
      // Resolves when the interruption is processed; nothing waits on it.
      void session.interrupt();
    },
    clearUserTurn: () => session.clearUserTurn(),
    setAudioEnabled: (on) => session.input.setAudioEnabled(on),
    commitUserTurn: () => {
      // The input is detached by now: audioDetached makes the SDK push silence through the STT so the last words are
      // finalised (AudioRecognition.commitUserTurn). AgentSession.commitUserTurn() has no such option.
      const activity = (session as unknown as { _activity?: { commitUserTurn(o: CommitOpts): void } })._activity;
      if (activity) activity.commitUserTurn({ audioDetached: true, throwIfNotReady: false });
      else session.commitUserTurn();
    },
  };
}

/** True when the session for this purpose is push-to-talk. */
export const isPushToTalk = (purpose: DispatchPurpose | undefined): boolean => purpose === "capture_reply";

/**
 * The session's `turnHandling` for a dispatch purpose: "manual" turns for a capture-reply channel (push-to-talk), the
 * turn detector (`detector()`, built only when used) with VAD interruptions for the /voice page.
 */
export function sessionTurnHandling<D>(purpose: DispatchPurpose | undefined, cfg: Pick<AgentConfig, "interruption">, detector: () => D) {
  return {
    turnDetection: isPushToTalk(purpose) ? ("manual" as const) : detector(),
    interruption: buildInterruption(cfg),
    // The LLM starts on the transcript before the turn is confirmed; reused for LLM turns, cancelled on the
    // deterministic routes (IngestAgent.discardPreemptive). In manual mode the SDK starts it only after the commit.
    preemptiveGeneration: { enabled: true },
  };
}
