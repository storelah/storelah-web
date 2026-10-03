/**
 * The sandboxed page a coded view (src/lib/registry/code.ts) runs in, and the props it receives.
 * Shared by the server (to describe the contract to the model), the page (CodeView.tsx writes the
 * iframe) and the runtime inside it (src/view-runtime).
 *
 * Isolation comes from three things together:
 *  - sandbox="allow-scripts" without allow-same-origin: an opaque origin, so no cookies, storage or DOM of the app;
 *  - the CSP below, first in the document: scripts only from the runtime and inline, and no network at all
 *    (connect, images, fonts, forms), so data drawn in the frame cannot be sent anywhere;
 *  - the page accepts messages only from that frame's window, and only the four the runtime sends.
 */
import type { Field } from "@/lib/db/schema";
import type { AppTheme } from "@/lib/themes";
import { DEFAULT_DATA_THEME, readableOn } from "@/lib/themes";

/** The result of one query, as src/lib/records.ts returns it. */
export type ViewResult = { kind: "value"; value: number } | { kind: "series"; points: { label: string; value: number }[] } | { kind: "rows"; rows: Record<string, unknown>[] };

export type ViewField = Pick<Field, "key" | "label" | "type" | "options">;

/** What a coded view's default export receives. */
export type ViewProps = {
  /** Query results by query name. */
  data: Record<string, ViewResult>;
  /** The collection's fields by key. */
  fields: Record<string, ViewField>;
  /** The app's colours; the same values are on :root as CSS variables. */
  theme: { accent: string; accentInk: string; chart: string[] };
  /** Today in the app's time zone, YYYY-MM-DD. */
  today: string;
  /** True while the numbers are the model's examples, before the app has entries. */
  example: boolean;
};

/** The app's colours for a coded view; without an app colour, the default blue data scale. */
export function viewTheme(theme: AppTheme | null): ViewProps["theme"] {
  const accent = theme?.accent ?? DEFAULT_DATA_THEME.accent;
  return { accent, accentInk: readableOn(accent).ink, chart: theme?.chart ?? [...DEFAULT_DATA_THEME.chart] };
}

/** The page's design tokens, re-declared for the frame. The prompt tells the model to use these names. */
function tokenCss(theme: ViewProps["theme"]): string {
  const vars: Record<string, string> = {
    "--bg": "#ffffff",
    "--surface": "#f6f6f7",
    "--surface-2": "#ededef",
    "--line": "#e5e5e8",
    "--line-strong": "#d4d4d8",
    "--ink": "#0a0a0a",
    "--ink-2": "#52525b",
    "--ink-3": "#8b8b94",
    "--accent": theme.accent,
    "--accent-ink": theme.accentInk,
    "--ok": "#16a34a",
    "--warn": "#d97706",
    "--bad": "#dc2626",
    "--radius-sm": "10px",
    "--radius-md": "14px",
    "--radius-lg": "20px",
    "--radius-xl": "28px",
    "--font": `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif`,
    "--font-mono": `ui-monospace, "SF Mono", Menlo, monospace`,
    "--font-serif": `"New York", "Iowan Old Style", Georgia, serif`,
  };
  theme.chart.forEach((c, i) => (vars[`--c${i + 1}`] = c));
  return `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";")}}`;
}

/** `<\/script` reads the same to JavaScript but cannot close the inline script early. */
const inlineScript = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");

/** The whole srcdoc for one view. `origin` is the app's origin, where the runtime is served. */
export function frameHtml(js: string, theme: ViewProps["theme"], origin: string): string {
  const csp = [
    "default-src 'none'",
    `script-src ${origin}/view-runtime/ 'unsafe-inline'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  return `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${tokenCss(theme)}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;background:transparent;color:var(--ink);font-family:var(--font);-webkit-font-smoothing:antialiased;font-size:14px;line-height:1.4}
#root{display:flow-root}
</style></head><body><div id="root"></div>
<script src="${origin}/view-runtime/runtime.js"></script>
<script>__defineView(function (require, module, exports) {
${inlineScript(js)}
});</script>
</body></html>`;
}
