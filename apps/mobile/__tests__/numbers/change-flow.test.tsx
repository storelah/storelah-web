// "Change your numbers", on Aina's facts: each change opens from its Settings tile, the wheel moves the tally with no
// network, each change sends one command, and its save goes back to Settings, or to the Data table that began it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CommandFacts } from "@storelah/shared/money/commands";

import { openChange } from "@storelah/shared/money/draft";

import { useSettingsHub } from "@/features/app/settings-hub";
import { useNumbersDraft } from "@/features/numbers/draft";
import { ChangeScreen } from "@/features/numbers/ChangeFlow";
import { changePath } from "@/features/numbers/open-change";
import { amountDigits } from "@/features/setup/flow";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { StartSheet } from "@/features/numbers/StartSheet";
import { qk } from "@/lib/api/queries/keys";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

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
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, dismissTo: mockDismissTo, back: mockBack }) }));

// By `require`: the fixture is typed for Node, and this package's tsconfig has no Node types.
const { ainaCommands } = require("../../../../packages/shared/test/money-fixtures") as {
  ainaCommands: () => CommandFacts;
};

const SLUG = "expenses";
/** A wheel reads as one control to VoiceOver, so its rows are hidden. */
const HIDDEN = { includeHiddenElements: true };
const facts = ainaCommands();
const config = {
  setup: EXPENSES_V2.setup,
  change: EXPENSES_V2.change,
  engine: EXPENSES_V2.engine,
  layout: EXPENSES_V2.layout,
};

function draw(node: React.ReactElement, money: CommandFacts = facts) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(qk.app(SLUG), { app: { slug: SLUG, config }, collections: [], components: [] });
  client.setQueryData(qk.money(SLUG), { facts: money });
  mockApiFetch.mockImplementation(async (path: string) => {
    if (path.endsWith("/money")) return { facts: money };
    if (path.endsWith("/numbers")) return { ok: true, changed: true };
    return { app: { slug: SLUG, config }, collections: [], components: [] };
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

const sent = () => {
  const call = mockApiFetch.mock.calls.find(([p]) => String(p).endsWith("/numbers"));
  return call ? JSON.parse(call[1].body).command : null;
};

beforeEach(() => {
  jest.clearAllMocks();
  act(() => {
    useNumbersDraft.getState().reset();
    useFlowToast.getState().clear();
    useSettingsHub.getState().clear();
  });
});

describe("Nothing changed", () => {
  it("goes back to the Data table Data's pencil began on, and ends that errand", () => {
    useSettingsHub.getState().enter(SLUG, "commitments");
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["save", "when"]);
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(useFlowToast.getState().message).toBe("Nothing changed");
    expect(mockDismissTo).toHaveBeenCalledWith(`/apps/${SLUG}?view=data&table=commitments`);
    expect(useSettingsHub.getState().from).toBeNull();
  });

  it("begun in Settings, goes back to Settings", () => {
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["save", "when"]);
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(mockDismissTo).toHaveBeenCalledWith(`/apps/${SLUG}?view=structure`);
  });

  it("Back from a step ends the errand, so a later save stays in Settings", () => {
    useSettingsHub.getState().enter(SLUG, "plan");
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["save", "when"]);
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.press(screen.getByTestId("flow-back"));
    expect(mockBack).toHaveBeenCalled();
    expect(useSettingsHub.getState().from).toBeNull();
  });
});

describe("Fix this row", () => {
  it("corrects a commitment where it stands, every value going", async () => {
    const rent = facts.commitments.find((c) => c.what === "Rent")!;
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["fix"], rent.id);
    draw(<ChangeScreen slug={SLUG} screen="fix" />);
    expect(screen.getByText("Fix Rent")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("fix-amount"), "");
    fireEvent.press(screen.getByTestId("fix-save"));
    expect(screen.getByText("Enter an amount in ringgit.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("fix-amount"), "800");
    await act(async () => fireEvent.press(screen.getByTestId("fix-save")));
    expect(sent()).toEqual({
      kind: "fixCommitment",
      id: rent.id,
      what: "Rent",
      amount: 80000,
      day: rent.day,
      from: rent.from,
      until: rent.until,
    });
    expect(useFlowToast.getState().message).toBe("Fixed");
  });

  it("keeps a stored amount's sen when only the day is fixed, and shows them", async () => {
    const rent = facts.commitments.find((c) => c.what === "Rent")!;
    const withSen = {
      ...facts,
      commitments: facts.commitments.map((c) => (c.id === rent.id ? { ...c, amount: 5050 } : c)),
    };
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["fix"], rent.id);
    draw(<ChangeScreen slug={SLUG} screen="fix" />, withSen);
    expect(screen.getByTestId("fix-amount").props.value).toBe("50.50");
    await act(async () => fireEvent.press(screen.getByTestId("fix-save")));
    expect(sent()).toMatchObject({ kind: "fixCommitment", id: rent.id, amount: 5050 });
  });

  it("an end date years ahead opens the month popup on its own month and stays as it was", async () => {
    const rent = facts.commitments.find((c) => c.what === "Rent")!;
    const far = {
      ...facts,
      commitments: facts.commitments.map((c) => (c.id === rent.id ? { ...c, until: "2035-06-30" } : c)),
    };
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, ["fix"], rent.id);
    draw(<ChangeScreen slug={SLUG} screen="fix" />, far);
    fireEvent.press(screen.getByTestId("fix-until"));
    expect(screen.getByTestId("fix-until-calendar-month")).toHaveTextContent("June 2035");
    expect(
      within(screen.getByTestId("fix-until-calendar-2035-06-30")).getByTestId("fix-until-calendar-picked"),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId("fix-until-calendar-close"));
    expect(screen.queryByTestId("fix-until-calendar")).toBeNull();
    expect(screen.getByText("30 Jun 2035")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId("fix-save")));
    expect(sent()).toMatchObject({ kind: "fixCommitment", until: "2035-06-30" });
  });

  it("a Plan row that has started asks only its amount", async () => {
    const row = facts.plan[0];
    useNumbersDraft.getState().open(SLUG, openChange(facts), ["save"], row.id);
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    expect(screen.getByText("Save")).toBeTruthy();
    fireEvent.press(await screen.findByTestId("flow-save-500"));
    await act(async () => fireEvent.press(screen.getByTestId("flow-next")));
    expect(sent()).toEqual({ kind: "fixPlan", id: row.id, save: 50_000 });
    expect(useFlowToast.getState().message).toBe("Fixed");
  });
});

describe("a screen or row that isn't there", () => {
  it.each([
    ["an unknown screen", "nowhere", null],
    ["a fix for a row gone since", "fix", "gone-id"],
  ])("%s says so, with a way back", async (_name, where, fixId) => {
    useNumbersDraft.getState().open(SLUG, { moneyIn: 0, save: 25_400, commits: [] }, [where], fixId ?? undefined);
    draw(<ChangeScreen slug={SLUG} screen={where} />);
    expect(await screen.findByText("This is not here any more")).toBeTruthy();
    fireEvent.press(screen.getByTestId("flow-not-here-back"));
    expect(mockBack).toHaveBeenCalled();
  });

  it("a source gone since says so", async () => {
    useNumbersDraft.getState().forSource("gone-source", 25, ["amount", "when"]);
    draw(<ChangeScreen slug={SLUG} screen="amount" />);
    expect(await screen.findByText("This is not here any more")).toBeTruthy();
  });
});

describe("the Your numbers tiles' changes", () => {
  it("Commitments and Planned savings start on their own step, then When, from the app's config", () => {
    expect(changePath(config, "commits")).toEqual(["commits", "when"]);
    expect(changePath(config, "save")).toEqual(["save", "when"]);
    expect(changePath({ setup: config.setup }, "save")).toEqual(["save", "when"]);
    expect(changePath({}, "save")).toBeNull();
  });
});

describe("Planned savings (revision 10: an amount, never a share)", () => {
  // Planned savings' tile (open-change.ts).
  const open = async () => {
    draw(<></>);
    useNumbersDraft.getState().open(SLUG, openChange(facts), changePath(config, "save")!);
  };

  it("asks in the app's currency: ringgit by default, Singapore dollars in an app set up in them", async () => {
    await open();
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    expect(await screen.findByText("How much do you want to save?")).toBeTruthy();
    expect(screen.getByText("Each month, from the RM 1,270 left after commitments.")).toBeTruthy();
    // Ready amounts of a tenth, a quarter, two fifths and three fifths of it, each to its leading digit.
    for (const amount of ["RM 100", "RM 300", "RM 500", "RM 800"]) expect(screen.getByText(amount)).toBeTruthy();
    // The share is only said under it, never picked.
    expect(screen.queryByTestId(/^flow-keep-/)).toBeNull();
    screen.unmount();

    const sgd: CommandFacts = { ...facts, state: { ...facts.state, currency: "SGD" } };
    draw(<ChangeScreen slug={SLUG} screen="save" />, sgd);
    expect(await screen.findByText("Each month, from the S$1,270 left after commitments.")).toBeTruthy();
    expect(screen.queryByText(/RM/)).toBeNull();
  });

  it("nothing changed says so and goes back", async () => {
    await open();
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    // It opens on RM 254, next pay month's savings, typed in Other amount, with no share line under it (round 95).
    expect(await screen.findByTestId("flow-save-other")).toHaveProp("value", "254");
    expect(screen.queryByTestId("flow-save-line")).toBeNull();
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(useFlowToast.getState().message).toBe("Nothing changed");
    expect(mockPush).not.toHaveBeenCalledWith("/numbers/expenses/when");
  });

  it("more than what's left says so and keeps Next off", async () => {
    await open();
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.changeText(await screen.findByTestId("flow-save-other"), "2000");
    expect(screen.getByTestId("flow-save-line")).toHaveTextContent("More than the RM 1,270 left after commitments.");
    expect(screen.getByTestId("flow-next")).toBeDisabled();
  });

  it("a new amount asks when, from next payday on, and saves that date", async () => {
    await open();
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.press(await screen.findByTestId("flow-save-500"));
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(mockPush).toHaveBeenCalledWith("/numbers/expenses/when");
    screen.unmount();

    draw(<ChangeScreen slug={SLUG} screen="when" />);
    await screen.findByText("When does this start?");
    // The pipeline's second step is When; its first, Savings, names the change's row too.
    expect(screen.getByTestId("flow-steps").props.accessibilityLabel).toBe("Step 2 of 2: Starts");
    expect(screen.getAllByText("Savings")).toHaveLength(2);
    expect(screen.getByText("RM 254 → RM 500")).toBeTruthy();
    expect(screen.getByText("a day from 25 Nov")).toBeTruthy();
    expect(screen.queryByText("25 Oct · Last payday", HIDDEN)).toBeNull();
    expect(screen.getByText("25 Nov · Next payday", HIDDEN)).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId("when-save"));
    });
    expect(sent()).toEqual({ kind: "changeSave", from: "2026-11-25", save: 50_000 });
    expect(useFlowToast.getState().message).toBe("Saved. Counts from 25 Nov");
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/expenses?view=structure");
  });

  it("a save Data's pencil began goes back to Data on the table it changed", async () => {
    useSettingsHub.getState().enter(SLUG, "commitments");
    await open();
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="save" />);
    fireEvent.press(await screen.findByTestId("flow-save-500"));
    fireEvent.press(screen.getByTestId("flow-next"));
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="when" />);
    await screen.findByText("When does this start?");
    await act(async () => {
      fireEvent.press(screen.getByTestId("when-save"));
    });
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/expenses?view=data&table=plan");
    expect(useSettingsHub.getState().from).toBeNull();
  });
});

describe("My commitments", () => {
  // Commitments' tile (open-change.ts).
  const list = async () => {
    useNumbersDraft.getState().open(SLUG, openChange(facts), changePath(config, "commits")!);
    draw(<ChangeScreen slug={SLUG} screen="commits" />);
    await screen.findByText("Your monthly commitments");
  };

  it("opened from a commitment's preview, the list opens on that commitment's own sheet (round 93)", async () => {
    const opening = openChange(facts);
    const second = opening.commits[1];
    useNumbersDraft
      .getState()
      .open(SLUG, opening, changePath(config, "commits")!, undefined, second.what.toUpperCase());
    draw(<ChangeScreen slug={SLUG} screen="commits" />);
    await screen.findByText("Your monthly commitments");
    // Its sheet, headed by its name, its amount in the field.
    expect(within(screen.getByTestId("row-sheet")).getByText(second.what)).toBeTruthy();
    expect(screen.getByTestId("row-amount").props.value).toBe(amountDigits(second.amount / 100));
  });

  it("tallies against next pay month's money in, and can go short", async () => {
    await list();
    expect(screen.getByText("Money in")).toBeTruthy();
    // "+ Add a commitment" opens its drawer: What, Amount, Due.
    fireEvent.press(screen.getByTestId("flow-add"));
    fireEvent.changeText(screen.getByTestId("row-what"), "Car");
    fireEvent.changeText(screen.getByTestId("row-amount"), "5000");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Short by")).toBeTruthy();
    expect(screen.getByTestId("flow-next")).not.toBeDisabled();
  });

  it("the wheel goes back over days already passed, moving the words with no network", async () => {
    await list();
    const first = useNumbersDraft.getState().commits[0].what;
    fireEvent.press(screen.getByTestId("flow-row-0-delete"));
    await waitFor(() => expect(useNumbersDraft.getState().commits.map((c) => c.what)).not.toContain(first));
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(mockPush).toHaveBeenCalledWith("/numbers/expenses/when");
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="when" />);
    await screen.findByText("When does this start?");
    expect(screen.getByText("Removed")).toBeTruthy();
    expect(screen.getByText("25 Oct · Last payday", HIDDEN)).toBeTruthy();
    const calls = mockApiFetch.mock.calls.length;
    fireEvent.scroll(screen.getByTestId("wheel-when-list"), {
      nativeEvent: {
        contentOffset: { x: 0, y: 44 * 3 },
        contentSize: { width: 300, height: 500 },
        layoutMeasurement: { width: 300, height: 220 },
      },
    });
    expect(screen.getByText("a day now")).toBeTruthy();
    expect(sent()).toBeNull();
    expect(mockApiFetch.mock.calls.length).toBe(calls);
  });

  it("a row with sen says them, and the tally adds up to the sen", async () => {
    await list();
    act(() => {
      const { commits, set } = useNumbersDraft.getState();
      set({ commits: [...commits, { what: "Gym membership", amount: 18_050, day: 15, until: null }] });
    });
    expect(screen.getByLabelText("Gym membership, RM 180.50, due on the 15th")).toBeTruthy();
    expect(screen.getByText("180.50")).toBeTruthy();
    // The tally read across: Money in − Commitments = Balance, to the sen.
    expect(screen.getByText("RM 2,210.50")).toBeTruthy();
    expect(screen.getByText("RM 1,089.50")).toBeTruthy();
  });

  it("an end date alone applies at once, with no date to ask", async () => {
    await list();
    act(() => {
      const { commits, set } = useNumbersDraft.getState();
      set({ commits: commits.map((c, i) => (i === 0 ? { ...c, until: "2027-01-31" } : c)) });
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-next"));
    });
    expect(sent()).toMatchObject({ kind: "changeEnds", ends: [{ until: "2027-01-31" }] });
    expect(useFlowToast.getState().message).toBe("Saved");
    expect(mockPush).not.toHaveBeenCalledWith("/numbers/expenses/when");
  });

  it("an end date sent once shows it's sending, and a second tap sends nothing more", async () => {
    await list();
    act(() => {
      const { commits, set } = useNumbersDraft.getState();
      set({ commits: commits.map((c, i) => (i === 0 ? { ...c, until: "2027-01-31" } : c)) });
    });
    let answer: () => void = () => {};
    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.endsWith("/numbers")) return new Promise((r) => (answer = () => r({ ok: true, changed: true })));
      if (path.endsWith("/money")) return { facts };
      return { app: { slug: SLUG, config }, collections: [], components: [] };
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-next"));
    });
    expect(screen.getByTestId("flow-next")).toBeDisabled();
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-next"));
    });
    await act(async () => answer());
    expect(mockApiFetch.mock.calls.filter(([p]) => String(p).endsWith("/numbers"))).toHaveLength(1);
    expect(mockDismissTo).toHaveBeenCalledTimes(1);
  });

  it("a row with sen opens showing them and keeps them when only its end date is added", async () => {
    await list();
    act(() => {
      const { commits, set } = useNumbersDraft.getState();
      set({ commits: commits.map((c, i) => (i === 0 ? { ...c, amount: 18050 } : c)) });
    });
    fireEvent.press(screen.getByTestId("flow-row-0"));
    expect(screen.getByTestId("row-amount").props.value).toBe("180.50");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(useNumbersDraft.getState().commits[0].amount).toBe(18050);
  });

  it("a row's sheet renames it, refuses another row's name, and Remove takes it off at once (board v127)", async () => {
    await list();
    const [first, second] = useNumbersDraft.getState().commits;
    const count = useNumbersDraft.getState().commits.length;
    fireEvent.press(screen.getByTestId("flow-row-0"));
    expect(screen.getByTestId("row-what").props.value).toBe(first.what);
    fireEvent.changeText(screen.getByTestId("row-what"), second.what);
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByTestId("row-hint")).toHaveTextContent(`${second.what} is already on the list.`);
    fireEvent.changeText(screen.getByTestId("row-what"), "Phone bill");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(useNumbersDraft.getState().commits[0].what).toBe("Phone bill");
    fireEvent.press(screen.getByTestId("flow-row-0"));
    fireEvent.press(screen.getByTestId("row-remove"));
    expect(useNumbersDraft.getState().commits.map((c) => c.what)).not.toContain("Phone bill");
    expect(useNumbersDraft.getState().commits).toHaveLength(count - 1);
  });

  it("a row with sen takes a new amount when it is edited", async () => {
    await list();
    act(() => {
      const { commits, set } = useNumbersDraft.getState();
      set({ commits: commits.map((c, i) => (i === 0 ? { ...c, amount: 18050 } : c)) });
    });
    fireEvent.press(screen.getByTestId("flow-row-0"));
    fireEvent.changeText(screen.getByTestId("row-amount"), "200");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(useNumbersDraft.getState().commits[0].amount).toBe(20000);
  });
});

describe("Money every month", () => {
  it("New amount left as it opened keeps a source's sen, and has nothing to save", async () => {
    const salary = facts.sources[0];
    const withSen: CommandFacts = {
      ...facts,
      sources: [{ ...salary, steps: salary.steps.map((s) => ({ ...s, amount: 330_050 })) }, ...facts.sources.slice(1)],
    };
    act(() => useNumbersDraft.getState().forSource("salary", 25, ["amount", "when"]));
    draw(<ChangeScreen slug={SLUG} screen="amount" />, withSen);
    await screen.findByTestId("flow-next");
    fireEvent.press(screen.getByTestId("flow-next"));
    expect(useNumbersDraft.getState().amount).toBe(330_050);
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="when" />, withSen);
    expect(await screen.findByText("Already RM 3,300.50 on this date")).toBeTruthy();
    expect(screen.getByTestId("when-save")).toBeDisabled();
  });

  it("lists each source, and its sheet opens New amount, New day, This stopped", async () => {
    draw(<ChangeScreen slug={SLUG} screen="monthly" />);
    await screen.findByText("Money every month");
    expect(screen.getByText("RM 3,300 on the 25th")).toBeTruthy();
    fireEvent.press(screen.getByTestId("source-0"));
    expect(await screen.findByText("New amount")).toBeTruthy();
    expect(screen.getByText("New day")).toBeTruthy();
    fireEvent.press(screen.getByTestId("source-amount"));
    expect(mockPush).toHaveBeenCalledWith("/numbers/expenses/amount");
    expect(useNumbersDraft.getState().path).toEqual(["amount", "when"]);
  });

  it.each(["light", "dark"] as const)("draws the list of sources in the %s scheme", async (scheme) => {
    act(() => setAppearance(scheme));
    try {
      draw(
        <ThemeInkProvider>
          <ChangeScreen slug={SLUG} screen="monthly" />
        </ThemeInkProvider>,
      );
      await screen.findByText("Money every month");
      const t = THEME[scheme];
      expect(screen.getByText("RM 3,300 on the 25th")).toHaveStyle({ color: t.secondaryText });
      // A row's title (PickRow, FLOW_TEXT's body) in the scheme's ink.
      expect(screen.getByText("Salary")).toHaveStyle({ color: t.ink.ink });
      expect(screen.getByTestId("source-0")).toHaveStyle({ borderBottomColor: t.ink.line });
    } finally {
      act(() => setAppearance("system"));
    }
  });

  it("Add another refuses a name that's already active, in the engine's words", async () => {
    draw(<ChangeScreen slug={SLUG} screen="monthly" />);
    await screen.findByText("Money every month");
    fireEvent.press(screen.getByTestId("source-add"));
    await screen.findByTestId("add-source");
    fireEvent.press(screen.getByTestId("add-source-save"));
    expect(screen.getByText("Say what it is.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("add-source-what"), "salary");
    fireEvent.changeText(screen.getByTestId("add-source-amount"), "300");
    fireEvent.press(screen.getByTestId("add-source-save"));
    expect(screen.getByTestId("add-source-hint")).toHaveTextContent(/already have Salary/);
    expect(sent()).toBeNull();
  });

  it("a new amount shows the old against the new, and a date the amount already has keeps Save off", async () => {
    act(() => useNumbersDraft.getState().forSource("salary", 25, ["amount", "when"]));
    draw(<ChangeScreen slug={SLUG} screen="amount" />);
    await screen.findByText("What's your salary?");
    expect(screen.getByTestId("flow-money-value")).toHaveTextContent("3,300");
    fireEvent.press(screen.getByTestId("flow-next"));
    screen.unmount();
    draw(<ChangeScreen slug={SLUG} screen="when" />);
    await screen.findByText("When does this start?");
    expect(screen.getByText("Already RM 3,300 on this date")).toBeTruthy();
    expect(screen.getByTestId("when-save")).toBeDisabled();
  });

  it("New day says when the next pay lands, and saves", async () => {
    act(() => useNumbersDraft.getState().forSource("salary", 10, ["day"]));
    draw(<ChangeScreen slug={SLUG} screen="day" />);
    expect(await screen.findByTestId("flow-picked")).toHaveTextContent(
      "Next pay lands on 10 Dec. This pay month runs 25 Oct → 9 Dec.",
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-next"));
    });
    expect(sent()).toEqual({ kind: "newDay", sourceId: "salary", day: 10 });
    expect(useFlowToast.getState().message).toBe("Next pay lands on 10 Dec");
  });

  it("This stopped asks when it last came in", async () => {
    act(() => useNumbersDraft.getState().forSource("salary", 25, ["stopped"]));
    draw(<ChangeScreen slug={SLUG} screen="stopped" />);
    expect(await screen.findByText("When did it last come in?")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId("flow-next"));
    });
    expect(sent()).toEqual({ kind: "stopSource", sourceId: "salary", last: "2026-10-25" });
    expect(useFlowToast.getState().message).toBe("Salary stopped");
  });
});

describe("the pill's sheet", () => {
  it("asks when the month started, and saving where it stands changes nothing", async () => {
    const onClose = jest.fn();
    draw(<StartSheet slug={SLUG} pm={4} onClose={onClose} />);
    expect(await screen.findByText("When did November start?")).toBeTruthy();
    expect(screen.getByText("25 Oct", HIDDEN)).toBeTruthy();
    fireEvent.press(screen.getByTestId("start-save"));
    expect(onClose).toHaveBeenCalled();
    expect(useFlowToast.getState().message).toBe("Nothing changed");
    expect(sent()).toBeNull();
  });
});
