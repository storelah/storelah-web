// The first-open tour (round 93, features/onboarding): once per account (an existing account included), its example rows
// on the phone only and gone when it ends (Skip, Later, Connect, leaving the app), and nothing it does reaching the
// server but the seen flag at its end. Before it, once per account, the "Set up Expenses" popup for an account without
// Expenses: Set up now opens the setup, Later makes Expenses with EXPENSES_LATER, and the tour comes after.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AppState, BackHandler, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { EXPENSES_LATER, EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { DockOrb, DockOverlay, DockProvider } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import {
  addedAt,
  EXAMPLE_PREFIX,
  isExampleId,
  namesExample,
  nextLine,
  STEP,
  stepLabel,
  tourCanStart,
  TOUR_FIX,
  tourLines,
  TOUR_SAY,
  tourStep,
  TOUR_STEPS,
  wordsAt,
} from "@/features/onboarding/script";
import { markSeen, sendSeen, seenDue, seenHere, seenUnsent } from "@/features/onboarding/seen";
import { endTour, fixRowId, heard, listen, nextBeat, startTour, useTour, WORD_MS } from "@/features/onboarding/store";
import * as spots from "@/features/onboarding/spots";
import { TourHost } from "@/features/onboarding/Tour";
import { RowDrawer } from "@/features/record/RowDrawer";
import { apiFetch, EXAMPLE_ONLY } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useRecordRow } from "@/lib/api/queries/rows";
import { DOUBLE_TAP_MS, useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";
import { useChangeWash } from "@/features/capture/change-wash";
import { useUndo } from "@/features/shell/UndoRing";
import { COLORS } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// The popup's Later mints its setup's client key once (as setup/runner.test.tsx stands in for it).
jest.mock("expo-crypto", () => {
  let n = 0;
  return { randomUUID: () => `offer-key-${(n += 1)}` };
});
type Me = {
  user: { id: string; name: string; email: string; image: null; role: "user" };
  admitted: boolean;
  readOnly: boolean;
  tourSeenAt?: string | null;
  expensesOfferedAt?: string | null;
  usage: never[];
};
const user = (id: string) => ({ id, name: "Ana", email: `${id}@test.invalid`, image: null, role: "user" as const });
let mockMe: Me = { user: user("user-a"), admitted: true, readOnly: false, usage: [] };
let mockState = "ready";
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: mockState, me: mockMe }) }));
const mockRouter = { push: jest.fn(), dismissTo: jest.fn() };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/apps",
  useFocusEffect: () => {},
}));
// No capture is queued during the tour: the queue is a stand-in that fails the test if anything is submitted.
const mockQueue = { submit: jest.fn(async () => {}), dismiss: jest.fn() };
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => mockQueue,
  useCaptureCards: () => [],
  onCaptureChanged: () => () => {},
}));

const fetchSpy = jest.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ ok: true })));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
let appStateHandlers: ((s: string) => void)[] = [];

const APPS = {
  apps: [
    // Expenses' template slug is "personal-finance" (as the server links it), never "expenses".
    { slug: "expenses", name: "Expenses", templateSlug: "personal-finance", collections: [] },
    { slug: "todo", name: "To-do", templateSlug: "todo", collections: [] },
  ],
};
/** A Home without Expenses (round 93, 6 Dec): a new account's, or after Set up now with the setup left unfinished. */
const TODO_ONLY = { apps: [APPS.apps[1]] };
/** The "Set up Expenses" popup was answered (POST /api/me/expenses-offer). */
const OFFERED = "2026-12-06T00:00:00.000Z";
/** Beat 1's lines with both apps. */
const BOTH = tourLines(APPS.apps);

// To-do's bundle, as Home's posters have it on the phone: a preview draws from it (todo-drawer.test.tsx).
const TODO = {
  app: { slug: "todo", name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
  today: "2026-12-06",
  components: [],
  collections: TO_DO_SPEC.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: "open",
    signedFieldKey: null,
    dateFieldKey: "date",
    fields: c.fields,
  })),
} as unknown as AppBundle;

function wrapper(client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })) {
  client.setQueryData(qk.apps, APPS);
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <SafeAreaProvider initialMetrics={metrics}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </SafeAreaProvider>
    );
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  fetchSpy.mockClear();
  mockQueue.submit.mockClear();
  mockRouter.push.mockClear();
  mockRouter.dismissTo.mockClear();
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  mockMe = { user: user("user-a"), admitted: true, readOnly: false, usage: [] };
  mockState = "ready";
  appStateHandlers = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, h: (s: string) => void) => {
    appStateHandlers.push(h);
    return { remove: () => (appStateHandlers = appStateHandlers.filter((x) => x !== h)) };
  }) as unknown as typeof AppState.addEventListener);
  useHomeStore.setState({ focused: true });
  useDockTargetStore.setState({ appId: null, change: null, changing: null });
  endTour();
});

afterEach(() => {
  endTour();
  useDockStore.getState().reset();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("the script", () => {
  test("five beats in the board's words, the last one Connect · Later", () => {
    expect(TOUR_STEPS.map((s) => s.title)).toEqual([
      "Just say it",
      "To-do and Expenses are here",
      "Not right? Say the fix",
      "Tap an app to see everything",
      "Connect your AI",
    ]);
    expect(TOUR_STEPS[STEP.ai]).toMatchObject({ line: "Ask it about anything you saved.", last: true });
    expect(stepLabel(0)).toBe("Step 1 of 5");
  });

  test("with To-do alone, beat 2 says To-do is here and beat 4 has no next app to swipe to; with both, as above", () => {
    expect(tourStep(STEP.apps, false).title).toBe("To-do is here");
    expect(tourStep(STEP.open, false)).toEqual({ title: "Tap an app to see everything", line: "" });
    expect(tourStep(STEP.mic, false)).toBe(TOUR_STEPS[STEP.mic]);
    for (let i = 0; i < TOUR_STEPS.length; i++) expect(tourStep(i, true)).toBe(TOUR_STEPS[i]);
  });

  test("words in digits come one at a time; example ids are marked, and a path naming one is too", () => {
    expect(TOUR_SAY.map((s) => s.heard)).toEqual(["Lunch 12", "Call the dentist at 4 pm"]);
    expect(TOUR_FIX.heard).toBe("Make it 6 pm");
    expect(wordsAt("Lunch 12", 1)).toBe("Lunch");
    expect(isExampleId(`${EXAMPLE_PREFIX}1`)).toBe(true);
    expect(isExampleId("4c1f")).toBe(false);
    expect(namesExample(`/api/records/${EXAMPLE_PREFIX}3`)).toBe(true);
    expect(namesExample("/api/records/4c1f")).toBe(false);
    // An app or template whose slug starts with "example-" is the person's own, and is read (CI review of 758f4aa4).
    expect(namesExample("/api/apps/example-budget")).toBe(false);
    expect(namesExample("/api/apps/example-2/data")).toBe(false);
    expect(namesExample("/api/templates/example-gym")).toBe(false);
    expect(namesExample(`/api/records/${EXAMPLE_PREFIX}3?x=1`)).toBe(true);
    // A delete names its rows in its body; a row whose words merely hold the prefix is not one.
    expect(
      namesExample("/api/collections/c1/records/delete", JSON.stringify({ ids: ["4c1f", `${EXAMPLE_PREFIX}2`] })),
    ).toBe(true);
    expect(namesExample("/api/records/4c1f", JSON.stringify({ data: { what: `${EXAMPLE_PREFIX}site` } }))).toBe(false);
    expect(namesExample("/api/x", "not json example-")).toBe(false);
  });
});

describe("seen once per account", () => {
  const me = (over: Partial<Me> = {}) => ({ ...mockMe, ...over });

  test("an existing account (no tourSeenAt) is due once; noted here, it isn't again; another account still is", () => {
    expect(seenDue("tour", me())).toBe(true);
    markSeen("tour", "user-a", new Date("2026-12-06T01:00:00Z"));
    expect(seenDue("tour", me())).toBe(false);
    expect(seenHere("tour", "user-a")).toBe("2026-12-06T01:00:00.000Z");
    // The first time is kept.
    markSeen("tour", "user-a", new Date("2026-12-07T01:00:00Z"));
    expect(seenHere("tour", "user-a")).toBe("2026-12-06T01:00:00.000Z");
    expect(seenDue("tour", me({ user: user("user-b") }))).toBe(true);
    // The Expenses offer is its own: still due.
    expect(seenDue("expensesOffer", me())).toBe(true);
  });

  test("seen on the account (another device) or a read-only session: not due", () => {
    expect(seenDue("tour", me({ tourSeenAt: "2026-12-05T00:00:00.000Z" }))).toBe(false);
    expect(seenDue("expensesOffer", me({ tourSeenAt: "2026-12-05T00:00:00.000Z" }))).toBe(true);
    expect(seenDue("expensesOffer", me({ expensesOfferedAt: OFFERED }))).toBe(false);
    expect(seenDue("tour", me({ readOnly: true }))).toBe(false);
    expect(seenDue("expensesOffer", me({ readOnly: true }))).toBe(false);
    expect(seenDue("tour", undefined)).toBe(false);
  });

  test("seen here but not on the account is sent, once at a time, to POST /api/me/tour or /api/me/expenses-offer", async () => {
    markSeen("tour", "user-a");
    expect(seenUnsent("tour", me())).toBe(true);
    expect(seenUnsent("expensesOffer", me())).toBe(false);
    expect(seenUnsent("tour", me({ tourSeenAt: "2026-12-06T01:00:00.000Z" }))).toBe(false);
    const [a, b] = [sendSeen("tour", "user-a"), sendSeen("tour", "user-a")];
    expect(a).toBe(b);
    await expect(a).resolves.toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/me\/tour$/);
    expect(fetchSpy.mock.calls[0][1]?.method).toBe("POST");
    markSeen("expensesOffer", "user-a");
    expect(seenUnsent("expensesOffer", me())).toBe(true);
    await expect(sendSeen("expensesOffer", "user-a")).resolves.toBe(true);
    expect(fetchSpy.mock.calls[1][0]).toMatch(/\/api\/me\/expenses-offer$/);
  });
});

describe("the example rows", () => {
  const said = () => useTour.getState().rows.map((r) => r.row.data.item ?? r.row.data.what);

  test("beat 1's mic says each line word by word, and sending lands it; both said, nextLine is done", () => {
    startTour({ lines: BOTH, now: Date.parse("2026-12-06T01:00:00Z") });
    listen();
    expect(useTour.getState().words).toBe("Lunch");
    act(() => jest.advanceTimersByTime(WORD_MS));
    expect(useTour.getState().words).toBe("Lunch 12");
    heard(true, null);
    expect(useTour.getState().words).toBe("");
    listen();
    heard(false, null);
    expect(said()).toEqual(["Lunch"]);
    listen();
    expect(useTour.getState().words).toBe("Call");
    heard(true, null);
    expect(said()).toEqual(["Lunch", "Call the dentist"]);
    expect(nextLine(useTour.getState().rows, BOTH)).toBeNull();
    const [lunch, dentist] = useTour.getState().rows;
    expect(lunch).toMatchObject({
      template: "personal-finance",
      table: "expenses",
      row: { source: "voice", data: { amount: 12 } },
    });
    expect(dentist).toMatchObject({ template: "todo", table: "personal", row: { data: { time: "16:00" } } });
    // Each one just after the last, so they lead Recently added in the order they came.
    expect(dentist.row.createdAt! > lunch.row.createdAt!).toBe(true);
    // A row added minutes into the tour says it was added then, not when the tour started.
    expect(addedAt(3, 0, 600_000)).toBe(600_000);
    expect(addedAt(3, 600_000, 600_000)).toBe(603_000);
  });

  test("Continue before both are said saves them all the same; beat 3 adds the 6 am row, its Edit fixes it to 6 pm", () => {
    startTour({ lines: BOTH });
    nextBeat();
    expect(said()).toEqual(["Lunch", "Call the dentist"]);
    expect(useTour.getState().step).toBe(STEP.apps);
    nextBeat();
    const id = fixRowId(useTour.getState().rows)!;
    expect(useTour.getState().rows.find((r) => r.row.id === id)?.row.data).toMatchObject({
      what: "Pick up the parcel",
      time: "06:00",
    });
    // The preview's Edit aims the dock at the row: the mic says the fix, and sending makes it.
    useDockTargetStore.setState({ changing: id });
    listen();
    act(() => jest.advanceTimersByTime(WORD_MS * 3));
    expect(useTour.getState().words).toBe("Make it 6 pm");
    heard(true, id);
    expect(useTour.getState().rows.find((r) => r.row.id === id)?.row.data.time).toBe("18:00");
  });

  test("on a Home without Expenses, the mic says only To-do's line, and Continue saves only that", () => {
    const lines = tourLines(TODO_ONLY.apps);
    expect(lines.map((i) => TOUR_SAY[i].heard)).toEqual(["Call the dentist at 4 pm"]);
    startTour({ lines });
    listen();
    expect(useTour.getState().words).toBe("Call");
    heard(true, null);
    expect(said()).toEqual(["Call the dentist"]);
    expect(nextLine(useTour.getState().rows, lines)).toBeNull();
    // Another go says nothing and lands nothing.
    listen();
    expect(useTour.getState().words).toBe("");
    heard(true, null);
    expect(said()).toEqual(["Call the dentist"]);
    endTour();
    startTour({ lines });
    nextBeat();
    expect(said()).toEqual(["Call the dentist"]);
    expect(useTour.getState().step).toBe(STEP.apps);
  });

  test("ending takes every example row and word away", () => {
    startTour({ lines: BOTH });
    nextBeat();
    nextBeat();
    listen();
    endTour();
    expect(useTour.getState()).toMatchObject({ on: false, rows: [], words: "", step: 0 });
    // A late answer from the mic after the end adds nothing.
    heard(true, null);
    expect(useTour.getState().rows).toEqual([]);
  });
});

describe("nothing reaches the server", () => {
  test("a request about an example row is refused on the phone, never sent", async () => {
    await expect(apiFetch(`/api/records/${EXAMPLE_PREFIX}1`, { method: "PATCH", body: "{}" })).rejects.toThrow(
      EXAMPLE_ONLY,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("a row's drawer finds the example row on the phone, without a read", () => {
    startTour({ lines: BOTH });
    nextBeat();
    const id = useTour.getState().rows[0].row.id;
    const { result } = renderHook(() => useRecordRow("c-exp", id), { wrapper: wrapper() });
    expect(result.current.row?.data).toMatchObject({ item: "Lunch" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("the dock's mic plays the script: no microphone, no warm-up, no upload, the row lands on the phone", async () => {
    startTour({ lines: BOTH });
    render(
      <DockProvider>
        <DockVeil />
        <DockOrb />
        <DockOverlay />
      </DockProvider>,
      { wrapper: wrapper() },
    );
    const orb = screen.getByTestId("tab-orb");
    const tap = () => fireEvent(orb, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    await act(async () => tap());
    expect(useDockStore.getState().phase).toBe("recording");
    act(() => jest.advanceTimersByTime(WORD_MS));
    expect(screen.getByTestId("mic-live", { includeHiddenElements: true })).toHaveTextContent("Lunch 12");
    act(() => jest.advanceTimersByTime(60_000));
    await act(async () => tap());
    expect(useTour.getState().rows.map((r) => r.row.data.item)).toEqual(["Lunch"]);
    expect(mockQueue.submit).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    // The microphone was never opened, so nothing was asked (only a real recording asks).
    const audio = jest.requireMock("expo-audio") as {
      requestRecordingPermissionsAsync: jest.Mock;
      __recorder: { record: jest.Mock };
    };
    expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
    expect(audio.__recorder.record).not.toHaveBeenCalled();
  });

  test("beat 3's row opens in the app's own preview; its Edit by voice makes the fix there, and nothing is sent", async () => {
    startTour({ lines: BOTH });
    nextBeat();
    nextBeat();
    const id = fixRowId(useTour.getState().rows)!;
    const personal = TODO.collections.find((c) => c.key === "personal")!;
    render(
      <DockProvider>
        <DockVeil />
        <DockOverlay />
        <RowDrawer bundle={TODO} col={personal} target={{ kind: "row", id }} canEdit onClose={() => {}} />
      </DockProvider>,
      { wrapper: wrapper() },
    );
    expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Pick up the parcel");
    expect(screen.getByText(/, 6 am$/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Edit" })).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Edit by voice" })));
    expect(useDockTargetStore.getState().changing).toBe(id);
    act(() => jest.advanceTimersByTime(WORD_MS * 4 + DOUBLE_TAP_MS));
    expect(useTour.getState().words).toBe(TOUR_FIX.heard);
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Send" })));
    expect(useTour.getState().rows.find((r) => r.row.id === id)?.row.data).toMatchObject({ time: "18:00" });
    // The preview it was said on shows the fix at once.
    expect(screen.getByText(/, 6 pm$/)).toBeOnTheScreen();
    expect(screen.queryByText(/, 6 am$/)).toBeNull();
    expect(mockQueue.submit).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("the tour over Home", () => {
  const renderHost = () => render(<TourHost />, { wrapper: wrapper() });

  test("an account that hasn't seen it gets the first beat over Home; one that has, nothing", () => {
    renderHost();
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
    expect(screen.getByTestId("tour-dots").props.accessibilityLabel).toBe("Step 1 of 5");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("not before Home has To-do, then once it does; To-do alone is enough once Expenses was offered", () => {
    mockMe = { ...mockMe, expensesOfferedAt: OFFERED };
    expect(tourCanStart(TODO_ONLY.apps)).toBe(true);
    expect(tourCanStart([APPS.apps[0]])).toBe(false);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const Wrapper = wrapper(client);
    act(() => client.setQueryData(qk.apps, { apps: [APPS.apps[0]] }));
    render(<TourHost />, { wrapper: Wrapper });
    expect(screen.queryByTestId("tour")).toBeNull();
    // The query tells its observers on the next tick.
    act(() => {
      client.setQueryData(qk.apps, TODO_ONLY);
      jest.advanceTimersByTime(0);
    });
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
    expect(useTour.getState().lines).toEqual(tourLines(TODO_ONLY.apps));
  });

  test("not while Home is out of sight or the session is read-only", () => {
    useHomeStore.setState({ focused: false });
    renderHost().unmount();
    expect(useTour.getState().on).toBe(false);
    useHomeStore.setState({ focused: true });
    mockMe = { ...mockMe, readOnly: true };
    renderHost();
    expect(screen.queryByTestId("tour")).toBeNull();
    mockState = "readOnly";
    mockMe = { ...mockMe, readOnly: false };
    renderHost();
    expect(screen.queryByTestId("tour")).toBeNull();
  });

  test("Skip: the rows go, it's seen here and on the account (its one request), and it doesn't come back", async () => {
    renderHost();
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(useTour.getState().rows).toHaveLength(2);
    expect(screen.getByTestId("tour-title")).toHaveTextContent("To-do and Expenses are here");
    expect(fetchSpy).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByTestId("tour-skip")));
    expect(useTour.getState()).toMatchObject({ on: false, rows: [] });
    expect(seenHere("tour", "user-a")).not.toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/me\/tour$/);
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.queryByTestId("tour-card")).toBeNull();
  });

  test("Continue and Connect are the brand-blue primary (board .btn.ac-btn), not the ink one", async () => {
    renderHost();
    const fill = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).backgroundColor;
    expect(fill("tour-continue")).toBe(COLORS.brand);
    for (let i = 0; i < 4; i++) await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(fill("tour-connect")).toBe(COLORS.brand);
  });

  test("the last beat: Later ends on Home, Connect opens Connected AIs; no Skip there", async () => {
    renderHost();
    for (let i = 0; i < 4; i++) await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Connect your AI");
    expect(screen.queryByTestId("tour-skip")).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId("tour-later")));
    expect(useTour.getState()).toMatchObject({ on: false, rows: [] });
    expect(mockRouter.push).not.toHaveBeenCalled();

    // Another account on this phone sees it too, and Connects.
    mockMe = { ...mockMe, user: user("user-b") };
    renderHost();
    for (let i = 0; i < 4; i++) await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    await act(async () => fireEvent.press(screen.getByTestId("tour-connect")));
    expect(useTour.getState()).toMatchObject({ on: false, rows: [] });
    expect(mockRouter.push).toHaveBeenCalledWith("/settings/connected-ais");
    expect(seenHere("tour", "user-b")).not.toBeNull();
  });

  test("beat 1 through the real mic: the card steps aside while it listens, each line glides Home to its app's poster, and both said it moves on", async () => {
    useHomeStore.setState({ glide: null });
    render(
      <DockProvider>
        <DockOrb />
        <DockOverlay />
        <TourHost />
      </DockProvider>,
      { wrapper: wrapper() },
    );
    const tap = () =>
      fireEvent(screen.getByTestId("tab-orb"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    await act(async () => tap());
    expect(screen.getByTestId("tour").props.pointerEvents).toBe("none");
    // A tap this soon after the first is too short a note to send: the person talks a moment first.
    act(() => jest.advanceTimersByTime(2000));
    await act(async () => tap());
    expect(useHomeStore.getState().glide?.slug).toBe("expenses");
    act(() => jest.advanceTimersByTime(1100));
    expect(screen.getByTestId("tour").props.pointerEvents).toBe("box-none");
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
    await act(async () => tap());
    act(() => jest.advanceTimersByTime(2000));
    await act(async () => tap());
    expect(useHomeStore.getState().glide?.slug).toBe("todo");
    act(() => jest.advanceTimersByTime(1100));
    expect(screen.getByTestId("tour-title")).toHaveTextContent("To-do and Expenses are here");
    // The beat opens at the shelf's first poster.
    expect(useHomeStore.getState().glide?.slug).toBe("expenses");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockQueue.submit).not.toHaveBeenCalled();
  });

  test("beat 3's fix says Changed on the undo ring, whose Undo puts 6 am back; ending takes the ring away", async () => {
    renderHost();
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    const id = fixRowId(useTour.getState().rows)!;
    useDockTargetStore.setState({ changing: id });
    act(() => listen());
    act(() => heard(true, id));
    const time = () => useTour.getState().rows.find((r) => r.row.id === id)?.row.data.time;
    expect(time()).toBe("18:00");
    expect(useUndo.getState().offer?.what).toBe("Changed");
    expect(useChangeWash.getState().mark).toMatchObject({ recordId: id, before: { time: "06:00" } });
    act(() => useUndo.getState().take());
    expect(time()).toBe("06:00");
    act(() => heard(true, id));
    expect(useUndo.getState().offer).not.toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId("tour-skip")));
    expect(useUndo.getState().offer).toBeNull();
    expect(fetchSpy.mock.calls.map((c) => c[0])).toEqual([expect.stringMatching(/\/api\/me\/tour$/)]);
  });

  test("a cut-out round the beat's target once it holds still; outside it the dimmed page takes no touch", async () => {
    const at = { x: 100, y: 700, width: 64, height: 64 };
    const measure = jest.spyOn(spots, "measureSpots").mockImplementation(async () => at);
    renderHost();
    expect(screen.queryByTestId("tour-block-0")).toBeNull();
    await act(async () => jest.advanceTimersByTime(250));
    expect(measure).toHaveBeenCalledWith(["mic"]);
    const boxes = [0, 1, 2, 3].map((i) => screen.getByTestId(`tour-block-${i}`, { includeHiddenElements: true }));
    for (const box of boxes) expect(box.props.onStartShouldSetResponder()).toBe(true);
    // The four leave the mic and 6 round it uncovered: above, below, left of and right of it.
    const flat = boxes.map((b) => Object.assign({}, ...[b.props.style].flat(Infinity)));
    expect(flat[0]).toMatchObject({ top: 0, height: 694 });
    expect(flat[1]).toMatchObject({ top: 770 });
    expect(flat[2]).toMatchObject({ left: 0, width: 94, top: 694, height: 76 });
    expect(flat[3]).toMatchObject({ left: 170, top: 694, height: 76 });
    // The card stays over them all, its Continue in reach.
    expect(screen.getByTestId("tour-continue")).toBeTruthy();
  });

  test("To-do alone (Set up now, its setup left): To-do's line, To-do is here round its poster, no swipe line on beat 4", async () => {
    mockMe = { ...mockMe, expensesOfferedAt: OFFERED };
    const at = { x: 20, y: 200, width: 430, height: 297 };
    const measure = jest.spyOn(spots, "measureSpots").mockImplementation(async () => at);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const Wrapper = wrapper(client);
    act(() => client.setQueryData(qk.apps, TODO_ONLY));
    useHomeStore.setState({ glide: null });
    render(<TourHost />, { wrapper: Wrapper });
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(useTour.getState().rows.map((r) => r.row.data.what ?? r.row.data.item)).toEqual(["Call the dentist"]);
    expect(screen.getByTestId("tour-title")).toHaveTextContent("To-do is here");
    // The beat opens at the shelf's first poster: To-do's.
    expect(useHomeStore.getState().glide?.slug).toBe("todo");
    await act(async () => jest.advanceTimersByTime(250));
    expect(measure).toHaveBeenLastCalledWith(["poster:todo"]);
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Tap an app to see everything");
    expect(screen.queryByTestId("tour-line")).toBeNull();
    await act(async () => jest.advanceTimersByTime(250));
    expect(measure).toHaveBeenLastCalledWith(["poster:todo"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("leaving the app ends it, its rows gone, but it isn't seen: back in front, it starts again from beat 1", async () => {
    renderHost();
    await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
    expect(useTour.getState().rows).toHaveLength(2);
    await act(async () => appStateHandlers.forEach((h) => h("background")));
    expect(useTour.getState()).toMatchObject({ on: false, rows: [], words: "" });
    // Never while it's away; nothing noted here, nothing sent.
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.queryByTestId("tour-card")).toBeNull();
    expect(seenHere("tour", "user-a")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    await act(async () => appStateHandlers.forEach((h) => h("active")));
    expect(useTour.getState()).toMatchObject({ on: true, step: 0, rows: [] });
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
  });

  describe("Android's back", () => {
    let backHandlers: (() => boolean | null | undefined)[] = [];
    /** A hardware back: the last listener first, until one takes it (as BackHandler does); true when one did. */
    const back = () => [...backHandlers].reverse().some((h) => h() === true);
    beforeEach(() => {
      backHandlers = [];
      jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_e: string, h: () => boolean) => {
        backHandlers.push(h);
        return { remove: () => (backHandlers = backHandlers.filter((x) => x !== h)) };
      }) as unknown as typeof BackHandler.addEventListener);
    });

    test("is Skip: the rows go, it's seen here and on the account, and it doesn't come back", async () => {
      renderHost();
      await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
      expect(useTour.getState().rows).toHaveLength(2);
      let took = false;
      await act(async () => {
        took = back();
      });
      expect(took).toBe(true);
      expect(useTour.getState()).toMatchObject({ on: false, rows: [] });
      expect(seenHere("tour", "user-a")).not.toBeNull();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/me\/tour$/);
      expect(backHandlers).toHaveLength(0);
      act(() => jest.advanceTimersByTime(1000));
      expect(screen.queryByTestId("tour-card")).toBeNull();
    });

    test("from an app page (beat 4) it skips to a clean Home", async () => {
      renderHost();
      for (let i = 0; i < 3; i++) await act(async () => fireEvent.press(screen.getByTestId("tour-continue")));
      act(() => useHomeStore.setState({ focused: false }));
      mockRouter.dismissTo.mockClear();
      await act(async () => {
        back();
      });
      expect(useTour.getState()).toMatchObject({ on: false, rows: [] });
      expect(mockRouter.dismissTo).toHaveBeenCalledWith("/apps");
    });

    test("while the mic listens, it is the dock's (the take thrown away) and the tour goes on", async () => {
      renderHost();
      act(() => useDockStore.setState({ phase: "recording" }));
      expect(back()).toBe(false);
      expect(useTour.getState().on).toBe(true);
      expect(seenHere("tour", "user-a")).toBeNull();
      act(() => useDockStore.setState({ phase: "idle" }));
      await act(async () => {
        back();
      });
      expect(useTour.getState().on).toBe(false);
      expect(seenHere("tour", "user-a")).not.toBeNull();
    });
  });
});

describe("the Set up Expenses popup", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let setupStatus = 201;
  /** The server as the popup meets it: Expenses' template, its setup, the apps (with Expenses once made). */
  const serve = async (url: string) => {
    if (url.endsWith("/api/templates/personal-finance/setup"))
      return setupStatus === 201
        ? json(201, { slug: "expenses", name: "Expenses" })
        : json(setupStatus, { error: "Something went wrong." });
    if (url.endsWith("/api/templates/personal-finance"))
      return json(200, { template: { slug: "personal-finance", spec: EXPENSES_V2 }, warnings: [], yours: null });
    if (url.endsWith("/api/apps")) return json(200, setupStatus === 201 ? APPS : TODO_ONLY);
    return json(200, { ok: true });
  };
  const calls = (end: string) => fetchSpy.mock.calls.filter(([u]) => u.endsWith(end));
  const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => jest.advanceTimersByTime(0));
  };
  const renderNew = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const Wrapper = wrapper(client);
    act(() => client.setQueryData(qk.apps, TODO_ONLY));
    return render(<TourHost />, { wrapper: Wrapper });
  };

  beforeEach(() => {
    setupStatus = 201;
    fetchSpy.mockImplementation(serve);
  });
  afterEach(() => {
    fetchSpy.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
  });

  test("an account without Expenses is offered it over Home, a modal named by its title, before any tour", async () => {
    renderNew();
    await settle();
    const popup = screen.getByTestId("expenses-offer");
    expect(popup.props.accessibilityViewIsModal).toBe(true);
    expect(popup.props.accessibilityLabel).toBe("Set up Expenses");
    // Board v127 round 94: a tall sheet, Expenses' poster on it as an example, the title, Set up now and Later; no line.
    expect(screen.queryByText("See what you can spend each day.")).toBeNull();
    expect(screen.getByTestId("expenses-offer-poster")).toHaveStyle({ height: 208 });
    expect(within(screen.getByTestId("expenses-offer-poster")).getByText("Example")).toBeOnTheScreen();
    expect(screen.getByText("Set up Expenses")).toHaveStyle({ fontSize: 28, lineHeight: 34 });
    expect(screen.getByTestId("expenses-offer-now")).toHaveTextContent("Set up now");
    expect(screen.getByTestId("expenses-offer-now")).toHaveStyle({ height: 52, borderRadius: 12 });
    expect(screen.getByTestId("expenses-offer-later")).toHaveTextContent("Later");
    expect(screen.queryByTestId("tour")).toBeNull();
    expect(useTour.getState().on).toBe(false);
  });

  test("never for an account with Expenses, nor one already offered it (the tour comes at once)", async () => {
    const withExpenses = render(<TourHost />, { wrapper: wrapper() });
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
    withExpenses.unmount();
    endTour();
    mockMe = { ...mockMe, user: user("user-b"), expensesOfferedAt: OFFERED };
    renderNew();
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState().lines).toEqual(tourLines(TODO_ONLY.apps));
  });

  test("Later makes Expenses through its setup route with EXPENSES_LATER, notes the answer, then the tour plays with both apps", async () => {
    renderNew();
    await settle();
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-later")));
    await settle();
    const [setup] = calls("/api/templates/personal-finance/setup");
    expect(setup[1]?.method).toBe("POST");
    const body = JSON.parse(String(setup[1]?.body));
    expect(body.answers).toEqual(EXPENSES_LATER);
    expect(body.clientKey).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(seenHere("expensesOffer", "user-a")).not.toBeNull();
    expect(calls("/api/me/expenses-offer")).toHaveLength(1);
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
    expect(useTour.getState().lines).toEqual(BOTH);
  });

  test("Later notes the answer even when the popup is gone before the setup's reply (Expenses already on Home)", async () => {
    // On the phone the apps can come back with Expenses, and the popup unmount, before the setup's callbacks run.
    let reply: (r: Response) => void = () => {};
    fetchSpy.mockImplementation((url: string) =>
      url.endsWith("/api/templates/personal-finance/setup")
        ? new Promise<Response>((done) => {
            reply = done;
          })
        : serve(url),
    );
    const { unmount } = renderNew();
    await settle();
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-later")));
    unmount();
    await act(async () => reply(json(201, { slug: "expenses", name: "Expenses" })));
    await settle();
    expect(seenHere("expensesOffer", "user-a")).not.toBeNull();
  });

  test("Later that fails says why, stays up and unanswered, and tries again with the same key", async () => {
    setupStatus = 500;
    renderNew();
    await settle();
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-later")));
    await settle();
    expect(screen.getByTestId("expenses-offer-error")).toBeOnTheScreen();
    expect(screen.getByTestId("expenses-offer")).toBeOnTheScreen();
    expect(seenHere("expensesOffer", "user-a")).toBeNull();
    expect(screen.queryByTestId("tour")).toBeNull();
    setupStatus = 201;
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-later")));
    await settle();
    const [first, again] = calls("/api/templates/personal-finance/setup");
    expect(JSON.parse(String(again[1]?.body)).clientKey).toBe(JSON.parse(String(first[1]?.body)).clientKey);
    expect(seenHere("expensesOffer", "user-a")).not.toBeNull();
  });

  test("Set up now opens Expenses' setup at its first step; the tour waits for Home, then plays To-do's line alone", async () => {
    renderNew();
    await settle();
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-now")));
    expect(mockRouter.push).toHaveBeenCalledWith("/setup/personal-finance/salary");
    expect(seenHere("expensesOffer", "user-a")).not.toBeNull();
    expect(calls("/api/templates/personal-finance/setup")).toHaveLength(0);
    // Home is still in front for a moment as the setup slides in: no tour then, nor while the setup is up.
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState().on).toBe(false);
    act(() => useHomeStore.setState({ focused: false }));
    expect(useTour.getState().on).toBe(false);
    // Left unfinished: Home again with To-do alone, and the popup doesn't come back.
    act(() => useHomeStore.setState({ focused: true }));
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState().lines).toEqual(tourLines(TODO_ONLY.apps));
    expect(screen.getByTestId("tour-title")).toHaveTextContent("Just say it");
  });
});
