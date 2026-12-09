// The design tokens as values, for code that cannot read CSS custom properties (the Expo app, canvas drawings).
// Source of truth for the web is src/app/tokens.css; test/tokens-parity.test.ts keeps the two byte-identical.

/** The `--color-*` tokens of tokens.css, camelCased (`--color-surface-2` is `surface2`). */
export const COLORS = {
  bg: "#ffffff",
  surface: "#f6f6f7",
  surface2: "#ededef",
  line: "#e5e5e8",
  lineStrong: "#d4d4d8",
  ink: "#0a0a0a",
  ink2: "#52525b",
  ink3: "#8b8b94",
  // Solid components: primary buttons, switches, calendar chips. A colour palette swaps black for its strong tone.
  accent: "#0a0a0a",
  accentHover: "#52525b",
  accentInk: "#ffffff",
  // Data fills inside app components (charts, progress, calendar). Blue by default; an app's colour replaces it.
  data: "#2563eb",
  dataInk: "#ffffff",
  // The track of pill tabs and the labels resting on it.
  track: "#f6f6f7",
  trackInk: "#52525b",
  trackInkHover: "#0a0a0a",
  // Storelah's blue, Messenger blue since board round 96: its avatar, the verified badge on its official templates
  // and the app's accents. The logo's sphere and the wordmark keep their own #185aff.
  brand: "#0084ff",
  ok: "#16a34a",
  warn: "#d97706",
  bad: "#dc2626",
  // The Expenses template's look, "Bright blue, lighter charts". The Dark values wait for a dark theme: the phone is light only today.
  b1: "#043ecd",
  b1Dark: "#90caf9",
  b2: "#2196f3",
  b2Dark: "#2196f3",
  b3: "#64b5f6",
  b3Dark: "#64b5f6",
  b4: "#90caf9",
  b4Dark: "#bbdefb",
  b5: "#bbdefb",
  b5Dark: "#42a5f5",
  paper: "#043ecd",
  paperInk: "#ffffff",
  paperInk3: "#afc1ef",
  paperLine: "rgba(255, 255, 255, 0.16)",
  paperNew: "rgba(255, 255, 255, 0.14)",
  paperEdge: "transparent",
  paperEdgeDark: "rgba(255, 255, 255, 0.18)",
  paperClear: "rgba(4, 62, 205, 0)",
  // To-do's header and receipt colour (`poc.html` `.td-theme --paper`), as Expenses' is `paper`: clear for a fade into it,
  // and its words on a light ground (`--td-accent-ink`, 5.18:1 on white): "Today", the month's large date and weekdays,
  // the upcoming count.
  paperTodo: "#f76707",
  paperTodoClear: "rgba(247, 103, 7, 0)",
  todoInk: "#c2410c",
  // Expenses' cyan (`poc.html` v69 `data-look="cyan"`): its header and receipt (`--paper`), clear for a fade into it, its
  // words on a light tint (`--exp-ink`), and its charts' scale from the deepest (`--b1` to `--b5`).
  paperExpenses: "#00b4d8",
  paperExpensesClear: "rgba(0, 180, 216, 0)",
  expensesInk: "#0077b6",
  exp1: "#03045e",
  exp2: "#00b4d8",
  exp3: "#48cae4",
  exp4: "#90e0ef",
  exp5: "#caf0f8",
  new: "#fff3cc",
  newDark: "#3a3114",
  // The calendar's marks, Salary breakdown's bar and their keys: money in, commitments and spending.
  calIn: "#22a55a",
  calCommit: "#e8590c",
  calSpend: "#e0a100",
  // What hasn't happened yet: Daily spending's forecast bars.
  fc: "#d6d6db",
  fcDark: "#3e3e45",
  over: "#dc2626",
  overDark: "#f87171",
  brandTint: "#e6f3ff",
  brandTintDark: "#0e2c4a",
  // An app's first and second list (To-do's Work and Personal): each list's colour, which tints its badges, and its ink.
  list1: "#2196f3",
  list1Ink: "#0b5fb0",
  list1InkDark: "#9fd2ff",
  list2: "#e8590c",
  list2Ink: "#a94107",
  list2InkDark: "#ffbe94",
} as const;

export type ColorToken = keyof typeof COLORS;

/** The `--radius-*` tokens of tokens.css, in px. */
export const RADII = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

export type RadiusToken = keyof typeof RADII;

/** Motion from (app)/globals.css: the track and ring grow, and the record button's glass orb drift. */
export const MOTION = {
  /** `.track-grow` / `.ring-grow`: 900ms cubic-bezier(0.23, 1, 0.32, 1). */
  grow: { durationMs: 900, easing: [0.23, 1, 0.32, 1] },
  /** `.glass-orb-drift-a` / `-b`: linear loops, quicker while recording (`.glass-orb-live`). */
  orbDrift: {
    idle: { aMs: 7000, bMs: 11000 },
    live: { aMs: 2200, bMs: 3400 },
  },
} as const;
