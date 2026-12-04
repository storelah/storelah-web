// What the dock does once a capture ends in something other than an entry added (features/capture/CaptureEndings.tsx):
// words that fit no app ask "Where should this go?" and open that app's add form holding them; a spoken change says
// "Changed" on the undo ring (the values from before sent back), and opens its entry when the dock mic heard it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import type { ChangedEntry } from "@storelah/shared/capture/held-reason";
import type { ChangeOpening } from "@storelah/shared/money/draft";

import {
  CaptureEndings,
  endingOf,
  heardToast,
  lockedPrefill,
  resetCaptureEndings,
} from "@/features/capture/CaptureEndings";
import { useChangeWash } from "@/features/capture/change-wash";
import { NOT_SAVED } from "@/features/capture/WhereSheet";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { useUndo } from "@/features/shell/UndoRing";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready", me: { user: { id: "user-a" } } }) }));
const mockApps = [
  { slug: "todo", name: "To-do", collections: [{ key: "personal" }] },
  { slug: "expenses", name: "Expenses", collections: [{ key: "expenses" }] },
  { slug: "notes", name: "Notes", collections: [{ key: "notes" }] },
];
const mockBundle = {
  app: {
    slug: "expenses",
    name: "Expenses",
    templateSlug: "expenses",
    config: { tables: { expenses: { add: { fields: [{ field: "item" }, { field: "amount" }] } } } },
  },
  collections: [{ id: "col-exp", key: "expenses" }],
};
jest.mock("@/lib/api/queries/apps", () => ({
  useApps: () => ({ data: { apps: mockApps } }),
  useAppBundle: (slug: string) => ({ data: slug ? mockBundle : undefined, isError: false }),
}));
jest.mock("@/features/home/up-next", () => ({
  listsTodos: (a: { slug: string }) => a.slug === "todo",
  runsEngine: (a: { slug: string }) => a.slug === "expenses",
}));
jest.mock("@/features/home/today", () => ({
  homeEntries: ({ app }: { app: { slug: string } }) => (app.slug === "expenses" ? { table: "expenses" } : null),
}));
jest.mock("@storelah/shared/templates/data-view", () => ({
  tableDataOf: (config: { tables: Record<string, unknown> }) => config.tables,
}));
const mockUpdate = jest.fn(async () => ({ ok: true }));
jest.mock("@/lib/api/queries/records", () => ({ useUpdateRecord: () => ({ mutateAsync: mockUpdate }) }));
jest.mock("@/lib/api/queries/money", () => ({ useMoneyFacts: () => ({ data: undefined, isError: false }) }));
const mockDrawer = jest.fn();
const mockEntry = jest.fn();
jest.mock("@/features/record/RowDrawer", () => ({
  RowDrawer: (props: unknown) => {
    mockDrawer(props);
    return null;
  },
  EntryDrawer: (props: unknown) => {
    mockEntry(props);
    return null;
  },
}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
function Wrapper({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
}

const WORDS = "Blood pressure 120 over 80 this morning";
const noPlace = (over: Partial<CaptureCard> = {}): CaptureCard =>
  ({
    key: "k1",
    kind: "voice",
    heard: WORDS,
    state: "failed",
    createdAt: 1,
    captureId: "cap-1",
    result: { capture: { status: "failed", decision: { noPlace: true }, transcript: WORDS }, outcome: "no_place" },
    ...over,
  }) as unknown as CaptureCard;
const change = {
  recordId: "rec-1",
  name: "Chicken rice",
  collectionId: "col-exp",
  table: "Expenses",
  app: "Expenses",
  appSlug: "expenses",
  before: { amount: 12 },
  after: { amount: 15 },
};
const changed = (over: Partial<CaptureCard> = {}): CaptureCard =>
  ({
    key: "k2",
    kind: "voice",
    heard: "change the chicken rice to 15",
    state: "filed",
    createdAt: 1,
    captureId: "cap-2",
    result: {
      capture: { status: "saved", decision: { changed: { ...change, applied: true } } },
      outcome: "changed",
      changed: { ...change, applied: true },
    },
    ...over,
  }) as unknown as CaptureCard;

afterEach(() => {
  resetCaptureEndings();
  useFlowToast.getState().clear();
  useUndo.setState({ offer: null, told: false });
  useChangeWash.getState().set(null);
  mockDrawer.mockClear();
  mockEntry.mockClear();
  mockUpdate.mockClear();
  jest.useRealTimers();
});

describe("Fits no app", () => {
  it("drops the card and asks where it goes, one row per app with an add form, the words as its sub line", () => {
    const onDismiss = jest.fn();
    render(<CaptureEndings cards={[noPlace()]} onDismiss={onDismiss} />, { wrapper: Wrapper });
    expect(onDismiss).toHaveBeenCalledWith("k1");
    expect(screen.getByText("Where should this go?")).toBeOnTheScreen();
    expect(screen.getByText(WORDS)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "To-do" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Expenses" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Notes" })).toBeNull();
  });

  it("says Not saved when it is closed", () => {
    render(<CaptureEndings cards={[noPlace()]} onDismiss={() => {}} />, { wrapper: Wrapper });
    fireEvent.press(screen.getByTestId("where-sheet-close"));
    expect(useFlowToast.getState().message).toBe(NOT_SAVED);
    expect(screen.queryByText("Where should this go?")).toBeNull();
  });

  it("opens the picked app's add form holding the whole sentence; closed unsaved, it says Not saved", () => {
    jest.useFakeTimers();
    render(<CaptureEndings cards={[noPlace()]} onDismiss={() => {}} />, { wrapper: Wrapper });
    fireEvent.press(screen.getByRole("button", { name: "Expenses" }));
    const props = mockDrawer.mock.calls.at(-1)![0] as { target: unknown; onClose: () => void; onAdded: () => void };
    expect(props.target).toEqual({ kind: "add", preset: { item: WORDS } });
    act(() => props.onClose());
    act(() => jest.runAllTimers());
    expect(useFlowToast.getState().message).toBe(NOT_SAVED);
  });

  it("goes back to the choice when the picked app no longer has that table, never leaving nothing drawn", () => {
    // To-do adds to its first list, "personal"; the bundle that came holds no such table.
    render(<CaptureEndings cards={[noPlace()]} onDismiss={() => {}} />, { wrapper: Wrapper });
    fireEvent.press(screen.getByRole("button", { name: "To-do" }));
    expect(mockDrawer).not.toHaveBeenCalled();
    expect(screen.getByText("Where should this go?")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Expenses" })).toBeOnTheScreen();
  });

  it("says nothing more once the form saved (the form says Saved itself)", () => {
    jest.useFakeTimers();
    render(<CaptureEndings cards={[noPlace()]} onDismiss={() => {}} />, { wrapper: Wrapper });
    fireEvent.press(screen.getByRole("button", { name: "Expenses" }));
    const props = mockDrawer.mock.calls.at(-1)![0] as { onClose: () => void; onAdded: () => void };
    act(() => {
      props.onClose();
      props.onAdded();
    });
    act(() => jest.runAllTimers());
    expect(useFlowToast.getState().message).toBeNull();
  });

  it("never acts on a capture reported late", () => {
    expect(endingOf(noPlace({ late: true }))).toBeNull();
    render(<CaptureEndings cards={[noPlace({ late: true })]} onDismiss={() => {}} />, { wrapper: Wrapper });
    expect(screen.queryByText("Where should this go?")).toBeNull();
  });
});

describe("a change made by voice", () => {
  it("from a preview: washes what it moved and offers Undo Changed, which sends the values from before back", () => {
    render(<CaptureEndings cards={[changed({ recordId: "rec-1" })]} onDismiss={() => {}} />, { wrapper: Wrapper });
    expect(useChangeWash.getState().mark).toMatchObject({ recordId: "rec-1", before: { amount: 12 } });
    expect(useUndo.getState().offer?.what).toBe("Changed");
    expect(useFlowToast.getState().message).toBeNull();
    // The preview is open already: nothing more opens.
    expect(mockEntry).not.toHaveBeenCalled();
    act(() => useUndo.getState().take());
    expect(mockUpdate).toHaveBeenCalledWith({ id: "rec-1", collectionId: "col-exp", data: { amount: 12 } });
  });

  it("heard by the dock mic: the entry's preview opens over the page", () => {
    render(<CaptureEndings cards={[changed()]} onDismiss={() => {}} />, { wrapper: Wrapper });
    expect(mockEntry).toHaveBeenCalled();
    expect((mockEntry.mock.calls.at(-1)![0] as { table: string; target: unknown }).table).toBe("expenses");
    expect((mockEntry.mock.calls.at(-1)![0] as { target: unknown }).target).toEqual({ kind: "row", id: "rec-1" });
  });
});

describe("a change aimed at a locked number", () => {
  const rent = { id: "row-rent", what: "Rent", amount: 75_000, day: 1, from: "2026-10-25", until: null };
  const oldRent = { id: "row-rent-old", what: "rent", amount: 70_000, day: 1, from: "2026-01-25", until: "2026-10-24" };
  const facts = { commitments: [oldRent, rent] } as unknown as Parameters<typeof lockedPrefill>[1];
  const base: ChangeOpening = {
    moneyIn: 330_000,
    save: 25_400,
    commits: [
      { what: "Rent", amount: 75_000, day: 1, until: null },
      { what: "Phone", amount: 10_000, day: 10, until: null },
    ],
  };
  const heard = (after: Record<string, unknown>, recordId = "row-rent"): ChangedEntry => ({
    recordId,
    name: "House",
    collectionId: "col-c",
    table: "Commitments",
    app: "Expenses",
    appSlug: "expenses",
    before: {},
    after,
    applied: false,
  });

  it("finds the commitment by its row's id, never its name, and fills in its amount, day and end", () => {
    const fill = lockedPrefill(heard({ amount: 900, day: "5", until: "2027-03-24" }), facts, base, "commits");
    expect(fill.filled).toBe(true);
    expect(fill.commits).toEqual([
      { what: "Rent", amount: 90_000, day: 5, until: "2027-03-24" },
      { what: "Phone", amount: 10_000, day: 10, until: null },
    ]);
  });

  it("opens its When on the pay month it was heard to start from", () => {
    expect(lockedPrefill(heard({ amount: 900, from: "2026-12-25" }), facts, base, "commits")).toMatchObject({
      when: "2026-12-25",
      filled: true,
    });
    expect(lockedPrefill(heard({ save: 600.5, from: "2027-01-25" }), facts, base, "save")).toEqual({
      save: 60_050,
      when: "2027-01-25",
      filled: true,
    });
  });

  it("fills in nothing for a row it can't find or a value with no place, and the toast says what was heard", () => {
    expect(lockedPrefill(heard({ amount: 900 }, "row-gone"), facts, base, "commits")).toEqual({ filled: false });
    expect(lockedPrefill(heard({ what: "Mortgage" }), facts, base, "commits")).toEqual({ filled: false });
    expect(lockedPrefill(heard({ keep: 30 }), facts, base, "save")).toEqual({ filled: false });
    expect(heardToast("my house payment is mortgage now")).toBe(
      "Heard “my house payment is mortgage now”. Fill it in here.",
    );
  });
});
