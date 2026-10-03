/**
 * App icons for the home-screen grid: a white Hugeicons glyph on a coloured rounded square, like an
 * iPhone home screen. Keys are stored on the app (apps.icon, apps.icon_color); the glyphs themselves are
 * mapped in src/components/AppIcon.tsx. Pure data, so the server (builder prompt, validation) and the
 * browser (picker) share one list.
 */

/** Icon keys, grouped roughly by what people track. The builder picks one; the person can change it. */
export const APP_ICON_KEYS = [
  // money
  "wallet", "money", "card", "receipt", "piggy_bank", "chart", "shopping", "invoice",
  // health and body
  "dumbbell", "run", "heart", "pill", "sleep", "water", "food", "coffee", "apple",
  // home and life
  "home", "plant", "pet", "baby", "car", "plane", "gift", "calendar", "clock", "check",
  // work and study
  "briefcase", "book", "graduation", "note", "lightbulb", "laptop", "target", "trophy", "star",
  // hobbies
  "music", "camera", "game", "palette", "tool", "leaf", "sun", "fire", "globe", "user",
] as const;

export type AppIconKey = (typeof APP_ICON_KEYS)[number];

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

/** Words in an app's name that suggest an icon, for apps made before icons existed. */
const HINTS: [RegExp, AppIconKey][] = [
  [/spend|budget|expense|money|cash|finance/i, "wallet"],
  [/sav(e|ing)|goal/i, "piggy_bank"],
  [/invoice|bill|client|freelance/i, "invoice"],
  [/sale|shop|stall|store|order/i, "shopping"],
  [/gym|workout|lift|exercise/i, "dumbbell"],
  [/run|walk|steps|cycl/i, "run"],
  [/meal|food|eat|recipe|kuih|cook/i, "food"],
  [/water|drink|hydrat/i, "water"],
  [/sleep/i, "sleep"],
  [/med|pill|dose|health/i, "pill"],
  [/plant|garden/i, "plant"],
  [/pet|dog|cat/i, "pet"],
  [/car|fuel|petrol|mileage/i, "car"],
  [/trip|travel|flight/i, "plane"],
  [/book|read/i, "book"],
  [/study|class|course|exam/i, "graduation"],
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
  const icon = isAppIconKey(app.icon) ? app.icon : (HINTS.find(([re]) => re.test(app.name))?.[1] ?? "star");
  const color = isIconColorKey(app.iconColor) ? app.iconColor : pick(ICON_COLOR_KEYS, app.slug);
  return { icon, color };
}
