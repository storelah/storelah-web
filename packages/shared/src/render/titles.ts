/**
 * What a card says around its figure, without saying it twice (web and Expo renderers alike): the corner period only
 * when the card's title does not already name it ("Workouts this week" needs no "This week" beside it), and an inner
 * label only when the title does not already say it ("Workouts" under "Workouts this week" is dropped; "Check-ins"
 * under "This week" stays).
 */

type Period = "today" | "week" | "month" | "year" | "all";

/** The words a title names each period with ("Monthly budget" names the month, "Calories today" the day). */
const PERIOD_WORDS: Record<Period, RegExp> = {
  today: /\b(today|tonight|daily)\b/i,
  week: /\b(week|weekly|weeks)\b/i,
  month: /\b(month|monthly|months)\b/i,
  year: /\b(year|yearly|annual|years)\b/i,
  all: /\b(all time|ever|total|so far|in total)\b/i,
};

/** Whether `title` already names `period`. */
export const titleSaysPeriod = (title: string, period: Period): boolean => PERIOD_WORDS[period].test(title);

/** The corner hint for `period` (its words from `labels`), or none when the title already names it. */
export function periodHint(title: string, period: Period, labels: Partial<Record<Period, string>>): string | undefined {
  return titleSaysPeriod(title, period) ? undefined : labels[period];
}

/** Lower-case words without a plural "s", for comparing a label with a title ("Workouts" ~ "workout"). */
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));

/** Whether every word of `label` is already in `title`, so showing it again says nothing ("Sessions" in "Gym sessions this week"). */
export function repeatsTitle(label: string | undefined, title: string): boolean {
  if (!label?.trim()) return false;
  const inTitle = new Set(words(title));
  const said = words(label);
  return said.length > 0 && said.every((w) => inTitle.has(w));
}

/** `label` unless the title already says it. */
export const labelBesides = (label: string | undefined, title: string): string | undefined =>
  label && !repeatsTitle(label, title) ? label : undefined;
