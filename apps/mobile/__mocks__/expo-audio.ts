// Jest mock for expo-audio (03-ARCHITECTURE.md §3): a recorder that "records" without a microphone.
const permissions = new Map<string, boolean>([["recording", true]]);
const recorderState = new Map<string, unknown>();

const status = () => ({
  granted: permissions.get("recording") ?? false,
  status: permissions.get("recording") ? "granted" : "denied",
  canAskAgain: true,
  expires: "never",
});

const recorder = {
  prepareToRecordAsync: jest.fn(async () => {
    recorderState.set("canRecord", true);
  }),
  record: jest.fn(() => {
    recorderState.set("isRecording", true);
  }),
  pause: jest.fn(() => {
    recorderState.set("isRecording", false);
  }),
  stop: jest.fn(async () => {
    recorderState.set("isRecording", false);
    recorderState.set("url", "file:///mock/recording.m4a");
  }),
  get uri() {
    return (recorderState.get("url") as string | undefined) ?? null;
  },
  get isRecording() {
    return recorderState.get("isRecording") === true;
  },
};

export const RecordingPresets = { HIGH_QUALITY: {}, LOW_QUALITY: {} };
export const useAudioRecorder = jest.fn(() => recorder);
export const useAudioRecorderState = jest.fn(() => ({
  canRecord: recorderState.get("canRecord") === true,
  isRecording: recorderState.get("isRecording") === true,
  durationMillis: (recorderState.get("durationMillis") as number | undefined) ?? 0,
  mediaServicesDidReset: false,
  metering: (recorderState.get("metering") as number | undefined) ?? -160,
  url: (recorderState.get("url") as string | undefined) ?? null,
}));
export const setAudioModeAsync = jest.fn(async () => {});
export const requestRecordingPermissionsAsync = jest.fn(async () => status());
export const getRecordingPermissionsAsync = jest.fn(async () => status());
export const AudioModule = { requestRecordingPermissionsAsync, getRecordingPermissionsAsync };

/** Test helpers: deny the microphone or fake recorder fields (durationMillis, metering, url). */
export const __setPermission = (granted: boolean) => permissions.set("recording", granted);
export const __setRecorderState = (key: string, value: unknown) => recorderState.set(key, value);

export function __reset() {
  permissions.clear();
  permissions.set("recording", true);
  recorderState.clear();
  for (const fn of [
    useAudioRecorder,
    useAudioRecorderState,
    setAudioModeAsync,
    requestRecordingPermissionsAsync,
    getRecordingPermissionsAsync,
    ...Object.values(recorder).filter(jest.isMockFunction),
  ]) {
    fn.mockClear();
  }
}
