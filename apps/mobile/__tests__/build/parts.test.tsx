// The build chat's tool parts (T45b; web BuildChat.tsx, StructurePreview.tsx, NewAppCard.tsx, ViewPreview.tsx): the
// proposed tables in the template pages' wording, the question card (one answer at a tap, several with Continue, the
// person's own words under "Something else", and the closed record of an answer), the finished app drawn from
// GET /api/apps/:slug/spec (loading, drawn, deleted, unreadable) and the designed view with its way into the app.
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { MAX_CHAT_ANSWER_CHARS } from "@storelah/shared/ai/prompt-limits";
import { BUILD_AI_DISCLOSURE } from "@storelah/shared/build/disclosure";
import type { DesignViewOutput } from "@storelah/shared/build/tools";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

import { BUILT, BUILT_SPEC, VIEW } from "../../test-utils/build-stream";

import { AppReady } from "@/features/build/parts/AppReady";
import { DesignView } from "@/features/build/parts/DesignView";
import { QuestionCard } from "@/features/build/parts/QuestionCard";
import { StructurePreview } from "@/features/build/parts/StructurePreview";

// A real seeded spec with every Overview component (required, not imported: see templates.test.tsx).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DEFAULT_TEMPLATES } = require("../../../../src/lib/templates/defaults") as {
  DEFAULT_TEMPLATES: { slug: string; name: string; spec: TemplateSpec }[];
};

const mockDismissTo = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ dismissTo: mockDismissTo, push: jest.fn() }) }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pathOf = (url: unknown) => String(url).replace(/^https?:\/\/[^/]+/, "");

const HIDDEN = { includeHiddenElements: true };

let client: QueryClient;
function show(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  fetchMock.mockReset();
  mockDismissTo.mockReset();
});
afterEach(() => client?.clear());

describe("StructurePreview", () => {
  it("names each table with its column count, and each column with what goes in it", () => {
    show(
      <StructurePreview
        structure={{
          tables: [
            {
              name: "Expenses",
              fields: [
                { name: "Amount", type: "currency", currency: "MYR" },
                {
                  name: "Category",
                  type: "select",
                  choices: ["Food", "Rent", "Fuel", "Gym", "Books", "Gifts", "Travel", "Other"],
                },
                { name: "Paid on", type: "date" },
              ],
            },
            { name: "Weigh-ins", fields: [{ name: "Weight", type: "number", unit: "kg" }] },
          ],
        }}
      />,
    );
    expect(screen.getByText("Proposed tables")).toBeOnTheScreen();
    expect(screen.getByLabelText("Expenses, 3 columns")).toBeOnTheScreen();
    expect(screen.getByLabelText("Weigh-ins, 1 column")).toBeOnTheScreen();
    expect(screen.getByLabelText("Amount, amount in RM")).toBeOnTheScreen();
    // Every choice is named: the person is deciding on them.
    expect(
      screen.getByLabelText("Category, choice: food, rent, fuel, gym, books, gifts, travel, other"),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText("Paid on, date")).toBeOnTheScreen();
    expect(screen.getByLabelText("Weight, number, kg")).toBeOnTheScreen();
    expect(screen.getAllByTestId("structure-table")).toHaveLength(2);
    // Under the tables, once, the line that says AI proposed them: plain text VoiceOver reads after the last table.
    const card = within(screen.getByTestId("build-part-structure"));
    expect(card.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(1);
    expect(card.getByTestId("build-ai-disclosure")).not.toHaveProp("accessibilityElementsHidden", true);
    expect(card.getByTestId("build-ai-disclosure")).toHaveProp("allowFontScaling", true);
  });

  it("leaves out a column the stream has not named yet", () => {
    show(
      <StructurePreview structure={{ tables: [{ name: "Notes", fields: [{ name: "Body", type: "text" }, {}] }] }} />,
    );
    expect(screen.getByLabelText("Notes, 1 column")).toBeOnTheScreen();
    expect(screen.getByLabelText("Body, text")).toBeOnTheScreen();
  });
});

describe("QuestionCard", () => {
  const OPTIONS = ["Mornings", "Evenings", "Weekends"];

  it("answers one-answer questions at a tap", () => {
    const onAnswer = jest.fn();
    show(<QuestionCard question="When?" options={OPTIONS} multiple={false} answer={null} open onAnswer={onAnswer} />);
    expect(screen.getByText("Choose one")).toBeOnTheScreen();
    expect(screen.queryByTestId("question-continue")).toBeNull();
    fireEvent.press(screen.getByLabelText("Evenings"));
    expect(onAnswer).toHaveBeenCalledWith("Evenings");
  });

  it("takes the person's own words under Something else, sent with Continue once typed", () => {
    const onAnswer = jest.fn();
    show(<QuestionCard question="When?" options={OPTIONS} multiple={false} answer={null} open onAnswer={onAnswer} />);
    fireEvent.press(screen.getByTestId("question-other"));
    expect(screen.getByTestId("question-other")).toBeChecked();
    expect(screen.getByTestId("question-continue")).toBeDisabled();
    fireEvent.press(screen.getByTestId("question-continue"));
    expect(onAnswer).not.toHaveBeenCalled();
    // Typing stops at the shared answer limit the server keeps (build-history.ts), not a cap of the app's own.
    expect(screen.getByLabelText("Your own answer").props.maxLength).toBe(MAX_CHAT_ANSWER_CHARS);

    fireEvent.changeText(screen.getByLabelText("Your own answer"), " Lunch breaks ");
    fireEvent(screen.getByLabelText("Your own answer"), "submitEditing");
    expect(onAnswer).toHaveBeenCalledWith("Lunch breaks");
  });

  it("takes several answers in the order tapped, and Continue sends them", () => {
    const onAnswer = jest.fn();
    show(<QuestionCard question="Show?" options={OPTIONS} multiple answer={null} open onAnswer={onAnswer} />);
    expect(screen.getByText("Choose any that apply")).toBeOnTheScreen();
    expect(screen.getByTestId("question-continue")).toBeDisabled();
    fireEvent.press(screen.getByLabelText("Weekends"));
    fireEvent.press(screen.getByLabelText("Mornings"));
    fireEvent.press(screen.getByLabelText("Evenings"));
    fireEvent.press(screen.getByLabelText("Evenings"));
    expect(screen.getByLabelText("Weekends")).toBeChecked();
    expect(screen.getByLabelText("Evenings")).not.toBeChecked();
    fireEvent.press(screen.getByTestId("question-other"));
    fireEvent.changeText(screen.getByLabelText("Your own answer"), "Holidays");
    fireEvent.press(screen.getByTestId("question-continue"));
    expect(onAnswer).toHaveBeenCalledWith("Weekends, Mornings, Holidays");
  });

  it("keeps an answered question as a closed record of what was chosen", () => {
    const onAnswer = jest.fn();
    show(
      <QuestionCard
        question="Show?"
        options={OPTIONS}
        multiple
        answer="Mornings, Holidays"
        open={false}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByLabelText("Mornings")).toBeChecked();
    expect(screen.getByLabelText("Mornings")).toBeDisabled();
    expect(screen.getByLabelText("Evenings")).not.toBeChecked();
    expect(screen.getByLabelText("Something else: Holidays")).toBeChecked();
    expect(screen.queryByTestId("question-continue")).toBeNull();
    expect(screen.queryByLabelText("Your own answer")).toBeNull();
    fireEvent.press(screen.getByLabelText("Evenings"));
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe("AppReady", () => {
  const spec = {
    ...DEFAULT_TEMPLATES[0].spec,
    app: { ...DEFAULT_TEMPLATES[0].spec.app, slug: "gym-log", name: "Gym log" },
  };

  it("holds the card's place, then draws the app from its exported spec with Open App", async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementation((url: string) => {
      expect(pathOf(url)).toBe("/api/apps/gym-log/spec");
      return new Promise<Response>((resolve) => (answer = resolve));
    });
    show(<AppReady name={BUILT.name} slug={BUILT.slug} tables={BUILT.tables} />);
    expect(screen.getByTestId("app-ready-loading")).toBeOnTheScreen();
    expect(screen.getByLabelText("Gym log, loading")).toBeOnTheScreen();
    // Nothing the builder made is drawn yet, so nothing is disclosed yet.
    expect(screen.queryByText(BUILD_AI_DISCLOSURE)).toBeNull();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => answer(json(200, { spec, warnings: [], skipped: [] })));
    expect(await screen.findByTestId("build-part-app")).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    const stores = spec.collections.map((c) => c.label.toLowerCase()).join(", ");
    expect(screen.getByText(`Stores ${stores}`)).toBeOnTheScreen();
    // The card says AI made the app, as part of it.
    expect(within(screen.getByTestId("build-part-app")).getByText(BUILD_AI_DISCLOSURE)).toBeOnTheScreen();
    // The thumb draws the Overview's cards from sample entries once it is measured.
    const thumb = screen.getByTestId("template-thumb", HIDDEN);
    expect(screen.queryByTestId("bento", HIDDEN)).toBeNull();
    fireEvent(thumb, "layout", { nativeEvent: { layout: { width: 370, height: 231, x: 0, y: 0 } } });
    expect(screen.getByTestId("bento", HIDDEN)).toBeOnTheScreen();

    fireEvent.press(screen.getByLabelText("Open Gym log"));
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-log");
  });

  it("says when the app was deleted since, with no way into it", async () => {
    fetchMock.mockResolvedValue(json(404, { error: "Not found", missing: true }));
    show(<AppReady name={BUILT.name} slug={BUILT.slug} tables={BUILT.tables} />);
    expect(await screen.findByText("This app was deleted.")).toBeOnTheScreen();
    expect(screen.queryByTestId("app-ready-open")).toBeNull();
    expect(screen.queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
  });

  it("falls back to the plain card when the spec cannot be read", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "Something went wrong" }));
    show(<AppReady name={BUILT.name} slug={BUILT.slug} tables={BUILT.tables} />);
    expect(await screen.findByTestId("app-ready-plain")).toBeOnTheScreen();
    expect(screen.getByText("Workouts: Exercise, Weight")).toBeOnTheScreen();
    // The plain card says it too, under the card rather than inside its panel.
    expect(screen.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(1);
    expect(within(screen.getByTestId("app-ready-plain")).queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
    fireEvent.press(screen.getByTestId("app-ready-open"));
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-log");
  });

  it("draws the small spec a fresh build exports", async () => {
    fetchMock.mockResolvedValue(json(200, { spec: BUILT_SPEC, warnings: [], skipped: [] }));
    show(<AppReady name={BUILT.name} slug={BUILT.slug} tables={BUILT.tables} />);
    expect(await screen.findByText("Stores workouts")).toBeOnTheScreen();
  });
});

describe("DesignView", () => {
  it("draws the view with Add to Overview, and opens the app it was made for", async () => {
    const posted: { path: string; body: unknown }[] = [];
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      posted.push({ path: pathOf(url), body: JSON.parse(String(init.body ?? "null")) });
      return json(200, { component: { id: "c1" } });
    });
    show(<DesignView view={VIEW} />);
    expect(screen.getByText(VIEW.title)).toBeOnTheScreen();
    expect(screen.getByTestId("ai-disclosure")).toBeOnTheScreen();

    await act(async () => fireEvent.press(screen.getByTestId("view-add")));
    await waitFor(() => expect(screen.getByTestId("view-added")).toBeOnTheScreen());
    expect(posted).toEqual([{ path: "/api/apps/gym-log/views", body: { title: VIEW.title, config: VIEW.config } }]);

    fireEvent.press(screen.getByText("Open Gym log"));
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-log");
  });

  it("offers no way in for a view of the retired kind", () => {
    show(<DesignView view={{ ...VIEW, kind: "code" } as unknown as DesignViewOutput} />);
    expect(screen.getByText("This view was made with a design mode that is no longer available.")).toBeOnTheScreen();
    expect(screen.queryByTestId("view-open-app")).toBeNull();
  });
});
