// Jest mock for livekit-client (03-ARCHITECTURE.md §3): a Room with no WebRTC. It records connects, mic toggles and
// RPCs, and its helpers play the agent's side: `__agentJoins(attrs)` adds the agent participant, `__stream(topic,
// identity, chunks)` delivers a text stream to the registered handler, `__dropped()` fires Disconnected.
type Handler = (reader: TextReader, info: { identity: string }) => Promise<void> | void;
type Listener = (...args: unknown[]) => void;

export const RoomEvent = {
  ParticipantConnected: "participantConnected",
  ParticipantDisconnected: "participantDisconnected",
  ParticipantAttributesChanged: "participantAttributesChanged",
  Disconnected: "disconnected",
} as const;
export const ParticipantKind = { STANDARD: 0, AGENT: 4 } as const;
export const Track = { Source: { Microphone: "microphone" }, Kind: { Audio: "audio" } } as const;
export const ConnectionState = { Disconnected: "disconnected", Connected: "connected" } as const;

export class LocalAudioTrack {
  kind = "audio";
  isMuted = false;
  stopOnMute = true;
  mediaStreamTrack = {
    readyState: "live",
    stop: jest.fn(() => {
      this.mediaStreamTrack.readyState = "ended";
    }),
  };
  mute = jest.fn(async () => {
    this.isMuted = true;
  });
  unmute = jest.fn(async () => {
    this.isMuted = false;
  });
}

class LocalParticipant {
  identity = "user-a";
  track: LocalAudioTrack | null = null;
  setMicrophoneEnabled = jest.fn(async (on: boolean) => {
    if (on) {
      this.track ??= new LocalAudioTrack();
      this.track.isMuted = false;
    } else if (this.track) this.track.isMuted = true;
  });
  getTrackPublication = jest.fn((source: string) =>
    source === Track.Source.Microphone && this.track ? { track: this.track } : undefined,
  );
  performRpc = jest.fn(async (_req: { destinationIdentity: string; method: string; payload: string }) =>
    JSON.stringify({ ok: true }),
  );
}

type RemoteParticipant = { identity: string; kind: number; attributes: Record<string, string> };

class TextReader {
  constructor(
    readonly info: { id: string; attributes?: Record<string, string> },
    private readonly chunks: string[],
  ) {}
  async readAll() {
    return this.chunks.join("");
  }
  async *[Symbol.asyncIterator]() {
    for (const c of this.chunks) yield c;
  }
}

export const rooms: Room[] = [];

export class Room {
  state = "disconnected";
  remoteParticipants = new Map<string, RemoteParticipant>();
  localParticipant = new LocalParticipant();
  handlers = new Map<string, Handler>();
  listeners = new Map<string, Listener[]>();
  constructor(readonly options?: unknown) {
    rooms.push(this);
  }
  on(event: string, fn: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
    return this;
  }
  off(event: string, fn: Listener) {
    this.listeners.set(
      event,
      (this.listeners.get(event) ?? []).filter((f) => f !== fn),
    );
    return this;
  }
  emit(event: string, ...args: unknown[]) {
    for (const fn of this.listeners.get(event) ?? []) fn(...args);
  }
  registerTextStreamHandler(topic: string, handler: Handler) {
    this.handlers.set(topic, handler);
  }
  connect = jest.fn(async (_url: string, _token: string) => {
    this.state = "connected";
  });
  disconnect = jest.fn(async () => {
    this.state = "disconnected";
  });

  /** The agent joins (or changes its attributes). */
  __agentJoins(attributes: Record<string, string> = {}, identity = "agent-1") {
    const known = this.remoteParticipants.get(identity);
    const p = { identity, kind: ParticipantKind.AGENT, attributes };
    this.remoteParticipants.set(identity, p);
    if (known) this.emit(RoomEvent.ParticipantAttributesChanged, attributes, p);
    else this.emit(RoomEvent.ParticipantConnected, p);
  }
  /** A text stream on `topic` from `identity`, delivered whole. */
  async __stream(
    topic: string,
    identity: string,
    chunks: string[],
    attributes: Record<string, string> = {},
    id = "s1",
  ) {
    await this.handlers.get(topic)?.(new TextReader({ id, attributes }, chunks), { identity });
  }
  /** The server dropped the room. */
  __dropped() {
    this.state = "disconnected";
    this.emit(RoomEvent.Disconnected);
  }
}

export const __lastRoom = () => rooms[rooms.length - 1];

export function __reset() {
  rooms.length = 0;
}
