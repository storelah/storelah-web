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
import { useUndo } from "@/features/shell/UndoRing";
import { BREAKDOWN, COLORS, EXPENSES_LOOK, PIPELINE, SUMMARY_BAR_DARK, THEME, ThemeInkProvider } from "@/ui/tokens";

import { AINA_ANSWERS, EXPENSES_SLUG, EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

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

/** The commitments' foot laid out: the tally over Next, 128 tall. */
const footUp = () =>
  fireEvent(screen.getByTestId("flow-list-foot"), "layout", {
    nativeEvent: { layout: { x: 0, y: 0, width: 370, height: 128 } },
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  act(() => useSetupDraft.getState().reset());
  act(() => useUndo.setState({ offer: null, told: false }));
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

  it("Expenses' commitments start from Rent and a car loan; another template's list starts empty", () => {
    act(() => useSetupDraft.getState().begin(EXPENSES_SLUG, EXPENSES_V2.setup!));
    expect(useSetupDraft.getState().answers.commitments).toEqual([
      { what: "Rent", amount: 750, day: 1 },
      { what: "Car loan", amount: 550, day: 5 },
    ]);
    act(() => useSetupDraft.getState().begin("finance", EXPENSES_V2.setup!));
    expect(useSetupDraft.getState().answers.commitments).toEqual([]);
  });

  it("the steps are a pipeline: the real steps by name, done and current in green, no half-filled bar", async () => {
    draw("payday");
    const pipe = await screen.findByTestId("flow-steps");
    expect(pipe.props.accessibilityLabel).toBe("Step 2 of 4: Payday");
    for (const word of ["Salary", "Payday", "Commitments", "Savings"])
      expect(within(pipe).getByText(word)).toBeTruthy();
    // Step 1 is done: its circle green and its bar into step 2 filled; the bar after step 2 is empty.
    expect(screen.getByTestId("flow-step-1-circle")).toHaveStyle({ backgroundColor: PIPELINE.light.ok });
    expect(screen.getByTestId("flow-step-1-fill")).toBeTruthy();
    expect(screen.queryByTestId("flow-step-2-fill")).toBeNull();
    expect(screen.getByTestId("flow-step-3-circle")).toHaveStyle({ backgroundColor: THEME.light.ink.surface2 });
    expect(within(screen.getByTestId("flow-step-1-circle")).getByText("1")).toHaveStyle({
      color: PIPELINE.light.okInk,
    });
  });

  it("the commitments table: What, Amount and Due as ordinals, a trash on each row, the tally read across", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("commitments", AINA_ANSWERS.commitments);
    });
    expect(
      screen.getByText("Recurring costs you pay every month, like rent, loans, family and instalments."),
    ).toBeTruthy();
    const table = within(screen.getByTestId("flow-list"));
    for (const head of ["What", "Amount (RM)", "Due"])
      expect(table.getByText(head, { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId("flow-row-0-due")).toHaveTextContent("1st");
    expect(screen.getByTestId("flow-row-1-due")).toHaveTextContent("5th");
    expect(screen.getByTestId("flow-row-2-due")).toHaveTextContent("25th");
    expect(screen.getByTestId("flow-row-5-due")).toHaveTextContent("Last day");
    expect(screen.getByLabelText("Rent, RM 750, due on the 1st")).toBeTruthy();
    expect(screen.getByLabelText("PTPTN, RM 100, due on the last day")).toBeTruthy();
    expect(screen.getByLabelText("Delete Myvi loan")).toBeTruthy();
    expect(screen.getByTestId("flow-tally").props.accessibilityLabel).toBe(
      "Salary RM 3,300, Commitments RM 2,030, Balance RM 1,270",
    );
    expect(screen.getByTestId("flow-add")).toHaveTextContent("Add a commitment");
  });

  it("a row's trash folds it away and offers Undo over the tally; Undo puts it back where it was", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", AINA_ANSWERS.salary);
      answer("commitments", AINA_ANSWERS.commitments);
    });
    const names = () => (useSetupDraft.getState().answers.commitments as { what: string }[]).map((r) => r.what);
    const all = AINA_ANSWERS.commitments.map((r) => r.what);
    fireEvent.press(screen.getByTestId("flow-row-1-delete"));
    // It folds away first, then leaves the list.
    await waitFor(() => expect(names()).toEqual(all.filter((w) => w !== "Myvi loan")));
    expect(screen.getByTestId("flow-tally").props.accessibilityLabel).toBe(
      "Salary RM 3,300, Commitments RM 1,450, Balance RM 1,850",
    );
    // Lifted 12 over the tally: the tally and Next stand 128 tall over the foot's 34.
    footUp();
    expect(screen.getByTestId("undo-ring-place")).toHaveStyle({ bottom: 128 + 34 + 12 });
    const ring = screen.getByTestId("undo-ring");
    expect(ring.props.accessibilityLabel).toBe("Undo Myvi loan deleted");
    fireEvent.press(ring);
    expect(names()).toEqual(all);
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });

  it("opening Add or a row makes a delete waiting for Undo final; Add checks the name and the amount", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", 3300);
      answer("commitments", [
        { what: "Rent", amount: 750, day: 1 },
        { what: "Car loan", amount: 550, day: 5 },
      ]);
    });
    footUp();
    fireEvent.press(screen.getByTestId("flow-row-0-delete"));
    expect(await screen.findByTestId("undo-ring")).toBeTruthy();
    fireEvent.press(screen.getByTestId("flow-add"));
    expect(useUndo.getState().offer).toBeNull();
    expect(screen.queryByTestId("undo-ring")).toBeNull();
    const sheet = within(screen.getByTestId("row-sheet"));
    expect(sheet.getByText("Add a commitment")).toBeTruthy();
    expect(sheet.getByText("Due")).toBeTruthy();
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Give it a name, like Insurance.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-what"), "Car loan");
    fireEvent.changeText(screen.getByTestId("row-amount"), "120");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Car loan is already on the list.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-what"), "Gym");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(useSetupDraft.getState().answers.commitments).toEqual([
      { what: "Car loan", amount: 550, day: 5 },
      { what: "Gym", amount: 120, day: 1 },
    ]);
    expect(screen.getByTestId("flow-row-1-due")).toHaveTextContent("1st");
    // A row opens its own drawer (board v127 SHEETS.commit): its name the title and in What, and Remove under Save.
    fireEvent.press(screen.getByTestId("flow-row-0"));
    expect(within(screen.getByTestId("row-sheet")).getByText("Car loan")).toBeTruthy();
    expect(screen.getByTestId("row-what").props.value).toBe("Car loan");
    fireEvent.press(screen.getByTestId("row-remove"));
    expect(useSetupDraft.getState().answers.commitments).toEqual([{ what: "Gym", amount: 120, day: 1 }]);
  });

  it("short of the salary, the total says Short by and Next waits", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    act(() => {
      const { answer } = useSetupDraft.getState();
      answer("salary", 1000);
      answer("commitments", [{ what: "Rent", amount: 1200, day: 1 }]);
    });
    expect(screen.getByText("Short by")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    fireEvent.press(screen.getByTestId("flow-row-0-delete"));
    expect(await screen.findByText("Balance")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).not.toBeDisabled();
  });

  it("the savings step asks an amount from what's left: ready ones or another typed, red only when too much", async () => {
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
    // Round 95: no share line; only "more than what's left" says anything.
    expect(screen.queryByTestId("flow-save-line")).toBeNull();
    expect(screen.getByTestId("flow-next")).not.toBeDisabled();
    fireEvent.changeText(screen.getByTestId("flow-save-other"), "254");
    expect(useSetupDraft.getState().answers.save).toBe(254);
    expect(screen.queryByTestId("flow-save-line")).toBeNull();
    fireEvent.changeText(screen.getByTestId("flow-save-other"), "1300");
    expect(screen.getByTestId("flow-save-line")).toHaveTextContent("More than the RM 1,270 left after commitments.");
    expect(screen.getByTestId("flow-next")).toBeDisabled();
  });

  it("with the keyboard up, the savings go to their end, above Next", async () => {
    const shown: (() => void)[] = [];
    const listen = jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, cb: () => void) => {
      if (event === "keyboardDidShow") shown.push(cb);
      return { remove: () => {} } as EmitterSubscription;
    }) as unknown as typeof Keyboard.addListener);
    const toEnd = jest
      .spyOn(ScrollView.prototype as unknown as { scrollToEnd: () => void }, "scrollToEnd")
      .mockImplementation(() => {});
    try {
      for (const [step, totals] of [["save", "flow-save-screen"]]) {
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
      // This pay month in words: the month it ends in and its dates; no "÷ days" sum (round 95).
      const month = screen.getByTestId("flow-numbers-pay-month");
      expect(month).toHaveTextContent("This November has 31 days.25th Oct – 24th Nov");
      expect(month).not.toHaveTextContent("÷");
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

  it("the commitments: the table's head on the grey, Add a commitment in the brand's blue, the drawer's caret too", async () => {
    draw("commits");
    await screen.findByText("Your monthly commitments");
    expect(within(screen.getByTestId("flow-add")).getByText("Add a commitment")).toHaveStyle({ color: t.brandInk });
    fireEvent.press(screen.getByTestId("flow-add"));
    const what = screen.getByTestId("row-what");
    expect(what).toHaveStyle({ color: t.ink.ink, backgroundColor: t.ink.surface });
    expect(what.props.keyboardAppearance).toBe(t.keyboard);
    expect(what.props.selectionColor).toBe(t.brandInk);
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
