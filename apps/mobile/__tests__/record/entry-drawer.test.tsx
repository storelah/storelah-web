// An entry a card opens by its id (a calendar day's spent rows): its table's drawer, which finds it in the table's cached
// reads, else reads it by its id, saying it's loading meanwhile, and that it's gone when the server has no such entry.
// Home's "Add a spend" opens the add form before its app has loaded: the drawer opens at once, in the form's shape.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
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
  createdAt: "2026-11-05T04:00:00.000Z",
  updatedAt: "2026-11-05T04:00:00.000Z",
});

/**
 * Spending with one page read (Roti); any other entry is read by its id: GrabFood McD, or none. `add`: the add form,
 * opened from Home with no app read yet, whose first read of it fails when `fails`.
 */
function draw(id: string, add?: { fails: boolean }) {
  let failing = add?.fails ?? false;
  mockApiFetch.mockImplementation(async (path: string) => {
    if (path.endsWith(`/apps/${SLUG}`)) {
      if (failing) {
        failing = false;
        throw new ApiFailure(503, "error", "Down");
      }
      return bundle;
    }
    if (path.endsWith("/money")) return { facts: ainaCommands() };
    if (path === "/api/records/e9") return { collectionId: "col-expenses", row: spend("e9", "GrabFood McD") };
    throw new ApiFailure(404, "error", "Entry not found");
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  if (!add) client.setQueryData(qk.app(SLUG), bundle);
  client.setQueryData(qk.collectionRows("col-expenses"), {
    pages: [{ rows: [spend("e1", "Roti")], nextCursor: "next" }],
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
        <EntryDrawer
          slug={SLUG}
          table="expenses"
          target={add ? { kind: "add" } : { kind: "row", id }}
          title="Add a spend"
          onClose={() => {}}
        />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** What was read to find the entry: its table's pages or the entry itself. */
const reads = () =>
  mockApiFetch.mock.calls
    .map(([path]) => String(path))
    .filter((p) => p.includes("/rows") || p.startsWith("/api/records/"));

test("an entry a page read already holds opens at once, with nothing more read", async () => {
  draw("e1");
  expect(screen.getByText("Edit spend")).toBeTruthy();
  expect(screen.getByDisplayValue("Roti")).toBeTruthy();
  expect(reads()).toEqual([]);
});

test("one no page holds says it's loading, then opens after one read by its id, however deep in the table", async () => {
  draw("e9");
  expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  expect(await screen.findByText("Edit spend")).toBeTruthy();
  expect(screen.getByDisplayValue("GrabFood McD")).toBeTruthy();
  expect(reads()).toEqual(["/api/records/e9"]);
});

test("an entry the server has none of says it's gone", async () => {
  draw("gone");
  expect(await screen.findByTestId("row-drawer-missing")).toHaveTextContent("This row is not here any more.");
});

test("Add a spend before its app has loaded opens at once in the form's shape, then the form", async () => {
  draw("", { fails: false });
  expect(screen.getByText("Add a spend")).toBeTruthy();
  expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  expect(await screen.findByPlaceholderText("Nasi lemak")).toBeTruthy();
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
});

test("Add a spend whose app did not load says so, and Try Again opens the form", async () => {
  draw("", { fails: true });
  expect(await screen.findByText("This did not load")).toBeTruthy();
  fireEvent.press(screen.getByText("Try Again"));
  expect(await screen.findByPlaceholderText("Nasi lemak")).toBeTruthy();
});
