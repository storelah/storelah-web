"use client";

/**
 * One table of an app, read only, on a white card: how many entries it shows (the soft blue pill), its search and
 * filters, then the rows, newest added first, under a grey header strip whose labels order them. Everything it's narrowed or ordered by is in
 * the URL (src/lib/data-query.ts): the server reads the first page and the count under it, and Load more reads on from
 * the cursor with the same query. No adding, deleting or selecting here: entries come in by the record button, Claude
 * or the phone.
 */
import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Cancel01Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { CommandFacts } from "@storelah/shared/money/commands";
import type { TablePage, TableRow } from "@storelah/shared/records/component-data";
import type { TableField } from "@storelah/shared/templates/data-view";
import type { TableData } from "@storelah/shared/templates/spec";
import type { PageFilter } from "@storelah/shared/records/filters";
import { cx } from "@/components/ui";
import { DATA_PERIODS, dataQueryParams, isNarrowed, PERIOD_WORDS, type ColumnSort, type DataPeriod, type DataQuery } from "@/lib/data-query";
import { useKeptPages } from "@/lib/use-kept-pages";
import { useDataNav } from "./DataNav";
import { dataCells, dataColumns, firstDir, type DataColumn } from "./model";
import { menuPanel, usePopover } from "./popover";

/** How long typing settles before the search is asked for. */
const SEARCH_WAIT_MS = 300;
/** The width a filter's menu needs to open rightwards, with a margin. */
const MENU_ROOM = 240;

type Props = {
  collectionId: string;
  /** The table's key, kept in the URL (`t`) beside its query. */
  tableKey: string;
  label: string;
  fields: TableField[];
  dateField: string | null;
  data: TableData | null;
  facts: CommandFacts | null;
  initial: TablePage;
  total: number;
  query: DataQuery;
};

export function DataCard(props: Props) {
  const { tableKey, query } = props;
  const { go } = useDataNav();
  const columns = dataColumns(props.fields, props.data);
  /** Moves to `next`, keeping the table. */
  function show(next: DataQuery) {
    const params = new URLSearchParams({ t: tableKey });
    for (const [k, v] of dataQueryParams(next)) params.append(k, v);
    go(params);
  }
  const queryKey = dataQueryParams(query).toString();
  return (
    // Not clipped itself, so a filter's menu can open past its foot; the rows clip to its round corners.
    <section className="rounded-3xl border border-line bg-bg">
      <Toolbar {...props} show={show} />
      {/* A new query starts its rows afresh: the pages loaded under the last one don't belong to it. */}
      <Rows key={queryKey} {...props} columns={columns} show={show} />
    </section>
  );
}

// ---- the top row: count, search, filters, and the filters in force ------------------------------------------------------

function Toolbar({ label, fields, dateField, total, query, show }: Props & { show: (q: DataQuery) => void }) {
  const [text, setText] = useState(query.q);
  // What this box last asked for: the URL coming back with it isn't news, but a cleared or changed one is.
  const [sent, setSent] = useState(query.q);
  const [seen, setSeen] = useState(query.q);
  if (query.q !== seen) {
    setSeen(query.q);
    if (query.q !== sent) {
      setText(query.q);
      setSent(query.q);
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  /** Asks for the words once typing has settled. */
  function type(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const words = value.trim();
      setSent(words);
      if (words !== query.q) show({ ...query, q: words });
    }, SEARCH_WAIT_MS);
  }

  const selects = fields.filter((f) => f.type === "select" && (f.options.choices?.length ?? 0) > 0);
  const flags = fields.filter((f) => f.type === "boolean");
  const dateLabel = dateField ? (fields.find((f) => f.key === dateField)?.label ?? "Date") : null;
  const valuesOf = (field: string) => query.filters.find((f) => f.field === field)?.values ?? [];

  /** The query with `field`'s values set to `values` (none drops the filter). */
  function withValues(field: string, kind: PageFilter["kind"], values: string[]): DataQuery {
    const rest = query.filters.filter((f) => f.field !== field);
    const own = query.filters.find((f) => f.field === field);
    return { ...query, filters: values.length ? [...rest, { collectionId: own?.collectionId ?? "", collection: own?.collection ?? "", field, kind, values }] : rest };
  }
  const toggle = (field: string, kind: PageFilter["kind"], value: string) => {
    const now = valuesOf(field);
    show(withValues(field, kind, now.includes(value) ? now.filter((v) => v !== value) : [...now, value]));
  };

  const chips: { key: string; words: string; drop: () => void }[] = [
    ...query.filters.flatMap((f) => {
      const field = fields.find((x) => x.key === f.field);
      return f.values.map((v) => ({
        key: `${f.field}:${v}`,
        words: f.kind === "boolean" ? flagWords(field, v) : (field?.options.choices?.find((c) => c.value === v)?.label ?? v),
        drop: () => show(withValues(f.field, f.kind, f.values.filter((x) => x !== v))),
      }));
    }),
    ...(query.period ? [{ key: "period", words: PERIOD_WORDS[query.period], drop: () => show({ ...query, period: null }) }] : []),
  ];

  return (
    <div className="space-y-3 px-4 pb-4 pt-4 sm:px-6 sm:pb-5 sm:pt-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-brand-tint px-3.5 text-[15px] font-medium tabular-nums text-brand" aria-live="polite">
          {total.toLocaleString("en-MY")} {total === 1 ? "entry" : "entries"}
        </span>
        {/* A phone stacks them: the count, the search across, then the filters from the left. */}
        <label className="relative w-full sm:ml-auto sm:w-64">
          <span className="sr-only">Search {label}</span>
          <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            type="search"
            value={text}
            onChange={(e) => type(e.target.value)}
            placeholder={`Search ${label}`}
            autoComplete="off"
            className="h-10 w-full rounded-full bg-surface pl-10 pr-4 text-[15px] text-ink outline-none transition placeholder:text-ink-3 focus:bg-surface-2 [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {selects.map((f) => (
            <FilterMenu
              key={f.key}
              label={f.label ?? f.key}
              options={(f.options.choices ?? []).map((c) => ({ value: c.value, words: c.label }))}
              picked={valuesOf(f.key)}
              onPick={(v) => toggle(f.key, "select", v)}
            />
          ))}
          {flags.map((f) => (
            <FilterMenu
              key={f.key}
              label={f.label ?? f.key}
              options={["true", "false"].map((v) => ({ value: v, words: flagWords(f, v) }))}
              picked={valuesOf(f.key)}
              onPick={(v) => toggle(f.key, "boolean", v)}
            />
          ))}
          {dateLabel && (
            <FilterMenu
              label={dateLabel}
              single
              options={[{ value: "", words: "All" }, ...DATA_PERIODS.map((p) => ({ value: p, words: PERIOD_WORDS[p] }))]}
              picked={[query.period ?? ""]}
              onPick={(v) => show({ ...query, period: (v || null) as DataPeriod | null })}
            />
          )}
        </div>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={c.drop}
              aria-label={`Remove ${c.words}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface pl-3 pr-2.5 text-sm text-ink transition hover:bg-surface-2"
            >
              {c.words}
              <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} className="text-ink-3" aria-hidden />
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              clearTimeout(timer.current);
              setText("");
              setSent("");
              show({ ...query, q: "", filters: [], period: null });
            }}
            className="h-8 rounded-full px-3 text-sm font-medium text-ink-2 transition hover:bg-surface hover:text-ink"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

/** A yes or no filter's words: "Done" and "Not done". */
function flagWords(field: TableField | undefined, value: string): string {
  const name = field?.label ?? field?.key ?? "Yes";
  return value === "true" ? name : `Not ${name.toLowerCase()}`;
}

/** A filter's button and its menu: a select's choices (any number), a yes or no's two, or one period (`single`). */
function FilterMenu({
  label,
  options,
  picked,
  single = false,
  onPick,
}: {
  label: string;
  options: { value: string; words: string }[];
  picked: string[];
  single?: boolean;
  onPick: (value: string) => void;
}) {
  const { open, setOpen, ref } = usePopover<HTMLDivElement>();
  // The menu opens rightwards from its button, or leftwards when that would run past the card's edge.
  const [side, setSide] = useState<"left" | "right">("left");
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          const edge = e.currentTarget.closest("section")?.getBoundingClientRect().right ?? window.innerWidth;
          setSide(e.currentTarget.getBoundingClientRect().left + MENU_ROOM > edge ? "right" : "left");
          setOpen((o) => !o);
        }}
        // What's picked shows once, as the chips under the row; the button stays as it is.
        className={cx(
          "flex h-10 items-center gap-1.5 rounded-full pl-4 pr-3 text-[15px] font-medium text-ink outline-none transition focus-visible:ring-2 focus-visible:ring-ink/20",
          open ? "bg-surface-2" : "bg-surface hover:bg-surface-2",
        )}
      >
        {label}
        <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={2} className={cx("transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} className={cx(menuPanel, side === "left" ? "left-0" : "right-0")}>
          {options.map((o) => {
            const checked = picked.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                role={single ? "menuitemradio" : "menuitemcheckbox"}
                aria-checked={checked}
                onClick={() => {
                  onPick(o.value);
                  if (single) setOpen(false);
                }}
                className="flex h-10 w-full items-center justify-between gap-6 whitespace-nowrap rounded-[10px] px-3 text-left text-[15px] transition hover:bg-surface"
              >
                {o.words}
                <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2.2} className={cx("text-brand", !checked && "invisible")} aria-hidden />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- the rows -----------------------------------------------------------------------------------------------------------

function Rows({
  collectionId,
  fields,
  data,
  facts,
  initial,
  query,
  columns,
  show,
}: Props & { columns: DataColumn[]; show: (q: DataQuery) => void }) {
  const { pending } = useDataNav();
  const [scrolled, setScrolled] = useState(false);
  const kept = useKeptPages<TableRow>(initial, async (cursor) => {
    const params = dataQueryParams(query);
    // Newest added first until a column is picked, as the server's first page is (dataTablePage).
    if (!query.sort) params.set("order", "added");
    params.set("cursor", cursor);
    const res = await fetch(`/api/collections/${collectionId}/rows?${params}`);
    const json = (await res.json()) as TablePage & { error?: string };
    if (!res.ok) throw new Error(json.error ?? "Could not load more. Try again.");
    return json;
  });
  const cells = dataCells(fields, data, kept.rows, facts);
  // Newest added first until a column is picked, and then no column says so.
  const active: ColumnSort | null = query.sort;

  /** A column's label orders by it, then the other way, then back to newest added first. */
  function sortBy(column: DataColumn) {
    if (!column.sort) return;
    const first = firstDir(column.kind, fields.find((f) => f.key === column.sort));
    if (active?.field !== column.sort) return show({ ...query, sort: { field: column.sort, dir: first } });
    show({ ...query, sort: active.dir === first ? { field: column.sort, dir: first === "asc" ? "desc" : "asc" } : null });
  }

  // On a phone the columns sit at their content's width and an empty last column takes what's left, so the table
  // scrolls sideways with its first column pinned. From sm up the table fills the card, as the reference does: the
  // first column (the name) takes the flexible share, the others follow at their width with room between them, and
  // the last one ends at the card's right padding.
  const last = columns.length - 1;
  const pad = (j: number) =>
    cx(
      j === 0 ? "min-w-40 pl-4 pr-8 sm:w-full sm:min-w-52 sm:pl-6" : "pr-8 sm:pl-12",
      j === last ? "sm:pr-6" : "sm:pr-0",
    );
  const rest = <td aria-hidden className="w-full p-0 sm:hidden" />;
  // The first column stays put when the table scrolls sideways, with a soft edge once something is under it.
  const pin = cx("sticky left-0 z-[1]", scrolled && "shadow-[4px_0_8px_rgba(0,0,0,.06)]");

  return (
    <div className={cx("overflow-hidden rounded-b-3xl transition-opacity", pending && "opacity-60")} aria-busy={pending}>
      <div className="overflow-x-auto" onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 0)}>
        <table className="w-full border-collapse text-[15px]">
          <thead>
            <tr className="h-11 border-y border-line bg-[#f9f9fa] sm:h-12">
              {columns.map((c, j) => {
                const on = !!c.sort && active?.field === c.sort;
                return (
                  <th
                    key={j}
                    scope="col"
                    aria-sort={on ? (active!.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cx(pad(j), "whitespace-nowrap font-medium text-ink-2", c.kind === "figure" ? "text-right" : "text-left", j === 0 && cx(pin, "bg-[#f9f9fa]"))}
                  >
                    {c.sort ? (
                      <button type="button" onClick={() => sortBy(c)} className={cx("inline-flex items-center gap-1 rounded outline-none transition hover:text-ink focus-visible:ring-2 focus-visible:ring-ink/20", on && "text-ink")}>
                        {c.label}
                        <span aria-hidden className={cx("text-[14px]", !on && "text-ink-3 opacity-60")}>
                          {on && active!.dir === "asc" ? "↑" : "↓"}
                        </span>
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
              <th aria-hidden className="w-full p-0 sm:hidden" />
            </tr>
          </thead>
          <tbody>
            {kept.rows.map((r, i) => (
              <tr key={r.id} className="h-[52px] border-b border-line last:border-b-0 sm:h-16">
                {columns.map((c, j) => (
                  <Cell key={j} column={c} text={cells[i]?.[j] ?? ""} className={cx(pad(j), j === 0 && cx(pin, "bg-bg"))} lead={j === 0} />
                ))}
                {rest}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {kept.rows.length === 0 && <p className="px-6 py-16 text-center text-[15px] text-ink-3">{isNarrowed(query) ? "No matches" : "Nothing here yet"}</p>}
      {(kept.cursor || kept.error) && (
        <div className="flex flex-col items-center gap-2 border-t border-line px-6 py-4">
          {kept.error && <p className="text-sm text-bad">{kept.error}</p>}
          {kept.cursor && (
            <button
              type="button"
              onClick={kept.loadMore}
              disabled={kept.busy}
              className="h-10 rounded-full bg-surface px-5 text-[15px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
            >
              {kept.busy ? "Loading…" : "Load more"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Cell({ column, text, className, lead }: { column: DataColumn; text: string; className: string; lead: boolean }) {
  const base = cx(className, "whitespace-nowrap", lead ? "font-medium text-ink" : "text-ink-2");
  if (column.kind === "figure") return <td className={cx(base, "text-right tabular-nums")}>{text}</td>;
  if (column.kind === "tick") {
    // Positioned (the pinned first column already is): the hidden words stay inside the scrolling table, not out past
    // the page's edge.
    return (
      <td className={cx(base, !lead && "relative")}>
        {text ? <HugeiconsIcon icon={Tick02Icon} size={18} strokeWidth={2.2} className="text-brand" aria-label={column.label} /> : <span className="sr-only">Not {column.label.toLowerCase()}</span>}
      </td>
    );
  }
  if (column.kind === "choice" && text && !lead) {
    return (
      <td className={base}>
        <span className="inline-flex h-6 items-center rounded-md bg-surface px-2 text-[13px] font-medium text-ink-2">{text}</span>
      </td>
    );
  }
  // Long words end in an ellipsis; the whole of them is a hover away.
  return (
    <td className={cx(base, "max-w-80 truncate")} title={text.length > 40 ? text : undefined}>
      {text}
    </td>
  );
}
