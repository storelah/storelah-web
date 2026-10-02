"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUp02Icon, SparklesIcon } from "@hugeicons/core-free-icons";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { ViewPreview, type DesignedViewData } from "@/components/ViewPreview";

const STEPS = ["Reading your app's tables", "Composing the view", "Checking every field and number it uses"];

/** At the end of an app's Overview: describe a view, see it designed with example data, add it. */
export function DesignViewBox({ slug }: { slug: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<DesignedViewData | null>(null);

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
    <section className="space-y-4 pt-4">
      <form onSubmit={design} className="flex items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-bg py-1.5 pl-5 pr-1.5 transition focus-within:border-line-strong">
        <HugeiconsIcon icon={SparklesIcon} size={18} strokeWidth={1.6} className="shrink-0 text-ink-3" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Design a view: “how close am I to each goal”"
          aria-label="Describe a view for this app"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-3"
        />
        <button
          type="submit"
          disabled={text.trim().length < 4 || busy}
          aria-label="Design"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition hover:bg-ink-2 disabled:bg-surface-2 disabled:text-ink-3"
        >
          <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2} />
        </button>
      </form>
      {busy && (
        <div className="px-2 text-sm text-ink-2">
          <ThoughtLine working label="Designing your view" steps={STEPS} showTimer color="#52525b" glyph="sparkle" />
        </div>
      )}
      {error && <p className="px-2 text-sm text-bad">{error}</p>}
      {view && (
        <ViewPreview
          view={view}
          showAppLink={false}
          onAdded={() => {
            setText("");
            setView(null);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}
