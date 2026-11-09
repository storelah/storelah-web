// Home's apps page (features/home/AppsPage.tsx, `poc.html` appsGrid): "Notifications" over what's due across the apps,
// as iOS draws notifications (the app's emoji on a white tile, its name and when, red when overdue, the subject, one
// line of detail), three in sight and the rest a scroll away; "Nothing due today." with none; then "Apps" over each
// app as a card in its colour with its figure and pill. A row or a card opens its app.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";

import { AppsPage, NOTES_HEIGHT } from "@/features/home/AppsPage";
import { qk } from "@/lib/api/queries/keys";
import { COLORS } from "@/ui/tokens";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

type Line = HomeNowResponse["entries"][number];
const line = (id: string, over: Partial<Line> = {}): Line => ({
  id,
  appSlug: "todo",
  appName: "To-do",
  emoji: "📝",
  rule: "today",
  kind: "today",
  when: "8 pm",
  late: false,
  subject: id,
  detail: "Work",
  recordId: id,
  doneField: "done",
  ...over,
});
const CARDS: HomeNowResponse["cards"] = [
  {
    appSlug: "finance",
    appName: "Expenses",
    templateSlug: "personal-finance",
    figure: "RM 21",
    caption: "left today",
    pill: "9 days to payday",
  },
  { appSlug: "todo", appName: "To-do", templateSlug: "todo", figure: "4", caption: "due today", pill: "1 overdue" },
];

function renderPage(body: HomeNowResponse) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  });
  client.setQueryData(qk.homeNow, body);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<AppsPage appCount={2} />, { wrapper });
}

beforeEach(() => mockPush.mockClear());

describe("Home's apps page", () => {
  it("titles its two halves, Notifications and Apps", () => {
    renderPage({ day: "2026-11-15", entries: [line("Call Mum")], cards: CARDS });
    expect(screen.getByTestId("home-apps-notifications")).toHaveTextContent("Notifications");
    expect(screen.getByTestId("home-apps-title")).toHaveTextContent("Apps");
    expect(screen.getAllByRole("header").map((h) => h.props.children)).toEqual(["Notifications", "Apps"]);
  });

  it("draws a line as iOS draws a notification: the emoji's tile, the app and when, the subject, one line of detail", () => {
    const late = line("Fix the login bug on Android", { rule: "overdue", kind: "overdue", when: "13 Nov", late: true });
    renderPage({ day: "2026-11-15", entries: [late, line("Review the pricing deck")], cards: CARDS });
    const row = screen.getByTestId(`home-due-${late.id}`);
    expect(row).toHaveAccessibleName("To-do, 13 Nov, Fix the login bug on Android, Work");
    expect(within(row).getByText("📝", { includeHiddenElements: true })).toBeTruthy();
    // Overdue says so only in its red date.
    expect(StyleSheet.flatten(screen.getByTestId(`home-due-when-${late.id}`).props.style).color).toBe(COLORS.bad);
    expect(StyleSheet.flatten(screen.getByTestId("home-due-when-Review the pricing deck").props.style).color).not.toBe(
      COLORS.bad,
    );
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({
      height: 72,
      borderRadius: 20,
      backgroundColor: COLORS.surface,
    });
    // Three or fewer: no scroll, no fade.
    expect(screen.queryByTestId("home-due-scroll")).toBeNull();
    expect(screen.queryByTestId("home-due-fade")).toBeNull();
    fireEvent.press(row);
    expect(mockPush).toHaveBeenLastCalledWith("/apps/todo");
  });

  it("shows three at a time and scrolls by whole rows for the rest, fading at its foot", () => {
    renderPage({ day: "2026-11-15", entries: ["a", "b", "c", "d", "e"].map((id) => line(id)), cards: CARDS });
    const scroll = screen.getByTestId("home-due-scroll");
    expect(scroll.props.snapToInterval).toBe(80);
    expect(StyleSheet.flatten(screen.getByTestId("home-due-list").props.style).height).toBe(NOTES_HEIGHT);
    expect(NOTES_HEIGHT).toBe(3 * 72 + 2 * 8 + 4);
    expect(screen.getByTestId("home-due-fade")).toBeTruthy();
    expect(within(scroll).getAllByRole("button")).toHaveLength(5);
  });

  it("says Nothing due today. when nothing is", () => {
    renderPage({ day: "2026-11-15", entries: [], cards: CARDS });
    expect(screen.getByTestId("home-due-none")).toHaveTextContent("Nothing due today.");
  });

  it("draws each app as a card in its colour, its figure, caption and pill, and opens it", () => {
    renderPage({ day: "2026-11-15", entries: [], cards: CARDS });
    const expenses = screen.getByTestId("home-app-card-finance");
    const todo = screen.getByTestId("home-app-card-todo");
    expect(StyleSheet.flatten(expenses.props.style)).toMatchObject({
      height: 172,
      borderRadius: 24,
      backgroundColor: COLORS.paperExpenses,
    });
    expect(StyleSheet.flatten(todo.props.style).backgroundColor).toBe(COLORS.paperTodo);
    expect(within(expenses).getByText("RM 21")).toBeOnTheScreen();
    expect(within(expenses).getByText("left today")).toBeOnTheScreen();
    expect(within(expenses).getByText("9 days to payday")).toBeOnTheScreen();
    expect(within(todo).getByText("1 overdue")).toBeOnTheScreen();
    expect(expenses).toHaveAccessibleName("Expenses, RM 21 left today, 9 days to payday");
    fireEvent.press(todo);
    expect(mockPush).toHaveBeenLastCalledWith("/apps/todo");
  });
});
