"use client";

/**
 * What the reader can do with a template. Anyone: "Customise template" (the Build page with this template picked, where
 * the builder fits it to how they work, or it is sent as it is) and "Use template" (a new app of their own exactly like it, in one
 * click, then straight to it). A template only setup can start says to set it up in the app instead. Its author: Publish
 * while it is a draft, Unpublish once it is listed, and Delete either way.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { skippedKey } from "@/components/templates/links";
import { SetupNotice } from "@/components/templates/SetupNotice";
import { Button, ButtonLink } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";

type Action = "adopt" | "publish" | "unpublish" | "delete";

export function TemplateActions({ slug, name, draft, mine, setup }: { slug: string; name: string; draft: boolean; mine: boolean; setup: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function run(action: Action) {
    if (busy) return;
    setBusy(action);
    setError(null);
    const url = `/api/templates/${encodeURIComponent(slug)}${action === "delete" ? "" : `/${action}`}`;
    const res = await fetch(url, { method: action === "delete" ? "DELETE" : "POST" });
    const json = (await res.json().catch(() => ({}))) as { error?: string; slug?: string };
    if (!res.ok) {
      setError(json.error ?? "Something went wrong. Try again.");
      setBusy(null);
      return;
    }
    if (action === "adopt") return router.push(`/apps/${json.slug}`);
    if (action === "delete") {
      sessionStorage.removeItem(skippedKey(slug));
      router.push("/templates");
      router.refresh();
      return;
    }
    if (action === "publish") sessionStorage.removeItem(skippedKey(slug));
    setBusy(null);
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {draft ? (
          <Button size="lg" onClick={() => void run("publish")} disabled={!!busy}>
            {busy === "publish" ? "Publishing…" : "Publish"}
          </Button>
        ) : setup ? (
          <SetupNotice />
        ) : (
          <>
            <ButtonLink size="lg" href={`/build?template=${encodeURIComponent(slug)}`}>
              Customise template
            </ButtonLink>
            <Button variant="secondary" size="lg" onClick={() => void run("adopt")} disabled={!!busy}>
              {busy === "adopt" ? "Making your app…" : "Use template"}
            </Button>
          </>
        )}
        {mine && !draft && (
          <Button variant="secondary" size="lg" onClick={() => void run("unpublish")} disabled={!!busy}>
            {busy === "unpublish" ? "Unpublishing…" : "Unpublish"}
          </Button>
        )}
        {mine && (
          <Button variant="ghost" size="lg" onClick={() => setConfirming(true)} disabled={!!busy}>
            {draft ? "Discard draft" : "Delete"}
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
      <Modal open={confirming} onClose={busy ? undefined : () => setConfirming(false)} label={`Delete ${name}`}>
        <div className="space-y-7">
          <div className="space-y-2 pr-8">
            <h2 className="text-2xl font-medium tracking-tight text-ink text-balance">{draft ? "Discard this draft?" : `Delete “${name}”?`}</h2>
            <p className="text-base leading-relaxed text-ink-2">
              {draft ? "Your app stays as it is." : "It is no longer listed for anyone. Apps already made from it, yours included, stay."}
            </p>
          </div>
          <div className="flex justify-end gap-3 pt-1">
            <Button variant="secondary" size="lg" onClick={() => setConfirming(false)} disabled={!!busy}>
              Cancel
            </Button>
            <Button variant="danger" size="lg" onClick={() => void run("delete")} disabled={!!busy}>
              {busy === "delete" ? "Deleting…" : draft ? "Discard" : "Delete"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/**
 * Above a draft's preview: who can see it, what publishing shares and that the preview is sample data, then, folded
 * away, the build rules the app does not follow (it still works) and the components the export had to leave out.
 */
export function DraftNote({ slug, warnings }: { slug: string; warnings: string[] }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(skippedKey(slug));
      // Read after mount: sessionStorage does not exist on the server.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setSkipped(JSON.parse(raw) as string[]);
    } catch {
      // Nothing saved, or storage blocked: there is simply nothing to list.
    }
  }, [slug]);
  const notes = [...skipped.map((s) => `Left out: ${s}`), ...warnings];

  return (
    <div className="surface-muted space-y-2 p-5 sm:p-6">
      <p className="text-base text-ink">Only you can see this draft.</p>
      <p className="max-w-2xl text-sm leading-relaxed text-ink-2">
        Publishing shares the app’s tables, columns and views under your name with anyone who has the link. Your entries are never included: the preview below is made-up sample data.
      </p>
      {notes.length > 0 && (
        <details className="pt-1 text-sm text-ink-3">
          <summary className="cursor-pointer select-none hover:text-ink-2">
            {notes.length === 1 ? "1 note" : `${notes.length} notes`} on how it was exported
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
