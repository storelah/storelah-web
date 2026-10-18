// A voice session against a mocked Room (06-TESTING.md "useVoiceRoom with mocked Room"): the token request, joining
// with the mic, the agent's state, transcripts and ingest events, RPCs, the echo guard around the phone's own speech
// (the meter set aside while it holds the mic), barge-in, and every way a session ends (a failed start, a disconnect
// while connecting, the room dropping).
import * as Speech from "expo-speech";
import * as LiveKitClient from "livekit-client";
import * as LiveKit from "@livekit/react-native";

import type { VoiceTokenRequest } from "@storelah/shared/api/contracts";
import type { IngestEvent } from "@storelah/shared/voice/contracts";
import { BARGE_IN_SAMPLES, ECHO_TAIL_MS } from "@storelah/shared/voice/session";

import { loadLiveKit, __resetLiveKit } from "@/features/voice/livekit";
import { VoiceSession, micError, type VoiceDeps } from "@/features/voice/session";
import { NativeSpeaker } from "@/features/voice/speaker";
import { ApiFailure } from "@/lib/api/client";
import { kv } from "@/lib/kv";
import { hapticsMuted } from "@/ui/haptics";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => null) } }));

type MockRoom = InstanceType<typeof LiveKitClient.Room> & {
  __agentJoins: (attrs?: Record<string, string>, identity?: string) => void;
  __stream: (
    topic: string,
    identity: string,
    chunks: string[],
    attrs?: Record<string, string>,
    id?: string,
  ) => Promise<void>;
  __dropped: () => void;
  localParticipant: {
    identity: string;
    track: InstanceType<typeof LiveKitClient.LocalAudioTrack> & {
      mute: jest.Mock;
      unmute: jest.Mock;
      isMuted: boolean;
    };
    setMicrophoneEnabled: jest.Mock;
    performRpc: jest.Mock;
  };
  connect: jest.Mock;
  disconnect: jest.Mock;
};
const mock = LiveKitClient as unknown as { __lastRoom: () => MockRoom; rooms: MockRoom[] };
const speech = Speech as unknown as {
  utterances: { text: string }[];
  __start: (i: number) => void;
  __done: (i: number) => void;
};

const TOKEN = { url: "wss://lk.example", token: "tok", room: "voice-user-a-1" };

function deps(token: VoiceDeps["token"] = jest.fn(async () => TOKEN)): VoiceDeps {
  return { load: loadLiveKit, token, speaker: (cb) => new NativeSpeaker(cb, "my") };
}

const event = (over: Partial<IngestEvent> = {}): IngestEvent => ({
  record_id: "rec-1",
  turn_id: "turn-1",
  status: "saved",
  table: "Expenses",
  table_key: "t0",
  collection_id: "col-1",
  app: "Money",
  fields: { amount: 40 },
  columns: [],
  confidence: 0.9,
  alternatives: [],
  said: "Saved 40 to Expenses.",
  at: "2026-10-16T09:00:00+08:00",
  ...over,
});

async function connected(d = deps(), attrs: Record<string, string> = { "lk.agent.state": "listening" }) {
  const s = new VoiceSession(d);
  await s.connect();
  const room = mock.__lastRoom();
  room.__agentJoins(attrs);
  return { s, room };
}

beforeEach(() => {
  __resetLiveKit();
  jest.useRealTimers();
});

describe("VoiceSession", () => {
  it("joins with a token, opens the mic from the tap and mutes haptics for the session", async () => {
    const token = jest.fn(async (_req: VoiceTokenRequest) => TOKEN);
    const s = new VoiceSession(deps(token));
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.state.phase));
    await s.connect({ captureId: "cap-1" });
    const room = mock.__lastRoom();

    expect(LiveKit.registerGlobals).toHaveBeenCalledTimes(1);
    expect(LiveKit.AudioSession.startAudioSession).toHaveBeenCalled();
    expect(token).toHaveBeenCalledWith({ captureId: "cap-1" });
    expect(room.connect).toHaveBeenCalledWith(TOKEN.url, TOKEN.token);
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(seen).toContain("connecting");
    expect(s.state).toMatchObject({ phase: "connected", micOn: true, error: null });
    expect(s.state.micTrack).toBe(room.localParticipant.track);
    expect(hapticsMuted()).toBe(true);

    await s.disconnect();
    expect(room.disconnect).toHaveBeenCalled();
    expect(s.state.phase).toBe("idle");
    expect(hapticsMuted()).toBe(false);
    expect(LiveKit.AudioSession.stopAudioSession).toHaveBeenCalled();
  });

  it("follows the agent's state and attributes", async () => {
    const { s, room } = await connected();
    expect(s.state.agent).toEqual({ identity: "agent-1", state: "listening", tts: null });
    room.__agentJoins({ "lk.agent.state": "thinking", "ingest.tts": "qwen" });
    expect(s.state.agent).toEqual({ identity: "agent-1", state: "thinking", tts: "qwen" });
  });

  it("folds transcripts and ingest events into what is on screen", async () => {
    const { s, room } = await connected();
    await room.__stream("lk.transcription", "user-a", ["forty ", "ringgit petrol"], { "lk.segment_id": "u1" });
    await room.__stream("lk.transcription", "agent-1", ["Saved to ", "Expenses."], { "lk.segment_id": "a1" });
    expect(s.state.lines).toEqual([
      { id: "you:u1", who: "you", text: "forty ringgit petrol", final: false },
      { id: "agent:a1", who: "agent", text: "Saved to Expenses.", final: true },
    ]);

    await room.__stream("ingest.events", "agent-1", [JSON.stringify(event({ status: "needs_clarification" }))]);
    await room.__stream("ingest.events", "agent-1", [JSON.stringify(event())]);
    expect(s.state.events).toHaveLength(1);
    expect(s.state.events[0].status).toBe("saved");
    // A malformed event is dropped, not thrown.
    await room.__stream("ingest.events", "agent-1", ["{nope"]);
    expect(s.state.events).toHaveLength(1);
  });

  it("sends actions as RPCs to the agent and takes the event it answers with", async () => {
    const { s, room } = await connected();
    room.localParticipant.performRpc.mockResolvedValueOnce(
      JSON.stringify({ ok: true, event: event({ status: "undone" }) }),
    );
    await s.undo("rec-1");
    expect(room.localParticipant.performRpc).toHaveBeenCalledWith({
      destinationIdentity: "agent-1",
      method: "ingest.undo",
      payload: JSON.stringify({ record_id: "rec-1" }),
      responseTimeout: 10_000,
    });
    expect(s.state.events[0].status).toBe("undone");

    room.localParticipant.performRpc.mockResolvedValueOnce(JSON.stringify({ ok: false, error: "Nothing to confirm." }));
    await expect(s.confirm("turn-9")).rejects.toThrow("Nothing to confirm.");
    await s.submitText("ran 5 km");
    expect(room.localParticipant.performRpc).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: "ingest.submit_text", payload: JSON.stringify({ text: "ran 5 km" }) }),
    );
  });

  it("refuses an action before the agent joins", async () => {
    const s = new VoiceSession(deps());
    await s.connect();
    await expect(s.confirm("t")).rejects.toThrow("The agent has not joined yet.");
  });

  it("reads the agent's lines aloud and mutes the mic while it speaks (echo guard), unmuting after the tail", async () => {
    const { s, room } = await connected(deps(), { "lk.agent.state": "speaking", "ingest.tts": "browser" });
    const track = room.localParticipant.track;
    jest.useFakeTimers();
    await room.__stream("lk.transcription", "agent-1", ["Saved 40 to Expenses. ", "Anything else?"], {
      "lk.segment_id": "a1",
    });
    expect(speech.utterances.map((u) => u.text)).toEqual(["Saved 40 to Expenses.", "Anything else?"]);
    expect(s.state.speaking).toBe(true);
    expect(track.mute).toHaveBeenCalledTimes(1);
    // Muted for the guard, the track stays alive.
    expect(track.stopOnMute).toBe(true);

    speech.__start(0);
    expect(s.state.samples[0]).toMatchObject({ text: "Saved 40 to Expenses.", lang: "en" });
    speech.__done(0);
    speech.__done(1);
    expect(s.state.speaking).toBe(false);
    expect(track.unmute).not.toHaveBeenCalled();
    jest.advanceTimersByTime(ECHO_TAIL_MS);
    expect(track.unmute).toHaveBeenCalledTimes(1);
  });

  it("with the echo guard off (headphones) leaves the mic open, and talking over the speech cuts it off", async () => {
    const { s, room } = await connected(deps(), { "ingest.tts": "browser" });
    s.setEchoGuard(false);
    expect(kv.get("storelah:voiceSpeech")).toEqual({ voices: { en: null, ms: null }, echoGuard: false });
    await room.__stream("lk.transcription", "agent-1", ["Saved."]);
    expect(s.state.speaking).toBe(true);
    expect(room.localParticipant.track.mute).not.toHaveBeenCalled();

    const now = jest.spyOn(Date, "now");
    for (let i = 0; i < BARGE_IN_SAMPLES; i++) {
      now.mockReturnValue(1_000 + i * 150);
      s.reportLevel(0.3);
    }
    expect(Speech.stop).toHaveBeenCalled();
    expect(s.state.speaking).toBe(false);
    now.mockRestore();
  });

  it("ignores the meter while the echo guard holds the mic; Stop Speaking or their transcript cuts in and unmutes at once", async () => {
    const { s, room } = await connected(deps(), { "ingest.tts": "browser" });
    const track = room.localParticipant.track;
    const now = jest.spyOn(Date, "now").mockReturnValue(500);
    s.reportLevel(0.2);
    expect(s.state.level).toBe(0.2);

    await room.__stream("lk.transcription", "agent-1", ["Which app is this for?"]);
    expect(track.mute).toHaveBeenCalledTimes(1);
    // The phone mutes the microphone itself, and a reading could only hold its own voice: none counts or shows.
    expect(s.state.level).toBe(0);
    for (let i = 0; i < BARGE_IN_SAMPLES * 2; i++) {
      now.mockReturnValue(1_000 + i * 150);
      s.reportLevel(0.3);
    }
    expect(Speech.stop).not.toHaveBeenCalled();
    expect(s.state).toMatchObject({ speaking: true, level: 0 });

    // Stop Speaking.
    s.bargeIn();
    expect(Speech.stop).toHaveBeenCalled();
    expect(s.state.speaking).toBe(false);
    expect(track.unmute).toHaveBeenCalledTimes(1);
    // The meter counts again once the mic is back.
    now.mockReturnValue(5_000);
    s.reportLevel(0.25);
    expect(s.state.level).toBe(0.25);

    // Their own transcript cuts the next line off too.
    await room.__stream("lk.transcription", "agent-1", ["Expenses or Workouts?"], {}, "s2");
    expect(track.mute).toHaveBeenCalledTimes(2);
    (Speech.stop as jest.Mock).mockClear();
    await room.__stream("lk.transcription", "user-a", ["expenses"], {}, "s3");
    expect(Speech.stop).toHaveBeenCalled();
    expect(track.unmute).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it("mutes and unmutes the mic from the toggle", async () => {
    const { s, room } = await connected();
    await s.toggleMic();
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(false);
    expect(s.state).toMatchObject({ micOn: false, micTrack: null });
    await s.toggleMic();
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(true);
    expect(s.state.micOn).toBe(true);
  });

  it("does not hold a mic that is being muted when the phone starts speaking mid-toggle", async () => {
    const { s, room } = await connected(deps(), { "ingest.tts": "browser" });
    const track = room.localParticipant.track;
    let finish: () => void = () => {};
    room.localParticipant.setMicrophoneEnabled.mockImplementationOnce(
      (on: boolean) =>
        new Promise<void>((r) => {
          finish = () => {
            track.isMuted = !on;
            r();
          };
        }),
    );
    const toggling = s.toggleMic();
    await room.__stream("lk.transcription", "agent-1", ["Saved."]);
    expect(s.state.speaking).toBe(true);
    // Mute was asked for before the speech began: the echo guard leaves the track to Mute.
    expect(track.mute).not.toHaveBeenCalled();
    finish();
    await toggling;
    expect(s.state.micOn).toBe(false);
  });

  it("says why a session could not start, and leaves the room", async () => {
    const busy = new ApiFailure(409, "conflict", "A voice session is already open on another device.");
    const s = new VoiceSession(deps(jest.fn(async () => Promise.reject(busy))));
    await s.connect();
    expect(s.state).toMatchObject({ phase: "idle", error: "A voice session is already open on another device." });
    expect(mock.__lastRoom().disconnect).toHaveBeenCalled();
    expect(hapticsMuted()).toBe(false);
  });

  it("says why a join failed when the room reports Disconnected before connect rejects", async () => {
    const s = new VoiceSession(deps());
    const pending = s.connect();
    const room = mock.__lastRoom();
    room.connect.mockImplementationOnce(async () => {
      room.__dropped();
      throw new Error("could not establish pc connection");
    });
    await pending;
    expect(s.state).toMatchObject({ phase: "idle", error: "could not establish pc connection" });
    expect(room.disconnect).toHaveBeenCalled();
    expect(hapticsMuted()).toBe(false);
  });

  it("reports a room that drops after joining but before the mic opens", async () => {
    const s = new VoiceSession(deps());
    const pending = s.connect();
    const room = mock.__lastRoom();
    room.localParticipant.setMicrophoneEnabled.mockImplementationOnce(async () => room.__dropped());
    await pending;
    expect(s.state).toMatchObject({ phase: "idle", error: "The connection dropped while joining." });
    expect(hapticsMuted()).toBe(false);
  });

  it("abandons a room ended while it was still connecting", async () => {
    let release: (v: typeof TOKEN) => void = () => {};
    const s = new VoiceSession(deps(jest.fn(() => new Promise<typeof TOKEN>((r) => (release = r)))));
    const pending = s.connect();
    await Promise.resolve();
    await s.disconnect();
    release(TOKEN);
    await pending;
    const room = mock.__lastRoom();
    expect(room.connect).not.toHaveBeenCalled();
    expect(room.disconnect).toHaveBeenCalled();
    expect(s.state).toMatchObject({ phase: "idle", error: null });
  });

  it("goes idle when the room drops", async () => {
    const { s, room } = await connected();
    room.__dropped();
    expect(s.state).toMatchObject({ phase: "idle", agent: null, micOn: false });
    expect(hapticsMuted()).toBe(false);
  });

  it("words microphone and network failures", () => {
    expect(micError(Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }))).toMatch(/Settings/);
    expect(micError(new Error("Network request failed"))).toMatch(/connection/);
    expect(micError("weird")).toBe("weird");
  });
});
