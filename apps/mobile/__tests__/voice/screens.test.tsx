// The Voice screen and the held sheet's voice settle, against the mocked Room (livekit-client mock): Expo Go and
// read-only sessions cannot start; a session shows the agent's state, the transcript and each entry with its actions
// (RPCs); the phone's voice picker appears only when the phone speaks for the agent, and its "Automatic" names the voice
// the phone really speaks with. On the held sheet the mic opens a
// session on the capture, the agent's ranking and entry redraw live, a tap on a table revises it, and once the agent
// files it the sheet reads the capture again and shows how it ended; a session that cannot start (refused, or a join
// that fails) goes back to the picker and says why.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Speech from "expo-speech";
import * as LiveKitClient from "livekit-client";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { heldTurnId, type IngestEvent } from "@storelah/shared/voice/contracts";

import { HeldSheet } from "@/features/capture/held/HeldSheet";
import { DEVICE_REGION, NativeSpeaker } from "@/features/voice/speaker";
import { VoicePicker } from "@/features/voice/VoicePicker";
import { VoiceScreen } from "@/features/voice/VoiceScreen";
import { Places } from "@/features/profile/Places";
import { kv } from "@/lib/kv";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready", me: { user: { id: "user-a" } } }) }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }), router: { push: mockPush } }));
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => ({ recheck: jest.fn(async () => {}), snapshot: () => [] }),
}));

type MockRoom = {
  __agentJoins: (attrs?: Record<string, string>) => void;
  __stream: (topic: string, identity: string, chunks: string[], attrs?: Record<string, string>) => Promise<void>;
  __dropped: () => void;
  localParticipant: { performRpc: jest.Mock };
  connect: jest.Mock;
  disconnect: jest.Mock;
};
const lastRoom = () => (LiveKitClient as unknown as { __lastRoom: () => MockRoom }).__lastRoom();

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}
const TOKEN = { url: "wss://lk.example", token: "tok", room: "voice-user-a-1" };
const activate = (el: Parameters<typeof fireEvent>[0]) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

const event = (over: Partial<IngestEvent> = {}): IngestEvent => ({
  record_id: "rec-1",
  turn_id: "turn-1",
  status: "saved",
  table: "Expenses",
  table_key: "t0",
  collection_id: "col-1",
  app: "Money",
  fields: { amount: 40 },
  columns: [{ key: "amount", label: "Amount", type: "currency", options: {} }],
  confidence: 0.9,
  alternatives: [
    { table: "Expenses", table_key: "t0", collection_id: "col-1", app: "Money", probability: 0.9 },
    { table: "Meals", table_key: "t1", collection_id: "col-2", app: "Food", probability: 0.1 },
  ],
  said: "Saved 40 to Expenses.",
  at: "2026-10-16T09:00:00+08:00",
  ...over,
});

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockReset();
});

describe("VoiceScreen", () => {
  it("says why voice is unavailable in Expo Go, with no way to start", () => {
    render(<VoiceScreen readOnly={false} availability={{ ok: false, reason: "expo-go" }} />, { wrapper: Wrapper });
    expect(screen.getByTestId("voice-unavailable")).toHaveTextContent(/Expo Go/);
    expect(screen.queryByTestId("voice-start")).toBeNull();
  });

  it("a read-only session cannot start", () => {
    render(<VoiceScreen readOnly availability={{ ok: true }} />, { wrapper: Wrapper });
    expect(screen.getByTestId("voice-start")).toBeDisabled();
    expect(screen.getByText(/Read-only while simulating/)).toBeTruthy();
  });

  it("starts a session, shows the agent, the transcript and each entry, and undoes one over RPC", async () => {
    respond(200, TOKEN);
    render(<VoiceScreen readOnly={false} availability={{ ok: true }} />, { wrapper: Wrapper });
    expect(screen.getByTestId("voice-empty")).toBeTruthy();
    activate(screen.getByTestId("voice-start"));
    await waitFor(() => expect(lastRoom().connect).toHaveBeenCalledWith(TOKEN.url, TOKEN.token));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/livekit\/token$/);
    expect(init.method).toBe("POST");

    const room = lastRoom();
    act(() => room.__agentJoins({ "lk.agent.state": "listening" }));
    expect(await screen.findByTestId("voice-status")).toHaveTextContent("Listening");
    expect(screen.getByTestId("voice-mic")).toBeTruthy();
    // The agent speaks for itself (no "browser" voice): no picker.
    expect(screen.queryByTestId("voice-picker")).toBeNull();

    await act(() => room.__stream("lk.transcription", "user-a", ["forty ringgit petrol"], { "lk.segment_id": "u1" }));
    expect(screen.getByTestId("voice-transcript")).toHaveTextContent(/forty ringgit petrol/);
    await act(() => room.__stream("ingest.events", "agent-1", [JSON.stringify(event())]));
    expect(screen.getByTestId("voice-event-turn-1")).toHaveTextContent(/Saved/);
    expect(screen.getByTestId("voice-event-turn-1")).toHaveTextContent(/Expenses/);

    room.localParticipant.performRpc.mockResolvedValueOnce(
      JSON.stringify({ ok: true, event: event({ status: "undone" }) }),
    );
    activate(screen.getByTestId("voice-undo-rec-1"));
    await waitFor(() => expect(screen.getByTestId("voice-event-turn-1")).toHaveTextContent(/Undone/));
    expect(room.localParticipant.performRpc).toHaveBeenCalledWith(
      expect.objectContaining({ method: "ingest.undo", destinationIdentity: "agent-1" }),
    );

    activate(screen.getByTestId("voice-end"));
    await waitFor(() => expect(screen.getByTestId("voice-start")).toBeTruthy());
    expect(room.disconnect).toHaveBeenCalled();
  });

  it("shows the voice picker with the echo guard on when the phone speaks for the agent", async () => {
    (Speech as unknown as { __setVoices: (v: Speech.Voice[]) => void }).__setVoices([
      { identifier: "en.samantha", name: "Samantha", quality: Speech.VoiceQuality.Default, language: "en-US" },
      { identifier: "en.daniel", name: "Daniel", quality: Speech.VoiceQuality.Default, language: "en-GB" },
    ]);
    respond(200, TOKEN);
    render(<VoiceScreen readOnly={false} availability={{ ok: true }} />, { wrapper: Wrapper });
    activate(screen.getByTestId("voice-start"));
    await waitFor(() => expect(lastRoom().connect).toHaveBeenCalled());
    act(() => lastRoom().__agentJoins({ "ingest.tts": "browser" }));
    expect(await screen.findByTestId("voice-picker")).toBeTruthy();
    expect(screen.getByTestId("voice-echo-guard")).toHaveProp("value", true);
    activate(await screen.findByTestId("voice-lang-en"));
    activate(screen.getByTestId("voice-option-en-en.daniel"));
    expect(screen.getByTestId("voice-lang-en")).toHaveTextContent(/Daniel/);
    fireEvent(screen.getByTestId("voice-echo-guard"), "valueChange", false);
    expect(kv.get("storelah:voiceSpeech")).toEqual({ voices: { en: "en.daniel", ms: null }, echoGuard: false });
    expect(screen.getByTestId("voice-echo-guard")).toHaveProp("value", false);
  });

  it("shows the server's words when a session is already open elsewhere", async () => {
    respond(409, { error: "A voice session is already open in another tab or on another device." });
    render(<VoiceScreen readOnly={false} availability={{ ok: true }} />, { wrapper: Wrapper });
    activate(screen.getByTestId("voice-start"));
    expect(await screen.findByTestId("voice-error")).toHaveTextContent(/already open/);
    expect(screen.getByTestId("voice-start")).toBeTruthy();
  });

  it("Settings lists Voice only in a build that can hold a session", () => {
    const { rerender } = render(<Places admin={false} voice={false} />, { wrapper: Wrapper });
    expect(screen.queryByTestId("settings-voice")).toBeNull();
    rerender(<Places admin={false} voice />);
    activate(screen.getByTestId("settings-voice"));
    expect(mockPush).toHaveBeenCalledWith("/voice");
  });
});

describe("VoicePicker", () => {
  it("names under Automatic the voice the phone speaks with, a voice from the phone's region winning a tie", async () => {
    const region = DEVICE_REGION ?? "us";
    const elsewhere = region === "gb" ? "au" : "gb";
    const speech = Speech as unknown as {
      __setVoices: (v: Speech.Voice[]) => void;
      utterances: { options: { voice?: string } }[];
    };
    const voice = (name: string, from: string): Speech.Voice => ({
      identifier: `en.${name.toLowerCase()}`,
      name,
      quality: Speech.VoiceQuality.Default,
      language: `en-${from.toUpperCase()}`,
    });
    // Equal in every other way; the one from elsewhere is listed first.
    speech.__setVoices([voice("Kate", elsewhere), voice("Moira", region)]);
    const on = { speaking: jest.fn(), sample: jest.fn(), voices: jest.fn() };
    const speaker = new NativeSpeaker(on);
    speaker.init();
    await waitFor(() => expect(on.voices).toHaveBeenCalled());
    speaker.feed("a1", "Saved it. ");
    const spoken = speaker.voices.find((v) => v.uri === speech.utterances[0].options.voice);
    if (DEVICE_REGION) expect(spoken?.uri).toBe("en.moira");

    render(
      <VoicePicker
        voices={speaker.voices}
        settings={speaker.settings}
        samples={[]}
        speaking={false}
        onVoice={jest.fn()}
        onEchoGuard={jest.fn()}
        onStop={jest.fn()}
      />,
      { wrapper: Wrapper },
    );
    activate(screen.getByTestId("voice-lang-en"));
    expect(screen.getByTestId("voice-option-en-auto")).toHaveTextContent(new RegExp(`^Automatic${spoken?.name}$`));
  });
});

function held(): CaptureResponse {
  return {
    capture: {
      id: "cap-1",
      tenantId: "t",
      kind: "voice",
      mediaKey: null,
      transcript: "forty petrol",
      decision: {
        suggestions: [
          { collectionId: "col-1", appName: "Money", label: "Expenses", probability: 0.6, entries: [{ amount: 40 }] },
          { collectionId: "col-2", appName: "Food", label: "Meals", probability: 0.3 },
        ],
      },
      extraction: {},
      entries: [],
      confidence: 0.6,
      status: "needs_confirmation",
      stage: null,
      stageDetail: null,
      collectionId: null,
      recordIds: [],
    } as unknown as CaptureResponse["capture"],
    suggestionFields: {},
    places: [],
  };
}

describe("held voice settle", () => {
  it("has no mic in a build without voice", async () => {
    respond(200, held());
    render(<HeldSheet captureId="cap-1" onClose={jest.fn()} voice={false} />, { wrapper: Wrapper });
    expect(await screen.findByTestId("held-picker")).toBeTruthy();
    expect(screen.queryByTestId("held-talk")).toBeNull();
  });

  it("talks it through: the agent's ranking redraws, a tap revises, and its save shows how it ended", async () => {
    respond(200, held());
    render(<HeldSheet captureId="cap-1" onClose={jest.fn()} voice />, { wrapper: Wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    respond(200, TOKEN);
    activate(await screen.findByTestId("held-talk"));
    expect(await screen.findByTestId("held-voice")).toBeTruthy();
    await waitFor(() => expect(lastRoom().connect).toHaveBeenCalled());
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))).toEqual({
      captureId: "cap-1",
    });
    expect(screen.getByTestId("held-voice-status")).toHaveTextContent("Connecting…");

    const room = lastRoom();
    act(() => room.__agentJoins({ "lk.agent.state": "idle" }));
    await act(() => room.__stream("lk.transcription", "agent-1", ["Expenses or Meals?"], { "lk.segment_id": "a1" }));
    expect(screen.getByTestId("held-voice-status")).toHaveTextContent("Listening");
    expect(screen.getByTestId("held-voice-said")).toHaveTextContent("Expenses or Meals?");

    const turn = heldTurnId("cap-1");
    await act(() =>
      room.__stream("ingest.events", "agent-1", [
        JSON.stringify(event({ turn_id: turn, record_id: null, status: "needs_clarification" })),
      ]),
    );
    expect(screen.getByTestId("held-voice-distribution-pick-Money")).toBeTruthy();
    expect(screen.getByTestId("held-voice-save")).toHaveTextContent("Save to Money");

    activate(screen.getByTestId("held-voice-distribution-pick-Food"));
    await waitFor(() =>
      expect(room.localParticipant.performRpc).toHaveBeenCalledWith(
        expect.objectContaining({
          method: "ingest.revise",
          payload: JSON.stringify({ turn_id: turn, collection_id: "col-2" }),
        }),
      ),
    );
    expect(screen.getByTestId("held-voice-save")).toHaveTextContent("Save to Food");

    respond(200, {
      ...held(),
      capture: { ...held().capture, status: "confirmed", collectionId: "col-1", entries: [{ amount: 40 }] },
      collection: { id: "col-1", key: "expenses", label: "Expenses", appSlug: "money", appName: "Money", fields: [] },
    });
    await act(() =>
      room.__stream("ingest.events", "agent-1", [JSON.stringify(event({ turn_id: turn, status: "saved" }))]),
    );
    expect(await screen.findByTestId("capture-result-saved")).toBeTruthy();
    // The sheet left the session: the room is closed with it.
    await waitFor(() => expect(room.disconnect).toHaveBeenCalled());
  });

  it("goes back to the picker and says why when the session cannot start", async () => {
    respond(200, held());
    render(<HeldSheet captureId="cap-1" onClose={jest.fn()} voice />, { wrapper: Wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    respond(503, { error: "Voice isn't set up on this server." });
    activate(await screen.findByTestId("held-talk"));
    expect(await screen.findByTestId("held-voice-note")).toHaveTextContent(
      "Voice isn't set up on this server. Pick the app instead.",
    );
    expect(screen.getByTestId("held-picker")).toBeTruthy();
  });

  it("goes back to the picker and says why when joining the room fails", async () => {
    respond(200, held());
    render(<HeldSheet captureId="cap-1" onClose={jest.fn()} voice />, { wrapper: Wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    respond(200, TOKEN);
    activate(await screen.findByTestId("held-talk"));
    // livekit-client emits Disconnected and only then rejects connect() when a join fails.
    const room = lastRoom();
    room.connect.mockImplementationOnce(async () => {
      room.__dropped();
      throw new Error("could not establish pc connection");
    });
    expect(await screen.findByTestId("held-voice-note")).toHaveTextContent(
      "could not establish pc connection Pick the app instead.",
    );
    expect(screen.getByTestId("held-picker")).toBeTruthy();
    expect(room.connect).toHaveBeenCalled();
  });
});
