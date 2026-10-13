"use client";

/**
 * One voice session with the ingest agent, over livekit-client directly: fetch a token (POST /api/livekit/token,
 * which also dispatches the agent), join the room, publish the mic, play the agent's audio, and follow three
 * streams: the agent's state (participant attribute `lk.agent.state`), live transcripts (text stream topic
 * `lk.transcription`, sent by the agent on the speaker's behalf) and ingest events (topic `ingest.events`,
 * agent/contracts.ts). Actions on an entry are RPCs to the agent participant.
 *
 * When the agent's `ingest.tts` attribute is "browser" (AGENT_TTS=browser) it publishes no audio: the agent's
 * transcription is read aloud here (browser-speech.ts). While that speech plays the published mic is muted (the
 * "echo guard", so the agent does not transcribe its own voice from the speakers); the local level meter keeps
 * listening and cancels the speech when the person talks over it (barge-in), as does any transcript of theirs.
 *
 * The microphone is opened only by connect() and the Unmute tap (toggleMic), both called from a tap. Mute and
 * disconnect stop the capture track itself (`stopMicTrackOnMute`), so the browser's mic indicator goes off; the echo
 * guard's brief mute is the one exception and keeps the track alive while the person still has the mic on.
 *
 * Everything runs from event handlers (connect, disconnect, room events); the only effect tears the room down when
 * the page unmounts.
 */
import { useEffect, useRef, useState } from "react";
import {
  ConnectionState,
  createAudioAnalyser,
  LocalAudioTrack,
  ParticipantKind,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteParticipant,
} from "livekit-client";
import { BrowserSpeaker, type BrowserSpeechSettings, type SpeechLang, type SpeechSample, type VoiceOption } from "./browser-speech";
import { INGEST_EVENTS_TOPIC, RPC, TTS_MODE_ATTRIBUTE, type IngestEvent, type RpcConfirm, type RpcReassign, type RpcResponse, type RpcRevise, type RpcSubmitText, type RpcUndo } from "../../../agent/contracts";
import type { VoiceTokenRequest, VoiceTokenResponse } from "@/app/api/livekit/token/route";

/** Published by @livekit/agents (constants ATTRIBUTE_AGENT_STATE, TOPIC_TRANSCRIPTION, ATTRIBUTE_TRANSCRIPTION_*). */
const AGENT_STATE_ATTRIBUTE = "lk.agent.state";
const TRANSCRIPTION_TOPIC = "lk.transcription";
const SEGMENT_ID_ATTRIBUTE = "lk.segment_id";
const FINAL_ATTRIBUTE = "lk.transcription_final";

export type AgentState = "initializing" | "idle" | "listening" | "thinking" | "speaking";
export type Phase = "idle" | "connecting" | "connected";
export type TranscriptLine = { id: string; who: "you" | "agent"; text: string; final: boolean };
export type RpcMethod = (typeof RPC)[keyof typeof RPC];

const MAX_LINES = 40;
const MAX_SAMPLES = 8;
/** Barge-in: local mic level (createAudioAnalyser's 0..1 volume) held above this for BARGE_IN_SAMPLES × 100 ms. */
const BARGE_IN_LEVEL = 0.06;
const BARGE_IN_SAMPLES = 3;
/** The mic is unmuted this long after the last utterance ends, so the tail of the speech does not reach the agent. */
const ECHO_TAIL_MS = 250;

export type TtsMode = string | null;

function findAgent(room: Room): RemoteParticipant | undefined {
  for (const p of room.remoteParticipants.values()) if (p.kind === ParticipantKind.AGENT) return p;
  return undefined;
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
  const [speechOn, setSpeechOn] = useState(false);
  /** The browser refused to play the agent's audio (the tap that started the session had expired by then): a tap fixes it. */
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [samples, setSamples] = useState<SpeechSample[]>([]);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [speechSettings, setSpeechSettings] = useState<BrowserSpeechSettings | null>(null);
  const micOnRef = useRef(false);
  const guardRef = useRef<{ muted: boolean; timer: ReturnType<typeof setTimeout> | null; loud: number }>({ muted: false, timer: null, loud: 0 });
  const speakerRef = useRef<BrowserSpeaker | null>(null);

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

  /**
   * The echo guard's mute and unmute: the track is kept alive (the person still has the mic on, and the level meter
   * keeps listening for barge-in), instead of being stopped and re-acquired around every utterance as Mute does.
   */
  async function guardMute(track: LocalAudioTrack, mute: boolean) {
    const stop = track.stopOnMute;
    track.stopOnMute = false;
    try {
      await (mute ? track.mute() : track.unmute());
    } finally {
      track.stopOnMute = stop;
    }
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
        void guardMute(track, true);
      }
    } else if (g.muted) {
      g.timer = setTimeout(() => {
        g.muted = false;
        g.timer = null;
        const t = micTrack(roomRef.current);
        if (micOnRef.current && t) void guardMute(t, false);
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
      const t = micTrack(roomRef.current);
      if (micOnRef.current && t) void guardMute(t, false);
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

  /** `opts.captureId`: open the session on a held capture; the agent asks where it goes (HeldCaptureDrawer). */
  async function connect(opts: VoiceTokenRequest = {}) {
    if (roomRef.current) return;
    // Synchronously inside the click, before any await: unlocks speechSynthesis on Safari / iOS.
    speaker().prime();
    setSpeechSettings(speaker().settings);
    setSamples([]);
    setError(null);
    setPhase("connecting");
    // stopMicTrackOnMute: Mute stops the capture track, so the browser's mic indicator goes off until Unmute.
    const room = new Room({ adaptiveStream: true, dynacast: true, publishDefaults: { stopMicTrackOnMute: true } });
    roomRef.current = room;
    // Disconnected or unmounted while this was still connecting (React's development double-mount does exactly that):
    // this room is abandoned, and must not go on to join, or its agent keeps talking with nothing on screen.
    class Superseded extends Error {}
    const current = () => {
      if (roomRef.current !== room) throw new Superseded();
    };
    try {
      const res = await fetch("/api/livekit/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(opts) });
      const body = (await res.json().catch(() => ({}))) as Partial<VoiceTokenResponse> & { error?: string };
      current();
      if (!res.ok || !body.url || !body.token) throw new Error(body.error ?? `Could not start a session (${res.status}).`);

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
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio))
        .on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
        })
        .on(RoomEvent.Disconnected, () => {
          if (roomRef.current !== room) return;
          roomRef.current = null;
          speakerRef.current?.cancel();
          stopMeter();
          setPhase("idle");
          setAgent(null);
          setMicOn(false);
          micOnRef.current = false;
        });

      room.registerTextStreamHandler(INGEST_EVENTS_TOPIC, async (reader) => {
        try {
          const event = JSON.parse(await reader.readAll()) as IngestEvent;
          setEvents((list) => mergeEvent(list, event));
        } catch (e) {
          console.error("Bad ingest event", e);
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
      current();
      // connect() runs from a tap, but the awaits above can outlast the browser's grace period for it (slow token or
      // join, iOS Safari): playback may still be refused, and audioBlocked offers a tap to allow it.
      await room.startAudio().catch(() => undefined);
      setAudioBlocked(!room.canPlaybackAudio);
      await room.localParticipant.setMicrophoneEnabled(true);
      current();
      setMicOn(true);
      micOnRef.current = true;
      startMeter(room);
      syncAgent(room);
      setPhase("connected");
    } catch (e) {
      if (e instanceof Superseded || roomRef.current !== room) {
        // Whoever replaced it owns the state now: just leave the room.
        await room.disconnect();
        return;
      }
      roomRef.current = null;
      stopMeter();
      await room.disconnect();
      setPhase("idle");
      setError(micError(e));
    }
  }

  async function disconnect() {
    const room = roomRef.current;
    roomRef.current = null;
    speakerRef.current?.cancel();
    stopMeter();
    setPhase("idle");
    setAgent(null);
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
      await room.localParticipant.setMicrophoneEnabled(next);
      if (!next) {
        // Muted while the echo guard held the track muted but alive: Mute found it already muted and left it running.
        const g = guardRef.current;
        if (g.timer) clearTimeout(g.timer);
        g.timer = null;
        g.muted = false;
        const track = micTrack(room);
        if (track && track.mediaStreamTrack.readyState === "live") track.mediaStreamTrack.stop();
      }
      setMicOn(next);
      if (next) startMeter(room);
      else stopMeter();
    } catch (e) {
      setError(micError(e));
    }
  }

  /** One RPC to the agent. Throws with the agent's own message when it answers `{ok: false}`. */
  async function call(method: RpcMethod, payload: RpcConfirm | RpcUndo | RpcReassign | RpcSubmitText | RpcRevise): Promise<void> {
    const room = roomRef.current;
    const target = room && findAgent(room);
    if (!room || !target) throw new Error("The agent has not joined yet.");
    const raw = await room.localParticipant.performRpc({ destinationIdentity: target.identity, method, payload: JSON.stringify(payload), responseTimeout: 10_000 });
    const res = JSON.parse(raw) as RpcResponse;
    if (!res.ok) throw new Error(res.error);
    if (res.event) {
      const event = res.event;
      setEvents((list) => mergeEvent(list, event));
    }
  }

  useEffect(
    () => () => {
      meterRef.current?.stop();
      speakerRef.current?.cancel();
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
    audioRef,
    audioBlocked,
    /** Call from a tap: lets the agent's audio play after the browser blocked it. */
    unblockAudio: async () => {
      speaker().prime();
      await roomRef.current?.startAudio();
      setAudioBlocked(!(roomRef.current?.canPlaybackAudio ?? true));
    },
    connect,
    disconnect,
    toggleMic,
    confirm: (turnId: string) => call(RPC.confirm, { turn_id: turnId }),
    undo: (recordId: string) => call(RPC.undo, { record_id: recordId }),
    reassign: (recordId: string, table: string) => call(RPC.reassignTable, { record_id: recordId, table }),
    submitText: (text: string) => call(RPC.submitText, { text }),
    revise: (payload: RpcRevise) => call(RPC.revise, payload),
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

function micError(e: unknown): string {
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError")) return "Microphone access was blocked. Allow it in the browser and try again.";
  if (e instanceof DOMException && e.name === "NotFoundError") return "No microphone found.";
  return e instanceof Error ? e.message : String(e);
}
