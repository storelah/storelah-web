// The capture recorder on Android (02-FEATURE-PARITY.md "Android voice", 09-RISKS-AND-DECISIONS.md R3). expo-audio's
// Android recorder writes AAC/3GP only, so the server's WAV (16 kHz mono PCM16, recorder-config.ts) comes from
// @siteed/expo-audio-studio, which records with AudioRecord into the app's Documents: the canonical 44-byte header,
// then the samples, the header's sizes filled in when the take stops. agent/tests/capture-upload.test.ts runs that
// file (agent/tests/fixtures/android.wav) through the server's checkAudio(). The same rules as iOS (recorder.ts):
//
//  - The microphone opens on a tap only (`start`; the permission is asked then, microphone.ts) and within
//    OPEN_TIMEOUT_MS. An opening given up on that answers after all is closed at once and its file deleted.
//  - No background recording (ANDROID_RECORDER_OPTIONS: no wake lock, foreground service or notification). Leaving
//    the app mid-take is reported (`onInterrupted`), and a take still opening when the app leaves is closed as soon as
//    it opens, its file deleted. Android reports its permission dialog as leaving the app: that does not count.
//  - The module holds transient audio focus while recording and gives it back when the take stops. Losing it (a
//    call, another app's audio) or the microphone (a headset unplugged) pauses the module's recorder, which says so
//    (`onRecordingInterrupted` with `isPaused`) and never resumes on its own; so does the module stopping by itself.
//    Reported once per take: the owner (the dock) then sends what was said or throws it away.
//  - The level for the orb's waveform: each chunk of samples the module streams (floats, every METER_MS) as RMS dBFS,
//    through the same `meterLevel` as iOS's metering.
//
// The module is reached directly (the library's AudioStudioModule, "AudioStudio"): the package's entry loads the
// whole library, whose device manager starts listening as it is imported. Without it (Expo Go) there is no recorder:
// the dock offers typing instead.
import type {
  AudioRecording,
  RecordingConfig,
  RecordingInterruptionEvent,
  StartRecordingResult,
} from "@siteed/expo-audio-studio";
import { requireOptionalNativeModule } from "expo";
import { useEffect, useMemo, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { askingForMicrophone, ensureMicrophone, inTime, openTimedOut, removeFile } from "./microphone";
import {
  ANDROID_RECORDER_OPTIONS,
  MicrophoneDeniedError,
  meterLevel,
  type CaptureRecorder,
  type RecordedClip,
  type RecorderCallbacks,
  type UseCaptureRecorder,
} from "./recorder-config";

export { MicrophoneDeniedError, type CaptureRecorder, type RecordedClip } from "./recorder-config";

/** A chunk of the take as the module streams it (`streamFormat: "float32"`): samples in -1..1, at `position` ms. */
export type StudioAudioEvent = { pcmFloat32?: ArrayLike<number> | null; position: number };

type StudioEvents = { AudioData: StudioAudioEvent; onRecordingInterrupted: RecordingInterruptionEvent };

/** The parts of the module ("AudioStudio") this recorder drives. */
export type StudioModule = {
  startRecording(options: RecordingConfig): Promise<StartRecordingResult>;
  stopRecording(): Promise<AudioRecording>;
  addListener<E extends keyof StudioEvents>(event: E, listener: (event: StudioEvents[E]) => void): { remove(): void };
};

type Phase = "idle" | "starting" | "recording" | "stopping";

export type CaptureRecorderEngine = CaptureRecorder & {
  /**
   * Starts listening (the module's samples and interruptions, the app leaving) and reporting interruptions to
   * `callbacks`. Returns the detach: the owner is gone, so a recording in progress is thrown away.
   */
  attach(callbacks: RecorderCallbacks): () => void;
};

/** The WAV header the module streams in front of a take's first chunk, in 16-bit samples: it is not sound. */
const HEADER_SAMPLES = 44 / 2;

/** The level 0..1 of a chunk of samples (from `from` on): their RMS as dBFS, through meterLevel. */
export function chunkLevel(samples: ArrayLike<number>, from = 0): number {
  let sum = 0;
  for (let i = from; i < samples.length; i++) sum += samples[i] * samples[i];
  const count = samples.length - from;
  if (count <= 0 || sum === 0) return 0;
  return meterLevel(10 * Math.log10(sum / count));
}

/** A file uri as `file:///…`: the module answers with Java's `file:/…`. */
export function fileUriOf(uri: string | null | undefined): string | null {
  return uri ? uri.replace(/^file:\/(?!\/)/, "file:///") : null;
}

/** The code an Expo module rejected with ("PERMISSION_DENIED", "INITIALIZATION_FAILED", …). */
const codeOf = (e: unknown) => (e && typeof e === "object" && "code" in e ? String(e.code) : null);

/** The recorder over the module. Exported for tests; the app uses `useCaptureRecorder`. */
export function createCaptureRecorder(native: StudioModule): CaptureRecorderEngine {
  let callbacks: RecorderCallbacks | null = null;
  let phase: Phase = "idle";
  let starting: Promise<void> | null = null;
  /** The app left while the take was still opening: it is closed as soon as it opens. */
  let abandoned = false;
  /** `onInterrupted` was called for this take. */
  let reported = false;
  let clipUri: string | null = null;
  let startedAt = 0;
  let current = 0;
  const levels = new Set<(level: number) => void>();

  function interrupted() {
    if (reported || (phase !== "recording" && phase !== "starting")) return;
    reported = true;
    callbacks?.onInterrupted();
  }

  function setLevel(level: number) {
    current = level;
    levels.forEach((cb) => cb(level));
  }

  function onAudio(event: StudioAudioEvent) {
    if (phase !== "recording" || !event.pcmFloat32) return;
    setLevel(chunkLevel(event.pcmFloat32, event.position === 0 ? HEADER_SAMPLES : 0));
  }

  function onInterruption(event: RecordingInterruptionEvent) {
    // Paused (a call, another app's audio, the microphone gone) or stopped by the module itself: no longer recording
    // what is said. This recorder's own stop also sends "recordingStopped", but by then the take is "stopping".
    if (phase === "recording" && (event.isPaused || event.reason === "recordingStopped")) interrupted();
  }

  /** Stops a recording no take wants (opened after it was given up, or after the app left) and deletes its file. */
  async function closeUnwanted(uri: string | null) {
    try {
      const take = await native.stopRecording();
      removeFile(fileUriOf(take.fileUri) ?? uri);
    } catch {
      removeFile(uri);
    }
  }

  /** Opens the microphone for this take. False when the take was abandoned before the module was asked to. */
  async function open(): Promise<boolean> {
    await ensureMicrophone();
    if (abandoned) return false;
    const opening = native.startRecording(ANDROID_RECORDER_OPTIONS);
    const opened = await inTime(opening);
    if (!opened) {
      // Should the module open the microphone after all, nobody is recording into it.
      opening.then(
        (late) => closeUnwanted(fileUriOf(late.fileUri)),
        () => {},
      );
      throw openTimedOut();
    }
    clipUri = fileUriOf(opened.answer.fileUri);
    if (abandoned) return true;
    startedAt = Date.now();
    phase = "recording";
    return true;
  }

  async function start() {
    if (phase !== "idle") throw new Error("a recording is already running");
    phase = "starting";
    abandoned = false;
    reported = false;
    clipUri = null;
    current = 0;
    const run = open().then(
      async (isOpen) => {
        if (phase === "recording") return;
        // Left the app (or the owner went) while it was opening: closed again at once, nothing kept.
        if (isOpen) await closeUnwanted(clipUri);
        clipUri = null;
        phase = "idle";
      },
      (e: unknown) => {
        phase = "idle";
        clipUri = null;
        // The module checks the permission again: one taken away in between is the same "allow it in Settings".
        if (e instanceof MicrophoneDeniedError || codeOf(e) === "PERMISSION_DENIED") throw new MicrophoneDeniedError();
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
    if (current !== 0) setLevel(0);
    const uri = clipUri;
    let take: AudioRecording;
    try {
      take = await native.stopRecording();
    } catch (e) {
      removeFile(uri);
      throw Object.assign(new Error("the recording could not be finished"), { cause: e });
    } finally {
      clipUri = null;
      phase = "idle";
    }
    const file = fileUriOf(take.fileUri) ?? uri;
    if (!file) return null;
    // The module's length is the samples it wrote, so time paused by an interruption is not counted.
    return { uri: file, durationMs: take.durationMs > 0 ? take.durationMs : Date.now() - startedAt, mime: "audio/wav" };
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
    // Not the permission dialog, which Android reports as leaving the app: answering it is part of the take.
    if (state !== "background" || askingForMicrophone()) return;
    if (phase === "starting") abandoned = true;
    interrupted();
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
    attach(owner) {
      callbacks = owner;
      const subs = [
        AppState.addEventListener("change", onAppState),
        native.addListener("AudioData", onAudio),
        native.addListener("onRecordingInterrupted", onInterruption),
      ];
      return () => {
        subs.forEach((sub) => sub.remove());
        if (callbacks === owner) callbacks = null;
        if (phase === "starting") abandoned = true;
        if (phase === "recording" || phase === "starting") void cancel();
      };
    },
  };
}

/**
 * The capture recorder for the screen that owns the dock, or null where the module is missing (Expo Go). One per
 * mount; unmounting mid-recording throws the recording away. `onInterrupted` may change between renders.
 */
export const useCaptureRecorder: UseCaptureRecorder = (callbacks) => {
  const latest = useRef(callbacks);
  useEffect(() => {
    latest.current = callbacks;
  });
  const engine = useMemo(() => {
    const native = requireOptionalNativeModule<StudioModule>("AudioStudio");
    return native ? createCaptureRecorder(native) : null;
  }, []);
  useEffect(() => {
    if (!engine) return;
    return engine.attach({ onInterrupted: () => latest.current.onInterrupted() });
  }, [engine]);
  return engine;
};
