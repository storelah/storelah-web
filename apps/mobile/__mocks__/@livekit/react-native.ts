// Jest mock for @livekit/react-native (03-ARCHITECTURE.md §3): no WebRTC. A Room records connects in a Map.
const connections = new Map<string, { url: string; token: string }>();

export const registerGlobals = jest.fn();
/** The native volume processor: a test sets the level it reads. */
export const useTrackVolume = jest.fn((_track: unknown) => 0);
export const AudioSession = {
  configureAudio: jest.fn(async () => {}),
  startAudioSession: jest.fn(async () => {}),
  stopAudioSession: jest.fn(async () => {}),
};
/** iOS's audio device module: how a muted track mutes the engine's input. */
export enum AudioEngineMuteMode {
  Unknown = -1,
  VoiceProcessing = 0,
  RestartEngine = 1,
  InputMixer = 2,
}
export const AudioDeviceModule = { setMuteMode: jest.fn(async (_mode: AudioEngineMuteMode) => {}) };

export class Room {
  name = "mock-room";
  state = "disconnected";
  connect = jest.fn(async (url: string, token: string) => {
    connections.set(this.name, { url, token });
    this.state = "connected";
  });
  disconnect = jest.fn(async () => {
    connections.delete(this.name);
    this.state = "disconnected";
  });
  on = jest.fn(() => this);
  off = jest.fn(() => this);
}

/** Test helper: the url/token a Room connected with, by room name. */
export const __connection = (name = "mock-room") => connections.get(name);

export function __reset() {
  connections.clear();
  registerGlobals.mockClear();
  useTrackVolume.mockReset();
  useTrackVolume.mockImplementation(() => 0);
  Object.values(AudioSession).forEach((fn) => fn.mockClear());
  AudioDeviceModule.setMuteMode.mockClear();
}
