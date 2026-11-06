// An entry a card opens by its id (a calendar day's spent rows): its table's drawer, which says it's loading while it
// reads further pages for the entry, and that it's gone when none hold it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CommandFacts } from "@storelah/shared/money/commands";
import { appConfigOf } from "@storelah/shared/templates/spec";

import { EntryDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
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

/** Spending's rows a page at a time: the entry is on the second page, or on none. */
function draw(id: string) {
  mockApiFetch.mockImplementation(async (path: string) => {
    if (path.endsWith(`/apps/${SLUG}`)) return bundle;
    if (path.endsWith("/money")) return { facts: ainaCommands() };
    if (path.includes("cursor=")) return { rows: [spend("e9", "GrabFood McD")], nextCursor: null };
    return { rows: [spend("e1", "Roti")], nextCursor: "next" };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(qk.app(SLUG), bundle);
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <EntryDrawer slug={SLUG} table="expenses" id={id} onClose={() => {}} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

test("it says it's loading until a page holds the entry, then opens it to edit", async () => {
  draw("e9");
  expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  expect(await screen.findByText("Edit spend")).toBeTruthy();
  expect(screen.getByDisplayValue("GrabFood McD")).toBeTruthy();
});

test("an entry no page holds says it's gone", async () => {
  draw("gone");
  expect(await screen.findByTestId("row-drawer-missing")).toHaveTextContent("This row is not here any more.");
});
