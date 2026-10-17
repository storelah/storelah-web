// Entries filed in a live voice session reach the query cache (sync.ts), against the mocked Room: a saved entry
// refetches its collection, the apps and Logs, an undo does again, a move refetches both its collections, bursts are
// thinned to one invalidate per collection per second without losing the last, and the session's end (a disconnect,
// the room dropping, the screen unmounting) refetches the apps once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import * as LiveKitClient from "livekit-client";
import { createElement, type ReactNode } from "react";

import type { IngestEvent } from "@storelah/shared/voice/contracts";

import { __resetLiveKit, loadLiveKit } from "@/features/voice/livekit";
import { VoiceSession, type VoiceDeps } from "@/features/voice/session";
import { NativeSpeaker } from "@/features/voice/speaker";
import { changedCollections, SYNC_INTERVAL_MS, syncVoiceSession } from "@/features/voice/sync";
import { useVoiceRoom } from "@/features/voice/useVoiceRoom";
import { qk } from "@/lib/api/queries/keys";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => null) } }));

type MockRoom = {
  __agentJoins: (attrs?: Record<string, string>) => void;
  __stream: (topic: string, identity: string, chunks: string[]) => Promise<void>;
  __dropped: () => void;
  localParticipant: { performRpc: jest.Mock };
};
const lastRoom = () => (LiveKitClient as unknown as { __lastRoom: () => MockRoom }).__lastRoom();

const TOKEN = { url: "wss://lk.example", token: "tok", room: "voice-user-a-1" };
const deps = (): VoiceDeps => ({
  load: loadLiveKit,
  token: jest.fn(async () => TOKEN),
  speaker: (cb) => new NativeSpeaker(cb, "my"),
});

const event = (over: Partial<IngestEvent> = {}): IngestEvent => ({
  record_id: "rec-1",
  turn_id: "turn-1",
  status: "saved",
  table: "Expenses",
  table_key: "t0",
  collection_id: "col-C",
  app: "Money",
  fields: { amount: 40 },
  columns: [],
  confidence: 0.9,
  alternatives: [],
  said: "Saved 40 to Expenses.",
  at: "2026-10-16T09:00:00+08:00",
  ...over,
});

function spyClient() {
  const client = new QueryClient();
  const spy = jest.spyOn(client, "invalidateQueries");
  const keys = () => spy.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
  const count = (key: readonly unknown[]) => keys().filter((k) => k === JSON.stringify(key)).length;
  return { client, spy, keys, count };
}

async function live() {
  const s = new VoiceSession(deps());
  const c = spyClient();
  const stop = syncVoiceSession(s, c.client);
  await s.connect();
  const room = lastRoom();
  room.__agentJoins({ "lk.agent.state": "listening" });
  const ingest = (e: IngestEvent) => room.__stream("ingest.events", "agent-1", [JSON.stringify(e)]);
  return { s, room, stop, ingest, ...c };
}

beforeEach(() => {
  __resetLiveKit();
  jest.useRealTimers();
});

describe("voice session sync", () => {
  it("refetches the collection, the apps and Logs when an entry is saved, and again when it is undone", async () => {
    const { ingest, count, spy, stop } = await live();
    jest.useFakeTimers();
    expect(spy).not.toHaveBeenCalled();

    await ingest(event());
    expect(count(qk.collection("col-C"))).toBe(1);
    expect(count(qk.apps)).toBe(1);
    expect(count(qk.components)).toBe(1);
    expect(count(qk.captureLogs)).toBe(1);

    jest.advanceTimersByTime(SYNC_INTERVAL_MS);
    await ingest(event({ status: "undone" }));
    expect(count(qk.collection("col-C"))).toBe(2);
    expect(count(qk.apps)).toBe(2);
    expect(count(qk.captureLogs)).toBe(2);
    stop();
  });

  it("thins a burst to one invalidate per collection per second, keeping the last", async () => {
    const { ingest, count, stop } = await live();
    jest.useFakeTimers();
    await ingest(event());
    await ingest(event({ status: "updated", fields: { amount: 45 } }));
    await ingest(event({ status: "undone" }));
    // Another collection has its own window.
    await ingest(event({ record_id: "rec-2", turn_id: "turn-2", collection_id: "col-D" }));
    expect(count(qk.collection("col-C"))).toBe(1);
    expect(count(qk.collection("col-D"))).toBe(1);

    jest.advanceTimersByTime(SYNC_INTERVAL_MS);
    expect(count(qk.collection("col-C"))).toBe(2);
    expect(count(qk.collection("col-D"))).toBe(1);
    jest.advanceTimersByTime(SYNC_INTERVAL_MS * 3);
    expect(count(qk.collection("col-C"))).toBe(2);
    stop();
  });

  it("refetches both collections when an entry moves, and nothing for one still waiting on the person", async () => {
    const { ingest, count, stop } = await live();
    jest.useFakeTimers();
    await ingest(event({ status: "needs_clarification", record_id: null, collection_id: null }));
    expect(count(qk.collections)).toBe(0);
    expect(count(qk.apps)).toBe(0);
    expect(count(qk.captureLogs)).toBe(1);

    jest.advanceTimersByTime(SYNC_INTERVAL_MS);
    await ingest(event());
    jest.advanceTimersByTime(SYNC_INTERVAL_MS);
    await ingest(event({ status: "moved", collection_id: "col-D", table: "Meals" }));
    expect(count(qk.collection("col-C"))).toBe(2);
    expect(count(qk.collection("col-D"))).toBe(1);
    stop();
  });

  it("takes the event an action's RPC answers with", async () => {
    const { s, room, ingest, count, stop } = await live();
    jest.useFakeTimers();
    await ingest(event());
    jest.advanceTimersByTime(SYNC_INTERVAL_MS);
    room.localParticipant.performRpc.mockResolvedValueOnce(
      JSON.stringify({ ok: true, event: event({ status: "undone" }) }),
    );
    await s.undo("rec-1");
    expect(count(qk.collection("col-C"))).toBe(2);
    // The same event again (the stream echoing the RPC) changes nothing.
    await ingest(event({ status: "undone" }));
    jest.advanceTimersByTime(SYNC_INTERVAL_MS * 2);
    expect(count(qk.collection("col-C"))).toBe(2);
    stop();
  });

  it("refetches the apps once when the session ends, running whatever is still waiting", async () => {
    const { s, ingest, count, stop } = await live();
    jest.useFakeTimers();
    await ingest(event());
    await ingest(event({ status: "undone" }));
    expect(count(qk.collection("col-C"))).toBe(1);
    const apps = count(qk.apps);

    await s.disconnect();
    expect(count(qk.collection("col-C"))).toBe(2);
    // The waiting undo's invalidateRecords and the end's own.
    expect(count(qk.apps)).toBe(apps + 2);
    stop();
    expect(count(qk.apps)).toBe(apps + 2);
  });

  it("counts the room dropping as the end, and a start that never joined as nothing", async () => {
    const { room, count, stop } = await live();
    room.__dropped();
    expect(count(qk.apps)).toBe(1);
    stop();

    const s = new VoiceSession({ ...deps(), token: jest.fn(async () => Promise.reject(new Error("refused"))) });
    const c = spyClient();
    const stop2 = syncVoiceSession(s, c.client);
    await s.connect();
    expect(s.state.phase).toBe("idle");
    stop2();
    expect(c.spy).not.toHaveBeenCalled();
  });

  it("useVoiceRoom follows its session into the screen's cache and refetches the apps when the screen goes", async () => {
    const { client, count } = spyClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const { result, unmount } = renderHook(() => useVoiceRoom(deps()), { wrapper });
    await act(() => result.current.session.connect());
    act(() => lastRoom().__agentJoins());
    await act(() => lastRoom().__stream("ingest.events", "agent-1", [JSON.stringify(event())]));
    expect(count(qk.collection("col-C"))).toBe(1);
    const apps = count(qk.apps);
    unmount();
    expect(count(qk.apps)).toBe(apps + 1);
  });
});

describe("changedCollections", () => {
  it("names the collections an event changed", () => {
    expect(changedCollections(event())).toEqual(["col-C"]);
    expect(changedCollections(event({ status: "confirmed" }))).toEqual(["col-C"]);
    expect(changedCollections(event({ status: "saved", record_id: null }))).toEqual([]);
    expect(changedCollections(event({ status: "needs_clarification" }))).toEqual([]);
    expect(changedCollections(event({ status: "undone", collection_id: null }))).toEqual(["*"]);
    expect(changedCollections(event({ status: "moved", collection_id: "col-D" }), event())).toEqual(["col-C", "col-D"]);
    // A move whose earlier place is not known here refetches every collection.
    expect(changedCollections(event({ status: "moved", collection_id: "col-D" }))).toEqual(["*", "col-D"]);
  });
});
