/**
 * The sandbox runtime for coded views. Built by scripts/build-view-runtime.ts into
 * public/view-runtime/runtime.js and loaded by the iframe that src/lib/view-frame.ts writes.
 *
 * It provides the modules a view may import (react, motion/react, @kit), defines the view from its
 * compiled body (`__defineView`), and talks to the page by postMessage only:
 *   page -> frame  { type: "props", props }          draw (again) with these results
 *   frame -> page  { type: "ready" }                 listening
 *                  { type: "height", height }        the content's height, whenever it changes
 *                  { type: "rendered" }              drew without an error
 *                  { type: "layout", message }       drew, but its content is cut off or spills out of its card
 *                  { type: "menu", x, y }            held (touch) or right-clicked: the page opens the component's menu there
 *                  { type: "error", message }        failed to define or draw
 * The frame has an opaque origin and a CSP with no network, so none of this can reach the app or the internet.
 */
import * as React from "react";
import * as JsxRuntime from "react/jsx-runtime";
import { createRoot, type Root } from "react-dom/client";
import * as Motion from "motion/react";
import * as Kit from "./kit";
import type { ViewProps } from "@/lib/view-frame";

const MODULES: Record<string, unknown> = { react: React, "react/jsx-runtime": JsxRuntime, "motion/react": Motion, "@kit": Kit };

type Msg =
  | { type: "ready" }
  | { type: "height"; height: number }
  | { type: "rendered" }
  | { type: "error" | "layout"; message: string }
  | { type: "menu"; x: number; y: number };

function post(msg: Msg) {
  window.parent.postMessage({ __view: true, ...msg }, "*");
}

let failed = false;
function fail(e: unknown) {
  if (failed) return;
  failed = true;
  const err = e instanceof Error ? e : new Error(String(e));
  // The first stack frames say where in the view it broke; the model gets this to repair the file.
  const where = (err.stack ?? "").split("\n").slice(1, 4).join("\n");
  post({ type: "error", message: `${err.name}: ${err.message}${where ? `\n${where}` : ""}`.slice(0, 1500) });
}

window.addEventListener("error", (e) => fail(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => fail(e.reason));

let View: React.ComponentType<ViewProps> | null = null;

declare global {
  interface Window {
    __defineView: (factory: (require: (name: string) => unknown, module: { exports: Record<string, unknown> }, exports: Record<string, unknown>) => void) => void;
  }
}

window.__defineView = (factory) => {
  const mod = { exports: {} as Record<string, unknown> };
  try {
    factory(
      (name) => {
        if (!(name in MODULES)) throw new Error(`Cannot import "${name}"`);
        return MODULES[name];
      },
      mod,
      mod.exports,
    );
    const def = mod.exports.default;
    if (typeof def !== "function") throw new Error("The view's default export is not a component");
    View = def as React.ComponentType<ViewProps>;
  } catch (e) {
    fail(e);
  }
};

class Boundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(error: unknown) {
    fail(error);
  }
  render() {
    return this.state.error ? null : this.props.children;
  }
}

const el = document.getElementById("root")!;

/**
 * The frame is as tall as #root, so content that does not give the card its height (absolutely positioned
 * faces, a fixed-height box with overflow hidden) is cut off. Measured once after the first draw and reported
 * as a layout problem, which the preview sends back to the model like an error.
 */
function layoutProblem(): string | null {
  const card = el.firstElementChild as HTMLElement | null;
  if (!card) return null;
  const box = el.getBoundingClientRect();
  let bottom = 0;
  for (const n of el.querySelectorAll("*")) {
    const r = n.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) bottom = Math.max(bottom, r.bottom - box.top);
  }
  const needed = Math.max(bottom, card.scrollHeight);
  if (needed <= box.height + 12) return null;
  return (
    `Layout: the card is ${Math.round(box.height)}px tall but its content needs about ${Math.round(needed)}px, so it is cut off or spills out. ` +
    "The frame takes its height from the card, so the main content must stay in normal flow: no position:absolute on content that should give the card " +
    "its height, no fixed heights with overflow hidden. For a flip or a swap, render one face at a time (AnimatePresence) instead of stacking absolute faces."
  );
}
let root: Root | null = null;
let announced = false;

function draw(props: ViewProps) {
  if (!View || failed) return;
  Kit._setFields(props.fields);
  root ??= createRoot(el, { onUncaughtError: fail, onRecoverableError: () => {} });
  root.render(
    <Boundary>
      <View {...props} />
    </Boundary>,
  );
  if (!announced) {
    announced = true;
    // Effects and the first animation frames run after render; give them a moment to throw before saying it worked.
    setTimeout(() => {
      if (failed) return;
      const problem = layoutProblem();
      post(problem ? { type: "layout", message: problem } : { type: "rendered" });
    }, 400);
  }
}

window.addEventListener("message", (e) => {
  if (e.source !== window.parent) return;
  const data = e.data as { type?: string; props?: ViewProps };
  if (data?.type === "props" && data.props) draw(data.props);
});

let last = 0;
new ResizeObserver(() => {
  const height = Math.ceil(el.getBoundingClientRect().height);
  if (height !== last) post({ type: "height", height: (last = height) });
}).observe(el);

// The component's menu (delete) opens from inside the frame too: right-click, or hold on a touch screen.
// Events cannot bubble out of the iframe, so the gesture is posted with its position in the frame.
window.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  post({ type: "menu", x: e.clientX, y: e.clientY });
});
let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
const release = () => {
  if (hold) clearTimeout(hold.timer);
  hold = null;
};
window.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse") return;
  release();
  const { clientX: x, clientY: y } = e;
  hold = { x, y, timer: setTimeout(() => ((hold = null), post({ type: "menu", x, y })), 500) };
});
window.addEventListener("pointermove", (e) => hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10 && release());
window.addEventListener("pointerup", release);
window.addEventListener("pointercancel", release);

post({ type: "ready" });
