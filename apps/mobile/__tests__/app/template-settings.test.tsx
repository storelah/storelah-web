// Settings on a fixed template, the hub (`poc.html` settingsView, tdSettingsView, SHEETS.connect): its sticker tiles and
// where each goes, a save that began on Data's "+" going back to that table, About, and Delete app with its alert and
// Undo; no Connections group (board v88 on); round 60's type and tiles; and the hub drawn in both schemes (the dark-mode
// sweep's worked example). The Connect sheet itself is still tested below: AppPage keeps it for now.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CommandFacts } from "@storelah/shared/money/commands";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { ConnectSheet } from "@/features/app/ConnectSheet";
import { useSettingsHub } from "@/features/app/settings-hub";
import { useNumbersDraft } from "@/features/numbers/draft";
import { UNDO_MS, useFlowToast } from "@/features/numbers/FlowToast";
import { salaryLine, TemplateSettings } from "@/features/structure/TemplateSettings";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { confirmDestructive } from "@/ui/alerts";
import { setAppearance } from "@/ui/appearance";
import { PAGE_DARK_INK, THEME, ThemeInkProvider } from "@/ui/tokens";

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
const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, navigate: mockNavigate, back: jest.fn() }),
}));
jest.mock("@/ui/alerts", () => ({ confirmDestructive: jest.fn(async () => true) }));

const { ainaCommands } = require("../../../../packages/shared/test/money-fixtures") as {
  ainaCommands: () => CommandFacts;
};
const facts = ainaCommands();

const claude = (over: Record<string, unknown> = {}) => ({
  clientId: "c1",
  name: "Claude",
  host: "claude.ai",
  allows: ["Read your apps and entries", "Add and change your entries"],
  connectedAt: null,
  lastUsedAt: null,
  ...over,
});

const OTHER = { slug: "other", name: "Other" };

function draw(node: React.ReactElement, connections: unknown[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(qk.apps, { apps: [{ slug: "expenses", name: "Expenses" }, OTHER] });
  mockApiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path.includes("/api/connections/disconnect")) return { disconnected: true };
    if (path.includes("/api/connections")) return { connections, activity: [] };
    if (path.endsWith("/money")) return { facts };
    if (/collections\/[^/]+\/rows/.test(path)) return { rows: [], nextCursor: null };
    if (path.includes("/api/records") && init?.method === "POST") return { ok: true, id: "new-row" };
    if (init?.method === "DELETE") return { ok: true };
    return {};
  });
  const view = render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <ThemeInkProvider>{node}</ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return { ...view, client };
}

const cols = (spec: typeof EXPENSES_V2) =>
  spec.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: c.write ?? "open",
    signedFieldKey: c.signedField ?? null,
    dateFieldKey: c.key === "commitments" || c.key === "plan" ? "from" : "date",
    recordCount: 0,
    fields: c.fields,
  }));

const expenses = {
  app: {
    slug: "expenses",
    name: "Expenses",
    templateSlug: "personal-finance",
    templateRevision: 5,
    createdAt: "2026-11-02T04:00:00.000Z",
    config: appConfigOf(EXPENSES_V2),
  },
  today: "2026-11-15",
  collections: cols(EXPENSES_V2),
  components: [],
} as unknown as AppBundle;

const todo = {
  app: {
    slug: "todo",
    name: "To-do",
    templateSlug: "todo",
    templateRevision: 5,
    createdAt: "2026-11-10T04:00:00.000Z",
    config: appConfigOf(TO_DO_SPEC),
  },
  today: "2026-11-15",
  collections: cols(TO_DO_SPEC),
  components: [],
} as unknown as AppBundle;

const deletes = () => mockApiFetch.mock.calls.filter(([, init]) => init?.method === "DELETE");

afterEach(() => act(() => setAppearance("system")));

beforeEach(() => {
  jest.clearAllMocks();
  act(() => {
    useFlowToast.getState().clear();
    useSettingsHub.getState().clear();
    useNumbersDraft.getState().reset();
  });
});

describe("Expenses' Settings", () => {
  it("has Add, Your numbers with today's figures and About, in the board's words", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    expect(screen.getByText("Add")).toBeTruthy();
    expect(screen.getByLabelText("Spending, Food and transport")).toBeTruthy();
    expect(screen.getByLabelText("Additional income, A bonus or side job")).toBeTruthy();
    expect(screen.getByText("Your numbers")).toBeTruthy();
    expect(await screen.findByLabelText("Monthly salary, RM 3,300")).toBeTruthy();
    expect(screen.getByLabelText("Commitments, RM 2,030 a month")).toBeTruthy();
    expect(screen.getByTestId("settings-save")).toBeTruthy();
    expect(screen.getByLabelText(/^Planned savings, RM [\d,]+ a month$/)).toBeTruthy();
    expect(screen.getByLabelText("Template version, 5")).toBeTruthy();
    expect(screen.getByLabelText("Author, Storelah")).toBeTruthy();
    expect(screen.getByLabelText("Created, 2 Nov 2026")).toBeTruthy();
    expect(await screen.findByLabelText(/^Storage used, \d+ KB$/)).toBeTruthy();
    expect(screen.getByLabelText("Delete app")).toBeTruthy();
    // What's changed? is retired: each change has its tile.
    expect(screen.queryByText("Change your numbers")).toBeNull();
  });

  it("names the app's currency in About, read-only, and writes its figures in it (round 64)", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    expect(screen.getByLabelText("Currency, RM · Malaysian ringgit")).toBeTruthy();
    expect(screen.getByTestId("settings-currency")).toHaveTextContent("CurrencyRM · Malaysian ringgit");
    expect(screen.getByTestId("settings-currency").props.onPress).toBeUndefined();
    screen.unmount();
    const sgd = {
      ...expenses,
      collections: expenses.collections.map((c) => ({
        ...c,
        fields: c.fields.map((f) => (f.type === "currency" ? { ...f, options: { currency: "SGD" } } : f)),
      })),
    };
    draw(<TemplateSettings bundle={sgd as AppBundle} canEdit />);
    expect(screen.getByTestId("settings-currency")).toHaveTextContent("CurrencyS$ · Singapore dollar");
    // On To-do there is none: it has no money.
    screen.unmount();
    draw(<TemplateSettings bundle={todo} canEdit />);
    expect(screen.queryByTestId("settings-currency")).toBeNull();
  });

  it("Monthly salary opens its sources; Commitments and Planned savings start their own step", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    // They open once her numbers are in.
    fireEvent.press(await screen.findByLabelText("Monthly salary, RM 3,300"));
    expect(mockPush).toHaveBeenLastCalledWith("/numbers/expenses/monthly");
    fireEvent.press(screen.getByTestId("settings-commits"));
    expect(mockPush).toHaveBeenLastCalledWith("/numbers/expenses/commits");
    expect(useNumbersDraft.getState().path).toEqual(["commits", "when"]);
    expect(useNumbersDraft.getState().slug).toBe("expenses");
    fireEvent.press(screen.getByTestId("settings-save"));
    expect(mockPush).toHaveBeenLastCalledWith("/numbers/expenses/save");
    expect(useNumbersDraft.getState().path).toEqual(["save", "when"]);
  });

  it("Spending and Additional income open their add drawers over Settings, and closing stays there", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    fireEvent.press(screen.getByTestId("settings-add-spend"));
    expect(await screen.findByText("Add a spend")).toBeTruthy();
    fireEvent.press(screen.getByTestId("row-drawer-close"));
    await waitFor(() => expect(screen.queryByText("Add a spend")).toBeNull());
    fireEvent.press(screen.getByTestId("settings-add-once"));
    // Its tile and the drawer over it.
    await waitFor(() => expect(screen.getAllByText("Additional income")).toHaveLength(2));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("an add begun on Data's + goes back to that table; one begun here stays here", async () => {
    const onData = jest.fn();
    draw(<TemplateSettings bundle={expenses} canEdit onData={onData} />);
    const addSpend = async () => {
      fireEvent.press(screen.getByTestId("settings-add-spend"));
      fireEvent.changeText(await screen.findByTestId("row-item"), "Nasi lemak");
      fireEvent.changeText(screen.getByTestId("row-amount"), "8.5");
      await act(async () => fireEvent.press(screen.getByTestId("row-save")));
    };
    await addSpend();
    expect(onData).not.toHaveBeenCalled();
    expect(useFlowToast.getState().message).toBe("Saved to Spending");

    act(() => useSettingsHub.getState().enter("expenses", "expenses"));
    await addSpend();
    expect(onData).toHaveBeenCalledWith("expenses");
    expect(useSettingsHub.getState().from).toBeNull();
  });

  it("the salary tile says Not set before any, and which have stopped once all have", () => {
    expect(salaryLine({ ...facts, sources: [] })).toBe("Not set");
    const stopped = facts.sources.map((s) => ({ ...s, until: "2026-10-31" }));
    expect(salaryLine({ ...facts, sources: stopped })).toBe("Salary stopped");
  });

  // The board's groups are Add, Your numbers, About and Delete app: Settings › Connected AIs is the one way in.
  it("has no Connections group and no Claude row, connected or not", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit onClaude={jest.fn()} />, [claude()]);
    expect(await screen.findByLabelText("Monthly salary, RM 3,300")).toBeTruthy();
    expect(screen.queryByText("Connections")).toBeNull();
    expect(screen.queryByTestId("settings-claude")).toBeNull();
    expect(screen.queryByText("Claude")).toBeNull();
  });

  it("keeps the Name row and the template's revision in About (ST3, ST4)", () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    expect(screen.getByLabelText("Name, Expenses")).toBeTruthy();
    expect(screen.getByLabelText("Template version, 5")).toBeTruthy();
  });

  it("draws round 60's type and tiles: rows 400 16/22, tile lines 14/20, half tiles from 132, the wide chevron centred", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit />);
    expect(screen.getByText("Author")).toHaveStyle({ fontFamily: "Geist-Regular", fontSize: 16, lineHeight: 22 });
    expect(screen.getByText("Storelah")).toHaveStyle({
      fontSize: 16,
      lineHeight: 22,
      color: THEME.light.secondaryText,
    });
    expect(screen.getByText("Delete app")).toHaveStyle({ fontSize: 16, lineHeight: 22, color: THEME.light.over });
    expect(screen.getByText("Food and transport")).toHaveStyle({ fontSize: 14, lineHeight: 20 });
    expect(screen.getByTestId("settings-add-spend")).toHaveStyle({ minHeight: 132 });
    expect(await screen.findByTestId("settings-monthly-go")).toHaveStyle({
      top: 0,
      bottom: 0,
      justifyContent: "center",
    });
    expect(screen.getByTestId("settings-add-spend-go")).toHaveStyle({ top: 16, right: 16 });
  });

  it("is drawn on the dark page's greys and inks in dark", async () => {
    act(() => setAppearance("dark"));
    draw(<TemplateSettings bundle={expenses} canEdit />);
    expect(screen.getByTestId("settings-add-spend")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.surface });
    expect(screen.getByText("Spending")).toHaveStyle({ color: PAGE_DARK_INK.ink });
    expect(screen.getByText("Food and transport")).toHaveStyle({ color: PAGE_DARK_INK.ink2 });
    expect(screen.getByText("About")).toHaveStyle({ color: THEME.dark.secondaryText });
    expect(screen.getByText("Delete app")).toHaveStyle({ color: THEME.dark.over });
    expect(screen.getByTestId("settings-author")).toHaveStyle({ borderBottomColor: PAGE_DARK_INK.line });
    expect(await screen.findByLabelText("Monthly salary, RM 3,300")).toBeTruthy();
  });

  it("a read-only session can look but not add, change or delete", async () => {
    draw(<TemplateSettings bundle={expenses} canEdit={false} />);
    expect(await screen.findByLabelText("Monthly salary, RM 3,300")).toBeTruthy();
    fireEvent.press(screen.getByTestId("settings-commits"));
    fireEvent.press(screen.getByTestId("settings-add-spend"));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.queryByText("Add a spend")).toBeNull();
    expect(screen.queryByTestId("settings-delete")).toBeNull();
    expect(screen.queryByTestId("structure-identity")).toBeNull();
  });
});

describe("Delete app", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("asks first, goes Home without it, and deletes only once Undo's moment has passed", async () => {
    const { client } = draw(<TemplateSettings bundle={expenses} canEdit />);
    await act(async () => fireEvent.press(screen.getByTestId("settings-delete")));
    expect(confirmDestructive).toHaveBeenCalledWith(
      "Delete “Expenses”?",
      "This also deletes everything in it.",
      "Delete",
      { verbatim: true },
    );
    expect(mockNavigate).toHaveBeenCalledWith("/apps");
    expect(useFlowToast.getState().message).toBe("Expenses deleted");
    expect(client.getQueryData<{ apps: unknown[] }>(qk.apps)?.apps).toEqual([OTHER]);
    expect(deletes()).toHaveLength(0);
    await act(async () => jest.advanceTimersByTime(UNDO_MS));
    expect(deletes()).toHaveLength(1);
    expect(deletes()[0][0]).toContain("/api/apps/expenses");
    expect(JSON.parse(deletes()[0][1].body)).toEqual({ name: "Expenses" });
  });

  it("Undo puts it back on Home and sends nothing", async () => {
    const { client } = draw(<TemplateSettings bundle={expenses} canEdit />);
    await act(async () => fireEvent.press(screen.getByTestId("settings-delete")));
    act(() => useFlowToast.getState().undo!());
    expect(client.getQueryData<{ apps: { slug: string }[] }>(qk.apps)?.apps.map((a) => a.slug)).toEqual([
      "expenses",
      "other",
    ]);
    await act(async () => jest.advanceTimersByTime(UNDO_MS * 2));
    expect(deletes()).toHaveLength(0);
  });

  it("Cancel in the alert keeps it, where it was", async () => {
    jest.mocked(confirmDestructive).mockResolvedValueOnce(false);
    draw(<TemplateSettings bundle={expenses} canEdit />);
    await act(async () => fireEvent.press(screen.getByTestId("settings-delete")));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(useFlowToast.getState().message).toBeNull();
    await act(async () => jest.advanceTimersByTime(UNDO_MS));
    expect(deletes()).toHaveLength(0);
  });
});

describe("To-do's Settings", () => {
  it("adds to Work and Personal from their tiles, then About and Delete app", async () => {
    draw(<TemplateSettings bundle={todo} canEdit />);
    expect(screen.getByLabelText("Work, Meetings and tasks")).toBeTruthy();
    expect(screen.getByLabelText("Personal, Errands and plans")).toBeTruthy();
    expect(screen.queryByText("Your numbers")).toBeNull();
    expect(screen.queryByText("Connections")).toBeNull();
    expect(screen.getByLabelText("Created, 10 Nov 2026")).toBeTruthy();
    expect(screen.getByLabelText("Delete app")).toBeTruthy();
    fireEvent.press(screen.getByTestId("settings-add-personal"));
    expect(await screen.findByText("New to-do")).toBeTruthy();
  });
});

describe("Add tiles from each template", () => {
  it("a template that isn't listed gets a tile for each table it can add to, under the table's name", () => {
    const other = {
      ...expenses,
      app: { ...expenses.app, templateSlug: "reading-log" },
    } as unknown as AppBundle;
    draw(<TemplateSettings bundle={other} canEdit />);
    expect(screen.getByLabelText("Spending, Add a spend")).toBeTruthy();
    expect(screen.getByTestId("settings-add-income")).toBeTruthy();
    expect(screen.queryByTestId("settings-add-commitments")).toBeNull();
  });
});

describe("Connect Claude", () => {
  it("not connected: Connect opens Claude's own dialog", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const onClose = jest.fn();
    draw(<ConnectSheet name="Expenses" canEdit onClose={onClose} />);
    expect(await screen.findByText("Connect Claude")).toBeTruthy();
    expect(screen.getByText("Claude can read your Expenses and change your numbers when you ask.")).toBeTruthy();
    fireEvent.press(screen.getByTestId("connect-on"));
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/claude\.ai\/customize\/connectors/);
    expect(onClose).toHaveBeenCalled();
  });

  it("on To-do, says Claude can change your to-dos", async () => {
    draw(<ConnectSheet name="To-do" changes="your to-dos" canEdit onClose={jest.fn()} />);
    expect(await screen.findByText("Claude can read your To-do and change your to-dos when you ask.")).toBeTruthy();
  });

  it("connected: Disconnect ends it, by the existing route", async () => {
    const onClose = jest.fn();
    draw(<ConnectSheet name="Expenses" canEdit onClose={onClose} />, [claude()]);
    expect(await screen.findByText("Claude connected")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId("connect-off")));
    const call = mockApiFetch.mock.calls.find(([p]) => String(p).includes("disconnect"));
    expect(JSON.parse(call![1].body)).toEqual({ clientId: "c1" });
    expect(useFlowToast.getState().message).toBe("Claude disconnected");
  });

  it("a read-only connection says so, and several open Connected AIs", async () => {
    draw(<ConnectSheet name="Expenses" canEdit onClose={jest.fn()} />, [
      claude({ allows: ["Read your apps and entries"] }),
    ]);
    expect(await screen.findByText("Claude can read your Expenses.")).toBeTruthy();
    draw(<ConnectSheet name="Expenses" canEdit onClose={jest.fn()} />, [claude(), claude({ clientId: "c2" })]);
    const offs = await screen.findAllByTestId("connect-off");
    fireEvent.press(offs[offs.length - 1]);
    expect(mockPush).toHaveBeenCalledWith("/settings/connected-ais");
  });
});
