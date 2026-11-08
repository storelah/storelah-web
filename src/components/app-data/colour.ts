/**
 * The colour of an app's header on the web. Storelah's templates bring their own (`poc.html` `--paper`: Expenses'
 * blue, To-do's vivid orange, whose white text the design takes at 3.04:1 for its large title); any other app its
 * colour's strong tone, and storelah blue when it has none or white wouldn't read on it (under 4.5:1).
 */
import { activeTheme, contrast } from "@storelah/shared/theme/palettes";
import type { AppColor } from "@storelah/shared/domain/enums";

const TEMPLATE_PAPER: Record<string, string> = { "personal-finance": "#043ecd", todo: "#f76707" };
const BRAND = "#185aff";

export function headerPaper(app: { templateSlug: string | null; color: AppColor | null; themed: boolean }): string {
  const own = app.templateSlug ? TEMPLATE_PAPER[app.templateSlug] : undefined;
  if (own) return own;
  const accent = activeTheme(app)?.accent;
  return accent && contrast("#ffffff", accent) >= 4.5 ? accent : BRAND;
}
