"use client";

/**
 * One table of an app, read only, on a white card: how many entries it shows (the soft blue pill), its search and
 * filters, then the rows, newest added first, under a grey header strip whose labels order them. Everything it's narrowed or ordered by is in
 * the URL (src/lib/data-query.ts): the server reads the first page and the count under it, and Load more reads on from
 * the cursor with the same query. Every change builds on the last one asked for, not on the one the page last drew,
 * so two quick picks (or a pick while the search is settling) both count. No adding, deleting or selecting here:
 * entries come in by the record button, Claude or the phone.
 */
import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Cancel01Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { routes } from "@storelah/shared/api/routes";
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

/** How the card moves: `show` asks for a query, `now` is the last one asked for (or the page's, once it has caught up). */
type Steer = { show: (q: DataQuery) => void; now: () => DataQuery };

export function DataCard(props: Props) {
  const { tableKey, query } = props;
  const { go, pending } = useDataNav();
  const [, startTransition] = useTransition();
  // What was last asked for, drawn at once (chips, ticks, arrows) while the server renders it.
  const [latest, setLatest] = useOptimistic(query);
  const asked = useRef(query);
  // Once nothing is on its way, the page's query is the truth again (also after Back or Forward).
  useEffect(() => {
    if (!pending) asked.current = query;
  }, [query, pending]);
  const steer: Steer = {
    now: () => asked.current,
    /** Moves to `next`, keeping the table. */
    show(next) {
      asked.current = next;
      const params = new URLSearchParams({ t: tableKey });
      for (const [k, v] of dataQueryParams(next)) params.append(k, v);
      startTransition(() => {
        setLatest(next);
        go(params);
      });
    },
  };
  const columns = dataColumns(props.fields, props.data);
  const queryKey = dataQueryParams(query).toString();
  return (
    // Not clipped itself, so a filter's popover can open past its foot; the rows clip to its round corners.
    <section className="rounded-3xl border border-line bg-bg">
      <Toolbar {...props} latest={latest} columns={columns} {...steer} />
      {/* A new query starts its rows afresh: the pages loaded under the last one don't belong to it. */}
      <Rows key={queryKey} {...props} sorted={latest.sort} columns={columns} {...steer} />
    </section>
  );
}

// ---- the top row: count, search, filters, and the filters in force ------------------------------------------------------

function Toolbar({ label, fields, dateField, columns, total, query, latest, show, now }: Props & Steer & { latest: DataQuery; columns: DataColumn[] }) {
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
      // Built on what's been asked since it was typed, so a filter picked meanwhile stays.
      if (words !== now().q) show({ ...now(), q: words });
    }, SEARCH_WAIT_MS);
  }

  const selects = fields.filter((f) => f.type === "select" && (f.options.choices?.length ?? 0) > 0);
  const flags = fields.filter((f) => f.type === "boolean");
  // The period is named as its column is ("Due date" on To-do), else as its field.
  const dateLabel = dateField ? (columns.find((c) => c.sort === dateField)?.label ?? fields.find((f) => f.key === dateField)?.label ?? "Date") : null;
  const valuesOf = (q: DataQuery, field: string) => q.filters.find((f) => f.field === field)?.values ?? [];

  /** The last query asked for, with `field`'s values changed by `change` (none left drops the filter). */
  function withValues(field: string, kind: PageFilter["kind"], change: (values: string[]) => string[]): DataQuery {
    const base = now();
    const values = change(valuesOf(base, field));
    const rest = base.filters.filter((f) => f.field !== field);
    return { ...base, filters: values.length ? [...rest, { collectionId: "", collection: "", field, kind, values }] : rest };
  }
  const toggle = (field: string, kind: PageFilter["kind"], value: string) =>
    show(withValues(field, kind, (values) => (values.includes(value) ? values.filter((v) => v !== value) : [...values, value])));

  const chips: { key: string; words: string; drop: () => void }[] = [
    ...latest.filters.flatMap((f) => {
      const field = fields.find((x) => x.key === f.field);
      return f.values.map((v) => ({
        key: `${f.field}:${v}`,
        words: f.kind === "boolean" ? flagWords(field, v) : (field?.options.choices?.find((c) => c.value === v)?.label ?? v),
        drop: () => show(withValues(f.field, f.kind, (values) => values.filter((x) => x !== v))),
      }));
    }),
    ...(latest.period ? [{ key: "period", words: PERIOD_WORDS[latest.period], drop: () => show({ ...now(), period: null }) }] : []),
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
              picked={valuesOf(latest, f.key)}
              onPick={(v) => toggle(f.key, "select", v)}
            />
          ))}
          {flags.map((f) => (
            <FilterMenu
              key={f.key}
              label={f.label ?? f.key}
              options={["true", "false"].map((v) => ({ value: v, words: flagWords(f, v) }))}
              picked={valuesOf(latest, f.key)}
              onPick={(v) => toggle(f.key, "boolean", v)}
            />
          ))}
          {dateLabel && (
            <FilterMenu
              label={dateLabel}
              single
              options={[{ value: "", words: "All" }, ...DATA_PERIODS.map((p) => ({ value: p, words: PERIOD_WORDS[p] }))]}
              picked={[latest.period ?? ""]}
              onPick={(v) => show({ ...now(), period: (v || null) as DataPeriod | null })}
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
              show({ ...now(), q: "", filters: [], period: null });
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

/**
 * A filter's button and the list it opens: a select's choices (any number), a yes or no's two, or one period
 * (`single`, which closes on a pick). A plain disclosure of toggle buttons, so Tab moves through them; Escape, or a
 * single pick, puts focus back on the button.
 */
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
  const { open, setOpen, ref, trigger, done } = usePopover<HTMLDivElement>();
  const list = useId();
  // It opens rightwards from its button, or leftwards when that would run past the card's edge.
  const [side, setSide] = useState<"left" | "right">("left");
  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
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
        <div id={list} role="group" aria-label={label} className={cx(menuPanel, side === "left" ? "left-0" : "right-0")}>
          {options.map((o) => {
            const on = picked.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  onPick(o.value);
                  if (single) done();
                }}
                className="flex h-10 w-full items-center justify-between gap-6 whitespace-nowrap rounded-[10px] px-3 text-left text-[15px] outline-none transition hover:bg-surface focus-visible:bg-surface"
              >
                {o.words}
                <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2.2} className={cx("text-brand", !on && "invisible")} aria-hidden />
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
  sorted,
  columns,
  show,
  now,
}: Props & Steer & { columns: DataColumn[]; /** The order last asked for, drawn at once. */ sorted: ColumnSort | null }) {
  const { pending } = useDataNav();
  const [scrolled, setScrolled] = useState(false);
  const kept = useKeptPages<TableRow>(initial, async (cursor) => {
    const params = dataQueryParams(query);
    const res = await fetch(
      routes.collectionRows(collectionId, {
        cursor,
        q: params.get("q"),
        f: params.getAll("f"),
        period: params.get("period"),
        sort: params.get("sort"),
        // Newest added first until a column is picked, as the server's first page is (dataTablePage).
        order: query.sort ? undefined : "added",
      }),
    );
    const json = (await res.json()) as TablePage & { error?: string };
    if (!res.ok) throw new Error(json.error ?? "Could not load more. Try again.");
    return json;
  });
  const cells = dataCells(fields, data, kept.rows, facts);
  // Newest added first until a column is picked, and then no column says so.
  const active: ColumnSort | null = sorted;

  /** A column's label orders by it, then the other way, then back to newest added first. */
  function sortBy(column: DataColumn) {
    if (!column.sort) return;
    const first = firstDir(column.kind, fields.find((f) => f.key === column.sort));
    const current = now().sort;
    if (current?.field !== column.sort) return show({ ...now(), sort: { field: column.sort, dir: first } });
    show({ ...now(), sort: current.dir === first ? { field: column.sort, dir: first === "asc" ? "desc" : "asc" } : null });
  }

  // On a phone the columns sit at their content's width and an empty last column takes what's left, so the table
  // scrolls sideways with its first column pinned. From sm up the table fills the card, as the reference does: the
  // first column (the name) takes about a third, and the others share the rest by their widths, with room between
  // them, the last one ending at the card's right padding.
  const last = columns.length - 1;
  const pad = (j: number) =>
    cx(
      j === 0 ? "min-w-40 pl-4 pr-8 sm:w-[34%] sm:min-w-52 sm:pl-6" : "pr-8 sm:pl-12",
      j === last ? "sm:pr-6" : "sm:pr-0",
    );
  const rest = <td aria-hidden className="w-full p-0 sm:hidden" />;
  // The first column stays put when the table scrolls sideways, with a soft edge once something is under it.
  const pin = cx("sticky left-0 z-[1]", scrolled && "shadow-[4px_0_8px_color-mix(in_srgb,var(--color-ink)_6%,transparent)]");

  return (
    <div className={cx("overflow-hidden rounded-b-3xl transition-opacity", pending && "opacity-60")} aria-busy={pending}>
      <div className="overflow-x-auto" onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 0)}>
        <table className="w-full border-collapse text-[15px]">
          <thead>
            <tr className="h-11 border-y border-line bg-surface sm:h-12">
              {columns.map((c, j) => {
                const on = !!c.sort && active?.field === c.sort;
                return (
                  <th
                    key={j}
                    scope="col"
                    aria-sort={on ? (active!.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cx(pad(j), "whitespace-nowrap font-medium text-ink-2", c.kind === "figure" ? "text-right" : "text-left", j === 0 && cx(pin, "bg-surface"))}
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
