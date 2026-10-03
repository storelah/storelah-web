"use client";

/**
 * Draws a coded view (src/lib/registry/code.ts) in a sandboxed iframe and feeds it its query results.
 * The same component shows a saved view on the Overview and a design preview, where `onStatus`
 * tells the preview whether the view drew cleanly (it gates "Add to Overview" and triggers a repair).
 *
 * The frame is mounted only when it comes near the screen, so a page of many views does not start
 * every runtime at once.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { frameHtml, type ViewField, type ViewProps } from "@/lib/view-frame";

export type CodeViewStatus = { state: "loading" } | { state: "rendered" } | { state: "error"; message: string };

type FrameMsg = { __view: true } & (
  | { type: "ready" }
  | { type: "rendered" }
  | { type: "height"; height: number }
  | { type: "error" | "layout"; message: string }
  | { type: "menu"; x: number; y: number }
);

const MAX_HEIGHT = 2400;

export function CodeView({
  title,
  actions,
  js,
  fields,
  wide,
  onStatus,
  ...props
}: Omit<ViewProps, "fields"> & {
  title: string;
  /** Drawn at the right of the title: the remove button on the Overview, nothing in a preview. */
  actions?: ReactNode;
  /** The view's compiled body (compileView). */
  js: string;
  fields: ViewField[];
  wide?: boolean;
  onStatus?: (status: CodeViewStatus) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(220);
  // What the current document reported. Keyed by the document, so a new file starts from "not ready" by itself.
  const [doc, setDoc] = useState<{ srcDoc: string; ready: boolean; error: string | null }>({ srcDoc: "", ready: false, error: null });

  const propsKey = JSON.stringify(props);
  const viewProps: ViewProps = useMemo(
    () => ({ ...(JSON.parse(propsKey) as Omit<ViewProps, "fields">), fields: Object.fromEntries(fields.map((f) => [f.key, { key: f.key, label: f.label, type: f.type, options: f.options }])) }),
    [propsKey, fields],
  );
  // The iframe is only drawn on the client (after it scrolls near), so reading the origin here cannot differ from the server's markup.
  const origin = typeof window === "undefined" ? null : window.location.origin;
  const srcDoc = useMemo(() => (origin ? frameHtml(js, viewProps.theme, origin) : ""), [js, origin, viewProps.theme]);
  const ready = doc.srcDoc === srcDoc && doc.ready;
  const error = doc.srcDoc === srcDoc ? doc.error : null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && (setVisible(true), io.disconnect()), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      // An opaque-origin frame reports origin "null"; who sent it is told by the window, not the origin.
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = e.data as FrameMsg;
      if (!msg || msg.__view !== true) return;
      switch (msg.type) {
        case "ready":
          setDoc({ srcDoc, ready: true, error: null });
          return;
        case "height":
          setHeight(Math.min(MAX_HEIGHT, Math.max(40, Number(msg.height) || 0)));
          return;
        case "rendered":
          onStatus?.({ state: "rendered" });
          return;
        case "menu": {
          // Held or right-clicked inside the frame: re-dispatched from the iframe so the ComponentMenu around it opens.
          const r = frame.current.getBoundingClientRect();
          const detail = { x: r.left + (Number(msg.x) || 0), y: r.top + (Number(msg.y) || 0) };
          frame.current.dispatchEvent(new CustomEvent("component-menu", { bubbles: true, detail }));
          return;
        }
        case "layout":
          // It drew, so keep showing it; a preview treats the problem as an error to repair before it can be added.
          onStatus?.({ state: "error", message: String(msg.message) });
          return;
        case "error":
          setDoc({ srcDoc, ready: true, error: String(msg.message) });
          onStatus?.({ state: "error", message: String(msg.message) });
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onStatus, srcDoc]);

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "props", props: viewProps }, "*");
  }, [ready, viewProps]);

  return (
    <div ref={box} className={cx("min-w-0", wide && "lg:col-span-2")}>
      {/* No title row when there is nothing to put in it (the docs page names the view itself). */}
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 px-1 pb-1">
          <h3 className="text-base font-normal tracking-tight text-ink">{title}</h3>
          {actions}
        </div>
      )}
      {error ? (
        <div className="surface space-y-1 p-5 text-sm">
          <p className="text-bad">This view hit an error while drawing.</p>
          <p className="line-clamp-3 font-mono text-xs text-ink-3">{error.split("\n")[0]}</p>
        </div>
      ) : (
        <div className="relative" style={{ height }}>
          {!ready && <div className="surface absolute inset-0 animate-pulse" aria-hidden />}
          {visible && srcDoc && (
            <iframe
              // A new file is a new document: remount the frame instead of defining a second view in the old one.
              key={srcDoc}
              ref={frame}
              title={title || "Designed view"}
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              className={cx("block h-full w-full border-0 bg-transparent", !ready && "opacity-0")}
              style={{ colorScheme: "light" }}
            />
          )}
        </div>
      )}
    </div>
  );
}
