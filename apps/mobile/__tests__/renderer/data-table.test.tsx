// The entries grid (renderer/DataTable.tsx) in each scheme (Settings › Appearance): drawn as the Card it sits in is
// (cardLook), the light page's white card or the dark page's raised grey, never a white grid on #121214.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import type { TableRow } from "@/lib/api/queries/rows";
import { DataTable } from "@/renderer/DataTable";
import type { Collection, Field } from "@/renderer/views/view";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider, cardLook } from "@/ui/tokens";

// The add form beside the grid reaches the API client; the auth client behind it is ESM-only.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));

const fields = [{ key: "name", label: "Name", type: "text", options: {} }] as unknown as Field[];
const col = { id: "c1", key: "gym", label: "Gym", fields } as unknown as Collection;
const rows = [
  { id: "r1", seq: 1, data: { name: "Squat" }, source: "app" },
  { id: "r2", seq: 2, data: { name: "Row" }, source: "app" },
] as unknown as TableRow[];

describe("DataTable in each scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws its head, rows and a selected row on the %s page", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    const card = cardLook(t.ink);
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ThemeInkProvider>
          <DataTable
            title="Gym"
            col={col}
            fields={fields}
            rows={rows}
            total={2}
            today="2026-12-01"
            selection={{ selected: new Set(["r1"]), onToggle: () => {}, onClear: () => {}, onDelete: () => {} }}
            testID="grid"
          />
        </ThemeInkProvider>
      </QueryClientProvider>,
    );
    const look = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
    expect(look("grid")).toMatchObject({ backgroundColor: card.fill });
    expect(look("row-r1")).toMatchObject({ backgroundColor: card.inset, borderTopColor: card.line });
    expect(look("row-r2")).toMatchObject({ borderTopColor: card.line });
    expect(look("row-r2").backgroundColor).toBeUndefined();
    client.clear();
  });
});
