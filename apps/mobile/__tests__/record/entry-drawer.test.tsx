// An entry a card opens by its id (a calendar day's spent rows): its table's drawer, which finds it in the table's cached
// reads, else reads it by its id, in the shape of its preview meanwhile, and says it's gone when the server has no such
// entry. A spend and a money-in row open as their preview first (`poc.html` v70 entry-view): Expenses' band with what
// and how much, When and Category or Date under it, the rest under "Show more", and Edit for the form; a row the app
// added keeps its read-only sheet with "It was a different amount".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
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
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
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
  expect(screen.getByText("Expenses")).toBeTruthy();
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Roti");
  expect(screen.getByTestId("row-preview-amount")).toHaveTextContent("RM 32.00");
  // What matters: when it was spent, at the time it was added, and its category; no tick on a spend.
  expect(screen.getByLabelText("When, Thu 5 Nov, 12.00 pm")).toBeTruthy();
  expect(screen.getByLabelText("Category, Food")).toBeTruthy();
  expect(screen.queryByLabelText("Mark done")).toBeNull();
  fireEvent.press(screen.getByText("Show more"));
  expect(screen.getByLabelText("Saved in, Expenses › Spending")).toBeTruthy();
  // A time she can't change, relative to now (R44 §3): more than six days ago, its date and time.
  expect(screen.getByLabelText("Last edited, 5 Nov, 12:00 pm")).toBeTruthy();
  // Edit swaps the form in.
  fireEvent.press(screen.getByTestId("row-preview-edit"));
  expect(screen.getByText("Edit spend")).toBeTruthy();
  expect(screen.getByDisplayValue("Roti")).toBeTruthy();
  expect(reads()).toEqual([]);
});

test("a spend's Note shows under its category when it has one, a long one under its label", async () => {
  const lunch = spend("e1", "Chicken rice");
  draw("e1", "expenses", { ...lunch, data: { ...lunch.data, notes: "Lunch with Wei at the office canteen" } });
  const note = screen.getByLabelText("Note, Lunch with Wei at the office canteen");
  expect(note.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ flexDirection: "column" })]));
  // Its form has the field, holding it.
  fireEvent.press(screen.getByTestId("row-preview-edit"));
  expect(screen.getByText("Note")).toBeTruthy();
  expect(screen.getByTestId("row-notes").props.value).toBe("Lunch with Wei at the office canteen");
  expect(screen.getByTestId("row-notes").props.placeholder).toBe("What was it for?");
  screen.unmount();
  // Roti has none: no Note line.
  draw("e1");
  expect(screen.queryByLabelText(/^Note/)).toBeNull();
});

test("one no page holds waits in the preview's shape, then opens after one read by its id, however deep in the table", async () => {
  draw("e9");
  expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  // The band is there at once, with its ✕; only the row is a skeleton.
  expect(screen.getByText("Expenses")).toBeTruthy();
  expect(screen.getByTestId("row-drawer-loading-close")).toBeTruthy();
  expect(await screen.findByTestId("row-preview")).toBeTruthy();
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("GrabFood McD");
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
  expect(reads()).toEqual(["/api/records/e9"]);
});

test("money in previews its date, then who added it, where and when it last changed", async () => {
  draw("m1", "income");
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Tutoring");
  expect(screen.getByTestId("row-preview-amount")).toHaveTextContent("RM 300.00");
  expect(screen.getByLabelText("Date, 10 Nov 2026")).toBeTruthy();
  fireEvent.press(screen.getByText("Show more"));
  expect(screen.getByLabelText("Added by, You")).toBeTruthy();
  expect(screen.getByLabelText("Saved in, Expenses › Money in")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-preview-edit"));
  expect(screen.getByText("Edit additional income")).toBeTruthy();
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

test("Edit spend's Category is one row: its pull-down ticks Food, and the pick is what's saved", async () => {
  draw("e1");
  fireEvent.press(screen.getByTestId("row-preview-edit"));
  expect(screen.getByLabelText("Category, Food")).toBeTruthy();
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
