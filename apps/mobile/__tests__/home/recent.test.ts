// Recently added's list (features/home/recent.ts, the board's rounds 53 and 61): every table's rows newest added first,
// a row's second line in words ("To-do · 10 minutes ago"), "Overdue" marked late, and a table with pages still unread
// holding back the older rows of the others, so the list never skips one.
import {
  noResultsFor,
  recentLabel,
  recentMatches,
  recentMeta,
  recentRows,
  type RecentRow,
  type RecentSource,
} from "@/features/home/recent";

type Row = Parameters<typeof recentRows>[0][number]["rows"][number];
const TODAY = "2026-11-15";
const NOW = "2026-11-15T13:00:00+08:00";
const at = (hm: string, day = TODAY) => `${day}T${hm}:00+08:00`;
const row = (id: string, createdAt: string, data: Record<string, unknown> = {}): Row =>
  ({ id, seq: 1, source: "form", createdAt, data: { what: id, ...data } }) as unknown as Row;
const source = (slug: string, name: string, rightOf: RecentSource["rightOf"] = () => ""): RecentSource =>
  ({
    app: { slug, name },
    table: { key: `${slug}-t`, fields: [{ key: "what", type: "text" }] },
    title: "what",
    rightOf,
  }) as unknown as RecentSource;

describe("Recently added's rows", () => {
  const todo = source("todo", "To-do", (data) => (data.late ? "Overdue" : ""));
  const exp = source("finance", "Expenses", () => "RM 6.70");

  it("lists the tables' rows newest first, in words, with Overdue marked late", () => {
    const rows = recentRows(
      [
        { source: todo, rows: [row("a", at("12:50")), row("b", at("21:15", "2026-11-14"), { late: true })] },
        { source: exp, rows: [row("c", at("12:40"))] },
      ],
      TODAY,
      NOW,
    );
    expect(rows.map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(rows.map(recentMeta)).toEqual(["To-do · 10 minutes ago", "Expenses · 20 minutes ago", "To-do · Yesterday"]);
    expect(rows.map((r) => r.late)).toEqual([false, false, true]);
    expect(recentLabel(rows[1])).toBe("c, RM 6.70, Expenses, 20 minutes ago");
    expect(recentLabel(rows[0])).toBe("a, To-do, 10 minutes ago");
  });

  it("holds back what is older than a table's last row read while that table has more pages", () => {
    const reads = [
      { source: todo, rows: [row("a", at("12:50")), row("b", at("11:00"))], more: true },
      { source: exp, rows: [row("c", at("12:40")), row("d", at("09:00"))] },
    ];
    expect(recentRows(reads, TODAY, NOW).map((r) => r.id)).toEqual(["a", "c", "b"]);
    // Every page read: all of them.
    expect(recentRows([{ ...reads[0], more: false }, reads[1]], TODAY, NOW).map((r) => r.id)).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);
  });
});

// Board v92, rounds 69 and 70: the search filters every row as it is typed, by its title, value and app.
describe("Recently added's search", () => {
  const r = (id: string, title: string, right: string, appName: string): RecentRow => ({
    id,
    appSlug: appName.toLowerCase(),
    appName,
    table: "t",
    title,
    right,
    late: false,
    ago: "10 minutes ago",
  });
  const rows = [
    r("1", "Chicken rice", "RM 6.70", "Expenses"),
    r("2", "Call the dentist", "Due today, 4 pm", "To-do"),
    r("3", "Teh tarik", "RM 2.80", "Expenses"),
  ];

  it("keeps every row for an empty or blank query", () => {
    expect(recentMatches(rows, "")).toEqual(rows);
    expect(recentMatches(rows, "   ")).toEqual(rows);
  });

  it("matches the title, the value or the app's name, in any case, and shows every match", () => {
    expect(recentMatches(rows, "DENTIST").map((x) => x.id)).toEqual(["2"]);
    expect(recentMatches(rows, "rm 2").map((x) => x.id)).toEqual(["3"]);
    expect(recentMatches(rows, " expenses ").map((x) => x.id)).toEqual(["1", "3"]);
    expect(recentMatches(rows, "4 pm").map((x) => x.id)).toEqual(["2"]);
  });

  it("finds nothing and says so with what was typed", () => {
    expect(recentMatches(rows, "kopi")).toEqual([]);
    expect(noResultsFor(" kopi ")).toBe("No results for “kopi”");
  });
});
