"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import type { CollectionWithFields } from "@/lib/apps";
import type { CustomResult } from "@/lib/records";
import type { CodeConfig } from "@/lib/registry/code";
import type { CustomConfig } from "@/lib/registry/custom";
import type { ViewProps } from "@/lib/view-frame";
import { CodeView, type CodeViewStatus } from "@/components/renderer/CodeView";
import { CustomComponent } from "@/components/renderer/CustomComponent";
import { Button } from "@/components/ui";

type Common = {
  slug: string;
  appName?: string;
  title: string;
  preview: Record<string, CustomResult>;
  /** True when the preview shows example numbers because the app has no entries yet. */
  example: boolean;
  collection: CollectionWithFields;
};

export type DesignedViewData = Common &
  (
    | { kind?: "blocks"; config: CustomConfig }
    | { kind: "code"; config: CodeConfig; js: string; brief: string; request: string; theme: ViewProps["theme"]; today: string }
  );

type CodeViewData = Extract<DesignedViewData, { kind: "code" }>;

/** Automatic repairs after the view throws in the preview; after that the person can ask for more. */
const AUTO_REPAIRS = 1;

/**
 * A designed view drawn with example data, and the button that adds it to the app's Overview.
 * Used by the build chat and by the "Design a view" box on an app's Overview.
 */
export function ViewPreview({ view, onAdded, showAppLink = true }: { view: DesignedViewData; onAdded?: () => void; showAppLink?: boolean }) {
  if (view.kind === "code") return <CodePreview view={view} onAdded={onAdded} showAppLink={showAppLink} />;
  return (
    <div className="space-y-3">
      <CustomComponent title={view.title} config={{ ...view.config, wide: false }} collection={view.collection} data={view.preview} />
      <AddRow view={view} type="custom" config={view.config} ready onAdded={onAdded} showAppLink={showAppLink} />
    </div>
  );
}

/**
 * A coded view in its sandbox. "Add" waits until the view reports a clean draw; if it throws, the error goes
 * back to the coder (once automatically) and the fixed file replaces it.
 */
function CodePreview({ view, onAdded, showAppLink }: { view: CodeViewData; onAdded?: () => void; showAppLink: boolean }) {
  const [code, setCode] = useState({ config: view.config, js: view.js });
  const [status, setStatus] = useState<CodeViewStatus>({ state: "loading" });
  const [repairs, setRepairs] = useState(0);
  const [repairing, setRepairing] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);

  const repair = useCallback(
    async (error: string) => {
      setRepairing(true);
      setRepairError(null);
      setRepairs((n) => n + 1);
      try {
        const res = await fetch(`/api/apps/${encodeURIComponent(view.slug)}/views/design/repair`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ request: view.request, title: view.title, brief: view.brief, config: code.config, preview: view.preview, error }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Could not fix it.");
        setStatus({ state: "loading" });
        setCode({ config: json.config, js: json.js });
      } catch (e) {
        setRepairError((e as Error).message);
      } finally {
        setRepairing(false);
      }
    },
    [view, code.config],
  );

  const onStatus = useCallback(
    (s: CodeViewStatus) => {
      setStatus(s);
      if (s.state === "error" && repairs < AUTO_REPAIRS && !repairing) void repair(s.message);
    },
    [repairs, repairing, repair],
  );

  return (
    <div className="space-y-3">
      <CodeView
        title={view.title}
        js={code.js}
        data={view.preview}
        fields={view.collection.fields}
        theme={view.theme}
        today={view.today}
        example={view.example}
        onStatus={onStatus}
      />
      {repairing && <p className="px-1 text-sm text-ink-2">The view hit an error while drawing. Fixing it…</p>}
      {repairError && <p className="px-1 text-sm text-bad">{repairError}</p>}
      {status.state === "error" && !repairing && repairs >= AUTO_REPAIRS && (
        <Button size="sm" variant="secondary" onClick={() => repair(status.message)}>
          Try to fix it again
        </Button>
      )}
      <AddRow view={view} type="code" config={code.config} ready={status.state === "rendered" && !repairing} onAdded={onAdded} showAppLink={showAppLink} />
    </div>
  );
}

function AddRow({
  view,
  type,
  config,
  ready,
  onAdded,
  showAppLink,
}: {
  view: DesignedViewData;
  type: "custom" | "code";
  config: CustomConfig | CodeConfig;
  /** False while a coded view has not drawn cleanly yet. */
  ready: boolean;
  onAdded?: () => void;
  showAppLink: boolean;
}) {
  const [state, setState] = useState<"idle" | "saving" | "added">("idle");
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setState("saving");
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(view.slug)}/views`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: view.title, config, type }),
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
    <>
      <div className="flex flex-wrap items-center gap-3 px-1">
        {state === "added" ? (
          <span className="flex items-center gap-2 text-sm text-ok">
            <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} strokeWidth={1.8} />
            Added to the Overview
          </span>
        ) : (
          <Button size="sm" onClick={add} disabled={state === "saving" || !ready}>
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
    </>
  );
}
