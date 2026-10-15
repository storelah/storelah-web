/**
 * App icons for the home-screen grid: 3D renders from 3dicons (https://3dicons.co, CC0), "Color" style, in
 * public/app-icons (built by scripts/build-app-icons.ts). Each icon brings its own colours, so the person picks only
 * the icon. Keys are stored on the app (apps.icon); apps.icon_color is still accepted and stored but no longer drawn.
 * Pure data, so the server (builder prompt, validation) and the browser (picker) share one list.
 */

/** Icon keys, grouped roughly by what people track: the subjects 3dicons draws. The builder picks one; the person can change it. */
export const APP_ICON_KEYS = [
  // money
  "wallet", "money", "card", "piggy_bank", "chart", "shopping", "invoice",
  // health and day to day
  "dumbbell", "heart", "sleep", "coffee", "gift", "calendar", "clock", "check",
  // work and study
  "book", "note", "lightbulb", "laptop", "target", "star",
  // hobbies
  "music", "camera", "tool", "sun", "fire", "user",
] as const;

export type AppIconKey = (typeof APP_ICON_KEYS)[number];

/** The kind of app each icon stands for, as the docs page lists them. */
export const APP_ICON_LABELS: Record<AppIconKey, string> = {
  wallet: "Budget", money: "Income", card: "Cards", piggy_bank: "Savings", chart: "Reports", shopping: "Shopping", invoice: "Invoices",
  dumbbell: "Gym", heart: "Health", sleep: "Sleep", coffee: "Food & drink", gift: "Gifts", calendar: "Schedule",
  clock: "Time", check: "Tasks", book: "Reading", note: "Journal", lightbulb: "Ideas", laptop: "Work",
  target: "Goals", star: "Favourites", music: "Music", camera: "Photos", tool: "Repairs", sun: "Days", fire: "Habits", user: "People",
};

/**
 * Icon backgrounds: flat fills close to Apple's system colours, each deep enough to carry a white glyph.
 * Keys are stored; values are only used to draw.
 */
export const ICON_COLORS = {
  red: { label: "Red", fill: "#ff3b30" },
  orange: { label: "Orange", fill: "#ff9500" },
  amber: { label: "Amber", fill: "#e5a000" },
  green: { label: "Green", fill: "#34c759" },
  mint: { label: "Mint", fill: "#00c7be" },
  cyan: { label: "Cyan", fill: "#32ade6" },
  blue: { label: "Blue", fill: "#007aff" },
  indigo: { label: "Indigo", fill: "#5856d6" },
  purple: { label: "Purple", fill: "#af52de" },
  pink: { label: "Pink", fill: "#ff2d55" },
  brown: { label: "Brown", fill: "#a2845e" },
  graphite: { label: "Graphite", fill: "#636366" },
} as const;

export type IconColorKey = keyof typeof ICON_COLORS;

export const ICON_COLOR_KEYS = Object.keys(ICON_COLORS) as IconColorKey[];

export const isAppIconKey = (v: unknown): v is AppIconKey => typeof v === "string" && (APP_ICON_KEYS as readonly string[]).includes(v);
export const isIconColorKey = (v: unknown): v is IconColorKey => typeof v === "string" && v in ICON_COLORS;

/**
 * Icons that were offered before the 3dicons set and have no 3dicons render: an app that stored one is drawn with
 * the nearest icon that remains.
 */
const RETIRED: Record<string, AppIconKey> = {
  receipt: "invoice", run: "dumbbell", pill: "heart", food: "coffee", apple: "heart", home: "star", plant: "sun",
  leaf: "sun", pet: "heart", baby: "heart", car: "calendar", briefcase: "invoice", graduation: "book", globe: "calendar",
  // Dropped for dull colours (brown, grey, near-black renders).
  plane: "calendar", game: "star", palette: "star", water: "coffee", trophy: "target",
};

/** Words in an app's name that suggest an icon, for apps made before icons existed. */
const HINTS: [RegExp, AppIconKey][] = [
  [/spend|budget|expense|money|cash|finance/i, "wallet"],
  [/sav(e|ing)|goal/i, "piggy_bank"],
  [/invoice|bill|client|freelance/i, "invoice"],
  [/sale|shop|stall|store|order/i, "shopping"],
  [/gym|workout|lift|exercise|run|walk|steps|cycl/i, "dumbbell"],
  [/meal|food|eat|recipe|kuih|cook|coffee/i, "coffee"],
  [/water|drink|hydrat/i, "coffee"],
  [/sleep/i, "sleep"],
  [/med|pill|dose|health/i, "heart"],
  [/car|fuel|petrol|mileage|trip|travel|flight/i, "calendar"],
  [/book|read|study|class|course|exam/i, "book"],
  [/task|to-?do|work/i, "check"],
  [/habit|streak/i, "target"],
  [/mood|journal|diary/i, "note"],
];

/** A stable pick from a list for a string (the app's slug), so an app without a stored choice keeps the same look. */
function pick<T>(items: readonly T[], seed: string): T {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return items[h % items.length];
}

/** The icon and colour an app is drawn with: its stored choice, else a guess from its name and a colour from its slug. */
export function appIconOf(app: { slug: string; name: string; icon?: string | null; iconColor?: string | null }): { icon: AppIconKey; color: IconColorKey } {
  const stored = isAppIconKey(app.icon) ? app.icon : app.icon ? RETIRED[app.icon] : undefined;
  const icon = stored ?? HINTS.find(([re]) => re.test(app.name))?.[1] ?? "star";
  const color = isIconColorKey(app.iconColor) ? app.iconColor : pick(ICON_COLOR_KEYS, app.slug);
  return { icon, color };
}
