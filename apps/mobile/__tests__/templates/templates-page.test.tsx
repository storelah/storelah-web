// The Templates page (features/templates/TemplatesPage.tsx, `poc.html` v70 SCREENS.templates), the route Home's Add
// card opens: a back button, "Templates" 32/38, its line, one card per Storelah template in its app's palette with
// "Added" once the account has it, and "More templates soon."; a card opens its template's page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TemplatesPage } from "@/features/templates/TemplatesPage";
import { qk } from "@/lib/api/queries/keys";
import { EXPENSES_PALETTE, TODO_PALETTE } from "@/ui/tokens";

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
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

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
  expect(StyleSheet.flatten(screen.getByRole("header").props.style)).toMatchObject({ fontSize: 32, lineHeight: 38 });
  expect(screen.getByText("Ready-made apps. Pick one and start adding.")).toBeOnTheScreen();
  const expenses = screen.getByTestId("templates-card-personal-finance");
  const todo = screen.getByTestId("templates-card-todo");
  expect(StyleSheet.flatten(expenses.props.style).backgroundColor).toBe(EXPENSES_PALETTE.steps[0]);
  expect(StyleSheet.flatten(todo.props.style).backgroundColor).toBe(TODO_PALETTE.steps[0]);
  expect(screen.queryByTestId("templates-card-gym")).toBeNull();
  expect(within(expenses).getByText("Expenses")).toBeOnTheScreen();
  expect(screen.getByText("More templates soon.")).toBeOnTheScreen();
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
