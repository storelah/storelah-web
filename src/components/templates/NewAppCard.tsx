/**
 * A just-made app at the end of a build (a template used as it is, or the build chat's build_app), drawn like a
 * template card: a small picture of its Overview in a rounded frame (TemplatePreview "thumb", from sample entries,
 * never the person's data), then its icon, name and what it stores, with "Open app", the only link into it.
 * A Server Component: the Build page gets it from the newAppCard server function (src/app/(app)/build/actions.tsx).
 */
import { AppTile } from "@/components/AppIcon";
import { ButtonLink } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";
import { localToday } from "@/lib/format";
import type { TemplateSpec } from "@/lib/templates/spec";
import { storesLine } from "./describe";
import { TemplatePreview } from "./TemplatePreview";

export function NewAppCard({ spec }: { spec: TemplateSpec }) {
  const look = appIconOf({ slug: spec.app.slug, name: spec.app.name, icon: spec.app.icon ?? null });
  return (
    <div className="max-w-md space-y-3">
      {/* No memoKey: an app's spec can change, unlike a published template's. */}
      <div className="overflow-hidden rounded-[var(--radius-sm)] border border-line-strong bg-bg">
        <TemplatePreview spec={spec} today={localToday()} variant="thumb" />
      </div>
      <div className="flex items-center gap-3 px-0.5">
        {/* Wrapped, as on the template page: the tile sizes its picture from its own width (container units). */}
        <span className="w-9 shrink-0">
          <AppTile icon={look.icon} className="w-9" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium text-ink">{spec.app.name}</h3>
          <p className="truncate text-xs text-ink-3">Stores {storesLine(spec)}</p>
        </div>
        <ButtonLink href={`/apps/${spec.app.slug}`} size="sm" className="shrink-0">
          Open app
        </ButtonLink>
      </div>
    </div>
  );
}
