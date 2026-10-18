// Notifications polish: the gear is the header's system glass button (the back button's component), rows in a day are
// parted by a hairline with none under a day's last row, and every word is an everyday one ("Unsaved", "Choose where
// to save", "Saving…", "Couldn't save").
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";

import { dayItems } from "@/features/logs/LogRow";
import { LogsFeed } from "@/features/logs/LogsFeed";
import { HEADER_MATERIAL_DARK, SETTINGS_HEADER } from "@/features/shell/headers";
import { LINKS } from "@/lib/links";
import { DARK_INK, DarkInkProvider } from "@/ui/tokens";

const mockPush = jest.fn();
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a) },
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/features/logs/watch", () => ({ useWatchCaptures: jest.fn() }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

beforeEach(() => {
  mockPush.mockReset();
  fetchMock.mockReset();
});

// 18:00 on 1 Mar 2025 in APP_TZ (UTC+8).
const NOW = "2025-03-01T10:00:00Z";

const row = (id: string, createdAt: string, status: string, appName: string | null = null) => ({
  id,
  createdAt,
  updatedAt: createdAt,
  kind: "text",
  transcript: `entry ${id}`,
  status,
  stage: null,
  collectionId: appName ? "c1" : null,
  recordIds: [],
  error: null,
  appId: appName ? "app1" : null,
  appName,
  appSlug: appName ? "money" : null,
  appIcon: null,
  appIconColor: null,
  collectionLabel: appName ? "Expenses" : null,
});

function renderFeed(rows: ReturnType<typeof row>[]) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ rows, nextCursor: null, now: NOW }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(
    <QueryClientProvider client={client}>
      <DarkInkProvider>
        <LogsFeed bottomInset={0} />
      </DarkInkProvider>
    </QueryClientProvider>,
  );
}

describe("day groups", () => {
  it("marks the last row of each day", () => {
    const items = dayItems(
      [
        { id: "a", createdAt: "2025-03-01T09:00:00Z" },
        { id: "b", createdAt: "2025-03-01T08:00:00Z" },
        { id: "c", createdAt: "2025-02-28T09:00:00Z" },
      ],
      (r) => r.createdAt,
      new Date(NOW),
    );
    expect(items.map((i) => (i.type === "header" ? i.label : `${i.row.id}:${i.last}`))).toEqual([
      "Today",
      "a:false",
      "b:true",
      "Yesterday",
      "c:true",
    ]);
  });

  it("parts rows with a faint hairline inset to the text, and none under a day's last row", async () => {
    renderFeed([
      row("a", "2025-03-01T09:00:00Z", "saved", "Money"),
      row("b", "2025-03-01T08:00:00Z", "failed"),
      row("c", "2025-02-28T09:00:00Z", "needs_confirmation"),
    ]);
    await screen.findByTestId("log-a");
    const divider = screen.getByTestId("log-a-divider");
    const style = StyleSheet.flatten(divider.props.style);
    expect(style.height).toBe(StyleSheet.hairlineWidth);
    expect(style.backgroundColor).toBe(DARK_INK.line);
    // Inset to the text column: it starts where the text starts, not at the screen's edge.
    expect(style.left).toBe(0);
    expect(screen.queryByTestId("log-b-divider")).toBeNull();
    expect(screen.queryByTestId("log-c-divider")).toBeNull();
  });
});

describe("everyday words", () => {
  it("says Unsaved, Choose where to save, Saving… and Couldn't save", async () => {
    renderFeed([
      row("h", "2025-03-01T09:00:00Z", "needs_confirmation"),
      row("w", "2025-03-01T08:30:00Z", "processing"),
      row("f", "2025-03-01T08:00:00Z", "failed"),
    ]);
    await screen.findByTestId("log-h");
    expect(screen.getAllByText("Unsaved")).toHaveLength(3);
    expect(screen.getByText("Choose where to save")).toBeOnTheScreen();
    expect(screen.getByText("Saving…")).toBeOnTheScreen();
    expect(screen.getByText("Couldn't save")).toBeOnTheScreen();
    expect(screen.queryByText(/Unfiled|Choose app|Working on it|Not saved/)).toBeNull();
  });
});

describe("the gear", () => {
  it("is a system bar button on iOS, the back button's glass component, opening Settings", () => {
    const items = SETTINGS_HEADER.unstable_headerRightItems?.({ tintColor: undefined, canGoBack: false }) ?? [];
    expect(items).toHaveLength(1);
    const [gear] = items;
    expect(gear).toMatchObject({ type: "button", label: "Settings", icon: { type: "sfSymbol", name: "gearshape" } });
    if (gear.type !== "button") throw new Error("not a button");
    gear.onPress();
    expect(mockPush).toHaveBeenCalledWith(LINKS.settings);
  });

  it("draws the bar dark on the black ground, so its glass is the dark glass", () => {
    expect(HEADER_MATERIAL_DARK.unstable_nativeProps?.headerConfig?.experimental_userInterfaceStyle).toBe("dark");
  });

  it("keeps the bar transparent over the black for every title size, its hairline kept for the scrolled bar", () => {
    expect(HEADER_MATERIAL_DARK).toMatchObject({
      headerTransparent: true,
      headerShadowVisible: true,
      headerBlurEffect: "systemChromeMaterialDark",
    });
    expect(HEADER_MATERIAL_DARK.headerStyle).toBeUndefined();
  });

  it("keeps a labelled button for Android's header", () => {
    const header = SETTINGS_HEADER.headerRight?.({ tintColor: undefined, canGoBack: false }) as ReactElement;
    render(header);
    fireEvent.press(screen.getByRole("button", { name: "Settings" }));
    expect(mockPush).toHaveBeenCalledWith(LINKS.settings);
  });
});
