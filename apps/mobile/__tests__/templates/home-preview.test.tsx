// The template page's phone (board v103 SCREENS.template, homeInner(true), tdHomePreview): Expenses shows the Shelf at
// half size, its poster's figure worked out from the preview's facts; To-do shows its Home, the week in its Schedule
// card straight on the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AINA_ADDED, AINA_SPENDING, aina, TODAY } from "@storelah/shared/templates/expenses-sample";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

import { HomePreview, previewPoster } from "@/features/templates/HomePreview";
import { sampleRecent, sampleReminders, todoSamplePoster, todoSampleSpec } from "@/features/templates/shelf-sample";
import { setAppearance } from "@/ui/appearance";
import { PREVIEW_ISLAND, THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// The template page is a screen: the posters' bin targets register while it's focused.
jest.mock("expo-router", () => ({
  ...jest.requireActual("expo-router"),
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: () => {},
}));

const EXPENSES: TemplateSpec = {
  ...EXPENSES_V2,
  preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING }, added: { expenses: AINA_ADDED } },
};
const lim = limSample(TO_DO_TODAY);
const TODO: TemplateSpec = {
  ...TO_DO_SPEC,
  preview: {
    today: TO_DO_TODAY,
    records: { work: lim.work.rows, personal: lim.personal.rows },
    added: { work: lim.work.added, personal: lim.personal.added },
  },
};

const draw = (spec: TemplateSpec, slug: string, today: string) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={new QueryClient()}>
        <ThemeInkProvider>
          <HomePreview spec={spec} today={today} memoKey={slug} templateSlug={slug} />
        </ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );

afterEach(() => act(() => setAppearance("system")));

test("Expenses: the Shelf at half size, its poster saying what was spent today from the preview's facts", () => {
  // Aina on 15 November: Teh tarik and Chicken rice, the board's "RM 9.50 spent today" (revision 11, round 84).
  expect(previewPoster(EXPENSES, "personal-finance")).toMatchObject({
    name: "Expenses",
    figure: "RM 9.50",
    caption: "spent today",
  });
  draw(EXPENSES, "personal-finance", TODAY);
  const phone = within(screen.getByTestId("template-phone-shelf", { includeHiddenElements: true }));
  const hidden = { includeHiddenElements: true };
  expect(phone.getByTestId("home-poster-figure-personal-finance", hidden)).toHaveTextContent("RM 9.50");
  expect(phone.getByText("spent today", hidden)).toBeTruthy();
  expect(phone.getByText("Recently added", hidden)).toBeTruthy();
  // The Templates tile peeks in after it, and the dots follow.
  expect(phone.getByText("Templates", hidden)).toBeTruthy();
  expect(phone.getByTestId("home-shelf-dots", hidden)).toBeTruthy();
});

test("To-do: its Home, the week in its Schedule card with no grey around it", () => {
  expect(previewPoster(TODO, "todo")).toBeNull();
  draw(TODO, "todo", TO_DO_TODAY);
  const hidden = { includeHiddenElements: true };
  expect(screen.queryByTestId("template-phone-shelf", hidden)).toBeNull();
  expect(screen.getByText("Schedule", hidden)).toBeTruthy();
});

// TP1 (board v103 homeInner(true)): the Shelf as Home draws it with every Storelah template, all from the samples.
test("the sample Shelf: To-do's poster from Lim's week, the reminders, and Recently added's newest rows", () => {
  // Lim's open to-dos due Monday 9 to Sunday 15 November: the login bug, the pricing deck, the week, groceries, Mum.
  expect(todoSamplePoster(TODAY)).toMatchObject({ slug: "todo", name: "To-do", figure: "5", caption: "this week" });
  // To-do's overdue one and today's four, and what Aina's day and pay month add (shared moneyItems).
  const reminders = sampleReminders(TODAY, aina(), "Expenses");
  expect(reminders).toBeGreaterThanOrEqual(5);
  const rows = sampleRecent(
    [
      { spec: EXPENSES, slug: "personal-finance" },
      { spec: todoSampleSpec(TODAY), slug: "todo" },
    ],
    TODAY,
    6,
  );
  // Newest added first, as the board's template page lists them at 9:41: Lim's to-dos and Aina's spends by the times
  // they were added.
  expect(rows.map((r) => [r.title, r.appName, r.ago])).toEqual([
    ["Plan the team offsite", "To-do", "10 minutes ago"],
    ["Email Aisyah the pricing deck", "To-do", "21 minutes ago"],
    ["Chicken rice", "Expenses", "25 minutes ago"],
    ["Buy groceries", "To-do", "39 minutes ago"],
    ["Plan the week", "To-do", "46 minutes ago"],
    ["Teh tarik", "Expenses", "1 hour ago"],
  ]);

  draw(EXPENSES, "personal-finance", TODAY);
  const hidden = { includeHiddenElements: true };
  const phone = within(screen.getByTestId("template-phone-shelf", hidden));
  expect(phone.getByTestId("home-reminders-count", hidden)).toHaveTextContent(`${reminders} new reminders`);
  expect(phone.getByTestId("home-poster-figure-todo", hidden)).toHaveTextContent("5");
  expect(phone.getByTestId("home-poster-add-personal-finance", hidden)).toBeTruthy();
  expect(phone.getByTestId("home-poster-add-todo", hidden)).toBeTruthy();
  // Three dots: Expenses, To-do and the Templates tile.
  expect(phone.getByTestId("home-shelf-dot-2", hidden)).toBeTruthy();
  expect(phone.getByTestId("template-phone-recent-0", hidden)).toHaveTextContent(/Plan the team offsite/);
  expect(phone.queryByTestId("template-phone-recent-3", hidden)).toBeNull();
});

test.each(["light", "dark"] as const)("the little phone's frame and screen in %s", (scheme) => {
  act(() => setAppearance(scheme));
  draw(EXPENSES, "personal-finance", TODAY);
  const t = THEME[scheme];
  const phone = screen.getByTestId("template-phone", { includeHiddenElements: true });
  expect(StyleSheet.flatten(phone.props.style).backgroundColor).toBe(t.frame);
  const ground = screen.getByTestId("template-phone-screen", { includeHiddenElements: true });
  expect(StyleSheet.flatten(ground.props.style).backgroundColor).toBe(t.ink.bg);
  expect(PREVIEW_ISLAND).toBe("#000000");
});
