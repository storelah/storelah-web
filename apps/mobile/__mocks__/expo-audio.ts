// Jest mock for expo-audio (03-ARCHITECTURE.md §3): a recorder that "records" without a microphone.
// The constants (IOSOutputFormat, AudioQuality) are the real ones: they are plain enums, and the recorder options
// snapshot must show the values the phone gets.
const constants = jest.requireActual("expo-audio/build/RecordingConstants") as Record<string, unknown>;
export const IOSOutputFormat = constants.IOSOutputFormat;
export const AudioQuality = constants.AudioQuality;

const permissions = new Map<string, boolean>([
  ["recording", true],
  ["canAskAgain", true],
]);
const recorderState = new Map<string, unknown>();
let statusListener: ((status: unknown) => void) | undefined;
let prepared = 0;

const status = () => ({
  granted: permissions.get("recording") ?? false,
  status: permissions.get("recording") ? "granted" : "denied",
  canAskAgain: permissions.get("canAskAgain") ?? true,
  expires: "never",
});

const recorder = {
  prepareToRecordAsync: jest.fn(async (options?: { extension?: string }) => {
    recorderState.set("canRecord", true);
    // Like the native one: new options make a new file.
    if (options) recorderState.set("url", `file:///mock/recording-${++prepared}${options.extension ?? ".m4a"}`);
  }),
  record: jest.fn(() => {
    recorderState.set("isRecording", true);
  }),
  pause: jest.fn(() => {
    recorderState.set("isRecording", false);
  }),
  stop: jest.fn(async () => {
    recorderState.set("isRecording", false);
    if (!recorderState.has("url")) recorderState.set("url", "file:///mock/recording.m4a");
  }),
  getStatus: jest.fn(() => recorderStatus()),
  get uri() {
    return (recorderState.get("url") as string | undefined) ?? null;
  },
  get isRecording() {
    return recorderState.get("isRecording") === true;
  },
};

function recorderStatus() {
  return {
    canRecord: recorderState.get("canRecord") === true,
    isRecording: recorderState.get("isRecording") === true,
    durationMillis: (recorderState.get("durationMillis") as number | undefined) ?? 0,
    mediaServicesDidReset: recorderState.get("mediaServicesDidReset") === true,
    metering: (recorderState.get("metering") as number | undefined) ?? -160,
    url: (recorderState.get("url") as string | undefined) ?? null,
  };
}

export const RecordingPresets = { HIGH_QUALITY: {}, LOW_QUALITY: {} };
export const useAudioRecorder = jest.fn((_options?: unknown, listener?: (status: unknown) => void) => {
  statusListener = listener;
  return recorder;
});
export const useAudioRecorderState = jest.fn(() => recorderStatus());
export const setAudioModeAsync = jest.fn(async (_mode?: unknown) => {});
export const setIsAudioActiveAsync = jest.fn(async (_active?: boolean) => {});
export const requestRecordingPermissionsAsync = jest.fn(async () => status());
export const getRecordingPermissionsAsync = jest.fn(async () => status());
export const AudioModule = { requestRecordingPermissionsAsync, getRecordingPermissionsAsync };

// A player that "plays" without a speaker: `replace`, `play`, `pause` and `seekTo` move its status, which
// `useAudioPlayerStatus` reports (re-rendering on every change, as the native status events do).
const playerListeners = new Set<() => void>();
const initialPlayerStatus = () => ({
  id: "mock-player",
  currentTime: 0,
  duration: 0,
  playing: false,
  didJustFinish: false,
  isLoaded: false,
  isBuffering: false,
  error: null as string | null,
});
let playerStatus = initialPlayerStatus();
function setPlayerStatus(next: Partial<ReturnType<typeof initialPlayerStatus>>) {
  playerStatus = { ...playerStatus, ...next };
  playerListeners.forEach((l) => l());
}
const player = {
  replace: jest.fn((_source: unknown) => setPlayerStatus({ isLoaded: true, error: null })),
  play: jest.fn(() => setPlayerStatus({ playing: true, didJustFinish: false })),
  pause: jest.fn(() => setPlayerStatus({ playing: false })),
  seekTo: jest.fn(async (seconds: number) => setPlayerStatus({ currentTime: seconds })),
  release: jest.fn(),
  get playing() {
    return playerStatus.playing;
  },
};
export const useAudioPlayer = jest.fn((_source?: unknown, _options?: unknown) => player);
export const useAudioPlayerStatus = jest.fn((_player?: unknown) => {
  const { useSyncExternalStore } = jest.requireActual<typeof import("react")>("react");
  return useSyncExternalStore(
    (l: () => void) => {
      playerListeners.add(l);
      return () => playerListeners.delete(l);
    },
    () => playerStatus,
  );
});

/** Test helpers: deny the microphone or fake recorder fields (durationMillis, metering, url, isRecording). */
export const __setPermission = (granted: boolean, canAskAgain = true) => {
  permissions.set("recording", granted);
  permissions.set("canAskAgain", canAskAgain);
};
export const __setRecorderState = (key: string, value: unknown) => recorderState.set(key, value);
/** Sends a `recordingStatusUpdate` to the listener given to `useAudioRecorder`. */
export const __emitStatus = (value: unknown) => statusListener?.(value);
/** The player `useAudioPlayer` returns, and a way to move its status (time, duration, an error, the end). */
export const __player = player;
export const __setPlayerStatus = setPlayerStatus;
/** The recorder `useAudioRecorder` returns. */
export const __recorder = recorder;

export function __reset() {
  permissions.clear();
  permissions.set("recording", true);
  permissions.set("canAskAgain", true);
  recorderState.clear();
  statusListener = undefined;
  prepared = 0;
  playerStatus = initialPlayerStatus();
  playerListeners.clear();
  for (const fn of [
    useAudioRecorder,
    useAudioRecorderState,
    setAudioModeAsync,
    setIsAudioActiveAsync,
    requestRecordingPermissionsAsync,
    getRecordingPermissionsAsync,
    useAudioPlayer,
    useAudioPlayerStatus,
    ...Object.values(recorder).filter(jest.isMockFunction),
    ...Object.values(player).filter(jest.isMockFunction),
  ]) {
    fn.mockClear();
  }
}
