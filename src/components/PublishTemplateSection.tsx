"use client";

/**
 * On the Structure tab, above Delete: share the app's structure as a template. A name and a description (the app's,
 * to start with), a category (the gallery's chips) and, if the author likes, who it is for ("Good for", the paragraph on its page) make a draft (POST /api/templates); the draft's own page is the preview, where it is published or
 * discarded. Entries never leave the account: the export carries tables, columns and views only.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { categoryOptions, skippedKey, templateHref } from "@/components/templates/links";
import { Button } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import type { App, TemplateCategory } from "@/lib/db/schema";
import { TEMPLATE_GOOD_FOR_MAX } from "@storelah/shared/domain/enums";

type SharedApp = Pick<App, "slug" | "name" | "description">;

export function PublishTemplateSection({ app }: { app: SharedApp }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="surface-muted flex flex-wrap items-center justify-between gap-4 p-6">
      <div className="space-y-1">
        <p className="text-base text-ink">Publish as a template</p>
        <p className="text-sm text-ink-3">Anyone can start an app from its tables and views. Your entries stay private.</p>
      </div>
      <Button onClick={() => setOpen(true)}>
        Publish as template…
      </Button>
      <PublishDialog app={app} open={open} onClose={() => setOpen(false)} />
    </section>
  );
}

function PublishDialog({ app, open, onClose }: { app: SharedApp; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(app.name.slice(0, 60));
  const [description, setDescription] = useState(app.description.slice(0, 300));
  const [category, setCategory] = useState<TemplateCategory | "">("");
  const [goodFor, setGoodFor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length > 0 && category !== "" && !busy;

  async function preview() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appSlug: app.slug, name: name.trim(), description: description.trim(), goodFor: goodFor.trim(), category }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string; template?: { slug: string }; skipped?: string[] };
    if (!res.ok || !json.template) {
      setError(json.error ?? "Could not make the template.");
      setBusy(false);
      return;
    }
    try {
      if (json.skipped?.length) sessionStorage.setItem(skippedKey(json.template.slug), JSON.stringify(json.skipped));
    } catch {
      // Storage blocked: the draft page just will not list what was left out.
    }
    router.push(templateHref(json.template.slug));
  }

  return (
    <Modal open={open} onClose={busy ? undefined : onClose} label="Publish as a template">
      <form
        className="space-y-7"
        onSubmit={(e) => {
          e.preventDefault();
          void preview();
        }}
      >
        <div className="space-y-2 pr-8">
          <h2 className="text-2xl font-medium tracking-tight text-ink text-balance">Publish “{app.name}” as a template</h2>
          <p className="text-base leading-relaxed text-ink-2">You will see a preview before anything is published.</p>
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor="template-name" className="label">
              Name
            </label>
            <input id="template-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="template-category" className="label">
              Category
            </label>
            <select
              id="template-category"
              className="input"
              value={category}
              onChange={(e) => setCategory(e.target.value as TemplateCategory | "")}
              disabled={busy}
              required
            >
              <option value="" disabled>
                Pick where it is listed
              </option>
              {categoryOptions.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="template-description" className="label">
              Description
            </label>
            <textarea
              id="template-description"
              className="input min-h-24 resize-none"
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={busy}
              placeholder="What it tracks"
            />
          </div>
          <div>
            <label htmlFor="template-good-for" className="label">
              Good for <span className="font-normal text-ink-3">(optional)</span>
            </label>
            <input
              id="template-good-for"
              className="input"
              maxLength={TEMPLATE_GOOD_FOR_MAX}
              value={goodFor}
              onChange={(e) => setGoodFor(e.target.value)}
              disabled={busy}
              autoComplete="off"
              placeholder="Who it suits, e.g. small cafés that take catering orders"
            />
          </div>
        </div>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={!ready}>
            {busy ? "Preparing…" : "Preview"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
