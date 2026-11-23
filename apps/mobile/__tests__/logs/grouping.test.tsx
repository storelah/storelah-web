import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { dayItems } from "@/features/logs/LogRow";
import { LogsFeed } from "@/features/logs/LogsFeed";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: jest.fn() }) }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

// 18:00 on 1 Mar 2025 in APP_TZ (UTC+8). The phone's clock is a year and more later: labels must not follow it.
const NOW = "2025-03-01T10:00:00Z";
const ROWS = [
  { id: "a", createdAt: "2025-03-01T09:00:00Z" },
  // 00:30 on 1 Mar in APP_TZ, still 28 Feb in UTC: Today.
  { id: "b", createdAt: "2025-02-28T16:30:00Z" },
  // 23:30 on 28 Feb in APP_TZ: Yesterday.
  { id: "c", createdAt: "2025-02-28T15:30:00Z" },
  { id: "d", createdAt: "2025-02-20T04:00:00Z" },
  { id: "e", createdAt: "2024-12-31T04:00:00Z" },
];

describe("logs day grouping", () => {
  it("labels days against the server's now, splitting at midnight in APP_TZ", () => {
    const items = dayItems(ROWS, (r) => r.createdAt, new Date(NOW));
    expect(items.map((i) => (i.type === "header" ? i.label : i.row.id))).toEqual([
      "Today",
      "a",
      "b",
      "Yesterday",
      "c",
      "Thu, 20 Feb",
      "d",
      "Tue, 31 Dec 2024",
      "e",
    ]);
  });

  it("the feed takes now from the first /api/captures page", async () => {
    const row = (id: string, createdAt: string) => ({
      id,
      createdAt,
      updatedAt: createdAt,
      kind: "text",
      transcript: `entry ${id}`,
      status: "discarded",
      stage: null,
      collectionId: null,
      recordIds: [],
      error: null,
      appId: null,
      appName: null,
      appSlug: null,
      appIcon: null,
      appIconColor: null,
      collectionLabel: null,
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ rows: ROWS.slice(0, 3).map((r) => row(r.id, r.createdAt)), nextCursor: null, now: NOW }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <LogsFeed bottomInset={0} />
      </QueryClientProvider>,
    );
    // Today (by the server's clock, not the phone's): a and b, one list with no heading.
    expect(await screen.findByText("“entry b”")).toBeOnTheScreen();
    expect(screen.getByText("“entry a”")).toBeOnTheScreen();
    expect(screen.queryByText("“entry c”")).toBeNull();
    // Past: c under Yesterday.
    fireEvent.press(screen.getByTestId("segment-past"));
    expect(await screen.findByText("Yesterday")).toBeOnTheScreen();
    expect(screen.getByText("“entry c”")).toBeOnTheScreen();
  });
});
