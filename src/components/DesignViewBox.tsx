"use client";

/**
 * At the end of an app's Overview: an "Add component" button. Pressing it slides open an input; what the person
 * asks for is composed from the standard blocks (design-view.ts), previewed with example data and added from the
 * preview.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowUp02Icon } from "@hugeicons/core-free-icons";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { ViewPreview, type DesignedViewData } from "@/components/ViewPreview";
import { cx } from "@/components/ui";
import { MAX_PROMPT_CHARS, MIN_DESIGN_REQUEST_CHARS } from "@/lib/ai/prompt-limits";

const STEPS = ["Reading your app's tables", "Composing the view", "Checking every field and number it uses"];

const SPRING = { type: "spring", stiffness: 380, damping: 34 } as const;

export function DesignViewBox({ slug }: { slug: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<DesignedViewData | null>(null);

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
    if (request.length < MIN_DESIGN_REQUEST_CHARS || busy) return;
    setBusy(true);
    setError(null);
    setView(null);
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/views/design`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ request }),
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
                  maxLength={MAX_PROMPT_CHARS}
                  aria-label="Describe the component"
                  disabled={busy}
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-3"
                />
                <button
                  type="submit"
                  disabled={text.trim().length < MIN_DESIGN_REQUEST_CHARS || busy}
                  aria-label="Create"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition hover:bg-ink-2 disabled:bg-surface-2 disabled:text-ink-3"
                >
                  <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2} />
                </button>
              </form>
              {busy && (
                <div className="px-2 text-sm text-ink-2">
                  <ThoughtLine working label="Designing your component" steps={STEPS} showTimer color="#52525b" glyph="sparkle" />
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
