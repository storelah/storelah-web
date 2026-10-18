// One voice session with the ingest agent (web useVoiceRoom.ts, the same protocol): fetch a token
// (POST /api/livekit/token, which also dispatches the agent), join the room, publish the mic, and follow three streams:
// the agent's state (participant attribute `lk.agent.state`), live transcripts (text stream topic `lk.transcription`)
// and ingest events (topic `ingest.events`). Actions on an entry are RPCs to the agent participant. The agent's audio
// track plays by itself once subscribed (no element to attach on a phone).
//
// When the agent's `ingest.tts` attribute is "browser" it publishes no audio and the phone reads its transcription
// aloud (NativeSpeaker). While that speech plays the published mic is muted (the echo guard, on by default, so the agent
// does not transcribe its own voice from the speaker). The web's level meter keeps listening through a clone of the
// muted track; a phone's cannot: WebRTC mutes the microphone itself once every published track is muted, and what still
// came through would be the phone's own voice from a speaker beside the mic. So while the guard holds the mic the meter
// is set aside and the person cuts in with Stop Speaking; with the guard off (headphones) talking over the speech
// cancels it (barge-in). A transcript of theirs cuts it off either way.
//
// The microphone opens only from a tap (connect, Unmute). Mute stops the capture track (`stopMicTrackOnMute`), so
// nothing is sent until Unmute opens it again; the echo guard's brief mute keeps the track alive (on iOS both mute the
// engine's input silently, livekit.ts). For the length of the session haptics are muted (04-DESIGN-SYSTEM.md) and, on
// Android, a microphone foreground service keeps it alive in the background.
//
// Plain TypeScript, no React: useVoiceRoom owns one per screen and renders its snapshot.
import type { LocalAudioTrack, Participant, RemoteParticipant, Room } from "livekit-client";

import { routes } from "@storelah/shared/api/routes";
import type { VoiceTokenRequest, VoiceTokenResponse } from "@storelah/shared/api/contracts";
import type { BrowserSpeechSettings, SpeechLang, SpeechSample, VoiceOption } from "@storelah/shared/capture/speech";
import {
  INGEST_EVENTS_TOPIC,
  RPC,
  TTS_MODE_ATTRIBUTE,
  type IngestEvent,
  type RpcConfirm,
  type RpcReassign,
  type RpcRevise,
  type RpcSubmitText,
  type RpcUndo,
} from "@storelah/shared/voice/contracts";
import {
  AGENT_STATE_ATTRIBUTE,
  BARGE_IN_SAMPLES,
  ECHO_TAIL_MS,
  MAX_SAMPLES,
  RPC_TIMEOUT_MS,
  TRANSCRIPTION_TOPIC,
  agentStateOf,
  finalOnClose,
  lineId,
  loudReadings,
  mergeEvent,
  readRpcResponse,
  upsertLine,
  type AgentState,
  type Phase,
  type TranscriptLine,
} from "@storelah/shared/voice/session";

import { ApiFailure, apiPost } from "@/lib/api/client";
import { setHapticsMuted } from "@/ui/haptics";

import { loadLiveKit, type LiveKit } from "./livekit";
import { sessionService } from "./session-service";
import { loadSpeechSettings, NativeSpeaker } from "./speaker";

export type VoiceAgent = { identity: string; state: AgentState | null; tts: string | null };

export type VoiceState = {
  phase: Phase;
  error: string | null;
  agent: VoiceAgent | null;
  micOn: boolean;
  /** The local mic level, 0..1, about ten readings a second. */
  level: number;
  /** The published mic track, for the level meter. */
  micTrack: LocalAudioTrack | null;
  lines: TranscriptLine[];
  events: IngestEvent[];
  /** The phone is reading the agent's lines aloud right now. */
  speaking: boolean;
  samples: SpeechSample[];
  voices: VoiceOption[];
  settings: BrowserSpeechSettings;
};

export type RpcMethod = (typeof RPC)[keyof typeof RPC];
type RpcPayload = RpcConfirm | RpcUndo | RpcReassign | RpcSubmitText | RpcRevise;

/** Meter readings closer together than this are dropped, so barge-in counts the same on every device. */
const LEVEL_INTERVAL_MS = 100;

export type VoiceDeps = {
  load: () => LiveKit;
  token: (req: VoiceTokenRequest) => Promise<VoiceTokenResponse>;
  speaker: (
    cb: ConstructorParameters<typeof NativeSpeaker>[0],
  ) => Pick<NativeSpeaker, "init" | "feed" | "end" | "cancel" | "setVoice" | "setEchoGuard" | "settings" | "speaking">;
};

const defaultDeps: VoiceDeps = {
  load: loadLiveKit,
  token: (req) => apiPost<VoiceTokenResponse>(routes.livekitToken(), req),
  speaker: (cb) => new NativeSpeaker(cb),
};

class Superseded extends Error {}

export function micError(e: unknown): string {
  if (e instanceof ApiFailure) return e.message;
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/NotAllowed|Permission|denied/i.test(text))
    return "Microphone access is off. Allow it in Settings, then try again.";
  if (/NotFound/i.test(text)) return "No microphone found.";
  if (/network|fetch|timed? ?out/i.test(text))
    return "Couldn't reach the voice service. Check your connection, then try again.";
  return e instanceof Error ? e.message : String(e);
}

export class VoiceSession {
  #state: VoiceState;
  #listeners = new Set<() => void>();
  #room: Room | null = null;
  /** The mic state asked for, set before LiveKit's toggle settles; the echo guard reads this, not `micOn`. */
  #micWanted = false;
  #lk: LiveKit | null = null;
  #speaker: ReturnType<VoiceDeps["speaker"]> | null = null;
  #guard: { muted: boolean; timer: ReturnType<typeof setTimeout> | null; loud: number } = {
    muted: false,
    timer: null,
    loud: 0,
  };
  #levelAt = 0;

  constructor(private readonly deps: VoiceDeps = defaultDeps) {
    this.#state = {
      phase: "idle",
      error: null,
      agent: null,
      micOn: false,
      level: 0,
      micTrack: null,
      lines: [],
      events: [],
      speaking: false,
      samples: [],
      voices: [],
      settings: loadSpeechSettings(),
    };
  }

  // ---------- store ----------

  get state(): VoiceState {
    return this.#state;
  }

  subscribe = (cb: () => void) => {
    this.#listeners.add(cb);
    return () => {
      this.#listeners.delete(cb);
    };
  };

  getSnapshot = () => this.#state;

  #set(patch: Partial<VoiceState> | ((s: VoiceState) => Partial<VoiceState>)) {
    const next = typeof patch === "function" ? patch(this.#state) : patch;
    this.#state = { ...this.#state, ...next };
    for (const cb of [...this.#listeners]) cb();
  }

  // ---------- speech ----------

  #speech() {
    this.#speaker ??= this.deps.speaker({
      speaking: (on) => this.#onSpeaking(on),
      sample: (s) =>
        this.#set((st) => ({ samples: [s, ...st.samples.filter((x) => x.id !== s.id)].slice(0, MAX_SAMPLES) })),
      voices: (voices) => this.#set({ voices }),
    });
    return this.#speaker;
  }

  #micTrack(): LocalAudioTrack | null {
    const lk = this.#lk;
    if (!lk) return null;
    const track = this.#room?.localParticipant.getTrackPublication(lk.client.Track.Source.Microphone)?.track;
    return track && track.kind === lk.client.Track.Kind.Audio ? (track as LocalAudioTrack) : null;
  }

  /**
   * The echo guard's mute: the track stays alive (the person still has the mic on), so the unmute after the speech
   * is immediate instead of reopening the microphone as Unmute does.
   */
  async #guardMute(track: LocalAudioTrack, mute: boolean) {
    const stop = track.stopOnMute;
    track.stopOnMute = false;
    try {
      await (mute ? track.mute() : track.unmute());
    } catch {
    } finally {
      track.stopOnMute = stop;
    }
  }

  #onSpeaking(on: boolean) {
    const g = this.#guard;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.loud = 0;
    const track = this.#micTrack();
    if (on) {
      if (this.#speaker?.settings.echoGuard && this.#micWanted && track && !track.isMuted) {
        g.muted = true;
        void this.#guardMute(track, true);
      }
    } else if (g.muted) {
      g.timer = setTimeout(() => {
        g.muted = false;
        g.timer = null;
        const t = this.#micTrack();
        if (this.#micWanted && t) void this.#guardMute(t, false);
      }, ECHO_TAIL_MS);
    }
    // The guard's hold silences the meter (reportLevel): its last reading must not stay on screen.
    this.#set(g.muted ? { speaking: on, level: 0 } : { speaking: on });
  }

  /** The person talks over the speech: stop it (the mic unmutes right away, no tail). */
  bargeIn = () => {
    const s = this.#speaker;
    if (!s?.speaking) return;
    s.cancel();
    this.#releaseGuard();
  };

  #releaseGuard() {
    const g = this.#guard;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    if (g.muted) {
      g.muted = false;
      const t = this.#micTrack();
      if (this.#micWanted && t) void this.#guardMute(t, false);
    }
  }

  /**
   * A reading of the local mic level (0..1) from the meter. Ignored while the echo guard holds the mic: the
   * microphone is muted at the device then, and whatever came through would be the phone's own voice, not the person.
   */
  reportLevel = (level: number) => {
    const g = this.#guard;
    if (g.muted) return;
    const at = Date.now();
    if (at - this.#levelAt < LEVEL_INTERVAL_MS) return;
    this.#levelAt = at;
    g.loud = loudReadings(g.loud, !!this.#speaker?.speaking, level);
    if (g.loud >= BARGE_IN_SAMPLES) this.bargeIn();
    if (Math.abs(level - this.#state.level) > 0.005) this.#set({ level });
  };

  setVoice = (lang: SpeechLang, uri: string | null) => {
    const s = this.#speech();
    s.setVoice(lang, uri);
    this.#set({ settings: s.settings });
  };

  setEchoGuard = (on: boolean) => {
    const s = this.#speech();
    s.setEchoGuard(on);
    this.#set({ settings: s.settings });
    if (!on) this.#releaseGuard();
  };

  /** Loads the device's voices for the picker (also done by connect). */
  loadVoices = () => {
    this.#speech().init();
  };

  // ---------- room ----------

  #findAgent(room: Room): RemoteParticipant | undefined {
    const kind = this.#lk?.client.ParticipantKind.AGENT;
    for (const p of room.remoteParticipants.values()) if (p.kind === kind) return p;
    return undefined;
  }

  #syncAgent(room: Room) {
    const p = this.#findAgent(room);
    this.#set({
      agent: p
        ? {
            identity: p.identity,
            state: agentStateOf(p.attributes[AGENT_STATE_ATTRIBUTE]),
            tts: p.attributes[TTS_MODE_ATTRIBUTE] ?? null,
          }
        : null,
    });
  }

  #ended() {
    this.#micWanted = false;
    this.#speaker?.cancel();
    const g = this.#guard;
    if (g.timer) clearTimeout(g.timer);
    this.#guard = { muted: false, timer: null, loud: 0 };
    sessionService.stop();
    setHapticsMuted(false);
    this.#set({ phase: "idle", agent: null, micOn: false, level: 0, micTrack: null, speaking: false });
    void this.#lk?.native.AudioSession.stopAudioSession().catch(() => {});
  }

  /** `opts.captureId`: open the session on a held capture; the agent asks where it goes. Call from a tap. */
  connect = async (opts: VoiceTokenRequest = {}) => {
    if (this.#room) return;
    let lk: LiveKit;
    try {
      lk = this.#lk ??= this.deps.load();
    } catch (e) {
      this.#set({ error: micError(e) });
      return;
    }
    const { Room, RoomEvent } = lk.client;
    const speaker = this.#speech();
    speaker.init();
    this.#set({ settings: speaker.settings, samples: [], error: null, phase: "connecting" });
    setHapticsMuted(true);
    const room = new Room({ adaptiveStream: true, dynacast: true, publishDefaults: { stopMicTrackOnMute: true } });
    this.#room = room;
    // Disconnected or unmounted while this was still connecting: this room is abandoned and must not go on to join.
    const current = () => {
      if (this.#room !== room) throw new Superseded();
    };
    // Until the join completes, the catch below owns every failure: livekit-client emits Disconnected before
    // connect() rejects, and that event must not end the session silently, as if another connect had replaced it.
    let joined = false;
    try {
      await lk.native.AudioSession.startAudioSession();
      const body = await this.deps.token(opts);
      current();
      if (!body?.url || !body.token) throw new Error("Could not start a session.");

      room
        .on(RoomEvent.ParticipantConnected, () => this.#syncAgent(room))
        .on(RoomEvent.ParticipantDisconnected, () => this.#syncAgent(room))
        .on(RoomEvent.ParticipantAttributesChanged, (_changed: Record<string, string>, p: Participant) => {
          if (p.kind === lk.client.ParticipantKind.AGENT) this.#syncAgent(room);
        })
        .on(RoomEvent.Disconnected, () => {
          if (this.#room !== room || !joined) return;
          this.#room = null;
          this.#ended();
        });

      room.registerTextStreamHandler(INGEST_EVENTS_TOPIC, async (reader) => {
        try {
          const event = JSON.parse(await reader.readAll()) as IngestEvent;
          this.#set((s) => ({ events: mergeEvent(s.events, event) }));
        } catch {}
      });

      room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, async (reader, { identity }) => {
        const attrs = reader.info.attributes ?? {};
        const who = identity === room.localParticipant.identity ? "you" : "agent";
        const id = lineId(who, attrs, reader.info.id);
        // Read at arrival, not from state: the first line ("Ready.") can come before the agent is synced.
        const phoneTts = who === "agent" && this.#findAgent(room)?.attributes[TTS_MODE_ATTRIBUTE] === "browser";
        if (who === "you") this.bargeIn();
        let text = "";
        for await (const chunk of reader) {
          text += chunk;
          this.#set((s) => ({ lines: upsertLine(s.lines, { id, who, text, final: false }) }));
          if (phoneTts) speaker.feed(id, chunk);
        }
        if (phoneTts) speaker.end(id);
        this.#set((s) => ({ lines: upsertLine(s.lines, { id, who, text, final: finalOnClose(who, attrs) }) }));
      });

      await room.connect(body.url, body.token);
      current();
      await room.localParticipant.setMicrophoneEnabled(true);
      current();
      // Dropped after connect() resolved but before the mic opened: the Disconnected listener left that to this block.
      if (room.state === lk.client.ConnectionState.Disconnected)
        throw new Error("The connection dropped while joining.");
      joined = true;
      this.#micWanted = true;
      sessionService.start();
      this.#syncAgent(room);
      this.#set({ micOn: true, micTrack: this.#micTrack(), phase: "connected" });
    } catch (e) {
      if (e instanceof Superseded || this.#room !== room) {
        await room.disconnect().catch(() => {});
        return;
      }
      this.#room = null;
      await room.disconnect().catch(() => {});
      this.#ended();
      this.#set({ error: micError(e) });
    }
  };

  disconnect = async () => {
    const room = this.#room;
    this.#room = null;
    this.#ended();
    await room?.disconnect().catch(() => {});
  };

  /**
   * Unmounted: leave the room (and with it the mic). Not final: React's development double-mount runs the mount effect
   * again, and a connect made then starts afresh.
   */
  dispose = () => {
    void this.disconnect();
  };

  toggleMic = async () => {
    const room = this.#room;
    if (!room || this.#state.phase !== "connected") return;
    const next = !this.#state.micOn;
    // Recorded before the await, as the web's micOnRef: speech starting mid-toggle is judged against the new state.
    this.#micWanted = next;
    try {
      if (next) this.bargeIn();
      else this.#dropGuard();
      await room.localParticipant.setMicrophoneEnabled(next);
      if (!next) {
        // Muted while the echo guard held the track muted but alive: Mute found it already muted and left it running.
        const track = this.#micTrack();
        if (track && track.mediaStreamTrack.readyState === "live") track.mediaStreamTrack.stop();
      }
      this.#set({ micOn: next, micTrack: next ? this.#micTrack() : null, level: 0 });
    } catch (e) {
      this.#micWanted = this.#state.micOn;
      this.#set({ error: micError(e) });
    }
  };

  /** Muting by hand ends the echo guard's hold: there is nothing left to unmute. */
  #dropGuard() {
    const g = this.#guard;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.muted = false;
  }

  clearError = () => this.#set({ error: null });
  reportError = (e: unknown) => this.#set({ error: e instanceof Error ? e.message : String(e) });

  /** One RPC to the agent. Throws with the agent's own message when it answers `{ok: false}`. */
  call = async (method: RpcMethod, payload: RpcPayload): Promise<void> => {
    const room = this.#room;
    const target = room && this.#findAgent(room);
    if (!room || !target) throw new Error("The agent has not joined yet.");
    const raw = await room.localParticipant.performRpc({
      destinationIdentity: target.identity,
      method,
      payload: JSON.stringify(payload),
      responseTimeout: RPC_TIMEOUT_MS,
    });
    const { event } = readRpcResponse(raw);
    if (event) this.#set((s) => ({ events: mergeEvent(s.events, event) }));
  };

  confirm = (turnId: string) => this.call(RPC.confirm, { turn_id: turnId });
  undo = (recordId: string) => this.call(RPC.undo, { record_id: recordId });
  reassign = (recordId: string, table: string) => this.call(RPC.reassignTable, { record_id: recordId, table });
  submitText = (text: string) => this.call(RPC.submitText, { text });
  revise = (payload: RpcRevise) => this.call(RPC.revise, payload);
}
