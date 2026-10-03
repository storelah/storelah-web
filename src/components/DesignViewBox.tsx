"use client";

/**
 * At the end of an app's Overview: an "Add component" button. Pressing it slides open an input and a Creative switch
 * below it; while Creative is on, a note on its cost sits between the two. The Creative switch: off composes a block view from the standard blocks (design-view.ts), on writes a coded view
 * (design-code-view.ts), which is more likely to be something new and spends more of the model's quota. The
 * designed view is previewed with example data and added from the preview.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowUp02Icon } from "@hugeicons/core-free-icons";
import SpecularButton from "@/components/reactbits/SpecularButton";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { ViewPreview, type DesignedViewData } from "@/components/ViewPreview";
import { cx } from "@/components/ui";

const STEPS = {
  blocks: ["Reading your app's tables", "Composing the view", "Checking every field and number it uses"],
  code: ["Reading your app's tables", "Planning the data and the look", "Writing the view's code", "Checking it compiles and stays in its sandbox"],
};

const SPRING = { type: "spring", stiffness: 380, damping: 34 } as const;

export function DesignViewBox({ slug }: { slug: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [creative, setCreative] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<DesignedViewData | null>(null);
  const mode = creative ? "code" : "blocks";

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function close() {
    if (busy) return;
    setOpen(false);
    setText("");
    setError(null);
    setView(null);
  }

  async function design(e: FormEvent) {
    e.preventDefault();
    const request = text.trim();
    if (request.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    setView(null);
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/views/design`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ request, mode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not design it.");
      setView({ ...json, slug });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 pt-4">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        disabled={busy}
        className={cx(
          "flex w-full items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed px-5 py-4 text-sm font-medium transition",
          open ? "border-line bg-surface text-ink" : "border-line-strong text-ink-2 hover:border-ink-3 hover:bg-surface hover:text-ink",
        )}
      >
        <motion.span animate={{ rotate: open ? 45 : 0 }} transition={SPRING} className="flex">
          <HugeiconsIcon icon={Add01Icon} size={18} strokeWidth={2} />
        </motion.span>
        {open ? "Close" : "Add component"}
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="panel"
            initial={{ height: 0, opacity: 0, y: -8 }}
            animate={{ height: "auto", opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: -8 }}
            transition={SPRING}
            className="overflow-hidden"
          >
            <div className="space-y-3 pt-1">
              <form
                onSubmit={design}
                onKeyDown={(e) => e.key === "Escape" && !text && close()}
                className="flex items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-bg py-1.5 pl-5 pr-1.5 transition focus-within:border-line-strong"
              >
                <input
                  ref={input}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="What do you want to see?"
                  aria-label="Describe the component"
                  disabled={busy}
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-3"
                />
                {creative ? (
                  // Creative: the send button turns reflective (React Bits SpecularButton, its edge catching the light).
                  <SpecularButton
                    type="submit"
                    size="sm"
                    radius={999}
                    tint="#0a0a0a"
                    tintOpacity={1}
                    baseColor="#3f3f46"
                    lineColor="#ffffff"
                    textColor="#ffffff"
                    autoAnimate
                    disabled={text.trim().length < 4 || busy}
                    className="h-9 w-9 shrink-0 px-0! py-0!"
                  >
                    <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2} aria-label="Create" />
                  </SpecularButton>
                ) : (
                  <button
                    type="submit"
                    disabled={text.trim().length < 4 || busy}
                    aria-label="Create"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition hover:bg-ink-2 disabled:bg-surface-2 disabled:text-ink-3"
                  >
                    <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2} />
                  </button>
                )}
              </form>
              {/* Between the input and the switch, only while Creative is on. */}
              <AnimatePresence initial={false}>
                {creative && (
                  <motion.p
                    key="cost"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={SPRING}
                    className="overflow-hidden px-2 text-xs text-ink-3"
                  >
                    <span className="block py-1">This mode uses more of your quota.</span>
                  </motion.p>
                )}
              </AnimatePresence>
              <div className="px-2">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-ink-2 select-none">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={creative}
                    disabled={busy}
                    onClick={() => setCreative((c) => !c)}
                    className={cx("relative h-6 w-10 shrink-0 rounded-full transition-colors", creative ? "bg-ink" : "bg-surface-2")}
                  >
                    <motion.span
                      className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-bg shadow-[0_1px_3px_rgb(0_0_0_/_0.2)]"
                      animate={{ x: creative ? 16 : 0 }}
                      transition={SPRING}
                    />
                  </button>
                  <span className={cx(creative && "text-ink")}>Creative</span>
                </label>
              </div>

              {busy && (
                <div className="px-2 text-sm text-ink-2">
                  <ThoughtLine working label="Designing your component" steps={STEPS[mode]} showTimer color="#52525b" glyph="sparkle" />
                </div>
              )}
              {error && <p className="px-2 text-sm text-bad">{error}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {view && (
        <ViewPreview
          view={view}
          showAppLink={false}
          onAdded={() => {
            setView(null);
            setText("");
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}
