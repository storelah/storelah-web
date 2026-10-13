"use client";

/**
 * The model the app builder runs on, picked in the prompt bar, with how much of each model's free quota is left.
 * The quota is this app's own count of tokens spent (src/lib/ai/usage.ts): Model Studio has no API for it.
 * Lists only the models an admin has switched on for the builder (`models`); the page renders with that list and the
 * quotas (`quotas`), so opening the page asks for nothing. Reloaded from /api/models after each build turn (a new
 * `refreshKey`) and when the picker opens on figures older than STALE_MS; each load passes the current list up
 * (`onOffer`), so a model switched off meanwhile drops out. A visitor without an account (`live` false) cannot read
 * that list: the picker shows the models the page came with and asks for nothing.
 *
 * The list is portalled to <body> with fixed positioning, so no parent (the prompt bar, the sticky chat footer, the
 * header) can clip it or cover it:
 *  - narrow or touch screens: a bottom sheet across the screen, over a dimmed page;
 *  - otherwise: a dropdown placed from the button's position, below it when it fits and above it when not, kept
 *    inside the window and as tall as the space allows; it follows the button while the page scrolls.
 */
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { BUILD_MODELS, FREE_QUOTA_TOKENS, type BuildModelId, type BuildModelOffer, type ModelQuota } from "@/lib/ai/models";

/** Width of the dropdown, and the margin it keeps from the window's edges, in px. */
const MENU_W = 320;
const EDGE = 12;
/** Below this much room the dropdown flips to the other side of the button. */
const MIN_ROOM = 260;

/** Green while most is left, amber below half, red below a fifth. */
function tone(left: number) {
  return left >= 0.5 ? "bg-ok/10 text-ok" : left >= 0.2 ? "bg-warn/10 text-warn" : "bg-bad/10 text-bad";
}

/** One decimal, as Model Studio's console shows it (10.2%); 100% only while nothing is used, 0% only once used up. */
const pct = (left: number) => (left >= 1 ? "100%" : left <= 0 ? "0%" : `${(Math.floor(left * 1000 + 1e-6) / 10).toFixed(1)}%`);
const tokens = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** Opening the picker reloads the figures once they are older than this, in ms. */
const STALE_MS = 30_000;

type Loaded = { offer: BuildModelOffer; quotas: Record<string, ModelQuota> };

const byId = (quotas: readonly ModelQuota[]) => Object.fromEntries(quotas.map((q) => [q.id, q]));

/** The request in flight and when it started, shared: two pickers, or a remount (StrictMode), wait on the same one. */
let inflight: { at: number; promise: Promise<Loaded | null> } | null = null;

/** Joins the request in flight unless it started before `notBefore` (its figures would predate what is asked for). */
function fetchModels(notBefore = 0): Promise<Loaded | null> {
  if (!inflight || inflight.at < notBefore) {
    const entry = { at: Date.now(), promise: requestModels() };
    entry.promise = entry.promise.finally(() => {
      if (inflight === entry) inflight = null;
    });
    inflight = entry;
  }
  return inflight.promise;
}

async function requestModels(): Promise<Loaded | null> {
  const res = await fetch("/api/models", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  const { models, default: fallback, quotas } = (await res.json()) as BuildModelOffer & { quotas: ModelQuota[] };
  return { offer: { models, default: fallback }, quotas: byId(quotas) };
}

/** A bottom sheet on phones, narrow windows, and any touch-first screen. */
const wantsSheet = () => window.matchMedia("(max-width: 639px), (pointer: coarse)").matches;

/** Where the dropdown goes, from the button's position on screen. */
function place(button: HTMLElement): CSSProperties {
  const r = button.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(MENU_W, vw - EDGE * 2);
  const left = Math.max(EDGE, Math.min(r.left, vw - width - EDGE));
  const below = vh - r.bottom - EDGE - 8;
  const above = r.top - EDGE - 8;
  return below >= MIN_ROOM || below >= above
    ? { left, width, top: r.bottom + 8, maxHeight: Math.min(480, below) }
    : { left, width, bottom: vh - r.top + 8, maxHeight: Math.min(480, above) };
}

export function ModelPicker({
  models,
  quotas: initialQuotas = [],
  value,
  onChange,
  onOffer,
  refreshKey,
  live = true,
}: {
  models: readonly BuildModelId[];
  /** Each model's quota as the page was rendered (none for a visitor). */
  quotas?: readonly ModelQuota[];
  value: BuildModelId;
  onChange: (id: BuildModelId) => void;
  onOffer?: (offer: BuildModelOffer) => void;
  /** A new value reloads the figures (a count of finished build turns); null while a turn runs, which never reloads. */
  refreshKey?: string | number | null;
  live?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const [quotas, setQuotas] = useState<Record<string, ModelQuota>>(() => byId(initialQuotas));
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The key the figures were last loaded for (the page's, at mount), and when (0 until mounted).
  const loadedKey = useRef(refreshKey);
  const loadedAt = useRef(0);

  const apply = useCallback(
    (loaded: Loaded | null) => {
      if (!loaded) return;
      loadedAt.current = Date.now();
      setQuotas(loaded.quotas);
      onOffer?.(loaded.offer);
    },
    [onOffer],
  );
  // On open: only when the figures are stale (the page's count from STALE_MS ago, or a reload's).
  const load = useCallback(() => (live && Date.now() - loadedAt.current > STALE_MS ? fetchModels().then(apply) : Promise.resolve()), [live, apply]);

  // The page's figures count as loaded when it mounts (when it had any).
  useEffect(() => {
    if (initialQuotas.length) loadedAt.current ||= Date.now();
  }, [initialQuotas.length]);

  // A new key (a finished turn) reloads, with a request started after the turn ended; the mount's key, and null (a turn
  // running), do not. Not cancelled on cleanup: the key is marked as loaded at once, so StrictMode's second run asks
  // for nothing and relies on this one's answer.
  useEffect(() => {
    if (!live || refreshKey == null || refreshKey === loadedKey.current) return;
    loadedKey.current = refreshKey;
    void fetchModels(Date.now()).then(apply);
  }, [refreshKey, live, apply]);

  // Closes on a press outside the button and the list, or Escape. A resize can change sheet vs dropdown: it closes too.
  // The dropdown follows the button while the page (or the chat) scrolls.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onResize = () => setOpen(false);
    const follow = (e: Event) => {
      if (!sheet && button.current && !panel.current?.contains(e.target as Node)) setPos(place(button.current));
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", follow, { passive: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", follow, { capture: true });
    };
  }, [open, sheet]);

  const offered = BUILD_MODELS.filter((m) => models.includes(m.id));
  const current = offered.find((m) => m.id === value) ?? offered[0] ?? BUILD_MODELS.find((m) => m.id === value) ?? BUILD_MODELS[0];
  const q = quotas[current.id];

  const rows = offered.map((m, i) => {
    const mq = quotas[m.id];
    const heading = i === 0 || offered[i - 1].provider !== m.provider;
    const on = m.id === value;
    return (
      <Fragment key={m.id}>
        {heading && <p className="px-3 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-ink-3">{m.provider}</p>}
        <button
          type="button"
          role="option"
          aria-selected={on}
          onClick={() => {
            onChange(m.id);
            setOpen(false);
          }}
          className={cx("flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-left transition hover:bg-surface", on && "bg-surface")}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-ink">{m.label}</span>
            <span className="block truncate text-xs text-ink-3">
              {m.note}
              {"thinking" in m && " · slower"}
              {mq ? (mq.exhausted ? " · used up" : ` · ${tokens(mq.used)} of ${tokens(FREE_QUOTA_TOKENS)} used`) : ""}
            </span>
          </span>
          {mq && <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", tone(mq.left))}>{pct(mq.left)}</span>}
          <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2} className={cx("shrink-0 text-ink", !on && "invisible")} />
        </button>
      </Fragment>
    );
  });

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          if (open) return setOpen(false);
          const asSheet = wantsSheet();
          setSheet(asSheet);
          if (!asSheet && button.current) setPos(place(button.current));
          setOpen(true);
          void load();
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Model that builds the app, and its free quota left"
        className="flex min-w-0 max-w-full items-center gap-2 rounded-full py-1.5 pl-3 pr-2 text-sm text-ink-2 transition hover:bg-surface hover:text-ink"
      >
        <span className="truncate">{current.label}</span>
        {q && <span className={cx("shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums", tone(q.left))}>{pct(q.left)}</span>}
        <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} className={cx("shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {open &&
        createPortal(
          sheet ? (
            <div className="fixed inset-0 z-[90] flex flex-col justify-end bg-ink/20">
              <div
                ref={panel}
                role="listbox"
                aria-label="Model"
                className="max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-[var(--radius-xl)] bg-bg px-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2"
              >
                <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-surface-2" aria-hidden />
                <p className="px-3 pb-1 pt-2 text-xs text-ink-3">Free quota left, counted by this app</p>
                {rows}
              </div>
            </div>
          ) : (
            <div
              ref={panel}
              role="listbox"
              aria-label="Model"
              style={pos}
              className="fixed z-[90] overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] border border-line bg-bg p-1.5 shadow-[0_10px_30px_-12px_rgb(0_0_0_/_0.25)]"
            >
              <p className="px-3 pb-1 pt-2 text-xs text-ink-3">Free quota left, counted by this app</p>
              {rows}
            </div>
          ),
          document.body,
        )}
    </>
  );
}
