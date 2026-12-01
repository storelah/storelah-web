// The setup runner, on the Expenses fixture: empty to start, checked as she goes, the engine's figure on Ready, and Start
// sending the answers once with its client key.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Keyboard, ScrollView, StyleSheet, type EmitterSubscription } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { openSetup, useSetupDraft } from "@/features/setup/draft";
import { SetupRunner } from "@/features/setup/SetupRunner";
import { ApiFailure } from "@/lib/api/client";
import { useHomeStore } from "@/store/home";
import { setAppearance } from "@/ui/appearance";
import { BREAKDOWN, COLORS, EXPENSES_LOOK, SUMMARY_BAR_DARK, THEME, ThemeInkProvider } from "@/ui/tokens";

import { AINA_ANSWERS, EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => {
  const real = jest.requireActual("@/lib/api/client");
  return {
    ...real,
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    apiPost: (path: string, json: unknown) => mockApiFetch(path, { method: "POST", body: JSON.stringify(json) }),
  };
});
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
// A new key each time one is minted.
jest.mock("expo-crypto", () => {
  let n = 0;
  return { randomUUID: () => `key-${(n += 1)}` };
});
jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
    dismissTo: mockDismissTo,
    back: mockBack,
    replace: mockReplace,
    canGoBack: () => mockCanGoBack,
  }),
}));

const template = { slug: "finance", name: "Expenses", spec: EXPENSES_V2, status: "published", isMine: false };

function draw(step: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["templates", "finance"], { template, warnings: [] });
  mockApiFetch.mockResolvedValue({ template, warnings: [] });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <ThemeInkProvider>
          <SetupRunner slug="finance" stepId={step} />
        </ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** The runner on a template the server can't give: gone (404) or not reached. */
let failing: QueryClient | null = null;
afterEach(() => {
  failing?.clear();
  failing = null;
});
function drawFailing(error: Error) {
  const client = (failing = new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  mockApiFetch.mockRejectedValue(error);
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <SetupRunner slug="exercise" stepId="salary" />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  act(() => useSetupDraft.getState().reset());
});

describe("setup", () => {
  it("starts empty, with Next off until the salary is right", async () => {
    draw("salary");
    expect(await screen.findByText("What's your salary?")).toBeTruthy();
    expect(screen.getByText("After EPF and tax.")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    for (const key of ["4", "9", "9"]) fireEvent.press(screen.getByTestId(`key-${key}`));
    expect(screen.getByText("At least RM 500 a month.")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    fireEvent.press(screen.getByTestId("key-del"));
    fireEvent.press(screen.getByTestId("key-del"));
    fireEvent.press(screen.getByTestId("key-del"));
    fireEvent.press(screen.getByTestId("key-3"));
    fireEvent.press(screen.getByTestId("key-3"));
    fireEvent.press(screen.getByTestId("key-00"));
    expect(screen.getByTestId("flow-money-value")).toHaveTextContent("3,300");
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(useSetupDraft.getState().answers.salary).toBe(3300);
    expect(mockPush).toHaveBeenCalledWith("/setup/finance/payday");
  });

  it("names the currency under the salary, ringgit first; a pick changes the prefix, the field's name and its words", async () => {
    draw("salary");
    expect(await screen.findByText("What's your salary?")).toBeTruthy();
    const row = screen.getByTestId("setup-currency-row");
    expect(row).toHaveTextContent("CurrencyRM · Malaysian ringgit");
    expect(row.props.accessibilityLabel).toBe("Currency, RM, Malaysian ringgit");
    expect(screen.getByTestId("flow-money-symbol")).toHaveTextContent("RM");
    expect(screen.getByTestId("flow-money").props.accessibilityLabel).toMatch(/^Salary in ringgit, /);
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({
      minHeight: 44,
      marginTop: 4,
      paddingHorizontal: 4,
      gap: 8,
    });

    fireEvent.press(row);
    expect(screen.getByTestId("currency-sheet")).toBeOnTheScreen();
    // Its title, at the sheet size, and its Close.
    const title = screen.getAllByText("Currency").find((t) => t.props.accessibilityRole === "header")!;
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({ fontSize: 22, lineHeight: 28 });
    expect(screen.getByTestId("currency-sheet-close")).toBeOnTheScreen();
    const ringgit = screen.getByTestId("currency-MYR");
    expect(ringgit.props.accessibilityRole).toBe("radio");
    expect(ringgit.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("currency-SGD").props.accessibilityState).toMatchObject({ checked: false });
    for (const code of ["MYR", "SGD", "USD", "IDR", "THB", "PHP"])
      expect(screen.getByTestId(`currency-${code}`)).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId("currency-SGD"));
    expect(screen.queryByTestId("currency-sheet")).toBeNull();
    expect(useSetupDraft.getState().currency).toBe("SGD");
    expect(screen.getByTestId("setup-currency-row")).toHaveTextContent("CurrencyS$ · Singapore dollar");
    expect(screen.getByTestId("flow-money-symbol")).toHaveTextContent("S$");
    expect(screen.getByTestId("flow-money").props.accessibilityLabel).toMatch(/^Salary in Singapore dollars, /);
    for (const key of ["4", "9", "9"]) fireEvent.press(screen.getByTestId(`key-${key}`));
    expect(screen.getByText("At least S$500 a month.")).toBeTruthy();
  });

  it("sends the currency picked, and Ready writes its figures in it", async () => {
    jest.useFakeTimers({
      now: new Date("2026-11-15T01:41:00Z"),
      doNotFake: ["nextTick", "setImmediate", "queueMicrotask"],
    });
    try {
      draw("ready");
      await screen.findByTestId("flow-start");
      act(() => {
        const { answer, pickCurrency } = useSetupDraft.getState();
        answer("salary", AINA_ANSWERS.salary);
        answer("payday", AINA_ANSWERS.payday);
        answer("commitments", AINA_ANSWERS.commitments);
        answer("save", AINA_ANSWERS.save);
        pickCurrency("SGD");
      });
      expect(screen.getByTestId("flow-figure")).toHaveTextContent("S$33");
      expect(screen.getByTestId("flow-summary")).toHaveTextContent("CommitmentsS$2,030SavingsS$254SpendingS$1,016");
      mockApiFetch.mockResolvedValueOnce({ slug: "expenses", name: "Expenses" });
      await act(async () => {
        fireEvent.press(screen.getByTestId("flow-start"));
      });
      const [, init] = mockApiFetch.mock.calls.find(([p]) => p === "/api/templates/finance/setup")!;
      expect(JSON.parse(init.body).answers.currency).toBe("SGD");
    } finally {
      jest.useRealTimers();
    }
  });

  it("an unknown step says so, with a way back", async () => {
    draw("nowhere");
    expect(await screen.findByText("This is not here any more")).toBeTruthy();
    fireEvent.press(screen.getByTestId("flow-not-here-back"));
    expect(mockBack).toHaveBeenCalled();
  });

  it("a link to a template that's gone says so, with a way back", async () => {
    drawFailing(new ApiFailure(404, "error", "That template is no longer available."));
    expect(await screen.findByText("This is not here any more")).toBeTruthy();
    expect(screen.queryByText("This did not load")).toBeNull();
    fireEvent.press(screen.getByTestId("flow-not-here-back"));
    expect(mockBack).toHaveBeenCalled();
  });

  it("opened cold on a link to a template that's gone, its way back is Home", async () => {
    mockCanGoBack = false;
    drawFailing(new ApiFailure(404, "error", "That template is no longer available."));
    fireEvent.press(await screen.findByTestId("flow-not-here-back"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/apps");
  });

  it("a template that did not load offers Try Again and a way back", async () => {
    drawFailing(new TypeError("Network request failed"));
    expect(await screen.findByText("This did not load")).toBeTruthy();
    expect(screen.getByText("Try Again")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(mockBack).toHaveBeenCalled();
  });

  it("the wheel opens on the 25th, and coming in again starts afresh", async () => {
    draw("payday");
    expect(await screen.findByTestId("flow-picked")).toHaveTextContent("On the 25th of every month");
    act(() => useSetupDraft.getState().answer("salary", 3300));
    const key = useSetupDraft.getState().clientKey;
    fireEvent.press(screen.getByTestId("flow-back"));
    expect(mockBack).toHaveBeenCalled();
    act(() => openSetup({ push: mockPush }, "finance", "salary"));
    expect(mockPush).toHaveBeenCalledWith("/setup/finance/salary");
    const { answers, clientKey } = useSetupDraft.getState();
    expect(answers.salary).toBeUndefined();
    expect(clientKey).not.toBe(key);
  });

  it("the list tallies down to Left, and won't go on when it's short", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    act(() => useSetupDraft.getState().answer("salary", 1000));
    fireEvent.press(screen.getByTestId("flow-add"));
    expect(screen.getByText("Give it a name, like Insurance.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("flow-add-what"), "Rent");
    fireEvent.changeText(screen.getByTestId("flow-add-amount"), "1,200");
    fireEvent.press(screen.getByTestId("flow-add"));
    expect(screen.getByText("Every 1st")).toBeTruthy();
    expect(screen.getByText("Short by")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    fireEvent.press(screen.getByTestId("flow-row-0-remove"));
    expect(screen.getByText("Left")).toBeTruthy();
  });

  it("the savings step asks an amount from what's left: ready ones, another typed, and its share said (revision 10)", async () => {
    draw("save");
    await screen.findByTestId("flow-save-screen");
    // Nothing picked yet: Next waits.
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("commitments", AINA_ANSWERS.commitments);
    });
    expect(screen.getByText("How much do you want to save?")).toBeTruthy();
    expect(screen.getByText("Each month, from the RM 1,270 left after commitments.")).toBeTruthy();
    fireEvent.press(screen.getByTestId("flow-save-300"));
    expect(useSetupDraft.getState().answers.save).toBe(300);
    expect(screen.getByTestId("flow-save-line")).toHaveTextContent("24% of what's left · RM 970 to spend");
    expect(screen.getByTestId("flow-next")).not.toBeDisabled();
    fireEvent.changeText(screen.getByTestId("flow-save-other"), "254");
    expect(useSetupDraft.getState().answers.save).toBe(254);
    expect(screen.getByTestId("flow-save-line")).toHaveTextContent("20% of what's left · RM 1,016 to spend");
    fireEvent.changeText(screen.getByTestId("flow-save-other"), "1300");
    expect(screen.getByTestId("flow-save-line")).toHaveTextContent("More than the RM 1,270 left after commitments.");
    expect(screen.getByTestId("flow-next")).toBeDisabled();
  });

  it("with the keyboard up, the commitments and the savings go to their end: the totals stay above Next", async () => {
    const shown: (() => void)[] = [];
    const listen = jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, cb: () => void) => {
      if (event === "keyboardDidShow") shown.push(cb);
      return { remove: () => {} } as EmitterSubscription;
    }) as unknown as typeof Keyboard.addListener);
    const toEnd = jest
      .spyOn(ScrollView.prototype as unknown as { scrollToEnd: () => void }, "scrollToEnd")
      .mockImplementation(() => {});
    try {
      for (const [step, totals] of [
        ["commits", "flow-tally"],
        ["save", "flow-save-line"],
      ]) {
        const view = draw(step);
        await screen.findByTestId(totals);
        toEnd.mockClear();
        act(() => shown.splice(0).forEach((show) => show()));
        expect(toEnd).toHaveBeenCalledWith({ animated: true });
        view.unmount();
      }
    } finally {
      listen.mockRestore();
      toEnd.mockRestore();
    }
  });

  it("Your numbers comes from the engine, and Start sends once then lands on the Shelf", async () => {
    jest.useFakeTimers({
      now: new Date("2026-11-15T01:41:00Z"),
      doNotFake: ["nextTick", "setImmediate", "queueMicrotask"],
    });
    try {
      draw("ready");
      await screen.findByTestId("flow-start");
      act(() => {
        const { answer } = useSetupDraft.getState();
        answer("salary", AINA_ANSWERS.salary);
        answer("payday", AINA_ANSWERS.payday);
        answer("commitments", AINA_ANSWERS.commitments);
        answer("save", AINA_ANSWERS.save);
      });
      expect(screen.getByText("Your numbers")).toBeTruthy();
      expect(screen.getByTestId("flow-figure")).toHaveTextContent("RM 33");
      // Each month: the salary's bar under its bracket, then a row each, with no Balance row.
      expect(
        screen.getByLabelText("Salary RM 3,300: Commitments RM 2,030, Savings RM 254, Spending RM 1,016"),
      ).toBeTruthy();
      expect(screen.getByTestId("flow-summary")).toHaveTextContent("CommitmentsRM 2,030SavingsRM 254SpendingRM 1,016");
      expect(screen.queryByText("Balance")).toBeNull();
      // This pay month in words: the month it ends in, its dates, the sum.
      const month = screen.getByTestId("flow-numbers-pay-month");
      expect(month).toHaveTextContent("This November has 31 days.25th Oct – 24th NovRM 1,016 to spend ÷ 31 days");
      expect(screen.getByText("Your daily rate")).toBeTruthy();
      expect(screen.getByText("a day")).toBeTruthy();

      const key = useSetupDraft.getState().clientKey;
      // Home was left on an app's Home page (a capture decided for To-do): Start still lands on the Shelf.
      act(() => useHomeStore.getState().select("todo"));
      mockApiFetch.mockResolvedValueOnce({ slug: "expenses", name: "Expenses" });
      await act(async () => {
        fireEvent.press(screen.getByTestId("flow-start"));
      });
      const [path, init] = mockApiFetch.mock.calls.find(([p]) => p === "/api/templates/finance/setup")!;
      expect(path).toBe("/api/templates/finance/setup");
      // The currency goes beside the answers: ringgit, as none was picked (round 64).
      expect(JSON.parse(init.body)).toEqual({ answers: { ...AINA_ANSWERS, currency: "MYR" }, clientKey: key });
      // The Shelf, the new app's poster on it: no app Home page (Expenses' README, "Template page → setup → Home").
      expect(useHomeStore.getState().appsPage).toBe(true);
      expect(mockDismissTo).toHaveBeenCalledWith("/apps");
      expect(mockPush).not.toHaveBeenCalledWith(expect.stringMatching(/^\/apps\//));
    } finally {
      jest.useRealTimers();
    }
  });

  it("a Start refused as already set up (409) lands on the Shelf, where theirs is", async () => {
    draw("ready");
    await screen.findByTestId("flow-start");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("payday", AINA_ANSWERS.payday);
      answer("commitments", AINA_ANSWERS.commitments);
      answer("save", AINA_ANSWERS.save);
      useHomeStore.getState().select("todo");
    });
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path === "/api/templates/finance/setup") throw new ApiFailure(409, "error", "You already have Expenses.");
      return { template, warnings: [], yours: { slug: "expenses", name: "Expenses" } };
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-start"));
    });
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps"));
    expect(useHomeStore.getState().appsPage).toBe(true);
    expect(screen.queryByTestId("flow-error")).toBeNull();
  });

  it("a refusal from the server stays on Ready, in its words", async () => {
    draw("ready");
    await screen.findByTestId("flow-start");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("payday", AINA_ANSWERS.payday);
      answer("commitments", AINA_ANSWERS.commitments);
      answer("save", AINA_ANSWERS.save);
    });
    mockApiFetch.mockRejectedValueOnce(new Error("Check your connection."));
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-start"));
    });
    expect(screen.getByTestId("flow-error")).toBeTruthy();
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("after a Start that failed, the same answers keep the key, and changed ones send a new one", async () => {
    draw("ready");
    await screen.findByTestId("flow-start");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("payday", AINA_ANSWERS.payday);
      answer("commitments", AINA_ANSWERS.commitments);
      answer("save", AINA_ANSWERS.save);
    });
    const keys = () =>
      mockApiFetch.mock.calls
        .filter(([p]) => p === "/api/templates/finance/setup")
        .map(([, init]) => JSON.parse(init.body).clientKey as string);
    // The reply timed out: the app may have been made, so the same answers again must find it.
    mockApiFetch.mockRejectedValueOnce(new Error("Check your connection."));
    await act(async () => fireEvent.press(screen.getByTestId("flow-start")));
    mockApiFetch.mockRejectedValueOnce(new Error("Check your connection."));
    await act(async () => fireEvent.press(screen.getByTestId("flow-start")));
    expect(keys()[1]).toBe(keys()[0]);
    act(() => useSetupDraft.getState().answer("salary", 4000));
    mockApiFetch.mockRejectedValueOnce(new Error("Check your connection."));
    await act(async () => fireEvent.press(screen.getByTestId("flow-start")));
    expect(keys()[0]).toMatch(/^key-/);
    expect(keys()[2]).toMatch(/^key-/);
    expect(keys()[2]).not.toBe(keys()[0]);
  });
});

// Dark mode (Settings › Appearance, board v103's dark `:root`): every screen of setup on the scheme's page, greys and
// inks; the brand's fills stay, its words lift; the Your numbers bar takes the board's `--sum-*` in dark.
describe.each(["light", "dark"] as const)("setup in %s", (scheme) => {
  const t = THEME[scheme];
  beforeEach(() => act(() => setAppearance(scheme)));
  afterEach(() => act(() => setAppearance("system")));

  it("the salary: the page, the field, the keys, the back button and the words", async () => {
    draw("salary");
    expect(await screen.findByText("What's your salary?")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByTestId("flow-money-screen")).toHaveStyle({ backgroundColor: t.ink.bg });
    expect(screen.getByText("After EPF and tax.")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getByTestId("flow-back")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByTestId("flow-money")).toHaveStyle({ backgroundColor: t.ink.surface, borderColor: COLORS.brand });
    expect(screen.getByTestId("flow-money-symbol")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getByTestId("key-1")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByText("Currency")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getByText("RM · Malaysian ringgit")).toHaveStyle({ color: t.ink.ink });
    // A refused amount: the hint in the over colour.
    for (const key of ["4", "9", "9"]) fireEvent.press(screen.getByTestId(`key-${key}`));
    expect(screen.getByText("At least RM 500 a month.")).toHaveStyle({ color: t.over });
    expect(screen.getByTestId("flow-money")).toHaveStyle({ borderColor: t.over });
    // The currency's pick list: a sheet on the page's colour over the scrim, Close on the soft grey.
    fireEvent.press(screen.getByTestId("setup-currency-row"));
    expect(screen.getByTestId("currency-sheet")).toHaveStyle({ backgroundColor: t.ink.bg });
    // The scrim sits beside the sheet, which is modal to VoiceOver.
    expect(screen.getByTestId("currency-sheet-scrim", { includeHiddenElements: true })).toHaveStyle({
      backgroundColor: t.scrim,
    });
    expect(screen.getByTestId("currency-sheet-close")).toHaveStyle({ backgroundColor: t.ink.surface });
  });

  it("the payday wheel: its band in the brand's tint, the day picked in its words", async () => {
    draw("payday");
    expect(await screen.findByTestId("flow-picked")).toHaveStyle({ color: t.ink.ink2 });
    // The rows are hidden from VoiceOver: the wheel itself is the adjustable control.
    const wheel = within(screen.getByTestId("wheel-day"));
    expect(wheel.getByText("25th", { includeHiddenElements: true })).toHaveStyle({ color: t.brandInk });
    expect(wheel.getByText("24th", { includeHiddenElements: true })).toHaveStyle({ color: t.secondaryText });
  });

  it("the commitments: the list and the add row on the grey, the keyboard in the scheme", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    const what = screen.getByTestId("flow-add-what");
    expect(what).toHaveStyle({ color: t.ink.ink, backgroundColor: t.ink.surface });
    expect(what.props.placeholderTextColor).toBe(t.secondaryText);
    expect(what.props.keyboardAppearance).toBe(t.keyboard);
    expect(screen.getByTestId("flow-list")).toHaveStyle({ backgroundColor: t.ink.surface });
  });

  it("Your numbers: the cards on the grey, the bar's savings and spending in the scheme's", async () => {
    draw("ready");
    await screen.findByTestId("flow-start");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("payday", AINA_ANSWERS.payday);
      answer("commitments", AINA_ANSWERS.commitments);
      answer("save", AINA_ANSWERS.save);
    });
    expect(screen.getByTestId("flow-numbers-month")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByTestId("flow-part-commit")).toHaveStyle({ backgroundColor: BREAKDOWN[scheme].commit });
    expect(screen.getByTestId("flow-part-save")).toHaveStyle({
      backgroundColor: scheme === "dark" ? SUMMARY_BAR_DARK.save : EXPENSES_LOOK.accent,
    });
    expect(screen.getByTestId("flow-part-spend")).toHaveStyle({
      backgroundColor: scheme === "dark" ? SUMMARY_BAR_DARK.spend : COLORS.calSpend,
    });
    expect(screen.getByTestId("flow-figure")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByText("Your daily rate")).toHaveStyle({ color: t.ink.ink2 });
  });
});
