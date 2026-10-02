"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import type { App } from "@/lib/db/schema";

type DeletableApp = Pick<App, "slug" | "name">;

/** At the end of the Structure tab: the one destructive action an app has, behind a typed-name confirmation. */
export function DeleteAppSection({ app }: { app: DeletableApp }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="surface-muted flex flex-wrap items-center justify-between gap-4 p-6">
      <div className="space-y-1">
        <p className="text-base text-ink">Delete this app</p>
        <p className="text-sm text-ink-3">Removes its tables, entries, recordings and views. This cannot be undone.</p>
      </div>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete app…
      </Button>
      <DeleteAppDialog app={app} open={open} onClose={() => setOpen(false)} />
    </section>
  );
}

/** Asks the person to type the app's name before deleting it; the server checks the name again. */
function DeleteAppDialog({ app, open, onClose }: { app: DeletableApp; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim() === app.name;

  async function confirm() {
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: typed.trim() }) });
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setError(json.error ?? "Could not delete the app.");
      setBusy(false);
      return;
    }
    router.push("/apps");
    router.refresh();
  }

  return (
    <Modal open={open} onClose={busy ? undefined : onClose} label={`Delete ${app.name}`}>
      <div className="space-y-7">
        <div className="space-y-2 pr-8">
          <h2 className="text-2xl font-medium tracking-tight text-ink text-balance">Delete “{app.name}”?</h2>
          <p className="text-base leading-relaxed text-ink-2">All of its tables, entries, recordings and views will be removed for good.</p>
        </div>
        <div className="space-y-3">
          <label htmlFor="delete-app-name" className="block text-base text-ink-2">
            Type <span className="font-medium text-ink">{app.name}</span> to confirm
          </label>
          <input
            id="delete-app-name"
            className="w-full rounded-[var(--radius-md)] border border-line bg-bg px-5 py-4 text-lg text-ink outline-none transition placeholder:text-ink-3 focus:border-line-strong focus:ring-4 focus:ring-surface-2"
            autoComplete="off"
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void confirm()}
            placeholder={app.name}
            disabled={busy}
          />
        </div>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" size="lg" onClick={() => void confirm()} disabled={!matches || busy}>
            {busy ? "Deleting…" : "Delete app"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
