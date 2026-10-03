"use client";

/**
 * Edit how an app appears on the home screen: its name, icon and icon colour, with a live preview.
 * A bottom sheet (Vaul, like the Logs drawer): the preview and the Save button stay in view while the
 * icon list scrolls, so it never runs past the screen. Opened from the long-press menu on the apps grid,
 * by tapping an app while the grid shakes, and from the icon beside an app's title.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Drawer } from "vaul";
import { HugeiconsIcon } from "@hugeicons/react";
import { AppIcon, APP_ICON_GLYPHS } from "@/components/AppIcon";
import { Button, cx } from "@/components/ui";
import { APP_ICON_KEYS, ICON_COLORS, ICON_COLOR_KEYS, appIconOf, type AppIconKey, type IconColorKey } from "@/lib/app-icons";

export type IdentityApp = { slug: string; name: string; icon: string | null; iconColor: string | null };

export function AppIdentityEditor({ app, open, onClose }: { app: IdentityApp; open: boolean; onClose: () => void }) {
  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Portal>
        {/* Above the record button (z-50) and the apps grid's trash bar (z-60). */}
        <Drawer.Overlay className="fixed inset-0 z-[80] bg-ink/25 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[80] mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-[var(--radius-xl)] border border-b-0 border-line bg-bg outline-none"
        >
          <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />
          <Drawer.Title className="sr-only">Edit {app.name}</Drawer.Title>
          {/* Keyed so each opening starts from the app's current values. */}
          {open && <EditorBody key={`${app.slug}:${app.name}:${app.icon}:${app.iconColor}`} app={app} onDone={onClose} />}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function EditorBody({ app, onDone }: { app: IdentityApp; onDone: () => void }) {
  const router = useRouter();
  const current = appIconOf(app);
  const [name, setName] = useState(app.name);
  const [icon, setIcon] = useState<AppIconKey>(current.icon);
  const [color, setColor] = useState<IconColorKey>(current.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  async function save() {
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: trimmed, icon, iconColor: color }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not save.");
      return;
    }
    router.refresh();
    onDone();
  }

  return (
    <>
      {/* Fixed top: the icon and name exactly as on the home screen, and the name field. */}
      <div className="shrink-0 space-y-4 px-5 pb-4 pt-3">
        <div className="flex items-center gap-4">
          <AppIcon icon={icon} color={color} size={60} />
          <label className="min-w-0 flex-1 space-y-1">
            <span className="block text-xs font-medium text-ink-3">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className="input" placeholder="One or two words" />
          </label>
        </div>
      </div>

      {/* Scrolls: colours and icons. */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto border-t border-line px-5 py-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-3">Colour</p>
          <div role="radiogroup" aria-label="Icon colour" className="grid grid-cols-6 gap-2.5 sm:grid-cols-12">
            {ICON_COLOR_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={color === k}
                aria-label={ICON_COLORS[k].label}
                title={ICON_COLORS[k].label}
                onClick={() => setColor(k)}
                className={cx("mx-auto h-8 w-8 rounded-full transition", color === k ? "ring-2 ring-ink ring-offset-2 ring-offset-bg" : "active:scale-90")}
                style={{ background: ICON_COLORS[k].fill }}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-3">Icon</p>
          <div role="radiogroup" aria-label="Icon" className="grid grid-cols-6 gap-2 sm:grid-cols-8">
            {APP_ICON_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={icon === k}
                aria-label={k.replace("_", " ")}
                onClick={() => setIcon(k)}
                className={cx(
                  "flex aspect-square items-center justify-center rounded-[var(--radius-sm)] transition",
                  icon === k ? "text-white" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                )}
                style={icon === k ? { background: ICON_COLORS[color].fill } : undefined}
              >
                <HugeiconsIcon icon={APP_ICON_GLYPHS[k]} size={20} strokeWidth={1.7} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Fixed bottom: always reachable. */}
      <div className="shrink-0 space-y-2 border-t border-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onDone} disabled={busy}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={() => void save()} disabled={!trimmed || busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </>
  );
}
