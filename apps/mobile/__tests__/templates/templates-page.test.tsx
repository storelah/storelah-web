// The Templates page (features/templates/TemplatesPage.tsx, board v92 SCREENS.templates, round 68), the route Home's
// Templates tile opens: the back button and "Templates" 28/34 on one row, its line under the title, one poster per
// Storelah template in its app's palette in Home's poster type with "Added" once the account has it, and "More
// templates soon."; a poster opens its template's page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TemplatesPage } from "@/features/templates/TemplatesPage";
import { qk } from "@/lib/api/queries/keys";
import { setAppearance } from "@/ui/appearance";
import { EXPENSES_PALETTE, THEME, ThemeInkProvider, TODO_PALETTE } from "@/ui/tokens";

import TemplatesScreen from "../../app/templates";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();
let mockCanGoBack = true;
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, navigate: mockNavigate, canGoBack: () => mockCanGoBack }),
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));

const template = (slug: string, name: string, description: string) => ({
  slug,
  name,
  description,
  isDefault: true,
  status: "published",
  authorName: "Storelah",
  adoptCount: 3,
  category: "money",
});

function show(node: ReactNode = <TemplatesPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(qk.templateList({ detail: false }), {
    templates: [
      template("todo", "To-do", "Your Work and Personal to-dos, on the day they're due."),
      template("personal-finance", "Expenses", "What you can spend each day until your next payday."),
      { ...template("gym", "Gym", "Sets."), isDefault: false },
    ],
    mine: [],
  });
  client.setQueryData(qk.apps, {
    apps: [{ slug: "finance", name: "Expenses", templateSlug: "personal-finance", collections: [] }],
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 393, height: 852 },
        insets: { top: 59, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <ThemeInkProvider>{node}</ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

afterEach(() => act(() => setAppearance("system")));

beforeEach(() => {
  mockPush.mockClear();
  mockBack.mockClear();
  mockNavigate.mockClear();
  mockCanGoBack = true;
});

test("is the route the Add card opens", () => {
  show(<TemplatesScreen />);
  expect(screen.getByTestId("templates-page")).toBeOnTheScreen();
});

test("heads the page with Templates and its line, then Storelah's templates in their palettes, Expenses first", () => {
  show();
  expect(screen.getByRole("header")).toHaveTextContent("Templates");
  // Round 68: the back button and the title on one 44 pt row, 12 apart, the title an app page's header.
  const head = screen.getByTestId("templates-head");
  expect(StyleSheet.flatten(head.props.style)).toMatchObject({ flexDirection: "row", height: 44, gap: 12 });
  expect(within(head).getByTestId("templates-back")).toBeOnTheScreen();
  expect(StyleSheet.flatten(screen.getByRole("header").props.style)).toMatchObject({
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.56,
  });
  // The line from the title's left edge, Meta 14/20.
  expect(StyleSheet.flatten(screen.getByText("Ready-made apps. Pick one and start adding.").props.style)).toMatchObject(
    {
      fontSize: 14,
      lineHeight: 20,
      marginLeft: 56,
    },
  );
  const expenses = screen.getByTestId("templates-card-personal-finance");
  const todo = screen.getByTestId("templates-card-todo");
  expect(StyleSheet.flatten(expenses.props.style).backgroundColor).toBe(EXPENSES_PALETTE.steps[0]);
  expect(StyleSheet.flatten(todo.props.style).backgroundColor).toBe(TODO_PALETTE.steps[0]);
  expect(screen.queryByTestId("templates-card-gym")).toBeNull();
  expect(within(expenses).getByText("Expenses")).toBeOnTheScreen();
  expect(screen.getByText("More templates soon.")).toBeOnTheScreen();
});

test("draws each template as a poster in Home's poster type: name chip, example figure over its label, its line", () => {
  show();
  const expenses = screen.getByTestId("templates-card-personal-finance");
  expect(StyleSheet.flatten(expenses.props.style)).toMatchObject({ padding: 16, borderRadius: 20 });
  // The name on a white chip in the poster's darkest step, 500 12/16.
  expect(within(expenses).getByText("Expenses")).toHaveStyle({
    color: EXPENSES_PALETTE.steps[0],
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Geist-Medium",
  });
  // The example figure (Home's poster figure, 51) over its label (600 16/22), hidden from VoiceOver.
  const example = within(screen.getByTestId("templates-example-personal-finance", { includeHiddenElements: true }));
  expect(example.getByText("RM 22", { includeHiddenElements: true })).toHaveStyle({ fontSize: 51 });
  expect(example.getByText("a day to spend", { includeHiddenElements: true })).toHaveStyle({
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Geist-SemiBold",
  });
  expect(
    within(screen.getByTestId("templates-example-todo", { includeHiddenElements: true })).getByText("5", {
      includeHiddenElements: true,
    }),
  ).toBeOnTheScreen();
  // Its line, 500 14/20.
  expect(within(expenses).getByText("What you can spend each day until your next payday.")).toHaveStyle({
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Geist-Medium",
  });
});

test('says "Added" only on a template the account has', () => {
  show();
  expect(screen.getByTestId("templates-added-personal-finance")).toHaveTextContent("Added");
  expect(screen.queryByTestId("templates-added-todo")).toBeNull();
});

test("opens a template's page, and its back goes to Home", () => {
  show();
  fireEvent.press(screen.getByTestId("templates-card-todo"));
  expect(mockPush).toHaveBeenLastCalledWith("/templates/todo");
  fireEvent.press(screen.getByTestId("templates-back"));
  expect(mockBack).toHaveBeenCalled();
  mockCanGoBack = false;
  fireEvent.press(screen.getByTestId("templates-back"));
  expect(mockNavigate).toHaveBeenLastCalledWith("/apps");
});

// Dark mode (Settings › Appearance): the page, its title, lines and back button in the scheme's colours (board v103's
// dark `:root`, `.glassbtn`); the posters keep their palettes in both.
test.each(["light", "dark"] as const)("draws the page in %s", (scheme) => {
  act(() => setAppearance(scheme));
  show();
  const t = THEME[scheme];
  expect(StyleSheet.flatten(screen.getByTestId("templates-page").props.style).backgroundColor).toBe(t.ink.bg);
  expect(StyleSheet.flatten(screen.getByRole("header").props.style).color).toBe(t.ink.ink);
  expect(screen.getByText("Ready-made apps. Pick one and start adding.")).toHaveStyle({ color: t.secondaryText });
  expect(screen.getByText("More templates soon.")).toHaveStyle({ color: t.secondaryText });
  expect(StyleSheet.flatten(screen.getByTestId("templates-back").props.style).backgroundColor).toBe(
    scheme === "dark" ? t.glassFill : t.ink.surface,
  );
  const expenses = screen.getByTestId("templates-card-personal-finance");
  expect(StyleSheet.flatten(expenses.props.style).backgroundColor).toBe(EXPENSES_PALETTE.steps[0]);
});
