// The held sheet (T41a, UX6): the "Which app?" / "Which table?" drawer, its background save, and the missing-detail variant send the bodies POST /api/captures/:id's
// contract takes, a refusal shows how it ended elsewhere or the server's words (offline, what did not happen), the
// entry list edits in place on the app's clock, the distribution bar reads as text, and a held dock card opens the
// sheet once, only while the dock is idle and the session can settle it. The route's hold on the one-sheet slot is in
// held-route.test.tsx.
import { Value } from "@sinclair/typebox/value";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import { StrictMode, useState, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CONTRACTS } from "@storelah/shared/api/contracts";
import { pickApps } from "@storelah/shared/capture/held-places";
import type { CaptureCard, CaptureQueue } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse, FieldDTO } from "@storelah/shared/domain/dto";

import { FAILED_STAY_MS } from "@/store/dock";
import { useCardOutcome } from "@/features/capture/JobCardStack";
import { CaptureResult } from "@/features/capture/held/CaptureResult";
import { Distribution } from "@/features/capture/held/Distribution";
import { appZoneStamp, EntryFields, FieldValueInput, storedValue } from "@/features/capture/held/EntryFields";
import { HeldConfirm } from "@/features/capture/held/HeldConfirm";
import { HeldSheet } from "@/features/capture/held/HeldSheet";
import { saveHeld } from "@/features/capture/held/save";
import { heldSaveLine, useHeldSaves } from "@/features/capture/held/saves";
import {
  claimHeldSheet,
  heldHref,
  nextHeld,
  useHeldAutoOpen,
  useHeldSheetStore,
} from "@/features/capture/held/auto-open";
import type { SessionState } from "@/lib/auth/session";
import { setAppearance } from "@/ui/appearance";
import { haptic } from "@/ui/haptics";
import { COLORS, THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
let mockSessionState: SessionState = "ready";
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: mockSessionState, me: { user: { id: "user-a" } } }),
}));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
const mockRecheck = jest.fn(async () => {});
let mockCards: CaptureCard[] = [];
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => ({ recheck: mockRecheck, snapshot: () => mockCards }),
}));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}
const call = (i: number) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return {
    path: url.replace(/^https?:\/\/[^/]+/, ""),
    method: init.method ?? "GET",
    body: init.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
  };
};

const activate = (el: Parameters<typeof fireEvent>[0]) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

const field = (key: string, type: FieldDTO["type"], label = key, options: FieldDTO["options"] = {}): FieldDTO => ({
  id: key,
  tenantId: "t",
  collectionId: "col-1",
  key,
  label,
  type,
  required: false,
  options,
  description: "",
  position: 0,
});
const place = (collectionId: string, appId: string, appName: string, label: string) => ({
  collectionId,
  label,
  appId,
  appName,
  appSlug: appName.toLowerCase(),
  appIcon: null,
  appIconColor: null,
});
const EXPENSE_FIELDS = [field("item", "text", "Item"), field("amount", "currency", "Amount")];

function capture(over: Partial<CaptureResponse["capture"]> = {}): CaptureResponse["capture"] {
  return {
    id: "cap-1",
    tenantId: "t",
    kind: "voice",
    mediaKey: null,
    transcript: "nasi lemak twelve",
    decision: {
      suggestions: [
        { collectionId: "col-2", appName: "Food", label: "Meals", probability: 0.3 },
        {
          collectionId: "col-1",
          appName: "Money",
          label: "Expenses",
          probability: 0.6,
          entries: [{ item: "nasi lemak", amount: 12 }],
        },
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
    ...over,
  } as CaptureResponse["capture"];
}

function pickHeld(): CaptureResponse {
  return {
    capture: capture(),
    suggestionFields: { "col-1": EXPENSE_FIELDS },
    places: [
      place("col-1", "a1", "Money", "Expenses"),
      place("col-2", "a2", "Food", "Meals"),
      place("col-3", "a3", "Gym", "Workouts"),
      place("col-4", "a3", "Gym", "Runs"),
    ],
  };
}

function missingHeld(): CaptureResponse {
  return {
    capture: capture({
      decision: { agent: true, collectionId: "col-1", missing: ["amount"], question: "How much was it?" },
      collectionId: "col-1",
      entries: [{ item: "nasi lemak" }],
    }),
    collection: {
      id: "col-1",
      key: "expenses",
      label: "Expenses",
      appSlug: "money",
      appName: "Money",
      fields: EXPENSE_FIELDS,
    },
  };
}

/** A routed entry the job gave up on reading (decision.unfilled "extract_failed"): held in its table, every field empty. */
function repeatsHeld(): CaptureResponse {
  return {
    ...unreadHeld(),
    capture: capture({
      decision: { repeatsAlready: { sourceId: "s1", name: "Salary", payday: true } },
      collectionId: "col-1",
      entries: [],
    }),
  };
}

function unreadHeld(): CaptureResponse {
  return {
    capture: capture({ decision: { unfilled: "extract_failed" }, collectionId: "col-1", entries: [] }),
    collection: {
      id: "col-1",
      key: "expenses",
      label: "Expenses",
      appSlug: "money",
      appName: "Money",
      fields: EXPENSE_FIELDS,
    },
  };
}

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 34 },
      }}
    >
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
}

const ACTION = CONTRACTS.captureAction.request!;

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockReset();
  mockRecheck.mockClear();
  mockCards = [];
  mockSessionState = "ready";
  useHeldSheetStore.setState({ offered: [], open: null });
});

describe("HeldConfirm: which app, then which table", () => {
  it("asks which app over every app of the person's, best guesses first, names only, under the entry and its time", () => {
    const r = pickHeld();
    r.capture = { ...r.capture, createdAt: "2026-10-18T04:41:00.000Z" } as CaptureResponse["capture"];
    render(<HeldConfirm result={r} heard="nasi lemak twelve" onChange={jest.fn()} onPick={jest.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTestId("held-question")).toHaveTextContent("Which app?");
    expect(screen.getByTestId("held-heard")).toHaveTextContent(/^“nasi lemak twelve” · \d{1,2}:\d{2} (am|pm)$/);
    const rows = screen.getAllByTestId(/^held-app-/).map((el) => el.props.testID as string);
    expect(rows).toEqual(["held-app-a1", "held-app-a2", "held-app-a3"]);
    expect(screen.getByTestId("held-app-a1")).toHaveTextContent("MoneyExpenses");
    // No icons, no "Another app…", no "What will be saved", no Discard.
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.queryByText(/Another app/)).toBeNull();
    expect(screen.queryByText(/What will be saved/)).toBeNull();
    expect(screen.queryByTestId("held-discard")).toBeNull();
  });

  it("an app with one table is chosen in one tap, and only once", () => {
    const onPick = jest.fn();
    render(<HeldConfirm result={pickHeld()} onChange={jest.fn()} onPick={onPick} />, { wrapper: Wrapper });
    activate(screen.getByTestId("held-app-a1"));
    activate(screen.getByTestId("held-app-a2"));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0]).toMatchObject({ collectionId: "col-1", appName: "Money", label: "Expenses" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an app with several tables asks which table, with Back to the apps", () => {
    const onPick = jest.fn();
    render(<HeldConfirm result={pickHeld()} onChange={jest.fn()} onPick={onPick} />, { wrapper: Wrapper });
    activate(screen.getByTestId("held-app-a3"));
    expect(screen.getByTestId("held-question")).toHaveTextContent("Which table?");
    expect(screen.getAllByTestId(/^held-table-/).map((el) => el.props.testID as string)).toEqual([
      "held-table-col-3",
      "held-table-col-4",
    ]);
    activate(screen.getByTestId("held-back"));
    expect(screen.getByTestId("held-question")).toHaveTextContent("Which app?");
    activate(screen.getByTestId("held-app-a3"));
    activate(screen.getByTestId("held-table-col-4"));
    expect(onPick.mock.calls[0][0]).toMatchObject({ collectionId: "col-4", label: "Runs" });
  });
});

describe("saveHeld: in the background", () => {
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queue = () => ({ recheck: mockRecheck, snapshot: () => [] }) as unknown as CaptureQueue;
  const money = () => pickApps(pickHeld())[0].tables[0];
  beforeEach(() => useHeldSaves.setState({ saves: {} }));

  it("sends the contract's confirm body, says Saving… then Saved to the app, and settles the card", async () => {
    respond(200, { ok: true, recordIds: ["r1"], collectionId: "col-1", entries: [{ item: "nasi lemak" }], fields: [] });
    const qc = client();
    saveHeld({ queryClient: qc, queue: queue(), cardKey: "k1", result: pickHeld(), place: money() });
    expect(heldSaveLine(useHeldSaves.getState().saves["cap-1"])).toEqual({ state: "working", text: "Saving…" });
    await waitFor(() => expect(useHeldSaves.getState().saves["cap-1"]?.state).toBe("saved"));
    expect(heldSaveLine(useHeldSaves.getState().saves["cap-1"]).text).toBe("Saved to Money");
    expect(call(0)).toMatchObject({ path: "/api/captures/cap-1", method: "POST" });
    expect(call(0).body).toEqual({ action: "confirm", collectionId: "col-1", entries: [] });
    expect(Value.Check(ACTION, call(0).body)).toBe(true);
    expect(mockRecheck).toHaveBeenCalledWith("k1");
    expect(qc.getQueryData<CaptureResponse>(["capture", "cap-1"])?.capture.status).toBe("confirmed");
  });

  it("no answer: Couldn't save, and Try again sends it again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    saveHeld({ queryClient: client(), queue: queue(), result: pickHeld(), place: money() });
    await waitFor(() => expect(useHeldSaves.getState().saves["cap-1"]?.state).toBe("failed"));
    expect(heldSaveLine(useHeldSaves.getState().saves["cap-1"]).text).toBe("Couldn't save");
    respond(200, { ok: true, recordIds: ["r1"], collectionId: "col-1", entries: [], fields: [] });
    act(() => useHeldSaves.getState().saves["cap-1"].retry());
    await waitFor(() => expect(useHeldSaves.getState().saves["cap-1"]?.state).toBe("saved"));
    expect(call(2).body).toEqual({ action: "confirm", collectionId: "col-1", entries: [] });
  });

  it("settled elsewhere meanwhile, it ends as it ended there", async () => {
    respond(400, { error: "This capture is no longer waiting for confirmation." });
    respond(200, { ...pickHeld(), capture: capture({ status: "confirmed", collectionId: "col-2" }) });
    saveHeld({ queryClient: client(), queue: queue(), result: pickHeld(), place: money() });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(useHeldSaves.getState().saves["cap-1"]).toBeUndefined());
  });
});

describe("HeldConfirm: a missing detail", () => {
  it("asks the agent's question with only its inputs; Save waits for an answer and sends the row", async () => {
    respond(200, {
      ok: true,
      recordIds: ["r1"],
      collectionId: "col-1",
      entries: [{ item: "nasi lemak", amount: "12.50" }],
      fields: EXPENSE_FIELDS,
    });
    const onChange = jest.fn();
    render(<HeldConfirm result={missingHeld()} onChange={onChange} onPick={jest.fn()} />, { wrapper: Wrapper });
    expect(screen.getByTestId("held-question")).toHaveTextContent("How much was it?");
    expect(screen.queryByTestId("held-field-item-input")).toBeNull();
    expect(screen.getByTestId("held-save")).toBeDisabled();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    fireEvent.changeText(screen.getByTestId("held-field-amount-input"), "12.50");
    expect(screen.getByTestId("held-save")).not.toBeDisabled();
    activate(screen.getByTestId("held-save"));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(call(0).body).toEqual({
      action: "confirm",
      collectionId: "col-1",
      entries: [{ item: "nasi lemak", amount: "12.50" }],
    });
    expect(Value.Check(ACTION, call(0).body)).toBe(true);
  });

  it("Discard sends the discard body; offline it says it did not happen and how to fix it", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    const onChange = jest.fn();
    render(<HeldConfirm result={missingHeld()} onChange={onChange} onPick={jest.fn()} />, { wrapper: Wrapper });
    activate(screen.getByTestId("held-discard"));
    expect(await screen.findByTestId("held-error")).toHaveTextContent(
      "Couldn't discard. Check your connection, then try again.",
    );
    respond(200, { ok: true });
    activate(screen.getByTestId("held-discard"));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(call(2).body).toEqual({ action: "discard" });
    expect((onChange.mock.calls[0][0] as CaptureResponse).capture.status).toBe("discarded");
  });
});

describe("HeldConfirm: details it could not read", () => {
  it("says so plainly over What should be saved? and every empty field", () => {
    render(<HeldConfirm result={unreadHeld()} heard="nasi lemak twelve" onChange={jest.fn()} onPick={jest.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTestId("held-question")).toHaveTextContent("What should be saved?");
    expect(screen.getByTestId("held-note")).toHaveTextContent("Couldn't read this one, fill it in.");
    expect(screen.getByTestId("held-field-item-input")).toBeTruthy();
    expect(screen.getByTestId("held-field-amount-input")).toBeTruthy();
  });

  it("another missing detail carries no such note", () => {
    render(<HeldConfirm result={missingHeld()} onChange={jest.fn()} onPick={jest.fn()} />, { wrapper: Wrapper });
    expect(screen.queryByTestId("held-note")).toBeNull();
  });
});

describe("EntryFields", () => {
  it("reads values through formatValue, 'Empty' when empty; read-only rows are not buttons", () => {
    render(<EntryFields fields={EXPENSE_FIELDS} rows={[{ item: "kopi" }]} editable={false} />, { wrapper: Wrapper });
    expect(screen.getByTestId("entry-fields")).toHaveTextContent(/kopi/);
    expect(screen.getByTestId("entry-fields")).toHaveTextContent(/Empty/);
    expect(screen.queryByTestId("entry-fields-0-item")).toBeNull();
  });

  it("a choice is a chip; tapping the chosen one empties it; several entries can be removed", () => {
    const onChange = jest.fn();
    const fields = [
      field("kind", "select", "Kind", {
        choices: [
          { value: "food", label: "Food" },
          { value: "fun", label: "Fun" },
        ],
      }),
    ];
    render(<EntryFields fields={fields} rows={[{ kind: "food" }, { kind: null }]} editable onChange={onChange} />, {
      wrapper: Wrapper,
    });
    activate(screen.getByTestId("entry-fields-0-kind"));
    activate(screen.getByTestId("entry-fields-0-kind-food"));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: null }, { kind: null }]);
    activate(screen.getByTestId("entry-fields-remove-1"));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: "food" }]);
  });

  it("a date and time is typed in the app's time zone and stored as its instant", () => {
    expect(storedValue({ type: "datetime" }, "2026-10-05 14:03")).toBe("2026-10-05T06:03:00.000Z");
    expect(storedValue({ type: "datetime" }, "2026-10")).toBe("2026-10");
    expect(storedValue({ type: "number" }, " ")).toBeNull();
    expect(storedValue({ type: "number" }, "12")).toBe("12");
  });

  it("a stored date and time reads back on the app's clock; half-typed text stays as it is", () => {
    expect(appZoneStamp("2026-10-05T06:03:00.000Z")).toBe("2026-10-05 14:03");
    expect(appZoneStamp("2026-10-05T14:03:00+08:00")).toBe("2026-10-05 14:03");
    expect(appZoneStamp(new Date("2026-10-05T16:30:00Z"))).toBe("2026-10-06 00:30");
    expect(appZoneStamp("2026-10-05 14:0")).toBe("2026-10-05 14:0");
    expect(appZoneStamp(null)).toBe("");
  });

  /** What the inputs below stored, in order. */
  let stores: unknown[] = [];
  beforeEach(() => {
    stores = [];
  });
  const text = (testID: string) => screen.getByTestId(`${testID}-input`).props.value as string;

  /** A held value with its inputs, as HeldConfirm keeps it: every store becomes the value they all show. */
  function Bound({
    type,
    initial = null,
    places = ["a"],
  }: {
    type: FieldDTO["type"];
    initial?: unknown;
    places?: string[];
  }) {
    const [value, setValue] = useState<unknown>(initial);
    const f = field("v", type, "Value");
    return (
      <>
        {places.map((id) => (
          <FieldValueInput
            key={id}
            field={f}
            value={value}
            onChange={(v) => {
              stores.push(v);
              setValue(v);
            }}
            testID={id}
          />
        ))}
      </>
    );
  }

  it("'Today' and 'Now' fill the app's day and time, whatever the phone's zone", () => {
    // 16:30 UTC is already the next day, half past midnight, in Kuala Lumpur.
    jest.useFakeTimers({ now: new Date("2026-10-05T16:30:40Z") });
    try {
      render(<Bound type="date" />, { wrapper: Wrapper });
      activate(screen.getByTestId("a-quick"));
      expect(stores).toEqual(["2026-10-06"]);
      expect(text("a")).toBe("2026-10-06");
      screen.unmount();
      stores = [];
      render(<Bound type="datetime" />, { wrapper: Wrapper });
      activate(screen.getByTestId("a-quick"));
      expect(stores).toEqual(["2026-10-05T16:30:00.000Z"]);
      expect(text("a")).toBe("2026-10-06 00:30");
    } finally {
      jest.useRealTimers();
    }
  });

  it("one value edited in two places: each shows what the other stored, and keeps its own half-typed text", () => {
    render(<Bound type="datetime" initial="2026-10-05T06:03:00.000Z" places={["a", "b"]} />, { wrapper: Wrapper });
    expect(text("b")).toBe("2026-10-05 14:03");
    fireEvent.changeText(screen.getByTestId("a-input"), "2026-10-05 14:0");
    expect(text("a")).toBe("2026-10-05 14:0");
    expect(text("b")).toBe("2026-10-05 14:0");
    fireEvent.changeText(screen.getByTestId("a-input"), "2026-10-05 14:05");
    expect(stores).toEqual(["2026-10-05 14:0", "2026-10-05T06:05:00.000Z"]);
    expect(text("a")).toBe("2026-10-05 14:05");
    expect(text("b")).toBe("2026-10-05 14:05");
  });
});

describe("Distribution", () => {
  it("says every share aloud and lets a named option be picked", () => {
    const onPick = jest.fn();
    render(
      <Distribution
        title="Which app should this go to?"
        probabilities={{ Money: 0.6, Food: 0.3, other: 0.1 }}
        chosen="Money"
        onPick={onPick}
      />,
      { wrapper: Wrapper },
    );
    expect(screen.getByLabelText("Money 60%, Food 30%, other 10%")).toBeTruthy();
    activate(screen.getByTestId("distribution-pick-Food"));
    expect(onPick).toHaveBeenCalledWith("Food");
    expect(screen.queryByTestId("distribution-pick-other")).toBeNull();
  });

  it("is hidden with nothing to compare", () => {
    render(<Distribution title="t" probabilities={{ Money: 1 }} chosen="Money" />, { wrapper: Wrapper });
    expect(screen.queryByTestId("distribution")).toBeNull();
  });
});

describe("CaptureResult", () => {
  it("a saved capture names its entries and where they went", () => {
    const saved: CaptureResponse = {
      ...missingHeld(),
      capture: capture({
        status: "confirmed",
        collectionId: "col-1",
        entries: [
          { item: "kopi", amount: 3 },
          { item: "roti", amount: 2 },
        ],
      }),
    };
    render(<CaptureResult result={saved} onChange={jest.fn()} onPick={jest.fn()} />, { wrapper: Wrapper });
    expect(screen.getByTestId("capture-result-saved")).toHaveTextContent(/2 entries saved to Money › Expenses/);
    expect(screen.getByTestId("capture-result-saved")).toHaveTextContent(/kopi/);
  });

  it("a held capture is the picker", () => {
    render(<CaptureResult result={pickHeld()} onChange={jest.fn()} onPick={jest.fn()} />, { wrapper: Wrapper });
    expect(screen.getByTestId("held-picker")).toBeTruthy();
  });

  it("says how a capture ended in its Notifications row's words, and why only when it failed", () => {
    // The server keeps the reason a capture was held for when it is discarded; it no longer applies.
    const heldFor = "Not sure where this goes: Expenses looks closest (60%). Check it and save, or pick another table.";
    const discarded: CaptureResponse = { ...pickHeld(), capture: capture({ status: "discarded", error: heldFor }) };
    const first = render(<CaptureResult result={discarded} onChange={jest.fn()} onPick={jest.fn()} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTestId("capture-result-discarded")).toHaveTextContent(/Discarded/);
    expect(screen.queryByText(heldFor)).toBeNull();
    first.unmount();
    const failed: CaptureResponse = {
      ...pickHeld(),
      capture: capture({ status: "failed", error: "Nothing was heard." }),
    };
    render(<CaptureResult result={failed} onChange={jest.fn()} onPick={jest.fn()} />, { wrapper: Wrapper });
    expect(screen.getByTestId("capture-result-failed")).toHaveTextContent(/Couldn't save/);
    expect(screen.getByText("Nothing was heard.")).toBeOnTheScreen();
  });
});

describe("HeldSheet", () => {
  const card = (over: Partial<CaptureCard> = {}): CaptureCard => ({
    key: "k1",
    kind: "voice",
    heard: "nasi lemak twelve",
    state: "failed",
    captureId: "cap-1",
    held: true,
    result: pickHeld(),
    createdAt: 1,
    ...over,
  });

  it("opens on the card's copy at once; a choice closes it and saves in the background, rechecking the card", async () => {
    useHeldSaves.setState({ saves: {} });
    mockCards = [card()];
    respond(200, pickHeld());
    respond(200, {
      ok: true,
      recordIds: ["r1"],
      collectionId: "col-1",
      entries: [{ item: "nasi lemak", amount: 12 }],
      fields: EXPENSE_FIELDS,
    });
    const onClose = jest.fn();
    render(<HeldSheet captureId="cap-1" cardKey="k1" onClose={onClose} />, { wrapper: Wrapper });
    expect(screen.getByTestId("held-picker")).toBeTruthy();
    expect(screen.getByTestId("held-heard")).toHaveTextContent(/nasi lemak twelve/);
    expect(screen.queryByTestId("held-talk")).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    activate(screen.getByTestId("held-app-a1"));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(useHeldSaves.getState().saves["cap-1"]?.state).toBe("saved"));
    expect(call(1).body).toEqual({ action: "confirm", collectionId: "col-1", entries: [] });
    expect(mockRecheck).toHaveBeenCalledWith("k1");
  });

  it("offline on open, it says so (not that a save failed) and tries again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    render(<HeldSheet captureId="cap-1" onClose={jest.fn()} />, { wrapper: Wrapper });
    const banner = await screen.findByTestId("held-load-error");
    expect(banner).toHaveTextContent(/Couldn't load this entry/);
    expect(banner).toHaveTextContent(/Check your connection, then try again\./);
    expect(banner).not.toHaveTextContent(/save/i);
    respond(200, pickHeld());
    activate(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByTestId("held-picker")).toBeTruthy();
  });

  it("a load the server refused shows its words", async () => {
    respond(404, { error: "Capture not found." });
    render(<HeldSheet captureId="cap-9" onClose={jest.fn()} />, { wrapper: Wrapper });
    expect(await screen.findByTestId("held-load-error")).toHaveTextContent(/Capture not found\./);
  });

  it("a discard closes the sheet", async () => {
    respond(200, missingHeld());
    respond(200, { ok: true });
    const onClose = jest.fn();
    render(<HeldSheet captureId="cap-1" onClose={onClose} />, { wrapper: Wrapper });
    activate(await screen.findByTestId("held-discard"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  describe("in each scheme (Settings › Appearance)", () => {
    afterEach(() => act(() => setAppearance("system")));

    it.each(["light", "dark"] as const)(
      "is drawn on the page's colour, its choices on a grey of it, %s",
      async (scheme) => {
        act(() => setAppearance(scheme));
        const t = THEME[scheme];
        mockCards = [card()];
        respond(200, pickHeld());
        render(
          <ThemeInkProvider>
            <HeldSheet captureId="cap-1" cardKey="k1" onClose={jest.fn()} />
          </ThemeInkProvider>,
          { wrapper: Wrapper },
        );
        expect(screen.getByTestId("held-sheet")).toHaveStyle({ backgroundColor: t.ink.bg });
        // The page's grey on white; the raised grey on the dark page, as the sheet's ✕ is.
        expect(screen.getByTestId("held-app-a1")).toHaveStyle({
          backgroundColor: scheme === "dark" ? t.ink.surface2 : COLORS.surface,
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      },
    );

    it.each(["light", "dark"] as const)("draws the shares and a typed value in the page's inks, %s", (scheme) => {
      act(() => setAppearance(scheme));
      const t = THEME[scheme];
      render(
        <ThemeInkProvider>
          <Distribution
            title="Which app?"
            probabilities={{ Money: 0.6, Food: 0.4 }}
            chosen="Money"
            onPick={jest.fn()}
          />
          <FieldValueInput field={field("v", "text", "Value")} value={null} onChange={jest.fn()} testID="typed" />
        </ThemeInkProvider>,
        { wrapper: Wrapper },
      );
      expect(screen.getByTestId("distribution-segment-Money")).toHaveStyle({ backgroundColor: t.ink.ok });
      expect(screen.getByTestId("distribution-segment-Food")).toHaveStyle({ backgroundColor: t.ink.lineStrong });
      const input = screen.getByTestId("typed-input");
      expect(input.props.placeholderTextColor).toBe(t.placeholder);
      expect(input.props.keyboardAppearance).toBe(scheme === "dark" ? "dark" : "default");
      expect(input).toHaveStyle({ color: t.ink.ink });
    });
  });
});

describe("auto-open", () => {
  const held = (key: string, over: Partial<CaptureCard> = {}): CaptureCard => ({
    key,
    kind: "voice",
    heard: "",
    state: "failed",
    captureId: `cap-${key}`,
    held: true,
    result: pickHeld(),
    createdAt: 1,
    ...over,
  });

  it("picks a held card made here and now, not one reported later or already offered", () => {
    expect(nextHeld([held("a", { late: true }), held("b")], [])?.key).toBe("b");
    expect(nextHeld([held("a"), { ...held("b"), held: false }], ["a"])).toBeUndefined();
  });

  it("also picks an entry held in its table because nothing of it could be read, under the same rules", () => {
    const unread = (key: string, over: Partial<CaptureCard> = {}) =>
      held(key, { held: false, needs: "details", result: unreadHeld(), ...over });
    expect(nextHeld([unread("a")], [])?.key).toBe("a");
    expect(nextHeld([unread("a")], ["a"])).toBeUndefined();
    expect(nextHeld([unread("a", { late: true })], [])).toBeUndefined();
    // The question before a salary counts twice: nothing else asks it.
    const repeats = (key: string, over: Partial<CaptureCard> = {}) =>
      held(key, { held: false, needs: "details", result: repeatsHeld(), ...over });
    expect(nextHeld([repeats("a")], [])?.key).toBe("a");
    expect(nextHeld([repeats("a")], ["a"])).toBeUndefined();
    expect(nextHeld([repeats("a", { late: true })], [])).toBeUndefined();
    // Any other details hold (the agent's question) waits in Notifications.
    expect(nextHeld([held("a", { held: false, needs: "details", result: missingHeld() })], [])).toBeUndefined();
  });

  it("keeps a card until its sheet has opened, however long the text field holds it up", () => {
    jest.useFakeTimers();
    const onDismiss = jest.fn();
    const card = held("a", { held: false, state: "failed", needs: "details", result: repeatsHeld() });
    renderHook(() => useCardOutcome(card, "Add details", onDismiss));
    act(() => jest.advanceTimersByTime(FAILED_STAY_MS * 3));
    expect(onDismiss).not.toHaveBeenCalled();
    // Offered as it opens: only now does it clear, as any ending without a save does.
    act(() => useHeldSheetStore.getState().offer("a"));
    act(() => jest.advanceTimersByTime(FAILED_STAY_MS));
    expect(onDismiss).toHaveBeenCalledWith("a");
    jest.useRealTimers();
  });

  it("opens low only for a hold that just asks one question", () => {
    expect(heldHref("cap 1", "k1")).toBe("/held/cap%201?key=k1");
    expect(heldHref("cap 1", "k1", true)).toBe("/held/cap%201?key=k1&short=1");
    expect(heldHref("cap 1", undefined, true)).toBe("/held/cap%201?short=1");
  });

  it("opens the sheet once, waits for the dock to be idle and for an open sheet to close", () => {
    const { rerender } = renderHook(
      ({ cards, idle }: { cards: CaptureCard[]; idle: boolean }) => useHeldAutoOpen(cards, idle),
      {
        initialProps: { cards: [held("a"), held("b")], idle: false },
      },
    );
    expect(mockPush).not.toHaveBeenCalled();
    rerender({ cards: [held("a"), held("b")], idle: true });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenLastCalledWith(heldHref("cap-a", "a"));
    expect(useHeldSheetStore.getState().open).toBe("cap-a");
    rerender({ cards: [held("a"), held("b")], idle: true });
    expect(mockPush).toHaveBeenCalledTimes(1);
    act(() => useHeldSheetStore.getState().setOpen(null));
    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenLastCalledWith("/held/cap-b?key=b");
  });

  it("pushes one sheet even when its effect runs twice in a commit (StrictMode, as in a dev build)", () => {
    renderHook(() => useHeldAutoOpen([held("a")], true), { wrapper: StrictMode });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(useHeldSheetStore.getState()).toMatchObject({ open: "cap-a", offered: ["a"] });
  });

  it("opens nothing for a session that cannot settle it, so no slot is taken that no sheet would free", () => {
    // The held route shows its sheet to a writable session alone: pushed for a read-only one it would redirect.
    mockSessionState = "readOnly";
    const { rerender } = renderHook(({ cards }: { cards: CaptureCard[] }) => useHeldAutoOpen(cards, true), {
      initialProps: { cards: [held("a")] },
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(useHeldSheetStore.getState()).toMatchObject({ open: null, offered: [] });
    // Writable again: the card was never offered, so it opens now.
    mockSessionState = "ready";
    rerender({ cards: [held("a")] });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenLastCalledWith(heldHref("cap-a", "a"));
    expect(useHeldSheetStore.getState()).toMatchObject({ open: "cap-a", offered: ["a"] });
  });

  it("a release frees the slot only while it is still its capture's", () => {
    const releaseA = claimHeldSheet("cap-a");
    const releaseB = claimHeldSheet("cap-b");
    releaseA();
    expect(useHeldSheetStore.getState().open).toBe("cap-b");
    releaseB();
    expect(useHeldSheetStore.getState().open).toBeNull();
  });
});
