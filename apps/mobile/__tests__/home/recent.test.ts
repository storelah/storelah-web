// Recently added's list (features/home/recent.ts, the board's rounds 53, 61 and 83): every table's rows newest added
// first, a row's second line (its app's badge, then "10 minutes ago"), "Overdue" marked late, and a table with pages
// still unread holding back the older rows of the others, so the list never skips one.
import { noMatchesFor, recentLabel, recentRows, searchWords, type RecentSource } from "@/features/home/recent";

type Row = Parameters<typeof recentRows>[0][number]["rows"][number];
const TODAY = "2026-11-15";
const NOW = "2026-11-15T13:00:00+08:00";
const at = (hm: string, day = TODAY) => `${day}T${hm}:00+08:00`;
const row = (id: string, createdAt: string, data: Record<string, unknown> = {}): Row =>
  ({ id, seq: 1, source: "form", createdAt, data: { what: id, ...data } }) as unknown as Row;
const source = (
  slug: string,
  name: string,
  rightOf: RecentSource["rightOf"] = () => "",
  templateSlug?: string | null,
): RecentSource =>
  ({
    app: { slug, name, templateSlug },
    table: { key: `${slug}-t`, fields: [{ key: "what", type: "text" }] },
    title: "what",
    rightOf,
  }) as unknown as RecentSource;

describe("Recently added's rows", () => {
  const todo = source("todo", "To-do", (data) => (data.late ? "Overdue" : ""), "todo");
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
    expect(rows.map((r) => `${r.appName} · ${r.ago}`)).toEqual([
      "To-do · 10 minutes ago",
      "Expenses · 20 minutes ago",
      "To-do · Yesterday",
    ]);
    expect(rows.map((r) => r.late)).toEqual([false, false, true]);
    // Each row's badge is its app's template's colour; an app made before templates were kept has none.
    expect(rows.map((r) => r.templateSlug)).toEqual(["todo", null, "todo"]);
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

// Board v103 (H9): the search looks through every row of every table on the server, by the words Data shows; an app
// whose name holds the words lists every row of its tables.
describe("Recently added's search", () => {
  it("reads nothing narrowed for an empty or blank query", () => {
    expect(searchWords("To-do", "")).toBeUndefined();
    expect(searchWords("To-do", "   ")).toBeUndefined();
  });

  it("searches a table for the words, trimmed, unless its app's name holds them, in any case", () => {
    expect(searchWords("To-do", " dentist ")).toBe("dentist");
    expect(searchWords("Expenses", " EXPENSES ")).toBeUndefined();
    expect(searchWords("Expenses", "pens")).toBeUndefined();
    expect(searchWords("To-do", "pens")).toBe("pens");
  });

  it("says what was typed when nothing matches", () => {
    expect(noMatchesFor(" kopi ")).toBe("No matches for “kopi”");
  });
});
