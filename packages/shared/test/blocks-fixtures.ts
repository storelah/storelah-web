/**
 * Fixtures that prove the block vocabulary on templates with no engine (docs/architecture/template-foundation.md
 * section 2, "Widgets and custom"): each says what a widget card of Gym or To-do says, through reads alone. The agent
 * tests read them against the widget's own data on Postgres.
 *
 *  - Gym's Cost per visit (`cost_per_use`): days trained this month, past 24 of them.
 *  - To-do's Done this week (`week_bars` with a trend): this week against last week up to the same point.
 *  - To-do's Today (`open_items`, period today): open to-dos due by today, overdue ones rolled in, with `toggleDone`.
 *  - A Gym month heatmap: a calendar-month pager, no engine.
 */
import type { CheckTable } from "../src/blocks/check";

/** The tables the fixtures read, with the fields Gym and To-do have (src/lib/templates/defaults.ts). */
export const LIFTS: CheckTable = {
  fields: [
    { key: "exercise", type: "text" },
    { key: "muscle_group", type: "select" },
    { key: "sets", type: "number" },
    { key: "reps", type: "number" },
    { key: "weight", type: "number" },
    { key: "weights", type: "text" },
    { key: "minutes", type: "number" },
    { key: "date", type: "date" },
  ],
};
export const TASKS: CheckTable = {
  fields: [
    { key: "title", type: "text" },
    { key: "done", type: "boolean" },
    { key: "due", type: "datetime" },
    { key: "done_at", type: "datetime" },
    { key: "notes", type: "text" },
  ],
};

export const COST_PER_VISIT = {
  key: "cost_per_visit",
  collection: "lifts",
  summary: { figure: { op: "div", a: 200, b: "$read.visits.count" }, format: "rm2", caption: "a visit this month" },
  reads: {
    visits: { kind: "series", aggregate: "count", groupBy: { field: "date", bucket: "day" }, period: { by: "calendar", preset: "month", toDate: true } },
  },
  tree: {
    b: "card",
    id: "card",
    kids: [
      { b: "title", id: "title", text: "Cost per visit" },
      { b: "figure", id: "cost", value: { op: "div", a: 200, b: "$read.visits.count" }, format: "rm2", caption: "a visit" },
      { b: "text", id: "visits", text: "{read.visits.count} visits this month", style: "caption", tone: "quiet" },
    ],
  },
};

export const DONE_THIS_WEEK = {
  key: "done_this_week",
  collection: "tasks",
  summary: { figure: "$read.done", format: "number", caption: "done this week" },
  reads: {
    done: { kind: "value", aggregate: "count", period: { by: "calendar", preset: "week", field: "done_at" } },
    before: { kind: "value", aggregate: "count", period: { by: "calendar", preset: "week", field: "done_at", offset: -1, toDate: true } },
  },
  tree: {
    b: "card",
    id: "card",
    kids: [
      { b: "title", id: "title", text: "Done this week" },
      { b: "figure", id: "done", value: "$read.done", format: "number", caption: "done" },
      { b: "text", id: "up", text: "Up on last week ({read.before} by now)", tone: "quiet", if: { value: "$read.done", op: "gt", than: "$read.before" } },
      { b: "text", id: "down", text: "Down on last week ({read.before} by now)", tone: "quiet", if: { value: "$read.done", op: "lt", than: "$read.before" } },
    ],
  },
};

const OPEN_BY_TODAY = {
  filters: [
    { field: "done", op: "neq", value: true },
    { field: "due", op: "not_empty" },
  ],
  period: { by: "calendar", preset: "today", field: "due", upTo: true },
};

export const TODAY = {
  key: "today",
  collection: "tasks",
  home: { order: 1 },
  doneField: "done",
  doneAtField: "done_at",
  summary: { figure: "$read.left", format: "number", caption: "left today" },
  reads: {
    left: { kind: "value", aggregate: "count", ...OPEN_BY_TODAY },
    open: { kind: "rows", ...OPEN_BY_TODAY, sort: { field: "due", direction: "asc" }, limit: 24 },
  },
  tree: {
    b: "card",
    id: "card",
    kids: [
      { b: "title", id: "title", text: "Today" },
      { b: "taskRows", id: "tasks", rows: "$read.open", title: "title", due: "due", tap: [{ do: "toggleDone", row: "$item.id" }], empty: "Nothing due today" },
    ],
  },
};

export const GYM_MONTH = {
  key: "gym_month",
  collection: "lifts",
  summary: { figure: "$read.days.count", format: "number", caption: "days trained this month" },
  state: { month: { type: "period", default: "current" } },
  pages: { by: "month", state: "month", from: -11, to: "current" },
  reads: {
    days: { kind: "series", aggregate: "sum", field: "sets", groupBy: { field: "date", bucket: "day" }, period: { by: "calendar", preset: "month", offset: "page" } },
  },
  tree: {
    b: "card",
    id: "card",
    kids: [
      { b: "title", id: "title", text: "This month" },
      {
        b: "pager",
        id: "months",
        kids: [{ b: "dayColumns", id: "days", days: "$read.days", caption: "Sets each day in {page.name}" }],
      },
    ],
  },
};
