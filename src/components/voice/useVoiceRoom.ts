"use client";

/**
 * One voice session with the ingest agent, over livekit-client directly: fetch a token (POST /api/livekit/token,
 * which also dispatches the agent), join the room, publish the mic, play the agent's audio, and follow three
 * streams: the agent's state (participant attribute `lk.agent.state`), live transcripts (text stream topic
 * `lk.transcription`, sent by the agent on the speaker's behalf), ingest events (topic `ingest.events`,
 * agent/contracts.ts) and what the agent is doing (topic `agent.activity`: thinking, reading the data, saving, fixing,
 * replying; the record button's activity ring shows it). Actions on an entry are RPCs to the agent participant.
 *
 * When the agent's `ingest.tts` attribute is "browser" (AGENT_TTS=browser) it publishes no audio: the agent's
 * transcription is read aloud here (browser-speech.ts). While that speech plays the published mic is muted (the
 * "echo guard", so the agent does not transcribe its own voice from the speakers); the local level meter keeps
 * listening and cancels the speech when the person talks over it (barge-in), as does any transcript of theirs.
 *
 * Echo: the mic is published with the browser's echo cancellation, noise suppression and auto gain on, plus voice
 * isolation where the browser supports it (micCaptureOptions). The agent's server-TTS audio is played through the
 * <audio> element LiveKit attaches (TrackSubscribed below), i.e. through WebRTC, which is what the browser's echo
 * canceller uses as its far-end reference, so on a loudspeaker most of the agent's voice is removed from the mic. The
 * browser voice (speechSynthesis) bypasses WebRTC and gives the canceller no reference, hence the echo guard above.
 * What still leaks through is filtered on the agent (agent/session/turn-filter.ts).
 *
 * Everything runs from event handlers (connect, disconnect, room events); the only effect tears the room down when
 * the page unmounts.
 *
 * The record button's voice channel (src/components/voice/VoiceChannel.tsx) uses it too: it hands `connect` a token
 * fetched ahead (when the mic was pressed), primes the browser voice from the press itself (`prime`, since its connect
 * is not inside a click), and offers `startAudio` when the browser blocked the agent's audio (`audioBlocked`).
 *
 * Push-to-talk (`ptt: true`, the voice channel): the agent heard itself through the loudspeaker and kept interrupting
 * itself, so there the mic is MUTED except while the person holds the record button. The mic track is published muted
 * right after joining (so the first hold does not wait for getUserMedia and a re-publish), and the level meter (which
 * drives barge-in) runs only while held. `holdStart` unmutes it and calls `voice.turn_start` (the agent stops talking
 * and listens); `holdEnd` keeps it open PTT_TAIL_MS for the last syllable, then mutes it and calls `voice.turn_end`
 * (the agent answers what was said). A new hold inside that tail simply carries the same turn on.
 *
 * RPCs wait for the agent to be ready (its `ingest.ready` attribute, or READY_FALLBACK_MS for an agent that never sets
 * it) and are retried with backoff when they fail in transit (src/lib/audio/rpc-retry.ts): the agent registers its
 * methods as soon as it joins and makes early calls wait, but a call can still race its start. A handed-off capture
 * (submit_text with capture_id) is idempotent on the agent, so timeouts are retried too. A raw RPC error is never shown:
 * a capture that could not be delivered shows SEND_FAILED and `retrySend` sends it again.
 */
import { useEffect, useRef, useState } from "react";
import {
  type AudioCaptureOptions,
  ConnectionState,
  createAudioAnalyser,
  createLocalAudioTrack,
  LocalAudioTrack,
  ParticipantKind,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteParticipant,
} from "livekit-client";
import { BrowserSpeaker, type BrowserSpeechSettings, type SpeechLang, type SpeechSample, type VoiceOption } from "./browser-speech";
import {
  AGENT_ACTIVITY_TOPIC,
  INGEST_EVENTS_TOPIC,
  READY_ATTRIBUTE,
  RPC,
  type AgentActivityEvent,
  type DispatchPurpose,
  TTS_MODE_ATTRIBUTE,
  type IngestEvent,
  type RpcConfirm,
  type RpcReassign,
  type RpcResponse,
  type RpcSubmitText,
  type RpcUndo,
} from "../../../agent/contracts";
import type { VoiceTokenRequest, VoiceTokenResponse } from "@/app/api/livekit/token/route";
import { RPC_CODES, rpcCodeOf, RpcUnreachableError, withRpcRetry } from "@/lib/audio/rpc-retry";

/** Published by @livekit/agents (constants ATTRIBUTE_AGENT_STATE, TOPIC_TRANSCRIPTION, ATTRIBUTE_TRANSCRIPTION_*). */
const AGENT_STATE_ATTRIBUTE = "lk.agent.state";
const TRANSCRIPTION_TOPIC = "lk.transcription";
const SEGMENT_ID_ATTRIBUTE = "lk.segment_id";
const FINAL_ATTRIBUTE = "lk.transcription_final";

export type AgentState = "initializing" | "idle" | "listening" | "thinking" | "speaking";
export const AGENT_STATE: Record<AgentState, string> = {
  initializing: "Starting",
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};
export type Phase = "idle" | "connecting" | "connected";
export type TranscriptLine = { id: string; who: "you" | "agent"; text: string; final: boolean };
export type RpcMethod = (typeof RPC)[keyof typeof RPC] | (typeof TURN_RPC)[keyof typeof TURN_RPC];

const MAX_LINES = 40;
const MAX_SAMPLES = 8;
/** Barge-in: local mic level (createAudioAnalyser's 0..1 volume) held above this for BARGE_IN_SAMPLES × 100 ms. */
const BARGE_IN_LEVEL = 0.06;
const BARGE_IN_SAMPLES = 3;
/** The mic is unmuted this long after the last utterance ends, so the tail of the speech does not reach the agent. */
const ECHO_TAIL_MS = 250;
/** Push-to-talk: after the button is let go the mic stays open this long, so the end of the last word gets through. */
const PTT_TAIL_MS = 250;
/** Push-to-talk turn RPCs on the agent participant: `{}` → `{ok: true}`. */
export const TURN_RPC = { start: "voice.turn_start", end: "voice.turn_end" } as const;
/** A turn RPC is a person waiting with the button held: give up sooner than a capture hand-off does. */
const TURN_RETRY_BUDGET_MS = 4_000;
/** An agent that never sets `ingest.ready` (an older one) is called anyway after this long. */
const READY_FALLBACK_MS = 6_000;
/** What a call that could not reach the agent shows (never the raw RPC error). */
export const SEND_FAILED = "Couldn't reach the assistant. Tap to try again.";
const UNREACHABLE = "Couldn't reach the assistant. Try again.";

export type TtsMode = string | null;

/**
 * Mic capture constraints for the voice room: echo cancellation, noise suppression and auto gain explicitly on (they
 * are livekit-client's defaults too, stated so no default change can turn them off), mono, and `voiceIsolation`
 * (a stronger noise suppression that replaces noiseSuppression where the browser has it) only when
 * getSupportedConstraints() lists it.
 */
export function micCaptureOptions(supported: MediaTrackSupportedConstraints | undefined = supportedConstraints()): AudioCaptureOptions {
  const isolation = !!(supported as Record<string, boolean | undefined> | undefined)?.voiceIsolation;
  return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(isolation ? { voiceIsolation: true } : {}) };
}

function supportedConstraints(): MediaTrackSupportedConstraints | undefined {
  try {
    return typeof navigator !== "undefined" ? navigator.mediaDevices?.getSupportedConstraints?.() : undefined;
  } catch {
    return undefined;
  }
}

function findAgent(room: Room): RemoteParticipant | undefined {
  for (const p of room.remoteParticipants.values()) if (p.kind === ParticipantKind.AGENT) return p;
  return undefined;
}

/** Resolves once the agent participant has set `ingest.ready`, after `timeoutMs`, or when the room is left. */
function agentReady(room: Room, timeoutMs = READY_FALLBACK_MS): Promise<void> {
  const ready = () => findAgent(room)?.attributes[READY_ATTRIBUTE] === "1";
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (ready()) done();
    };
    const done = () => {
      clearTimeout(timer);
      room.off(RoomEvent.ParticipantAttributesChanged, check).off(RoomEvent.ParticipantConnected, check).off(RoomEvent.Disconnected, done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    room.on(RoomEvent.ParticipantAttributesChanged, check).on(RoomEvent.ParticipantConnected, check).on(RoomEvent.Disconnected, done);
  });
}

/** A thrown RPC error turned into words for people: LiveKit's own errors (codes 1001–1999) are never shown as they are. */
function friendly(e: unknown): Error {
  if (e instanceof RpcUnreachableError) return e;
  const code = rpcCodeOf(e);
  if (code !== null && ((code >= 1001 && code <= 1999) || code === RPC_CODES.NOT_READY)) return new Error(UNREACHABLE, { cause: e });
  return e instanceof Error ? e : new Error(String(e));
}

/** The same entry again (a later status of the same record or turn) replaces the earlier card; anything new goes on top. */
function mergeEvent(list: IngestEvent[], e: IngestEvent): IngestEvent[] {
  const i = list.findIndex((x) => (e.record_id != null && x.record_id === e.record_id) || x.turn_id === e.turn_id);
  if (i === -1) return [e, ...list];
  const next = list.slice();
  next[i] = e;
  return next;
}

export function useVoiceRoom() {
  const roomRef = useRef<Room | null>(null);
  const audioRef = useRef<HTMLDivElement | null>(null);
  const meterRef = useRef<{ stop: () => void } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [agent, setAgent] = useState<{ identity: string; state: AgentState | null; tts: TtsMode } | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [level, setLevel] = useState(0);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [events, setEvents] = useState<IngestEvent[]>([]);
  /** The agent's latest `agent.activity` event in this session (null until it sends one, e.g. an older agent). */
  const [activity, setActivity] = useState<AgentActivityEvent | null>(null);
  const [speechOn, setSpeechOn] = useState(false);
  const [samples, setSamples] = useState<SpeechSample[]>([]);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [speechSettings, setSpeechSettings] = useState<BrowserSpeechSettings | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const micOnRef = useRef(false);
  const guardRef = useRef<{ muted: boolean; timer: ReturnType<typeof setTimeout> | null; loud: number }>({ muted: false, timer: null, loud: 0 });
  const speakerRef = useRef<BrowserSpeaker | null>(null);
  /** A handed-off capture that could not be delivered, for `retrySend`. */
  const [failedSend, setFailedSend] = useState<RpcSubmitText | null>(null);
  /** Push-to-talk: the button is held, and a turn is open on the agent (turn_start sent, turn_end not yet). */
  const [holding, setHolding] = useState(false);
  const pttRef = useRef<{ on: boolean; inTurn: boolean; tail: ReturnType<typeof setTimeout> | null; publishing: Promise<void> | null }>({
    on: false,
    inTurn: false,
    tail: null,
    publishing: null,
  });
  /** A turn RPC that could not reach the agent, for `retryTurn`. */
  const [failedTurn, setFailedTurn] = useState<"start" | "end" | null>(null);

  function speaker(): BrowserSpeaker {
    speakerRef.current ??= new BrowserSpeaker({
      speaking: onSpeaking,
      sample: (s) => setSamples((list) => [s, ...list.filter((x) => x.id !== s.id)].slice(0, MAX_SAMPLES)),
      voices: setVoices,
    });
    return speakerRef.current;
  }

  function micTrack(room: Room | null): LocalAudioTrack | null {
    const track = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    return track instanceof LocalAudioTrack ? track : null;
  }

  /** Echo guard: mute the published mic while the browser speaks, unmute shortly after (only if the person had it on). */
  function onSpeaking(on: boolean) {
    setSpeechOn(on);
    const g = guardRef.current;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.loud = 0;
    const track = micTrack(roomRef.current);
    if (on) {
      if (speakerRef.current?.settings.echoGuard && micOnRef.current && track && !track.isMuted) {
        g.muted = true;
        void track.mute();
      }
    } else if (g.muted) {
      g.timer = setTimeout(() => {
        g.muted = false;
        g.timer = null;
        if (micOnRef.current) void micTrack(roomRef.current)?.unmute();
      }, ECHO_TAIL_MS);
    }
  }

  /** The person talks over the browser speech: stop it (the mic unmutes right away, no tail). */
  function bargeIn(reason: string) {
    const s = speakerRef.current;
    if (!s?.speaking) return;
    console.debug(`[speech] barge-in (${reason})`);
    s.cancel();
    const g = guardRef.current;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    if (g.muted) {
      g.muted = false;
      if (micOnRef.current) void micTrack(roomRef.current)?.unmute();
    }
  }

  function stopMeter() {
    meterRef.current?.stop();
    meterRef.current = null;
    setLevel(0);
  }

  /** A level meter on the local mic track, sampled ten times a second. */
  function startMeter(room: Room) {
    stopMeter();
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (!(track instanceof LocalAudioTrack)) return;
    const { calculateVolume, cleanup } = createAudioAnalyser(track, { cloneTrack: true });
    const timer = setInterval(() => {
      const v = calculateVolume();
      setLevel(v);
      const g = guardRef.current;
      g.loud = speakerRef.current?.speaking && v > BARGE_IN_LEVEL ? g.loud + 1 : 0;
      if (g.loud >= BARGE_IN_SAMPLES) bargeIn(`mic level ${v.toFixed(3)}`);
    }, 100);
    meterRef.current = {
      stop: () => {
        clearInterval(timer);
        void cleanup();
      },
    };
  }

  function syncAgent(room: Room) {
    const p = findAgent(room);
    setAgent(
      p
        ? { identity: p.identity, state: (p.attributes[AGENT_STATE_ATTRIBUTE] as AgentState | undefined) ?? null, tts: p.attributes[TTS_MODE_ATTRIBUTE] ?? null }
        : null,
    );
  }

  function upsertLine(line: TranscriptLine) {
    setLines((all) => {
      const i = all.findIndex((l) => l.id === line.id);
      if (i === -1) return [...all, line].slice(-MAX_LINES);
      const next = all.slice();
      // The agent's own speech arrives as deltas (a second stream for the same segment carries only the rest);
      // the user's arrives as the whole text so far, so it replaces.
      const prev = next[i];
      const text = line.who === "agent" && !line.text.startsWith(prev.text) ? prev.text + line.text : line.text;
      next[i] = { ...line, text };
      return next;
    });
  }

  /**
   * Starts a session. `token`: one fetched ahead of time (fetchVoiceToken), else it is fetched now. `mic: false` joins
   * muted (the person turns it on with toggleMic). `ptt`: push-to-talk (holdStart / holdEnd); the mic is published
   * muted at once and only ever unmuted while held.
   */
  async function connect({
    token,
    mic = true,
    purpose = "voice",
    ptt = false,
  }: { token?: Promise<VoiceTokenResponse> | null; mic?: boolean; purpose?: DispatchPurpose; ptt?: boolean } = {}) {
    if (roomRef.current) return;
    // Synchronously inside the click, before any await: unlocks speechSynthesis on Safari / iOS.
    speaker().prime();
    setSpeechSettings(speaker().settings);
    setSamples([]);
    setError(null);
    setFailedSend(null);
    setActivity(null);
    setFailedTurn(null);
    pttRef.current = { on: ptt, inTurn: false, tail: null, publishing: null };
    setPhase("connecting");
    const room = new Room({ adaptiveStream: true, dynacast: true, audioCaptureDefaults: micCaptureOptions() });
    roomRef.current = room;
    try {
      const body = await (token ?? fetchVoiceToken(purpose));

      room
        .on(RoomEvent.ParticipantConnected, () => syncAgent(room))
        .on(RoomEvent.ParticipantDisconnected, () => syncAgent(room))
        .on(RoomEvent.ParticipantAttributesChanged, (_changed: Record<string, string>, p: Participant) => {
          if (p.kind === ParticipantKind.AGENT) syncAgent(room);
        })
        .on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind !== Track.Kind.Audio) return;
          const el = track.attach();
          audioRef.current?.appendChild(el);
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
        })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio))
        .on(RoomEvent.Disconnected, () => {
          if (roomRef.current !== room) return;
          roomRef.current = null;
          speakerRef.current?.cancel();
          stopMeter();
          setPhase("idle");
          setAgent(null);
          setActivity(null);
          setMicOn(false);
          micOnRef.current = false;
          resetPtt();
        });

      room.registerTextStreamHandler(INGEST_EVENTS_TOPIC, async (reader) => {
        try {
          const event = JSON.parse(await reader.readAll()) as IngestEvent;
          setEvents((list) => mergeEvent(list, event));
        } catch (e) {
          console.error("Bad ingest event", e);
        }
      });

      room.registerTextStreamHandler(AGENT_ACTIVITY_TOPIC, async (reader) => {
        try {
          const event = JSON.parse(await reader.readAll()) as AgentActivityEvent;
          if (Array.isArray(event.active) && typeof event.label === "string") setActivity(event);
        } catch (e) {
          console.error("Bad agent activity", e);
        }
      });

      room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, async (reader, { identity }) => {
        const attrs = reader.info.attributes ?? {};
        const who = identity === room.localParticipant.identity ? "you" : "agent";
        const id = `${who}:${attrs[SEGMENT_ID_ATTRIBUTE] ?? reader.info.id}`;
        // Read at arrival, not from React state: the first line ("Ready.") can come before a re-render.
        const browserTts = who === "agent" && findAgent(room)?.attributes[TTS_MODE_ATTRIBUTE] === "browser";
        if (who === "you") bargeIn("your transcript");
        let text = "";
        for await (const chunk of reader) {
          text += chunk;
          upsertLine({ id, who, text, final: false });
          if (browserTts) speaker().feed(id, chunk);
        }
        if (browserTts) speaker().end(id);
        // The agent's delta streams never carry lk.transcription_final=true (rtc-node's TextStreamWriter.close() takes
        // no attributes): for the agent, the stream closing is the end of the segment.
        upsertLine({ id, who, text, final: who === "agent" || attrs[FINAL_ATTRIBUTE] === "true" });
      });

      await room.connect(body.url, body.token);
      // Called from the Connect click, so the browser lets the agent's audio play.
      await room.startAudio();
      setAudioBlocked(!room.canPlaybackAudio);
      if (mic && !ptt) {
        await room.localParticipant.setMicrophoneEnabled(true, micCaptureOptions());
        setMicOn(true);
        micOnRef.current = true;
        startMeter(room);
      }
      syncAgent(room);
      setPhase("connected");
      // Push-to-talk: the mic is published now, muted, so the first hold only unmutes it. A failure here is not shown;
      // the first hold tries again and reports its own error.
      if (ptt) pttRef.current.publishing = publishMuted(room).catch((e: unknown) => console.warn("[voice] muted mic not published ahead", e));
    } catch (e) {
      roomRef.current = null;
      stopMeter();
      await room.disconnect();
      setPhase("idle");
      setError(micError(e));
    }
  }

  /** Publishes the microphone muted: a track that is never live until unmute() (no burst of open mic). */
  async function publishMuted(room: Room) {
    if (micTrack(room)) return;
    const track = await createLocalAudioTrack(micCaptureOptions());
    await track.mute();
    if (roomRef.current !== room) {
      track.stop();
      return;
    }
    await room.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
  }

  function resetPtt() {
    const p = pttRef.current;
    if (p.tail) clearTimeout(p.tail);
    pttRef.current = { on: p.on, inTurn: false, tail: null, publishing: null };
    setHolding(false);
    setFailedTurn(null);
  }

  /** Push-to-talk, on press: the agent stops talking and listens; the mic is unmuted. */
  async function holdStart() {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    const p = pttRef.current;
    setHolding(true);
    bargeIn("hold");
    micOnRef.current = true;
    // Pressed again within the tail of the last hold: the same turn carries on.
    const sameTurn = p.tail != null;
    if (p.tail) clearTimeout(p.tail);
    p.tail = null;
    try {
      await p.publishing;
      const track = micTrack(room);
      if (track) await track.unmute();
      else await room.localParticipant.setMicrophoneEnabled(true, micCaptureOptions());
      if (!micOnRef.current) {
        // Let go while the mic was opening.
        await micTrack(room)?.mute();
        return;
      }
      setMicOn(true);
      startMeter(room);
    } catch (e) {
      micOnRef.current = false;
      setHolding(false);
      setError(micError(e));
      return;
    }
    if (sameTurn && p.inTurn) return;
    p.inTurn = true;
    await turn("start");
  }

  /** Push-to-talk, on release: after a short tail the mic is muted and the agent answers what was said. */
  function holdEnd() {
    const room = roomRef.current;
    const p = pttRef.current;
    setHolding(false);
    micOnRef.current = false;
    if (!room) return;
    if (p.tail) clearTimeout(p.tail);
    p.tail = setTimeout(() => {
      p.tail = null;
      if (micOnRef.current) return; // held again meanwhile
      stopMeter();
      setMicOn(false);
      void micTrack(room)?.mute();
      if (!p.inTurn) return;
      p.inTurn = false;
      void turn("end");
    }, PTT_TAIL_MS);
  }

  /** voice.turn_start / voice.turn_end, retried while the agent is not ready; a failure is shown with a retry. */
  async function turn(which: "start" | "end") {
    setFailedTurn(null);
    try {
      await call(TURN_RPC[which], {}, false, TURN_RETRY_BUDGET_MS);
    } catch (e) {
      console.warn(`[voice] ${TURN_RPC[which]} failed`, e);
      if (!roomRef.current) return;
      setFailedTurn(which);
      setError(which === "end" ? "Couldn't reach the assistant with what you said." : UNREACHABLE);
    }
  }

  async function disconnect() {
    const room = roomRef.current;
    roomRef.current = null;
    resetPtt();
    speakerRef.current?.cancel();
    stopMeter();
    setPhase("idle");
    setAgent(null);
    setActivity(null);
    setMicOn(false);
    micOnRef.current = false;
    await room?.disconnect();
  }

  async function toggleMic() {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    const next = !micOn;
    try {
      micOnRef.current = next;
      if (next) bargeIn("unmuted");
      await room.localParticipant.setMicrophoneEnabled(next, next ? micCaptureOptions() : undefined);
      setMicOn(next);
      if (next) startMeter(room);
      else stopMeter();
    } catch (e) {
      setError(micError(e));
    }
  }

  /**
   * One RPC to the agent, once it is ready, retried while it fails in transit (`idempotent`: timeouts too). Throws with
   * the agent's own message when it answers `{ok: false}`, RpcUnreachableError when it could not be reached, and a
   * plain message for any other RPC error.
   */
  async function call(method: RpcMethod, payload: RpcConfirm | RpcUndo | RpcReassign | RpcSubmitText | Record<string, never>, idempotent = false, budgetMs?: number): Promise<void> {
    const room = roomRef.current;
    if (!room) throw new Error("The voice session has ended.");
    await agentReady(room);
    let raw: string;
    try {
      raw = await withRpcRetry(
        () => {
          const target = findAgent(room);
          // Not in the room (yet, or any more): retried like LiveKit's own "recipient not found".
          if (!target) return Promise.reject(Object.assign(new Error("The agent has not joined yet."), { code: RPC_CODES.RECIPIENT_NOT_FOUND }));
          return room.localParticipant.performRpc({ destinationIdentity: target.identity, method, payload: JSON.stringify(payload), responseTimeout: 15_000 });
        },
        {
          idempotent,
          budgetMs,
          cancelled: () => roomRef.current !== room,
          onRetry: ({ attempt, code, delayMs }) => console.debug(`[voice] ${method} failed (${code}), retry ${attempt} in ${delayMs} ms`),
        },
      );
    } catch (e) {
      throw friendly(e);
    }
    const res = JSON.parse(raw) as RpcResponse;
    if (!res.ok) throw new Error(res.error);
    if (res.event) {
      const event = res.event;
      setEvents((list) => mergeEvent(list, event));
    }
  }

  /** submit_text; a hand-off (with capture_id) is retried on timeouts too and, if it still fails, kept for retrySend. */
  async function send(payload: RpcSubmitText): Promise<void> {
    if (!payload.capture_id) return call(RPC.submitText, payload);
    setFailedSend(null);
    setError(null);
    try {
      await call(RPC.submitText, payload, true);
    } catch (e) {
      if (!(e instanceof RpcUnreachableError) && !(e instanceof Error && e.cause != null)) throw e;
      console.warn(`[voice] capture ${payload.capture_id} not delivered`, e);
      if (roomRef.current) {
        setFailedSend(payload);
        setError(SEND_FAILED);
      }
    }
  }

  useEffect(
    () => () => {
      meterRef.current?.stop();
      speakerRef.current?.cancel();
      const tail = pttRef.current.tail;
      if (tail) clearTimeout(tail);
      void roomRef.current?.disconnect();
      roomRef.current = null;
    },
    [],
  );

  return {
    phase,
    error,
    clearError: () => setError(null),
    reportError: (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    agent,
    micOn,
    level,
    lines,
    events,
    /** What the agent says it is doing (`agent.activity`), or null when it has sent nothing in this session. */
    activity,
    audioRef,
    connect,
    disconnect,
    toggleMic,
    confirm: (turnId: string) => call(RPC.confirm, { turn_id: turnId }),
    undo: (recordId: string) => call(RPC.undo, { record_id: recordId }),
    reassign: (recordId: string, table: string) => call(RPC.reassignTable, { record_id: recordId, table }),
    /**
     * `extra`: the record button's hand-off (capture_id, intent, already_saved), so the agent acknowledges it first. A
     * hand-off that could not be delivered sets `error` to SEND_FAILED (and resolves): `retrySend` sends it again.
     */
    submitText: (text: string, extra?: Omit<RpcSubmitText, "text">) => send({ text, ...extra }),
    /** Push-to-talk (connect with `ptt`): the button is held. */
    holding,
    holdStart,
    holdEnd,
    /** A turn RPC failed: `retryTurn` sends it again (turn_end: the agent answers what was said). */
    canRetryTurn: failedTurn !== null,
    retryTurn: () => {
      const which = failedTurn;
      if (!which) return;
      setError(null);
      if (which === "end") void turn("end");
      else void turn("start");
    },
    /** A hand-off is waiting to be sent again (after SEND_FAILED). */
    canRetrySend: failedSend !== null,
    retrySend: () => {
      if (failedSend) void send(failedSend);
    },
    /** From a press or click: unlocks the browser voice for a connect that will happen later, outside the gesture. */
    prime: () => {
      speaker().prime();
      setSpeechSettings(speaker().settings);
    },
    /** The browser refused to play the agent's audio (connect was not inside a click); startAudio from a tap fixes it. */
    audioBlocked,
    startAudio: async () => {
      await roomRef.current?.startAudio();
      setAudioBlocked(!(roomRef.current?.canPlaybackAudio ?? true));
    },
    speech: {
      /** The agent speaks through this page (AGENT_TTS=browser) and the browser can. */
      active: agent?.tts === "browser" && BrowserSpeaker.supported(),
      speaking: speechOn,
      samples,
      voices,
      settings: speechSettings,
      setVoice: (lang: SpeechLang, uri: string | null) => {
        speaker().setVoice(lang, uri);
        setSpeechSettings(speaker().settings);
      },
      setEchoGuard: (on: boolean) => {
        speaker().setEchoGuard(on);
        setSpeechSettings(speaker().settings);
      },
      stop: () => bargeIn("stop button"),
    },
  };
}

/**
 * POST /api/livekit/token: a fresh room with the agent dispatched into it (nothing runs until someone joins).
 * `purpose` "capture_reply" (the record button's voice channel) tells the agent not to greet.
 */
export async function fetchVoiceToken(purpose: DispatchPurpose = "voice"): Promise<VoiceTokenResponse> {
  const req: VoiceTokenRequest = { purpose };
  const res = await fetch("/api/livekit/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
  const body = (await res.json().catch(() => ({}))) as Partial<VoiceTokenResponse> & { error?: string };
  if (!res.ok || !body.url || !body.token || !body.room) throw new Error(body.error ?? `Could not start a session (${res.status}).`);
  return { url: body.url, token: body.token, room: body.room };
}

function micError(e: unknown): string {
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError")) return "Microphone access was blocked. Allow it in the browser and try again.";
  if (e instanceof DOMException && e.name === "NotFoundError") return "No microphone found.";
  return e instanceof Error ? e.message : String(e);
}
