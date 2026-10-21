/**
 * How a widget is drawn on each surface: Home's band (`home`) or the app page (`page`), the config's surface keys
 * merged over its kind's defaults. And which widgets an app puts on Home.
 */
import type { WidgetConfig, WidgetSurface } from "../registry/types/widget";

export type Surface = "home" | "page";

/** The widget's look on `surface`, its kind's defaults under the config's; null when it is not drawn there. */
export function surfaceOf(cfg: WidgetConfig, surface: Surface): WidgetSurface | null {
  throw new Error("not implemented");
}

/** The widgets of an app that go on Home (those with `home`), by their order. */
export function homeWidgets<C extends { type: string; config: unknown }>(components: C[]): (C & { type: "widget"; config: WidgetConfig })[] {
  throw new Error("not implemented");
}
