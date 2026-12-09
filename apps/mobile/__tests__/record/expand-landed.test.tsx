// A preview's Expand away from the row's app (Notifications, Home) opens the row's own page over that screen (round 96,
// founder: "when goes back it goes to the previous page. instead of the table"; board svExpand's svPage): it never
// opens the app or its Data, and Back, Cancel, Done and the trash close it onto exactly where it was opened.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { RowDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, navigate: mockPush, replace: mockPush, canGoBack: () => true }),
  usePathname: () => "/notifications",
}));
jest.mock("@/lib/now", () => ({ useNow: () => "2026-11-15T09:41" }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const bundle = {
  app: { slug: "todo", name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
  today: "2026-11-15",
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

const callMum = {
  id: "p1",
  seq: 1,
  source: "voice",
  data: { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false },
  createdAt: "2026-11-15T01:31:00.000Z",
};

function draw() {
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify({ ok: true, id: "p1" }), { headers: { "content-type": "application/json" } }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  client.setQueryData(qk.collectionRows("col-personal"), {
    pages: [{ rows: [callMum], nextCursor: null }],
    pageParams: [null],
  });
  const onClose = jest.fn();
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <RowDrawer
          bundle={bundle}
          col={bundle.collections.find((c) => c.key === "personal")!}
          target={{ kind: "row", id: "p1" }}
          canEdit
          onClose={onClose}
        />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return onClose;
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockReset();
  mockBack.mockReset();
});

test("Expand on Notifications opens the row's page over it, never its app's Data", async () => {
  const onClose = draw();
  fireEvent.press(await screen.findByRole("button", { name: "Open in To-do" }));
  expect(screen.getByTestId("row-sheet-page")).toBeTruthy();
  expect(screen.getByTestId("row-page-head")).toHaveTextContent("To-do");
  expect(screen.getByDisplayValue("Call Mum")).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  // Back is the page's own: it closes the page, and the screen under it (Notifications) is where she is again.
  fireEvent.press(screen.getByTestId("row-page-head-back"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
});

test.each([["Cancel"], ["Done"], ["Delete"]])("the page's %s closes onto where it was opened", async (name) => {
  const onClose = draw();
  fireEvent.press(await screen.findByRole("button", { name: "Open in To-do" }));
  fireEvent.press(screen.getByLabelText(name));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockBack).not.toHaveBeenCalled();
});
