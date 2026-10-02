"use client";

import Link from "next/link";
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import type { CollectionWithFields } from "@/lib/apps";
import type { CustomResult } from "@/lib/records";
import type { CustomConfig } from "@/lib/registry/custom";
import { CustomComponent } from "@/components/renderer/CustomComponent";
import { Button } from "@/components/ui";

export type DesignedViewData = {
  slug: string;
  appName?: string;
  title: string;
  config: CustomConfig;
  preview: Record<string, CustomResult>;
  /** True when the preview shows example numbers because the app has no entries yet. */
  example: boolean;
  collection: CollectionWithFields;
};

/**
 * A designed view drawn with example data, and the button that adds it to the app's Overview.
 * Used by the build chat and by the "Design a view" box on an app's Overview.
 */
export function ViewPreview({ view, onAdded, showAppLink = true }: { view: DesignedViewData; onAdded?: () => void; showAppLink?: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "added">("idle");
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setState("saving");
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(view.slug)}/views`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: view.title, config: view.config }),
    });
    if (!res.ok) {
      setState("idle");
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not add it.");
      return;
    }
    setState("added");
    onAdded?.();
  }

  return (
    <div className="space-y-3">
      <CustomComponent title={view.title} config={{ ...view.config, wide: false }} collection={view.collection} data={view.preview} />
      <div className="flex flex-wrap items-center gap-3 px-1">
        {state === "added" ? (
          <span className="flex items-center gap-2 text-sm text-ok">
            <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} strokeWidth={1.8} />
            Added to the Overview
          </span>
        ) : (
          <Button size="sm" onClick={add} disabled={state === "saving"}>
            {state === "saving" ? "Adding…" : "Add to Overview"}
          </Button>
        )}
        {showAppLink && (
          <Link href={`/apps/${view.slug}`} className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline">
            Open {view.appName ?? "the app"}
          </Link>
        )}
        <span className="text-xs text-ink-3">{view.example ? "Example numbers until you add entries" : "Drawn with your entries"}</span>
      </div>
      {error && <p className="px-1 text-sm text-bad">{error}</p>}
    </div>
  );
}
