// What a tap does (docs/architecture/template-foundation.md section 2, "Tap actions"): an ordered list from a closed set.
// Only `toggleDone` writes. An action this build doesn't know does nothing. `scrollTo` waits a fixed 340 ms before the
// next action, 0 under Reduce Motion, as the prototype's `seeDay` does (`poc.html` v28), because React Native reports no
// end when the card is already in place. A `set` on a pager's state waits for its target page, so the glide shows real
// bars. `openRow` opens the entry a list drew in its drawer.
import { resolve, type BindScope } from "@storelah/shared/blocks/bind";

export const SCROLL_SETTLE_MS = 340;

export type ActionEnv = {
  reduceMotion: boolean;
  get: (state: string) => unknown;
  set: (state: string, value: unknown) => void;
  /** Fetches the page `key` when `state` is a pager's state and the page isn't here; null when there's nothing to wait for. */
  fetchPage: (state: string, key: unknown) => Promise<void> | null;
  scrollTo: (component: string) => void;
  openSheet: (sheet: string, pm: unknown) => void;
  navigate: (to: string, table?: string) => void;
  toggleDone: (row: unknown, scope: BindScope) => void;
  openRow: (row: unknown, scope: BindScope) => void;
  wait: (ms: number) => Promise<void>;
};

type Action = {
  do?: unknown;
  state?: unknown;
  to?: unknown;
  component?: unknown;
  sheet?: unknown;
  pm?: unknown;
  table?: unknown;
  row?: unknown;
};

/** What a `set` stores: a reference's value, or the literal written. */
const toValue = (to: unknown, scope: BindScope): unknown => {
  if (typeof to === "string" && to.startsWith("$")) return resolve(to, scope) ?? null;
  return to === undefined ? null : to;
};

/** Runs a tap's actions in order. Anything that isn't a list does nothing. */
export async function runActions(tap: unknown, scope: BindScope, env: ActionEnv): Promise<void> {
  if (!Array.isArray(tap)) return;
  const actions = tap as Action[];
  // Pages it will need start loading now, so they're usually there by the time their `set` comes.
  for (const a of actions)
    if (a.do === "set" && typeof a.state === "string") env.fetchPage(a.state, toValue(a.to, scope));
  for (const [i, a] of actions.entries()) {
    switch (a.do) {
      case "set":
        if (typeof a.state === "string") {
          const value = toValue(a.to, scope);
          const page = env.fetchPage(a.state, value);
          if (page) await page;
          env.set(a.state, value);
        }
        break;
      case "toggle":
        if (typeof a.state === "string") env.set(a.state, !env.get(a.state));
        break;
      case "scrollTo":
        if (typeof a.component === "string") env.scrollTo(a.component);
        if (i < actions.length - 1 && !env.reduceMotion) await env.wait(SCROLL_SETTLE_MS);
        break;
      case "openSheet":
        if (typeof a.sheet === "string")
          env.openSheet(a.sheet, typeof a.pm === "string" ? resolve(a.pm, scope) : undefined);
        break;
      case "navigate":
        if (typeof a.to === "string") env.navigate(a.to, typeof a.table === "string" ? a.table : undefined);
        break;
      case "toggleDone":
        if (typeof a.row === "string") env.toggleDone(resolve(a.row, scope), scope);
        break;
      case "openRow":
        if (typeof a.row === "string") env.openRow(resolve(a.row, scope), scope);
        break;
      default:
        break;
    }
  }
}
