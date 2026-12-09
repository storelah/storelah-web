// The first open's guide (board v127 rounds 94-96, poc.html `GUIDE` and onb*): its step model as pure functions, its
// store on fake timers and an injected clock (nothing here reads the real time), one render of its layer, and the "Set
// up Expenses" popup before it. Example only: Lunch lives on the phone and nothing about it reaches the server.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { EXPENSES_LATER, EXPENSES_V2 } from "@storelah/shared/templates/expenses";

import { lentOverview } from "@/features/onboarding/lend";
import {
  bubbleAt,
  EXAMPLE_PREFIX,
  GUIDE,
  GUIDE_CARDS,
  GUIDE_STEPS,
  GUIDE_WAIT,
  guideAfter,
  guideCardNext,
  guideEnding,
  holeFor,
  isExampleId,
  namesExample,
  tourCanStart,
  type GuideWorld,
} from "@/features/onboarding/script";
import { markSeen, sendSeen, seenDue, seenHere, seenUnsent } from "@/features/onboarding/seen";
import * as spots from "@/features/onboarding/spots";
import {
  cardNext,
  endTour,
  goTo,
  heard,
  listen,
  lunchId,
  MUTE_MS,
  startTour,
  tick,
  undoFix,
  useTour,
  WORD_MS,
} from "@/features/onboarding/store";
import { POLL_MS } from "@/features/onboarding/Guide";
import { routeOf, TourHost } from "@/features/onboarding/Tour";
import { apiFetch, EXAMPLE_ONLY } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useRecordRow } from "@/lib/api/queries/rows";
import { useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";
import { GUIDE_LOOK } from "@/ui/tokens";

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
let mockPath = "/apps";
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPath,
  useFocusEffect: () => {},
}));

const fetchSpy = jest.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ ok: true })));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

const APPS = {
  apps: [
    // Expenses' template slug is "personal-finance" (as the server links it), never "expenses".
    { slug: "expenses", name: "Expenses", templateSlug: "personal-finance", collections: [] },
    { slug: "todo", name: "To-do", templateSlug: "todo", collections: [] },
  ],
};
/** A Home without Expenses: a new account's, or after Set up now with the setup left unfinished. */
const TODO_ONLY = { apps: [APPS.apps[1]] };
const OFFERED = "2026-12-06T00:00:00.000Z";
/** The guide's own clock: 6 Dec 2026, 09:00 in the app's zone, moving only with the fake timers. */
const START = Date.parse("2026-12-06T01:00:00Z");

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

/** The app as the guide reads it: Home in front, nothing open, the mic idle, Lunch not said. */
const world = (over: Partial<GuideWorld> = {}): GuideWorld => ({
  route: "home",
  preview: false,
  phase: "idle",
  changing: false,
  lunch: null,
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  fetchSpy.mockClear();
  mockRouter.push.mockClear();
  mockRouter.dismissTo.mockClear();
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  mockMe = { user: user("user-a"), admitted: true, readOnly: false, usage: [] };
  mockState = "ready";
  mockPath = "/apps";
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((() => ({ remove: () => {} })) as unknown as typeof AppState.addEventListener);
  useHomeStore.setState({ focused: true });
  useDockTargetStore.setState({ appId: null, change: null, changing: null });
  endTour(false);
});

afterEach(() => {
  endTour(false);
  useDockStore.getState().reset();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("the step model", () => {
  test("the board's steps in order, in its words", () => {
    expect(GUIDE_STEPS).toEqual([
      "talk",
      "fix",
      "edit",
      "send",
      "close",
      "open",
      "exSpend",
      "exCal",
      "exSal",
      "exDaily",
      "back",
      "ai",
      "ai2",
      "here",
    ]);
    expect(GUIDE_STEPS.map((s) => [GUIDE[s].t, GUIDE[s].b ?? null])).toEqual([
      ["Hold the mic and say", "Lunch 12"],
      ["Tap Lunch", null],
      ["Tap Edit and say", "Make it 15"],
      ["Then tap Send", null],
      ["Close it", null],
      ["Tap Expenses", null],
      ["See where your money goes.", null],
      ["See which days went over your plan.", null],
      ["See how your salary splits into commitments, spending and savings.", null],
      ["See how much you can spend each day.", null],
      ["Go back", null],
      ["Tap your profile to connect Claude or ChatGPT", null],
      ["Tap Connected AIs", null],
      ["Connect Claude or ChatGPT here anytime.", null],
    ]);
    expect(GUIDE.ai).toMatchObject({ last: true, btn: "Not now", tap: "home" });
    expect(GUIDE.here).toMatchObject({ last: true, btn: "Back to Home", tap: "stay", inside: "stay" });
  });

  test("each step moves on once its action is done, after the board's waits", () => {
    expect(guideAfter("talk", world())).toBeNull();
    expect(guideAfter("talk", world({ lunch: 12, phase: "busy" }))).toBeNull();
    expect(guideAfter("talk", world({ lunch: 12 }))).toEqual({ to: "fix", wait: GUIDE_WAIT.landed });
    expect(guideAfter("fix", world({ lunch: 12 }))).toBeNull();
    expect(guideAfter("fix", world({ lunch: 12, preview: true }))).toEqual({ to: "edit", wait: 0 });
    expect(guideAfter("edit", world({ preview: true, phase: "recording" }))).toBeNull();
    expect(guideAfter("edit", world({ preview: true, phase: "recording", changing: true }))).toEqual({
      to: "send",
      wait: 0,
    });
    expect(guideAfter("send", world({ preview: true, phase: "busy", lunch: 12 }))).toBeNull();
    expect(guideAfter("send", world({ preview: true, lunch: 15 }))).toEqual({ to: "close", wait: GUIDE_WAIT.changed });
    // Thrown away, or not 15: say it again from the preview's Edit (or tap Lunch again).
    expect(guideAfter("send", world({ preview: true, lunch: 12 }))).toEqual({ to: "edit", wait: 0 });
    expect(guideAfter("send", world({ lunch: 12 }))).toEqual({ to: "fix", wait: 0 });
    expect(guideAfter("close", world({ preview: true, lunch: 15 }))).toBeNull();
    expect(guideAfter("close", world({ lunch: 15 }))).toEqual({ to: "open", wait: GUIDE_WAIT.closed });
    expect(guideAfter("open", world())).toBeNull();
    expect(guideAfter("open", world({ route: "app" }))).toEqual({ to: "exSpend", wait: GUIDE_WAIT.page });
    for (const card of GUIDE_CARDS) expect(guideAfter(card, world({ route: "home" }))).toBeNull();
    expect(guideAfter("back", world({ route: "app" }))).toBeNull();
    expect(guideAfter("back", world())).toEqual({ to: "ai", wait: GUIDE_WAIT.page });
    expect(guideAfter("ai", world({ route: "settings" }))).toEqual({ to: "ai2", wait: GUIDE_WAIT.page });
    expect(guideAfter("ai2", world({ route: "connected" }))).toEqual({ to: "here", wait: GUIDE_WAIT.page });
    expect(guideAfter("here", world({ route: "home" }))).toBeNull();
    expect(guideAfter(null, world({ lunch: 12 }))).toBeNull();
  });

  test("the card steps go top to bottom by Next, then Go back; nothing else has a Next", () => {
    expect(GUIDE_CARDS.map((s) => GUIDE[s].card)).toEqual([
      "spending_breakdown",
      "calendar",
      "salary_breakdown",
      "daily_spending",
    ]);
    expect(guideCardNext("exSpend")).toBe("exCal");
    expect(guideCardNext("exCal")).toBe("exSal");
    expect(guideCardNext("exSal")).toBe("exDaily");
    expect(guideCardNext("exDaily")).toBe("back");
    expect(guideCardNext("open")).toBeNull();
    expect(guideCardNext(null)).toBeNull();
  });

  test("Skip and the last button end it on Home; on the last bubbles a tap outside ends it as each says", () => {
    expect(guideEnding("talk", "skip")).toBe("home");
    expect(guideEnding("talk", "outside")).toBeNull();
    expect(guideEnding("talk", "button")).toBeNull();
    expect(guideEnding("ai", "button")).toBe("home");
    expect(guideEnding("ai", "outside")).toBe("home");
    expect(guideEnding("ai", "inside")).toBeNull();
    expect(guideEnding("here", "button")).toBe("home");
    expect(guideEnding("here", "outside")).toBe("stay");
    expect(guideEnding("here", "inside")).toBe("stay");
  });

  test("the cut-out: the target's own box and corners, a band for Lunch, a card's section, a list's first row", () => {
    const box = { x: 100, y: 700, width: 64, height: 64 };
    expect(holeFor("round", box, 390)).toEqual({ ...box, corners: [32, 32, 32, 32] });
    expect(holeFor({ radius: 20 }, box, 390)).toEqual({ ...box, corners: [20, 20, 20, 20] });
    expect(holeFor("band", { x: 20, y: 400, width: 350, height: 56 }, 390)).toEqual({
      x: 0,
      y: 400,
      width: 390,
      height: 56,
      corners: [0, 0, 0, 0],
    });
    // From under its hairline to 16 below it, the screen's width.
    expect(holeFor("section", { x: 20, y: 200, width: 350, height: 300 }, 390)).toEqual({
      x: 0,
      y: 201,
      width: 390,
      height: 315,
      corners: [0, 0, 0, 0],
    });
    expect(holeFor({ firstRow: 16 }, { x: 16, y: 300, width: 358, height: 64 }, 390).corners).toEqual([16, 16, 0, 0]);
  });

  test("the bubble: 8 under (or above) its target, lined up or centred, 16 from the edges, its tail nearest it", () => {
    const screenSize = { width: 390, height: 844 };
    const size = { width: 240, height: 44 };
    // The mic, low on the screen and "up": above it, centred, clamped, the tail bottom right (the mic is right of centre).
    expect(bubbleAt({ x: 163, y: 760, width: 64, height: 64 }, size, screenSize, { up: true })).toEqual({
      left: 75,
      top: 708,
      tail: "bl",
    });
    // A full-width band high up: under it, lined up with its left edge.
    expect(bubbleAt({ x: 0, y: 300, width: 390, height: 56 }, size, screenSize)).toEqual({
      left: 16,
      top: 364,
      tail: "tl",
    });
    // The profile button, top right: under it, clamped 16 from the right, the tail top right.
    expect(bubbleAt({ x: 326, y: 65, width: 44, height: 44 }, size, screenSize)).toEqual({
      left: 134,
      top: 117,
      tail: "tr",
    });
    // In a preview card's top half (its ×): 8 above the card, right-aligned with the ×, tail bottom right.
    const card = { x: 16, y: 300, width: 358, height: 300 };
    expect(bubbleAt({ x: 326, y: 316, width: 32, height: 32 }, size, screenSize, { card })).toEqual({
      left: 118,
      top: 248,
      tail: "br",
    });
    // In its bottom half (Edit): under the card.
    expect(bubbleAt({ x: 32, y: 540, width: 90, height: 44 }, size, screenSize, { card }).top).toBe(608);
  });

  test("where the person is, from the path; it starts only once Home has Expenses", () => {
    expect(routeOf("/apps", true, "expenses")).toBe("home");
    expect(routeOf("/apps", false, "expenses")).toBe("other");
    expect(routeOf("/apps/expenses", false, "expenses")).toBe("app");
    expect(routeOf("/apps/todo", false, "expenses")).toBe("other");
    expect(routeOf("/settings", false, "expenses")).toBe("settings");
    expect(routeOf("/settings/connected-ais", false, "expenses")).toBe("connected");
    expect(routeOf("/record/example-1", false, "expenses")).toBe("other");
    expect(tourCanStart(APPS.apps)).toBe(true);
    expect(tourCanStart(TODO_ONLY.apps)).toBe(false);
  });
});

describe("the guide's store, on its own clock", () => {
  test("talk: the mic says Lunch 12 word by word; sending lands Lunch, stamped by the clock it started with", () => {
    startTour({ clock: () => START });
    expect(useTour.getState()).toMatchObject({ on: true, step: "talk", startedAt: START });
    listen();
    expect(useTour.getState().words).toBe("Lunch");
    act(() => jest.advanceTimersByTime(WORD_MS));
    expect(useTour.getState().words).toBe("Lunch 12");
    heard(true, null);
    const [lunch] = useTour.getState().rows;
    expect(lunch.row.id).toBe(`${EXAMPLE_PREFIX}1`);
    expect(lunch.row.data).toMatchObject({ item: "Lunch", amount: 12, category: "food" });
    expect(lunch.row.createdAt).toBe(new Date(START + 1000).toISOString());
    expect(useTour.getState().words).toBe("");
    // Said once only: the mic says nothing more on this step.
    heard(true, null);
    expect(useTour.getState().rows).toHaveLength(1);
  });

  test("a thrown-away take lands nothing", () => {
    startTour({ clock: () => START });
    listen();
    heard(false, null);
    expect(useTour.getState().rows).toEqual([]);
  });

  test("tick moves on after the board's wait, with no step up meanwhile; under Reduce Motion at once", () => {
    startTour();
    heard(true, null);
    tick(world({ lunch: 12 }));
    expect(useTour.getState()).toMatchObject({ step: null, next: "fix" });
    // While it waits, another check changes nothing.
    tick(world({ lunch: 12, preview: true }));
    act(() => jest.advanceTimersByTime(GUIDE_WAIT.landed - 1));
    expect(useTour.getState().step).toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(useTour.getState().step).toBe("fix");
    tick(world({ lunch: 12, preview: true }), true);
    expect(useTour.getState().step).toBe("edit");
  });

  test("edit: the preview's Edit says Make it 15 and Lunch becomes RM 15; Undo puts 12 back", () => {
    startTour();
    heard(true, null);
    goTo("edit");
    const id = lunchId(useTour.getState().rows)!;
    useDockTargetStore.setState({ changing: id });
    listen();
    act(() => jest.advanceTimersByTime(2 * WORD_MS));
    expect(useTour.getState().words).toBe("Make it 15");
    heard(true, id);
    expect(useTour.getState().rows[0].row.data.amount).toBe(15);
    undoFix();
    expect(useTour.getState().rows[0].row.data.amount).toBe(12);
    // A change of any other row changes nothing.
    heard(true, "4c1f");
    expect(useTour.getState().rows[0].row.data.amount).toBe(12);
  });

  test("a card step's Next moves on once for a quick double tap", () => {
    let now = START;
    startTour({ clock: () => now });
    goTo("exSpend");
    cardNext();
    cardNext();
    expect(useTour.getState().step).toBe("exCal");
    now += 350;
    cardNext();
    expect(useTour.getState().step).toBe("exSal");
    goTo("talk");
    cardNext();
    expect(useTour.getState().step).toBe("talk");
  });

  test("ending takes Lunch and the words away and mutes taps for 450 ms; left, nothing is muted", () => {
    startTour({ clock: () => START });
    heard(true, null);
    endTour();
    expect(useTour.getState()).toMatchObject({
      on: false,
      step: null,
      rows: [],
      words: "",
      mutedUntil: START + MUTE_MS,
    });
    startTour({ clock: () => START });
    endTour(false);
    expect(useTour.getState().mutedUntil).toBe(0);
  });

  test("its waits end with it: a step due after it ended never shows", () => {
    startTour();
    goTo("ai", GUIDE_WAIT.page);
    endTour(false);
    act(() => jest.advanceTimersByTime(GUIDE_WAIT.page));
    expect(useTour.getState()).toMatchObject({ on: false, step: null });
  });
});

describe("the card steps show the sample, lent for display only", () => {
  test("Expenses' cards get the template sample's data by their key; a card the sample hasn't gets none", () => {
    const comps = [
      { id: "c-1", title: "Spending breakdown", config: { key: "spending_breakdown" } },
      { id: "c-2", title: "Calendar", config: { key: "calendar" } },
      { id: "c-9", title: "Something else", config: { key: "nope" } },
    ] as unknown as AppBundle["components"];
    const lent = lentOverview(comps);
    expect(Object.keys(lent.components).sort()).toEqual(["c-1", "c-2"]);
    expect(lent.components["c-1"].ok).toBe(true);
    expect(lent.components["c-2"].ok).toBe(true);
    // On the sample's own day (Aina's, 15 November 2026), as Expenses' template page draws it.
    expect(lent).toMatchObject({ today: "2026-11-15", filters: [] });
  });
});

describe("seen once per account", () => {
  const me = (over: Partial<Me> = {}) => ({ ...mockMe, ...over });

  test("an existing account (no tourSeenAt) is due once; noted here, it isn't again; another account still is", () => {
    expect(seenDue("tour", me())).toBe(true);
    markSeen("tour", "user-a", new Date("2026-12-06T01:00:00Z"));
    expect(seenDue("tour", me())).toBe(false);
    expect(seenHere("tour", "user-a")).toBe("2026-12-06T01:00:00.000Z");
    markSeen("tour", "user-a", new Date("2026-12-07T01:00:00Z"));
    expect(seenHere("tour", "user-a")).toBe("2026-12-06T01:00:00.000Z");
    expect(seenDue("tour", me({ user: user("user-b") }))).toBe(true);
    expect(seenDue("expensesOffer", me())).toBe(true);
  });

  test("seen on the account (another device) or a read-only session: not due", () => {
    expect(seenDue("tour", me({ tourSeenAt: "2026-12-05T00:00:00.000Z" }))).toBe(false);
    expect(seenDue("expensesOffer", me({ expensesOfferedAt: OFFERED }))).toBe(false);
    expect(seenDue("tour", me({ readOnly: true }))).toBe(false);
    expect(seenDue("tour", undefined)).toBe(false);
  });

  test("seen here but not on the account is sent, once at a time, to POST /api/me/tour", async () => {
    markSeen("tour", "user-c");
    const meC = me({ user: user("user-c") });
    expect(seenUnsent("tour", meC)).toBe(true);
    const [a, b] = [sendSeen("tour", "user-c"), sendSeen("tour", "user-c")];
    expect(a).toBe(b);
    await expect(a).resolves.toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/me\/tour$/);
  });
});

describe("nothing reaches the server", () => {
  test("example ids are marked, and a request naming one is refused on the phone, never sent", async () => {
    expect(isExampleId(`${EXAMPLE_PREFIX}1`)).toBe(true);
    expect(isExampleId("4c1f")).toBe(false);
    expect(namesExample(`/api/records/${EXAMPLE_PREFIX}1`)).toBe(true);
    expect(namesExample("/api/apps/example-budget")).toBe(false);
    expect(namesExample("/api/collections/c1/records/delete", JSON.stringify({ ids: [`${EXAMPLE_PREFIX}1`] }))).toBe(
      true,
    );
    await expect(apiFetch(`/api/records/${EXAMPLE_PREFIX}1`, { method: "PATCH", body: "{}" })).rejects.toThrow(
      EXAMPLE_ONLY,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("Lunch's preview finds it on the phone, without a read", () => {
    startTour();
    heard(true, null);
    const id = lunchId(useTour.getState().rows)!;
    const { result } = renderHook(() => useRecordRow("c-exp", id), { wrapper: wrapper() });
    expect(result.current.row?.data).toMatchObject({ item: "Lunch", amount: 12 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("the guide over Home", () => {
  const MIC = { x: 163, y: 760, width: 64, height: 64 };
  const poll = async (n = 1) => {
    for (let i = 0; i < n; i++) await act(async () => jest.advanceTimersByTime(POLL_MS));
  };

  test("its first bubble by the mic, the scrim cut out round it, the rest frozen; Skip ends it, seen, and mutes taps", async () => {
    const measure = jest.spyOn(spots, "measureSpots").mockImplementation(async () => MIC);
    render(<TourHost />, { wrapper: wrapper() });
    expect(useTour.getState()).toMatchObject({ on: true, step: "talk" });
    await poll(2);
    expect(measure).toHaveBeenCalledWith(["mic"]);
    // Four still views round the mic take every touch outside it.
    const blocks = [0, 1, 2, 3].map((i) => screen.getByTestId(`tour-block-${i}`, { includeHiddenElements: true }));
    const flat = blocks.map((b) => Object.assign({}, ...[b.props.style].flat(Infinity)));
    expect(flat[0]).toMatchObject({ top: 0, height: 760 });
    expect(flat[1]).toMatchObject({ top: 824 });
    expect(flat[2]).toMatchObject({ left: 0, width: 163, top: 760, height: 64 });
    expect(flat[3]).toMatchObject({ left: 227, top: 760, height: 64 });
    for (const b of blocks) expect(b.props.onStartShouldSetResponder()).toBe(true);
    // The Messenger-blue bubble, its words and the words to say.
    const bubble = screen.getByTestId("tour-bubble");
    fireEvent(bubble, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 240, height: 44 } } });
    expect(screen.getByTestId("tour-words")).toHaveTextContent("Hold the mic and say “Lunch 12”");
    expect(screen.getByTestId("tour-bubble")).toHaveStyle({ left: 75, top: 708 });
    expect(screen.getByTestId("tour-bubble-fill")).toHaveStyle({ backgroundColor: "#0084ff", borderRadius: 20 });
    // The guide's own scrim (.66 light, .74 dark) over the whole window (jest's is 750 × 1334), the mic cut out round.
    expect(GUIDE_LOOK).toEqual({ light: { scrim: "rgba(10, 10, 12, 0.66)" }, dark: { scrim: "rgba(0, 0, 0, 0.74)" } });
    expect(screen.getByTestId("tour-scrim").props.d).toBe(
      "M0 0H750V1334H0ZM195 760H195A32 32 0 0 1 227 792V792A32 32 0 0 1 195 824H195A32 32 0 0 1 163 792V792A32 32 0 0 1 195 760Z",
    );
    // Skip ends it on Home: Lunch gone, seen here and on the account, and for 450 ms a tap reaches nothing.
    await act(async () => fireEvent.press(screen.getByTestId("tour-skip")));
    expect(useTour.getState().on).toBe(false);
    expect(seenHere("tour", "user-a")).not.toBeNull();
    expect(fetchSpy.mock.calls.filter(([u]) => u.endsWith("/api/me/tour"))).toHaveLength(1);
    expect(screen.getByTestId("tour-mute").props.onStartShouldSetResponder()).toBe(true);
    await act(async () => jest.advanceTimersByTime(MUTE_MS));
    expect(screen.queryByTestId("tour-mute")).toBeNull();
  });

  test("the mic at work on the first step: the layer steps aside; Lunch landed, it waits, then Tap Lunch", async () => {
    jest.spyOn(spots, "measureSpots").mockImplementation(async () => MIC);
    render(<TourHost />, { wrapper: wrapper() });
    await poll(2);
    act(() => useDockStore.setState({ phase: "recording" }));
    expect(screen.getByTestId("tour-root").props.pointerEvents).toBe("none");
    act(() => {
      heard(true, null);
      useDockStore.setState({ phase: "idle" });
    });
    await poll();
    expect(useTour.getState()).toMatchObject({ step: null, next: "fix" });
    await act(async () => jest.advanceTimersByTime(GUIDE_WAIT.landed));
    expect(useTour.getState().step).toBe("fix");
  });
});

describe("the guide's later steps", () => {
  const poll = async (n = 1) => {
    for (let i = 0; i < n; i++) await act(async () => jest.advanceTimersByTime(POLL_MS));
  };
  const at = (step: Parameters<typeof goTo>[0]) => {
    startTour();
    heard(true, null);
    goTo(step);
  };

  test("a card step: its card brought into view and cut out in its section, marked Example; a tap anywhere moves on", async () => {
    mockPath = "/apps/expenses";
    useHomeStore.setState({ focused: false });
    const card = { x: 20, y: 200, width: 350, height: 300 };
    const measure = jest.spyOn(spots, "measureSpots").mockImplementation(async () => card);
    const show = jest.spyOn(spots, "showSpot");
    at("exSpend");
    render(<TourHost />, { wrapper: wrapper() });
    await poll(3);
    expect(show).toHaveBeenCalledWith("card:spending_breakdown");
    expect(measure).toHaveBeenCalledWith(["card:spending_breakdown"]);
    expect(screen.getByTestId("tour-words")).toHaveTextContent("See where your money goes.");
    expect(screen.getByTestId("tour-next")).toHaveTextContent("Next");
    expect(screen.getByTestId("tour-example")).toHaveTextContent("Example");
    // The section: the screen's width, from under the card's hairline to 16 below it.
    expect(screen.getByTestId("tour-scrim").props.d).toContain(
      "M0 201H750A0 0 0 0 1 750 201V516A0 0 0 0 1 750 516H0A0 0 0 0 1 0 516V201A0 0 0 0 1 0 201Z",
    );
    fireEvent(screen.getByTestId("tour-catch", { includeHiddenElements: true }), "responderRelease");
    expect(useTour.getState().step).toBe("exCal");
    expect(screen.getByTestId("tour-skip")).toBeOnTheScreen();
  });

  test("the last bubble on Connected AIs: no Skip; a tap elsewhere ends it there, Back to Home ends it on Home", async () => {
    mockPath = "/settings/connected-ais";
    useHomeStore.setState({ focused: false });
    jest.spyOn(spots, "measureSpots").mockImplementation(async () => ({ x: 16, y: 200, width: 358, height: 400 }));
    at("here");
    const view = render(<TourHost />, { wrapper: wrapper() });
    await poll(2);
    expect(screen.getByTestId("tour-words")).toHaveTextContent("Connect Claude or ChatGPT here anytime.");
    expect(screen.queryByTestId("tour-skip")).toBeNull();
    fireEvent(screen.getByTestId("tour-block-0", { includeHiddenElements: true }), "responderRelease");
    expect(useTour.getState().on).toBe(false);
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    view.unmount();
    at("here");
    render(<TourHost />, { wrapper: wrapper() });
    await poll(2);
    await act(async () => fireEvent.press(screen.getByTestId("tour-done")));
    expect(useTour.getState().on).toBe(false);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith("/apps");
  });
});

describe("the Set up Expenses popup", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const serve = async (url: string) => {
    if (url.endsWith("/api/templates/personal-finance/setup")) return json(201, { slug: "expenses", name: "Expenses" });
    if (url.endsWith("/api/templates/personal-finance"))
      return json(200, { template: { slug: "personal-finance", spec: EXPENSES_V2 }, warnings: [], yours: null });
    if (url.endsWith("/api/apps")) return json(200, APPS);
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
    fetchSpy.mockImplementation(serve);
  });
  afterEach(() => {
    fetchSpy.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
  });

  test("an account without Expenses is offered it over Home before the guide", async () => {
    mockMe = { ...mockMe, user: user("user-d") };
    renderNew();
    await settle();
    const popup = screen.getByTestId("expenses-offer");
    expect(popup.props.accessibilityLabel).toBe("Set up Expenses");
    expect(within(screen.getByTestId("expenses-offer-poster")).getByText("Example")).toBeOnTheScreen();
    expect(useTour.getState().on).toBe(false);
  });

  test("never for an account with Expenses (the guide comes at once); offered and still without it, no guide", async () => {
    mockMe = { ...mockMe, user: user("user-e") };
    const withExpenses = render(<TourHost />, { wrapper: wrapper() });
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState()).toMatchObject({ on: true, step: "talk" });
    withExpenses.unmount();
    endTour(false);
    mockMe = { ...mockMe, user: user("user-f"), expensesOfferedAt: OFFERED };
    renderNew();
    await settle();
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState().on).toBe(false);
  });

  test("Later makes Expenses with EXPENSES_LATER, notes the answer, then the guide starts", async () => {
    mockMe = { ...mockMe, user: user("user-g") };
    renderNew();
    await settle();
    await act(async () => fireEvent.press(screen.getByTestId("expenses-offer-later")));
    await settle();
    const [setup] = calls("/api/templates/personal-finance/setup");
    expect(JSON.parse(String(setup[1]?.body)).answers).toEqual(EXPENSES_LATER);
    expect(seenHere("expensesOffer", "user-g")).not.toBeNull();
    expect(screen.queryByTestId("expenses-offer")).toBeNull();
    expect(useTour.getState()).toMatchObject({ on: true, step: "talk" });
  });
});
