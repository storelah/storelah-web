import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { DAY_NONE, dayHeading, tabItems, tabOfDay } from "@/features/logs/tabs";
import { useNotificationsDay } from "@/store/notifications-day";

const mockPush = jest.fn();
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a) },
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: jest.fn(),
}));
jest.mock("@/features/logs/watch", () => ({ useWatchCaptures: jest.fn() }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

// 2 pm on Tue 24 Nov 2026 in APP_TZ (UTC+8).
const NOW = "2026-11-24T06:00:00Z";
const at = (r: { createdAt: string }) => r.createdAt;
// Newest first, as the feed has them.
const ROWS = [
  { id: "next", createdAt: "2026-11-26T02:00:00Z" },
  { id: "tom", createdAt: "2026-11-25T02:00:00Z" },
  { id: "t1", createdAt: "2026-11-24T05:19:00Z" },
  { id: "t2", createdAt: "2026-11-24T01:00:00Z" },
  { id: "y", createdAt: "2026-11-23T12:17:00Z" },
  { id: "old", createdAt: "2025-12-01T02:00:00Z" },
];
const shape = (items: ReturnType<typeof tabItems>) =>
  items.map((i) => (i.type === "header" ? i.label : i.type === "none" ? DAY_NONE : `${i.row.id}:${i.last}`));

beforeEach(() => {
  mockPush.mockReset();
  fetchMock.mockReset();
  useNotificationsDay.setState({ days: [], today: "", picked: null, seq: 0 });
});

describe("Notifications' views", () => {
  it("lists Today as one list, with no heading", () => {
    expect(shape(tabItems(ROWS, at, new Date(NOW), "today"))).toEqual(["t1:false", "t2:true"]);
  });

  it("runs Coming up soonest first, Past newest first, each under its days' headings", () => {
    expect(shape(tabItems(ROWS, at, new Date(NOW), "up"))).toEqual(["Tomorrow", "tom:true", "Thu 26 Nov", "next:true"]);
    expect(shape(tabItems(ROWS, at, new Date(NOW), "past"))).toEqual([
      "Yesterday",
      "y:true",
      "Mon 1 Dec 2025",
      "old:true",
    ]);
  });

  it("gives a picked day with nothing on it its heading, so the jump lands somewhere", () => {
    expect(shape(tabItems(ROWS, at, new Date(NOW), "past", "2026-11-20"))).toEqual([
      "Yesterday",
      "y:true",
      "Fri 20 Nov",
      DAY_NONE,
      "Mon 1 Dec 2025",
      "old:true",
    ]);
    // A day in another view leaves this one as it is.
    expect(shape(tabItems(ROWS, at, new Date(NOW), "up", "2026-11-20"))).toHaveLength(4);
  });

  it("puts a day in the view it falls in, and heads it as the board does", () => {
    expect(["2026-11-23", "2026-11-24", "2026-11-25"].map((d) => tabOfDay(d, "2026-11-24"))).toEqual([
      "past",
      "today",
      "up",
    ]);
    expect(dayHeading("2026-11-22", "2026-11-24")).toBe("Sun 22 Nov");
  });
});

function respond(rows: unknown[]) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ rows, nextCursor: null, now: NOW }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}
const capture = (id: string, createdAt: string) => ({
  type: "capture",
  id,
  createdAt,
  updatedAt: createdAt,
  kind: "text",
  transcript: `entry ${id}`,
  status: "saved",
  stage: null,
  collectionId: "c",
  recordIds: [],
  error: null,
  appId: "a",
  appName: "To-do",
  appSlug: "todo",
  appIcon: null,
  appIconColor: null,
  collectionLabel: null,
});
function renderFeed() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(
    <QueryClientProvider client={client}>
      <LogsFeed bottomInset={0} />
    </QueryClientProvider>,
  );
}

describe("the Notifications list", () => {
  it("switches Today, Coming up and Past with one pill switch, the picked pill selected", async () => {
    respond([capture("t1", "2026-11-24T05:19:00Z"), capture("y", "2026-11-23T12:17:00Z")]);
    renderFeed();
    expect(await screen.findByText("“entry t1”")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Today" })).toBeSelected();
    expect(screen.getByRole("tab", { name: "Coming up" })).not.toBeSelected();
    // A plain row: the app's name as text, and its time relative to the server's now.
    expect(screen.getByText("To-do")).toBeOnTheScreen();
    expect(screen.getByText("41 min ago")).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("tab", { name: "Coming up" }));
    expect(await screen.findByText("Nothing coming up")).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("tab", { name: "Past" }));
    expect(screen.getByRole("tab", { name: "Past" })).toBeSelected();
    expect(screen.getByText("Yesterday")).toBeOnTheScreen();
    expect(screen.getByText("Yesterday, 8:17 pm")).toBeOnTheScreen();
  });

  it("hands the day sheet its days, and goes to the view of the day picked", async () => {
    respond([capture("t1", "2026-11-24T05:19:00Z"), capture("y", "2026-11-23T12:17:00Z")]);
    renderFeed();
    await screen.findByText("“entry t1”");
    expect(useNotificationsDay.getState()).toMatchObject({ today: "2026-11-24" });
    expect([...useNotificationsDay.getState().days].sort()).toEqual(["2026-11-23", "2026-11-24"]);
    act(() => useNotificationsDay.getState().pick("2026-11-20"));
    expect(await screen.findByTestId("notifications-none-2026-11-20")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Past" })).toBeSelected();
    expect(screen.getByText("Fri 20 Nov")).toBeOnTheScreen();
  });

  it("goes back to Today, with no day picked, when Home's reminders line asks for it", async () => {
    respond([capture("t1", "2026-11-24T05:19:00Z"), capture("y", "2026-11-23T12:17:00Z")]);
    renderFeed();
    await screen.findByText("“entry t1”");
    fireEvent.press(screen.getByRole("tab", { name: "Past" }));
    expect(screen.getByRole("tab", { name: "Past" })).toBeSelected();
    act(() => useNotificationsDay.getState().showToday());
    expect(screen.getByRole("tab", { name: "Today" })).toBeSelected();
    expect(useNotificationsDay.getState().picked).toBeNull();
    expect(await screen.findByText("“entry t1”")).toBeOnTheScreen();
  });
});
