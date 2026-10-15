// Jest mock for @livekit/react-native (03-ARCHITECTURE.md §3): no WebRTC. A Room records connects in a Map.
const connections = new Map<string, { url: string; token: string }>();

export const registerGlobals = jest.fn();
export const AudioSession = {
  configureAudio: jest.fn(async () => {}),
  startAudioSession: jest.fn(async () => {}),
  stopAudioSession: jest.fn(async () => {}),
};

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
  Object.values(AudioSession).forEach((fn) => fn.mockClear());
}
