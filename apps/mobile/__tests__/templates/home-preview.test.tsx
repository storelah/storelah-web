// The template page's phone (board v103 SCREENS.template, homeInner(true), tdHomePreview): Expenses shows the Shelf at
// half size, its poster's figure worked out from the preview's facts; To-do shows its Home, the week in its Schedule
// card straight on the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AINA_SPENDING, aina, TODAY } from "@storelah/shared/templates/expenses-sample";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

import { HomePreview, previewPoster } from "@/features/templates/HomePreview";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// The template page is a screen: the posters' bin targets register while it's focused.
jest.mock("expo-router", () => ({
  ...jest.requireActual("expo-router"),
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: () => {},
}));

const EXPENSES: TemplateSpec = {
  ...EXPENSES_V2,
  preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING } },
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
        <HomePreview spec={spec} today={today} memoKey={slug} templateSlug={slug} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );

test("Expenses: the Shelf at half size, its poster saying what's left today from the preview's facts", () => {
  // Aina on 15 November: RM 21 left today.
  expect(previewPoster(EXPENSES, "personal-finance")).toMatchObject({
    name: "Expenses",
    figure: "RM 21",
    caption: "left today",
  });
  draw(EXPENSES, "personal-finance", TODAY);
  const phone = within(screen.getByTestId("template-phone-shelf", { includeHiddenElements: true }));
  const hidden = { includeHiddenElements: true };
  expect(phone.getByTestId("home-poster-figure-personal-finance", hidden)).toHaveTextContent("RM 21");
  expect(phone.getByText("left today", hidden)).toBeTruthy();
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
