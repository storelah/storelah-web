// The capture recorder on iOS (03-ARCHITECTURE.md "Recorder (iOS)", "Audio mode"; 09-RISKS-AND-DECISIONS.md
// "Recording lifecycle"): expo-audio's AVAudioRecorder writing the server's WAV (recorder-config.ts), the input level
// for the orb's waveform, and the rules that keep the microphone honest:
//
//  - It opens on a tap only (`start`): the permission is asked then, never ahead of time, and nothing is prepared
//    before it. It closes in `stop`/`cancel`, which always put the audio session back (IDLE_AUDIO_MODE, deactivated
//    so the music the recording paused comes back). Once allowed, it opens within OPEN_TIMEOUT_MS or the take fails,
//    so a native opening that never answers cannot leave the recorder starting for good. Expo runs these native calls
//    on one shared queue, so behind an opening that never answers every later one (the permission check, the session
//    reset) waits too: none of them is awaited past OPEN_TIMEOUT_MS before a take is given up, and a failed take is
//    reported before its session is put back.
//  - No background recording. Leaving the app mid-recording is reported (`onInterrupted`), and a recording still
//    starting when the app leaves never opens the microphone at all.
//  - The system can cut a recording off without a word: a call or Siri pauses AVAudioRecorder (expo-audio sends no
//    event for that), and a media-services reset replaces it. The level poll sees the recorder stop recording, the
//    status listener sees errors and resets; both report through the same `onInterrupted`, once per recording. The
//    owner (the dock) then sends what was said or throws it away (`MIN_SEND_MS`, src/store/dock.ts).
//
// Android: recorder.android.ts.
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioRecorder,
  type AudioRecorder,
  type RecorderState,
  type RecordingStatus,
} from "expo-audio";
import { File } from "expo-file-system";
import { useEffect, useMemo, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";

import {
  IDLE_AUDIO_MODE,
  METER_MS,
  MicrophoneDeniedError,
  meterLevel,
  OPEN_TIMEOUT_MS,
  RECORDER_OPTIONS,
  RECORDING_AUDIO_MODE,
  type CaptureRecorder,
  type RecordedClip,
  type RecorderCallbacks,
  type UseCaptureRecorder,
} from "./recorder-config";

export { MicrophoneDeniedError, type CaptureRecorder, type RecordedClip } from "./recorder-config";

/** The parts of expo-audio's recorder this one drives. */
export type NativeRecorder = Pick<AudioRecorder, "prepareToRecordAsync" | "record" | "stop" | "getStatus" | "uri">;

type Phase = "idle" | "starting" | "recording" | "stopping";

/**
 * How far an opening got: nothing set up ("none"), the audio session set for recording only ("session"), or the
 * session set and a fresh file prepared ("prepared").
 */
type Opening = "none" | "session" | "prepared";

export type CaptureRecorderEngine = CaptureRecorder & {
  /** expo-audio's status events (finished, errors, media services reset). */
  onStatus(status: RecordingStatus): void;
  /**
   * Starts watching the app's state (leaving it ends a recording) and reporting interruptions to `callbacks`.
   * Returns the detach: the owner is gone, so a recording in progress is thrown away.
   */
  attach(callbacks: RecorderCallbacks): () => void;
};

/** Deletes a recording file; one already gone (or never written) is fine. */
function removeFile(uri: string | null) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Nothing to delete, or it went with the app's container: either way it is not kept.
  }
}

/** The microphone did not open in time (OPEN_TIMEOUT_MS). */
const openTimedOut = () => new Error(`the microphone did not open within ${OPEN_TIMEOUT_MS} ms`);

/**
 * `work`'s answer, or `null` once it has taken OPEN_TIMEOUT_MS: the native call behind it may never answer. A failure
 * that comes in time is passed on.
 */
async function inTime<T>(work: Promise<T>): Promise<{ answer: T } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work.then((answer) => ({ answer })),
    new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS))),
  ]).finally(() => clearTimeout(timer));
}

async function ensureMicrophone() {
  // Only the check is timed: the prompt waits for the person.
  const checked = await inTime(getRecordingPermissionsAsync());
  if (!checked) throw openTimedOut();
  let permission = checked.answer;
  if (!permission.granted && permission.canAskAgain) permission = await requestRecordingPermissionsAsync();
  if (!permission.granted) throw new MicrophoneDeniedError();
}

/** The recorder over one expo-audio recorder. Exported for tests; the app uses `useCaptureRecorder`. */
export function createCaptureRecorder(native: NativeRecorder): CaptureRecorderEngine {
  let callbacks: RecorderCallbacks | null = null;
  let phase: Phase = "idle";
  let starting: Promise<void> | null = null;
  /** The app left while the recording was still starting: the microphone must not open. */
  let abandoned = false;
  /** `onInterrupted` was called for this recording. */
  let reported = false;
  /** The audio session may still be set for recording (a reset failed); retried when the app is active again. */
  let modeDirty = false;
  let clipUri: string | null = null;
  let startedAt = 0;
  let durationMs = 0;
  let current = 0;
  let meter: ReturnType<typeof setInterval> | null = null;
  const levels = new Set<(level: number) => void>();

  function interrupted() {
    if (reported || (phase !== "recording" && phase !== "starting")) return;
    reported = true;
    callbacks?.onInterrupted();
  }

  function readStatus(): RecorderState | null {
    try {
      return native.getStatus();
    } catch {
      return null;
    }
  }

  function sample() {
    if (phase !== "recording") return;
    const status = readStatus();
    if (!status) return interrupted();
    if (status.durationMillis > 0) durationMs = status.durationMillis;
    current = meterLevel(status.metering);
    levels.forEach((cb) => cb(current));
    // Paused by a call or Siri, or replaced after a media-services reset: no longer recording what is said.
    if (!status.isRecording || status.mediaServicesDidReset) interrupted();
  }

  function stopMeter() {
    if (meter) clearInterval(meter);
    meter = null;
    if (current !== 0) {
      current = 0;
      levels.forEach((cb) => cb(0));
    }
  }

  let resetting: Promise<void> | null = null;

  /** Puts the audio session back; one reset at a time. A failure leaves `modeDirty` for the next "active". */
  function resetMode(): Promise<void> {
    resetting ??= (async () => {
      try {
        await setAudioModeAsync(IDLE_AUDIO_MODE);
        modeDirty = false;
      } catch {
        modeDirty = true;
        return;
      }
      // Gives the audio back: music the recording paused resumes.
      await setIsAudioActiveAsync(false).catch(() => {});
    })().finally(() => {
      resetting = null;
    });
    return resetting;
  }

  /**
   * Sets the audio session for recording, then prepares a fresh file (passing the options makes expo-audio make one),
   * unless the take is gone by the time the session answers (`wanted`). Checked between the two: the session call
   * can answer long after a take was given up, and a late prepare would swap a new file in under the take recording
   * by then on the same shared recorder.
   */
  async function prepare(wanted: () => boolean): Promise<Opening> {
    await setAudioModeAsync(RECORDING_AUDIO_MODE);
    if (!wanted()) return "session";
    await native.prepareToRecordAsync(RECORDER_OPTIONS);
    return "prepared";
  }

  /**
   * A take given up on (OPEN_TIMEOUT_MS) whose opening answered after all: the file it prepared (if it got that far)
   * is not kept, and the session it set for recording is put back, unless a later take is under way and owns both by
   * now. Without a prepare, `native.uri` is still the previous take's file, which may be on its way to the server.
   */
  function openedLate(opening: Opening) {
    if (opening === "none" || phase !== "idle") return;
    if (opening === "prepared") removeFile(native.uri);
    modeDirty = true;
    void resetMode();
  }

  async function open() {
    await ensureMicrophone();
    let givenUp = false;
    const wanted = () => !abandoned && !givenUp;
    const preparing = (async (): Promise<Opening> => {
      // A reset still on its way must not land after the recording mode.
      if (resetting) await resetting;
      if (!wanted()) return "none";
      modeDirty = true;
      return prepare(wanted);
    })();
    const opened = await inTime(preparing);
    if (!opened) {
      givenUp = true;
      preparing.then(openedLate, () => {});
      throw openTimedOut();
    }
    if (opened.answer !== "prepared") return;
    clipUri = native.uri;
    if (abandoned) return;
    native.record();
    startedAt = Date.now();
    phase = "recording";
    meter = setInterval(sample, METER_MS);
  }

  async function start() {
    if (phase !== "idle") throw new Error("a recording is already running");
    phase = "starting";
    abandoned = false;
    reported = false;
    clipUri = null;
    durationMs = 0;
    current = 0;
    const run = open().then(
      () => {
        if (phase === "recording") return;
        // Left the app while it was starting: nothing was recorded, nothing is kept.
        phase = "idle";
        removeFile(clipUri);
        clipUri = null;
        // Not awaited: behind a native call that never answers, the reset would not answer either.
        if (modeDirty) void resetMode();
      },
      (e: unknown) => {
        phase = "idle";
        removeFile(clipUri);
        clipUri = null;
        // Reported first: behind an opening that never answered, the reset waits on the same native queue.
        if (modeDirty) void resetMode();
        if (e instanceof MicrophoneDeniedError) throw e;
        throw Object.assign(new Error("it could not be opened"), { cause: e });
      },
    );
    starting = run;
    try {
      await run;
    } finally {
      if (starting === run) starting = null;
    }
  }

  async function stop(): Promise<RecordedClip | null> {
    if (starting) await starting.catch(() => {});
    if (phase !== "recording") return null;
    phase = "stopping";
    // The last reading has the length up to now (paused time not counted).
    const last = readStatus();
    if (last && last.durationMillis > 0) durationMs = last.durationMillis;
    stopMeter();
    const uri = clipUri;
    try {
      await native.stop();
    } catch (e) {
      removeFile(uri);
      throw Object.assign(new Error("the recording could not be finished"), { cause: e });
    } finally {
      // After a media-services reset expo-audio prepared a new, empty file in its place: not ours to keep.
      if (native.uri && native.uri !== uri) removeFile(native.uri);
      clipUri = null;
      phase = "idle";
      await resetMode();
    }
    if (!uri) return null;
    return { uri, durationMs: durationMs > 0 ? durationMs : Date.now() - startedAt, mime: "audio/wav" };
  }

  async function cancel() {
    const uri = clipUri;
    try {
      const clip = await stop();
      removeFile(clip?.uri ?? null);
    } catch {
      removeFile(uri);
    }
  }

  function onAppState(state: AppStateStatus) {
    // Only "background": iOS turns "inactive" for the permission prompt and Control Center.
    if (state === "background") {
      if (phase === "starting") abandoned = true;
      interrupted();
    }
    if (state === "active" && phase === "idle" && modeDirty) void resetMode();
  }

  return {
    start,
    stop,
    cancel,
    isRecording: () => phase === "recording",
    level: () => current,
    onLevel(cb) {
      levels.add(cb);
      return () => void levels.delete(cb);
    },
    onStatus(status) {
      if (phase !== "recording") return;
      if (status.hasError || status.mediaServicesDidReset || status.isFinished) interrupted();
    },
    attach(owner) {
      callbacks = owner;
      const sub = AppState.addEventListener("change", onAppState);
      return () => {
        sub.remove();
        if (callbacks === owner) callbacks = null;
        if (phase === "starting") abandoned = true;
        if (phase === "recording" || phase === "starting") void cancel();
      };
    },
  };
}

/**
 * The capture recorder for the screen that owns the dock. One per mount; unmounting mid-recording throws the
 * recording away. `onInterrupted` may change between renders.
 */
export const useCaptureRecorder: UseCaptureRecorder = (callbacks) => {
  const latest = useRef(callbacks);
  useEffect(() => {
    latest.current = callbacks;
  });
  const engineRef = useRef<CaptureRecorderEngine | null>(null);
  const native = useAudioRecorder(RECORDER_OPTIONS, (status) => engineRef.current?.onStatus(status));
  const engine = useMemo(() => createCaptureRecorder(native), [native]);
  useEffect(() => {
    engineRef.current = engine;
    const detach = engine.attach({ onInterrupted: () => latest.current.onInterrupted() });
    return () => {
      engineRef.current = null;
      detach();
    };
  }, [engine]);
  return engine;
};
