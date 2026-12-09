// An entry a card opens by its id (a calendar day's spent rows): its table's drawer, which finds it in the table's cached
// reads, else reads it by its id, in the shape of its preview meanwhile, and says it's gone when the server has no such
// entry. A spend and a money-in row open as their preview first (`poc.html` entry-view, round 45): a white card with
// Expenses' badge and Close on top (round 81); under it what and how much, its note, then one badge (round 97: a
// spend's category, money in's "Money in"), the rest under "View info" at the foot's trailing end; Expand opens its page
// (round 96); a row the app added keeps its read-only sheet with "It was a different amount".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CommandFacts } from "@storelah/shared/money/commands";
import { appConfigOf } from "@storelah/shared/templates/spec";

import { EntryDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { ApiFailure } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));
// On the app's own page; a preview's Expand opens the row's page over it (round 96, DrawerShell `page`).
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  usePathname: () => "/apps/expenses",
}));
jest.mock("@/lib/now", () => ({ useNow: () => "2026-11-15T09:41" }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const { ainaCommands } = require("../../../../packages/shared/test/money-fixtures") as {
  ainaCommands: () => CommandFacts;
};

const SLUG = "expenses";
const bundle = {
  app: { slug: SLUG, name: "Expenses", config: appConfigOf(EXPENSES_V2), templateSlug: "personal-finance" },
  today: "2026-11-15",
  components: [],
  collections: EXPENSES_V2.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: c.write ?? "open",
    signedFieldKey: c.signedField ?? null,
    dateFieldKey: "date",
    fields: c.fields,
  })),
} as unknown as AppBundle;

const spend = (id: string, item: string) => ({
  id,
  seq: 1,
  source: "voice",
  data: { item, amount: 32, category: "food", date: "2026-11-05" },
  // 12 pm in Kuala Lumpur.
  createdAt: "2026-11-05T04:00:00.000Z",
  updatedAt: "2026-11-05T04:00:00.000Z",
});
const moneyIn = (id: string, source: "voice" | "app") => ({
  id,
  seq: 2,
  source,
  data: { source: source === "app" ? "Salary" : "Tutoring", amount: 300, date: "2026-11-10" },
  createdAt: "2026-11-10T02:00:00.000Z",
  updatedAt: "2026-11-10T02:00:00.000Z",
});

/** Spending with one page read (Roti, unless `first`); any other entry is read by its id: GrabFood McD, or none. */
function draw(id: string, table = "expenses", first: object = spend("e1", "Roti")) {
  mockApiFetch.mockImplementation(async (path: string) => {
    if (path.endsWith(`/apps/${SLUG}`)) return bundle;
    if (path.endsWith("/money")) return { facts: ainaCommands() };
    if (path === "/api/records/e9") return { collectionId: "col-expenses", row: spend("e9", "GrabFood McD") };
    throw new ApiFailure(404, "error", "Entry not found");
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(qk.app(SLUG), bundle);
  client.setQueryData(qk.collectionRows("col-expenses"), {
    pages: [{ rows: [first], nextCursor: "next" }],
    pageParams: [null],
  });
  client.setQueryData(qk.collectionRows("col-income"), {
    pages: [{ rows: [moneyIn("m1", "voice"), moneyIn("m2", "app")], nextCursor: null }],
    pageParams: [null],
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <EntryDrawer bundle={bundle} table={table} target={{ kind: "row", id }} onClose={() => {}} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** What was read to find the entry: its table's pages or the entry itself. */
const reads = () =>
  mockApiFetch.mock.calls
    .map(([path]) => String(path))
    .filter((p) => p.includes("/rows") || p.startsWith("/api/records/"));

test("an entry a page read already holds opens at once as its preview, with nothing more read", async () => {
  draw("e1");
  expect(screen.getByTestId("row-preview")).toBeTruthy();
  // The top row holds only the app's badge and Close; the values are under it.
  expect(screen.getByTestId("row-preview-app")).toHaveTextContent("Expenses");
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Roti");
  expect(screen.getByTestId("row-preview-amount")).toHaveTextContent("RM 32.00");
  // One badge (round 97), only its words: its category; the day it was spent is under View info. No tick on a spend.
  const badges = within(screen.getByTestId("row-preview-badges"));
  expect(badges.getAllByText(/./).map((t) => t.props.children)).toEqual(["Food"]);
  expect(screen.getByLabelText("Category, Food")).toBeTruthy();
  expect(screen.queryByText("Thu 5 Nov")).toBeNull();
  expect(screen.queryByLabelText("Mark done")).toBeNull();
  // View info is the foot's trailing end, beside Edit by voice (round 97), and folds the day and when it was last
  // edited, as "Label: words"; nothing says where it's saved.
  expect(within(screen.getByTestId("row-preview-foot")).getByTestId("row-preview-more")).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId("row-preview-more").props.style)).toMatchObject({ marginLeft: "auto" });
  fireEvent.press(screen.getByText("View info"));
  expect(screen.queryByText(/Saved in/)).toBeNull();
  expect(screen.getByText("Day: Thu 5 Nov")).toBeTruthy();
  // A time she can't change, relative to now (R44 §3): more than six days ago, its date and time.
  expect(screen.getByText("Last edited: 5 Nov, 12:00 pm")).toBeTruthy();
  // Expand opens its page (round 96): the app's name beside Back, its form, Cancel and Done at its foot.
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  expect(screen.getByTestId("row-sheet-page")).toBeTruthy();
  expect(screen.getByTestId("row-page-head")).toHaveTextContent("Expenses");
  expect(screen.getByDisplayValue("Roti")).toBeTruthy();
  expect(reads()).toEqual([]);
});

test("a spend's Note reads as plain words under its name, with no label, and is typed in that place in Edit", async () => {
  const lunch = spend("e1", "Chicken rice");
  draw("e1", "expenses", { ...lunch, data: { ...lunch.data, notes: "With Wei" } });
  expect(screen.getByTestId("preview-Note")).toHaveTextContent("With Wei");
  expect(StyleSheet.flatten(screen.getByTestId("preview-Note").props.style)).toMatchObject({
    fontSize: 16,
    lineHeight: 22,
  });
  expect(screen.queryByText("Note")).toBeNull();
  // Edited in place (board v103): no labels; the note in its own place, under the title and the amount.
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  expect(screen.queryByText(/^(What|Amount|Note|Category)$/, { includeHiddenElements: true })).toBeNull();
  expect(screen.getByTestId("row-item").props.value).toBe("Chicken rice");
  expect(screen.getByTestId("row-amount").props.value).toBe("32.00");
  // Board v127 `ipEntry`: one amount, as the preview writes it: "RM" and its space (no-break, as the board's `&nbsp;`)
  // right up against the field, which fits its digits (12 of in-place padding and 2 spare before them, no floor).
  const amountField = screen.getByTestId("row-amount");
  expect(screen.getByText("RM\u00a0", { normalizer: (t) => t })).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId("row-amount-wrap").props.style).gap).toBeUndefined();
  const amountLook = StyleSheet.flatten(amountField.props.style);
  expect(amountLook).toMatchObject({ paddingLeft: 8, paddingHorizontal: 6, marginHorizontal: -6 });
  expect(amountLook).toMatchObject({ textAlign: "right", fontVariant: ["tabular-nums"] });
  expect(amountLook.minWidth).toBeUndefined();
  expect(screen.getByTestId("row-notes").props.value).toBe("With Wei");
  expect(screen.getByTestId("row-notes").props.placeholder).toBe("Add a note");
  screen.unmount();
  // Roti has none: no note line.
  draw("e1");
  expect(screen.queryByTestId("preview-Note")).toBeNull();
});

test("one no page holds waits in the preview's shape, then opens after one read by its id, however deep in the table", async () => {
  draw("e9");
  expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  // The top row is there at once, with the badge and Close; only the row is a skeleton.
  expect(screen.getByText("Expenses")).toBeTruthy();
  expect(screen.getByTestId("row-drawer-loading-close")).toBeTruthy();
  expect(await screen.findByTestId("row-preview")).toBeTruthy();
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("GrabFood McD");
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
  expect(reads()).toEqual(["/api/records/e9"]);
});

test("money in's one badge says what it is, Money in; View info folds its day, who added it and when", async () => {
  draw("m1", "income");
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Tutoring");
  expect(screen.getByTestId("row-preview-amount")).toHaveTextContent("RM 300.00");
  // Round 97: money in has no category, so its one badge is "Money in" (VoiceOver hears it once).
  const badges = within(screen.getByTestId("row-preview-badges"));
  expect(badges.getAllByText(/./).map((t) => t.props.children)).toEqual(["Money in"]);
  expect(screen.getByLabelText("Money in")).toBeTruthy();
  fireEvent.press(screen.getByText("View info"));
  // The day only, as the board's dayWordY, not Data's "10 Nov 2026".
  expect(screen.getByText("Day: Tue 10 Nov")).toBeTruthy();
  expect(screen.getByText("Added by: You")).toBeTruthy();
  expect(screen.queryByText(/Saved in/)).toBeNull();
  // Its page keeps the badge as it is (it changes nothing); its day is changed under View info.
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  expect(screen.getByTestId("row-page-head")).toHaveTextContent("Expenses");
  expect(within(screen.getByTestId("row-edit-badges")).getByText("Money in")).toBeTruthy();
  expect(screen.getByLabelText("Day, Tue 10 Nov")).toBeTruthy();
});

test("a row the app added keeps its read-only sheet, with It was a different amount", async () => {
  draw("m2", "income");
  await waitFor(() => expect(screen.getByTestId("row-different")).toBeTruthy());
  expect(screen.queryByTestId("row-preview")).toBeNull();
});

test("an entry the server has none of says it's gone", async () => {
  draw("gone");
  expect(await screen.findByTestId("row-drawer-missing")).toHaveTextContent("This row is not here any more.");
});

test("a spend with no category opens Edit with none and saves none, never the new spend's Food", async () => {
  const bare = spend("e1", "Roti");
  draw("e1", "expenses", { ...bare, data: { item: "Roti", amount: 32, date: "2026-11-05" } });
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  // Category's column says nothing of an empty value (To-do's Priority reads Normal; a spend's category reads none).
  expect(screen.getByTestId("row-category").props.accessibilityLabel).toBe("Category, None");
  expect(within(screen.getByTestId("row-category")).queryByText("Food")).toBeNull();
  const patch = jest.fn(async (_path: string, _body: unknown) => ({ ok: true, id: "e1" }));
  const read = mockApiFetch.getMockImplementation()!;
  mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) =>
    init?.method === "PATCH" ? patch(path, JSON.parse(String(init.body))) : read(path),
  );
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(patch).toHaveBeenCalled());
  // Sent empty, which the server stores as none.
  expect(patch).toHaveBeenCalledWith("/api/records/e1", { data: { item: "Roti", amount: 32, category: "" } });
});

test("Edit spend's Category is its badge: its menu ticks Food, and the pick is what's saved", async () => {
  draw("e1");
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  expect(screen.getByLabelText("Category, Food")).toBeTruthy();
  // The badge holds only the value (board v103 `.dd-row` in `.sv-ip`); the day's badge is under View info (round 97).
  expect(within(screen.getByTestId("row-category")).getByText("Food")).toBeTruthy();
  expect(within(screen.getByTestId("row-edit-badges")).queryByTestId("row-date")).toBeNull();
  fireEvent.press(screen.getByTestId("row-edit-more"));
  expect(within(screen.getByTestId("row-info-Day")).getByText("Day:")).toBeTruthy();
  expect(screen.getByLabelText("Day, Thu 5 Nov")).toBeTruthy();
  // No chips: the choices are in the pull-down only.
  expect(screen.queryByText("Transport")).toBeNull();
  fireEvent.press(screen.getByTestId("row-category"));
  expect(screen.getByTestId("row-category-menu-food").props.accessibilityState).toMatchObject({ checked: true });
  fireEvent.press(screen.getByTestId("row-category-menu-transport"));
  expect(screen.queryByTestId("row-category-menu")).toBeNull();
  expect(screen.getByLabelText("Category, Transport")).toBeTruthy();
  const patch = jest.fn(async (_path: string, _body: unknown) => ({ ok: true, id: "e1" }));
  const read = mockApiFetch.getMockImplementation()!;
  mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) =>
    init?.method === "PATCH" ? patch(path, JSON.parse(String(init.body))) : read(path),
  );
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(patch).toHaveBeenCalled());
  expect(patch).toHaveBeenCalledWith("/api/records/e1", {
    data: { item: "Roti", amount: 32, category: "transport" },
  });
});

test("a spend's day picks only today or earlier, back to the first pay month's start (round 93, the board's popup)", async () => {
  draw("e1");
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  fireEvent.press(screen.getByTestId("row-edit-more"));
  fireEvent.press(screen.getByTestId("row-date"));
  const day = (d: string) => screen.getByTestId(`row-date-calendar-${d}`);
  expect(screen.getByTestId("row-date-calendar-month")).toHaveTextContent("November 2026");
  // Today's the last day it takes: tomorrow is greyed and does nothing, and › doesn't go past today's month.
  expect(day("2026-11-15").props.accessibilityState).toMatchObject({ disabled: false });
  expect(day("2026-11-16").props.accessibilityState).toMatchObject({ disabled: true });
  fireEvent.press(day("2026-11-16"));
  expect(screen.getByTestId("row-date-calendar")).toBeTruthy();
  expect(screen.getByTestId("row-date-calendar-later").props.accessibilityState).toMatchObject({ disabled: true });
  // Back to Aina's first pay month, from 25 June: nothing before it, and ‹ stops there.
  for (let i = 0; i < 5; i++) fireEvent.press(screen.getByTestId("row-date-calendar-earlier"));
  expect(screen.getByTestId("row-date-calendar-month")).toHaveTextContent("June 2026");
  await waitFor(() => expect(day("2026-06-24").props.accessibilityState).toMatchObject({ disabled: true }));
  expect(day("2026-06-25").props.accessibilityState).toMatchObject({ disabled: false });
  expect(screen.getByTestId("row-date-calendar-earlier").props.accessibilityState).toMatchObject({ disabled: true });
  fireEvent.press(day("2026-06-25"));
  expect(screen.queryByTestId("row-date-calendar")).toBeNull();
  expect(screen.getByLabelText("Day, Thu 25 Jun")).toBeTruthy();
});

test("the add form filled with a whole spoken sentence keeps all of it, and Save says it runs past What's limit", async () => {
  draw("e1");
  const said = "Blood pressure 120 over 80 this morning";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(qk.app(SLUG), bundle);
  screen.unmount();
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <EntryDrawer
          bundle={bundle}
          table="expenses"
          target={{ kind: "add", preset: { item: said } }}
          onClose={() => {}}
        />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  // Never cut: the field holds the whole sentence (its limit is never shorter than what it was filled with).
  expect(screen.getByTestId("row-item").props.value).toBe(said);
  expect(screen.getByTestId("row-item").props.maxLength).toBe(said.length);
  fireEvent.changeText(screen.getByTestId("row-amount"), "12");
  const posted = jest.fn();
  const read = mockApiFetch.getMockImplementation()!;
  mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) =>
    init?.method === "POST" ? posted(path) : read(path),
  );
  fireEvent.press(screen.getByTestId("row-save"));
  expect(screen.getByTestId("row-hint")).toHaveTextContent("Keep it to 32 characters.");
  expect(posted).not.toHaveBeenCalled();
});
